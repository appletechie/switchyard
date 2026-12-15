'use strict';
const { hash } = require('./business-finance');
const DAY = 86400000;
const fields = ['ask','sold','fees','shipping','returns'];
function invalid(msg) { throw Object.assign(Error(msg),{status:400}); }
function text(v, max=136) {
  if (typeof v!=='string' || !v.trim() || v.length>max || /[\x00-\x1f]/.test(v)) invalid('Enter a short, single-line value.');
  return v.trim();
}
// URLs are citations, never fetched by the controller.
function citation(v) {
  let u;
  try { u=new URL(text(v,600)); } catch { invalid('Enter a valid HTTPS source.'); }
  if(u.protocol!=='https:'||u.username||u.password) invalid('Use a public HTTPS URL without credentials.');
  u.hash='';
  for(const k of [...u.searchParams.keys()]) if(/^(utm_|fbclid|gclid|tracking|ref$)/i.test(k))u.searchParams.delete(k);
  u.searchParams.sort();
  const ebay=u.hostname.match(/(^|\.)ebay\.com$/i)&&u.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d+)(?:\/|$)/);
  if(ebay) return 'https://www.ebay.com/itm/'+ebay[1];
  const target=u.hostname.match(/(^|\.)target\.com$/i)&&u.pathname.match(/^\/p\/.*\/A-(\d+)\/?$/i);
  if(target) return 'https://www.target.com/p/-/A-'+target[1];
  u.pathname=u.pathname.replace(/\/+$/,'');
  return u.href;
}
function price(v) {
  if (v==null || v==='') return null;
  if (!['string','number'].includes(typeof v)||!/^\d{1,7}(\.\d{1,2})?$/.test(String(v))) invalid('Enter nonnegative USD amounts with up to two decimal places.');
  return Math.round(Number(v)*100);
}
function date(v, now) {
  if(typeof v!=='string'||!/^\d{4}-\d\d-\d\d$/.test(v)||!Number.isFinite(Date.parse(v))||
     new Date(v).toISOString().slice(0,10)!==v||Date.parse(v)>now) invalid('Enter a valid observation date through today.');
  return v;
}
function candidate(b,now) {
  if(!b || typeof b!=='object')invalid('Each listing must be an object.');
  const url=citation(b.url);
  const row={id:hash(url),title:text(b.title),url,at:now,seen:date(b.seen,now),comp:b.comp?citation(b.comp):null,
    soldAt:b.soldAt?date(b.soldAt,now):null,notes:b.notes?text(b.notes,380):'',quality:['strong','limited'].includes(b.quality)?b.quality:'unknown'};
  if (url===row.comp) invalid('Supply an independent sold comparison.');
  for(const f of fields) row[f]=price(b[f]);
  return row;
}
function missing(r) {
  return ['comp','soldAt','notes',...fields].filter(f=>r[f]==null||r[f]===''||(['ask','sold'].includes(f)&&!r[f]))
    .concat(r.quality==='unknown'?['quality']:[]);
}
function rank(rows) {
  return rows.filter(r=>r.reviewed&&!missing(r).length).map(r=>{
    const net=r.sold-r.ask-r.fees-r.shipping-r.returns;
    return {...r, net, margin:Math.round(10000*net/r.sold)/100};
  }).sort((a,b)=>b.margin-a.margin||b.net-a.net||a.id.localeCompare(b.id));
}
function applyTrial(state, action, now) {
  if(action.type==='start'){
    if(state.trial) invalid('This trial has already started.');
    const trial={start:now,end:now+14*DAY,rows:[]};
    if(action.rows!==undefined)applyTrial({trial},{type:'import',rows:action.rows},now);
    state.trial=trial;
    return;
  }
  const trial=state.trial;
  if(!trial) invalid('Start the paper trial first.');
  if(action.type==='import'){
    if(now>=trial.end) invalid('The 14-day observation window has closed.');
    if(!Array.isArray(action.rows)||!action.rows.length||trial.rows.length+action.rows.length>30)
      invalid('Import at least one listing and stay within 30 total.');
    const seen=new Set(trial.rows.map(r=>r.id));
    const rows=action.rows.map((input,index)=>{
      const row=candidate(input,now);
      if(seen.has(row.id))invalid('Duplicate URL at listing '+(index+1)+'. No changes saved.');
      seen.add(row.id);
      return row;
    });
    trial.rows.push(...rows);
    return;
  }
  if(action.type==='add'){
    if(now>=trial.end) invalid('The 14-day observation window has closed.');
    const row=candidate(action,now);
    const old=trial.rows.findIndex(r=>r.id===row.id);
    if(old!==-1) {
      if(action.replace!==row.id||trial.rows[old].reviewed) invalid('This listing has already been logged.');
      trial.rows[old]=row;
    } else {
      if(action.replace) invalid('Keep the original listing URL.');
      if(trial.rows.length>=30) invalid('All 30 listing slots are full.');
      trial.rows.push(row);
    }
    return;
  }
  const r=trial.rows.find(x=>x.id===action.id);
  if(!r) invalid('Unknown listing.');
  if(action.type==='review'){
    if(missing(r).length) invalid('Complete the comparison, dates, costs and assumptions first.');
    if(r.reviewed) invalid('Already reviewed.');
    r.reviewed=now;
  } else if(action.type==='outcome'){
    if(!r.reviewed||r.outcome) invalid('Select a reviewed, unsettled paper test.');
    const sale=price(action.outcome);
    if(sale===null) invalid('Enter a hypothetical sale.');
    r.outcome={at:now, sale, net:sale-r.ask-r.fees-r.shipping-r.returns};
  } else invalid('Unknown paper trial action.');
}
module.exports={applyTrial,rank,missing,invalid,text,citation,date,DAY};
