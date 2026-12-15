'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { LANES, readFinance, summarize } = require('../sidecar/business-finance');

const now = Date.UTC(2026,11,15);
const rules = {
  currency:'USD', monthly_budget_cap_per_lane:Object.fromEntries(LANES.map(k => [k,100])),
  cap_counts_types:['tool','ad_spend','other'], cap_counts_cogs_for_lanes:['arbitrage']
};
const entry = {id:1,date:'2026-12-14',lane:'arbitrage',type:'sale',amount:10,estimated:0};
const report = (rows, policy=rules) => summarize(rows,policy,'2026-12','2026-12-15');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'sy ledger #'));
  const dir = path.join(root,'agent','profit-ledger');
  fs.mkdirSync(dir,{recursive:true});
  const file = path.join(dir,'ledger.db');
  fs.writeFileSync(path.join(dir,'rules.json'),JSON.stringify(rules));
  const db = new DatabaseSync(file);
  t.after(() => {
    if (db.isOpen) db.close();
    fs.rmSync(root,{recursive:true,force:true});
  });
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE entries(id INTEGER,date TEXT,lane TEXT,platform TEXT,type TEXT,amount REAL,ref TEXT,campaign TEXT,estimated INTEGER);
    INSERT INTO entries VALUES (1,'2026-11-30','arbitrage','test','sale',100,'ref','camp',0);
    INSERT INTO entries VALUES (2,'2026-12-01','arbitrage','test','sale',10.01,'ref','camp',0);`);
  return {db,file,dir,read:() => readFinance(root,now)};
}

test('USD totals preserve pennies, losses, exact zero and the distinction between zero and no entries', () => {
  assert.equal(report([]).recordedNet,null);
  assert.equal(report([]).eligible,false);
  const entries = [
    ['arbitrage','sale',20], ['arbitrage','refund',2], ['arbitrage','shipping',3.99],
    ['arbitrage','cogs',10], ['arbitrage','platform_fee',0.1+0.2], ['arbitrage','return_shipping',1.01],
    ['marketing','ad_spend',4.5], ['pod','sale',1], ['pod','cogs',1],
    ['affiliate','commission',0.1], ['affiliate','royalty',0.2]
  ].map(([lane,type,amount],id) => ({...entry,id,lane,type,amount}));
  const f = report(entries);
  const lane = key => f.lanes.find(l => l.id === key);
  assert.equal(f.eligible,true);
  assert.equal(f.recordedNet,-1.5);
  assert.equal(lane('pod').net,0);
  assert.equal(lane('pod').spent,0);
  assert.equal(lane('dropship').net,null);
  assert.equal(lane('arbitrage').net,2.7);
  assert.equal(lane('arbitrage').spent,10);
  assert.equal(lane('marketing').spent,4.5);
  assert.equal(lane('affiliate').net,0.3);
});

test('unusable rules, duplicate transactions, fractional cents and unknown estimates cannot yield confirmations', () => {
  for (const override of [
    {currency:'CAD'}, {cap_counts_types:'tool'}, {cap_counts_types:['sale']},
    {cap_counts_types:undefined}, {cap_counts_cogs_for_lanes:'arbitrage'},
    {cap_counts_cogs_for_lanes:['unknown']}, {monthly_budget_cap_per_lane:{}}
  ]) assert.throws(() => report([entry],{...rules,...override}));
  for (const override of [
    {amount:0.001}, {amount:1.005}, {amount:Infinity}, {amount:-1}, {amount:Number.MAX_SAFE_INTEGER},
    {estimated:null}, {estimated:'0'}, {estimated:2}, {id:null}, {id:''}, {type:'credit'}, {lane:'misc'},
    {date:'2026-12-32'}, {date:'2026-12-16'}, {date:'2026-11-30'}
  ]) assert.throws(() => report([{...entry,...override}]));
  assert.throws(() => report([entry,{...entry,id:'1'}]));
  assert.throws(() => report([entry,{...entry,id:2,amount:4e13},{...entry,id:3,amount:4e13}]));
  assert.equal(report([{...entry,estimated:1}]).eligible,false);
});

test('reconciliation binds both individual entries and the applicable spending rules', () => {
  const before = report([entry]);
  const changed = report([{...entry,ref:'private-reference'}]);
  const policy = report([entry],{...rules,cap_counts_cogs_for_lanes:[]});
  assert.equal(before.recordedNet,changed.recordedNet);
  assert.notEqual(before.digest,changed.digest);
  assert.notEqual(before.digest,policy.digest);
  assert.doesNotMatch(JSON.stringify(changed),/private-reference/);
});

test('read-only projection includes committed WAL entries only and leaves a closed ledger untouched', t => {
  const {db,dir,file,read} = fixture(t);
  assert.equal(read().recordedNet,10.01);
  db.exec("BEGIN; UPDATE entries SET amount=20 WHERE id=2");
  assert.equal(read().recordedNet,10.01);
  db.exec('COMMIT');
  assert.equal(read().recordedNet,20);
  db.close();
  const bytes = fs.readFileSync(file);
  const files = fs.readdirSync(dir);
  const f = read();
  assert.equal(f.count,1);
  assert.equal(f.recordedNet,20);
  assert.deepEqual(fs.readdirSync(dir),files);
  assert.deepEqual(fs.readFileSync(file),bytes);
});

test('malformed ledger dates and uncertain transaction state fail closed', t => {
  const {db,file,read} = fixture(t);
  for (const date of [null,'2026-12','2026-12-32','2026-12-20','invalid']) {
    db.prepare('UPDATE entries SET date=? WHERE id=2').run(date);
    assert.equal(read().available,false);
  }
  db.exec("UPDATE entries SET date='2026-12-01' WHERE id=2");
  db.close();
  assert.equal(read().available,true);
  for (const suffix of ['-wal','-journal','-shm']) {
    fs.symlinkSync(file,file+suffix);
    assert.equal(read().available,false);
    fs.unlinkSync(file+suffix);
  }
  fs.writeFileSync(file+'-wal','uncheckpointed');
  assert.equal(read().available,false);
});
