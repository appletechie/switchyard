'use strict';
const { hash } = require('./business-finance');
const { categories, screen } = require('../shared/paper-screen');
const DAY = 86400000;
const costs = ['fees','shipping','returns'];
const fields = ['ask','sold',...costs];
const sources = ['comp','soldAt','ask','sold','quality'];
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
  if (b.category!=null) {
    if (typeof b.category!=='string'||!Object.hasOwn(categories,b.category)) invalid('Choose a supported category.');
    row.category=b.category;
  }
  for(const f of fields) row[f]=price(b[f]);
  return row;
}
function missing(r) {
  return ['comp','soldAt','notes',...fields].filter(f=>r[f]==null||r[f]===''||(['ask','sold'].includes(f)&&!r[f]))
    .concat(['strong','limited'].includes(r.quality)?[]:['quality']);
}
// Derive progress for existing trials without changing the stored evidence.
function describe(r) {
  const gaps=missing(r);
  const spread=r.ask>0&&r.sold>0 ? r.sold-r.ask : null;
  const net=spread!==null&&costs.every(k=>Number.isSafeInteger(r[k])) ? spread-r.fees-r.shipping-r.returns : null;
  const age=(Date.parse(r.seen)-Date.parse(r.soldAt))/DAY;
  let stage='ready';
  if(r.pass) stage='passed';
  else if(r.outcome) stage='settled';
  else if(r.reviewed) stage='reviewed';
  else if(sources.some(k=>gaps.includes(k))) stage='sources';
  else if(costs.some(k=>gaps.includes(k))) stage='costs';
  else if(gaps.includes('notes')) stage='notes';
  return {...r,missing:gaps,stage,spread,net,compAgeDays:Number.isInteger(age)?age:null};
}
// Projections stay outside describe(): outstanding assignments hash its bytes.
// A rejection must hold even with all missing expenses treated as zero.
function project(row,now) {
  const r=describe(row);
  if(!r.pass && !r.reviewed && r.soldAt && (r.compAgeDays===null || r.compAgeDays<0 ||
      Date.parse(r.seen)>now || now-Date.parse(r.soldAt)>=90*DAY)){
    // Preserve the old sale for audit. It cannot justify a new decision.
    return {...r,stage:'sources',stale:true,missing:[...r.missing,'freshSale']};
  }
  if (!r.sold || !r.ask) return r;
  const model=screen(r);
  const floor=r.ask+(r.fees??0)+(r.shipping??0)+(r.returns??0);
  const canPass=!r.reviewed && !r.pass && !sources.some(k=>r.missing.includes(k)) &&
    floor*5>r.sold*4;
  return {...r,screen:model,canPass};
}
function rank(rows) {
  return rows.filter(r=>r.reviewed&&!r.pass).map(describe).filter(r=>!r.missing.length&&r.net!==null)
    .map(r=>({...r,margin:Math.round(10000*r.net/r.sold)/100}))
    .sort((a,b)=>b.margin-a.margin||b.net-a.net||a.id.localeCompare(b.id));
}
function basisPoints(v) {
  if(!['string','number'].includes(typeof v)||!/^\d{1,3}(\.\d{1,2})?$/.test(String(v))||Number(v)>100)
    invalid('Enter percentages from 0 to 100 with up to two decimal places.');
  return Math.round(Number(v)*100);
}
// Keep provenance only for values still in use. At most one record per cost.
function estimates(row) {
  if(!row.estimate) return [];
  const {earlier=[],...latest}=row.estimate;
  return [latest,...earlier];
}
function keepEstimates(row,[latest,...earlier]) {
  if(latest) row.estimate=earlier.length?{...latest,earlier}:latest;
}
function retainOnEdit(previous,row) {
  const active=[];
  for(const entry of estimates(previous)) {
    const retained=[];
    for(const key of entry.fields) {
      if(previous[key]!==row[key]) continue;
      // A new sale price invalidates unchanged percentage-based charges.
      if(previous.sold!==row.sold&&key!=='shipping') row[key]=null;
      else retained.push(key);
    }
    if(retained.length) active.push({...entry,fields:retained});
  }
  keepEstimates(row,active);
}
function estimate(trial,action,now) {
  if(now<trial.start||now>=trial.end) invalid('Estimates require an open 14-day observation window.');
  if(action.confirmed!==true) invalid('Confirm these paper assumptions first.');
  const {ids}=action;
  if(!Array.isArray(ids)||!ids.length||ids.length>30||new Set(ids).size!==ids.length)
    invalid('Select 1 to 30 distinct listings.');
  const note=text(action.note,160);
  if(note.length<10||/[\u0085\u2028\u2029]/.test(note)) invalid('Explain the assumptions in 10 to 160 characters on one line.');
  const feeRate=basisPoints(action.feesPct), returnRate=basisPoints(action.returnsPct);
  const fixedFee=price(action.fixedFee), shipping=price(action.shipping);
  if(fixedFee===null||shipping===null) invalid('Enter both a fixed fee and shipping amount.');
  const terms={at:now,feesPct:feeRate/100,returnsPct:returnRate/100,fixedFee,shipping,note};
  // Validate the whole selection before writing. Explicit zeroes are known costs.
  const changes=new Map();
  for(const id of ids) {
    const row=trial.rows.find(r=>r.id===id);
    if(!row||project(row,now).stage!=='costs')
      invalid('Select only unreviewed listings with source evidence and missing costs.');
    const values={fees:Math.round(row.sold*feeRate/10000)+fixedFee,shipping,returns:Math.round(row.sold*returnRate/10000)};
    const next={...row}, filled=costs.filter(k=>row[k]==null||row[k]==='');
    for(const k of filled) {
      if(values[k]>999999999) invalid('The estimated fee exceeds the listing amount limit.');
      next[k]=values[k];
    }
    keepEstimates(next,[{...terms,fields:filled},...estimates(row)]);
    changes.set(id,next);
  }
  trial.rows=trial.rows.map(row=>changes.get(row.id)||row);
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
  if(action.type==='estimate') return estimate(trial,action,now);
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
      if(action.replace!==row.id||trial.rows[old].reviewed||trial.rows[old].pass) invalid('This listing has already been logged.');
      retainOnEdit(trial.rows[old],row);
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
  if(r.pass) invalid('This listing was passed over for this trial.');
  if(action.type==='pass'){
    if(trial.check?.rows.some(x=>x.id===r.id)) invalid('Finish or release the assigned check first.');
    if(!project(r,now).canPass) invalid('Check the dated comparison and costs. The evidence must rule out the target margin.');
    const review=text(action.review,280);
    if(action.checked!==true || review.length<10) invalid('Confirm the sources and explain why the listing misses the target.');
    r.pass={at:now,review,reason:r.ask*5>r.sold*4?'price':'costs'};
  } else if(action.type==='review'){
    if(project(r,now).missing.length) invalid('Complete the current comparison, dates, costs and assumptions first.');
    if(r.reviewed) invalid('Already reviewed.');
    r.reviewed=now;
  } else if(action.type==='outcome'){
    if(!r.reviewed||r.outcome) invalid('Select a reviewed, unsettled paper test.');
    const sale=price(action.outcome);
    if(sale===null) invalid('Enter a hypothetical sale.');
    r.outcome={at:now, sale, net:sale-r.ask-r.fees-r.shipping-r.returns};
  } else invalid('Unknown paper trial action.');
}
module.exports={applyTrial,rank,describe,project,missing,invalid,text,citation,date,DAY};
