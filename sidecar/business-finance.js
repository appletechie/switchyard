// Read a private ledger as data only. Never load JavaScript from an agent workspace.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const LANES = Object.freeze(['dropship', 'pod', 'affiliate', 'arbitrage', 'marketing']);
const REVENUE = new Set(['sale','commission','royalty']);
const COSTS = new Set(['refund','return_shipping','platform_fee','cogs','shipping','ad_spend','tool','other']);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Never turn fractional cents or unsafe totals into a reconcilable USD balance.
// Allow only the rounding noise from representing a decimal as a SQLite REAL.
function cents(amount) {
  const value = Math.round(amount * 100);
  if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(value) ||
      value >= 2 ** 52 || Math.abs(amount - value / 100) > Number.EPSILON * amount) throw Error('Invalid USD amount');
  return value;
}

function summarize(rows, rules, month, today) {
  const types = rules.cap_counts_types;
  const cogs = rules.cap_counts_cogs_for_lanes === undefined ? [] : rules.cap_counts_cogs_for_lanes;
  if (rules.currency !== 'USD' || !Array.isArray(types) || types.some(t => !COSTS.has(t)) ||
      !Array.isArray(cogs) || cogs.some(id => !LANES.includes(id)) || rows.length > 50000) throw Error('Unsupported ledger');
  const lanes = LANES.map(id => {
    const cap = cents(rules.monthly_budget_cap_per_lane?.[id]) / 100;
    return { id, cap, spent:0, net:0, count:0, estimated:0 };
  });
  const ids = new Set();
  let total = 0, volume = 0;
  for (const r of rows) {
    const lane = lanes.find(l => l.id === r.lane);
    if (!lane || !(COSTS.has(r.type) || REVENUE.has(r.type)) || ![0,1].includes(r.estimated)) throw Error('Invalid entry');
    // The database query always supplies both fields, even for SQL NULL.
    if (Object.hasOwn(r,'id')) {
      if (!(Number.isSafeInteger(r.id) || (typeof r.id === 'string' && r.id.trim())) ||
          ids.has(String(r.id))) throw Error('Invalid transaction ID');
      ids.add(String(r.id));
    }
    if (Object.hasOwn(r,'date') && (typeof r.date !== 'string' || !r.date.startsWith(month + '-') ||
        new Date(r.date).toISOString().slice(0,10) !== r.date || r.date > today)) throw Error('Invalid date');
    const amount = cents(r.amount);
    volume += amount;
    if (volume >= 2 ** 52) throw Error('Ledger total too large');
    if (types.includes(r.type) || (r.type === 'cogs' && cogs.includes(r.lane))) lane.spent += amount;
    // Only original transactions are counted. Campaign credits are never added to sales.
    const signed = REVENUE.has(r.type) ? amount : -amount;
    lane.net += signed;
    total += signed;
    lane.count++;
    lane.estimated += r.estimated;
  }
  for (const lane of lanes) {
    lane.spent /= 100;
    lane.net = lane.count ? lane.net / 100 : null;
  }
  // Bind operator confirmation to the same transactions AND effective budget rules.
  const digest = hash([month,rows,lanes.map(l => l.cap),[...types].sort(),[...cogs].sort()]);
  return { schemaVersion:1, month, available:true, currency:'USD', count:rows.length, lanes,
    eligible:rows.length > 0 && !lanes.some(l => l.estimated), recordedNet:rows.length ? total/100 : null, digest };
}

function checkFile(file, max, optional = false) {
  let stat;
  try { stat = fs.lstatSync(file, {bigint:true}); }
  catch (e) { if (optional && e.code === 'ENOENT') return null; throw e; }
  if (!stat.isFile() || stat.nlink !== 1n || stat.size > max || fs.realpathSync(file) !== file) throw Error('Unsupported file');
  return [stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':');
}

function snapshot(file, rules) {
  const max = 128 * 1024 * 1024;
  const main = checkFile(file,max);
  const config = checkFile(rules,65536);
  const wal = checkFile(file+'-wal',max,true);
  const shm = checkFile(file+'-shm',max,true);
  const journal = checkFile(file+'-journal',max,true);
  // Never ignore uncheckpointed transactions or try to repair an interrupted write.
  if (journal || (wal && !shm)) throw Error('Ledger is busy');
  return { wal, signature:[main,config,wal,shm].join('|') };
}

function readFinance(root, now) {
  const today = new Date(now).toISOString().slice(0,10);
  const month = today.slice(0,7);
  let db;
  try {
    const dir = path.join(fs.realpathSync(root),'agent','profit-ledger');
    const config = path.join(dir,'rules.json');
    const file = path.join(dir,'ledger.db');
    const before = snapshot(file,config);
    const rules = JSON.parse(fs.readFileSync(config,'utf8'));
    const { DatabaseSync } = require('node:sqlite');
    // A read-only connection can still create WAL side files on a closed
    // ledger. Read a stable checkpoint without creating them. With an active
    // WAL, use normal SQLite locking so recent committed rows remain visible.
    const source = before.wal ? file : pathToFileURL(file).href+'?immutable=1';
    db = new DatabaseSync(source, { readOnly:true, allowExtension:false });
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
    if (!db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name='entries' AND rootpage>0").get()) throw Error('Invalid database');
    const rows = db.prepare(`SELECT id,date,lane,platform,type,amount,ref,campaign,estimated FROM entries
      WHERE date LIKE ? OR typeof(date) != 'text' OR date(date) IS NOT date
      ORDER BY id LIMIT 50001`).all(month+'%');
    if (snapshot(file,config).signature !== before.signature) throw Error('Ledger changed');
    return summarize(rows,rules,month,today);
  } catch(e) {
    return {schemaVersion:1, month, available:false, reason:e.code==='ENOENT'?'No private ledger connected':'Ledger cannot be read safely', lanes:[]};
  } finally { if(db)db.close(); }
}
module.exports = { LANES, readFinance, summarize, hash };
