// Operator-owned game history. No currency, skill or staffing choice grants a tool or changes a schedule.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { makeDurableJsonStore } = require('./durable-store');
const { LANES, hash, readFinance } = require('./business-finance');
const { applyTrial, rank, missing, text, invalid, date, DAY } = require('./business-trial');
const { citation } = require('./operations-reports');

const TREES = {
  research:['Trend scan','Source comparison','Niche study'],
  negotiation:['Supplier quotes','Bundle comparison','Volume analysis'],
  finance:['Margin check','Returns sensitivity','Cash flow model'],
  automation:['Process audit','Intake validation','Workflow test'],
  marketing:['Audience map','Creative A/B test','Attribution study']
};
const PRICES = { lights:10, uniform:20, equipment:30, floor:40 };
function weekOf(now) {
  const d=new Date(now);
  return new Date(now-((d.getUTCDay()+6)%7)*DAY).toISOString().slice(0,10);
}
function fresh(){
  return {version:1,rev:0,credits:0,skills:{},staff:{},receipts:{},plans:[],cosmetics:[],trials:[],weeks:{}};
}
function ensure(s){
  if (s===undefined) return fresh();
  if(s?.version!==1) throw Error('Incompatible business state.');
  return s;
}
function earn(s,key,now){
  if (Object.hasOwn(s.receipts,key)) return;
  s.receipts[key]=now;
  s.credits+=10;
  const week=weekOf(now);
  if (Object.values(s.receipts).filter(at=>weekOf(at)===week).length>=3 && !s.weeks[week]){
    s.weeks[week]=true;
    s.credits+=15;
  }
}
function capacity(s){return 2+(s.skills.research||0)+(s.cosmetics.includes('floor')?1:0);}
function awardOnce(s,key,now,runId){
  if(s.receipts[key]||(runId && s.creditedRuns?.[hash(runId)]))
    invalid('This evidence already earned credit.');
  if(runId)(s.creditedRuns??={})[hash(runId)]=key;
  earn(s,key,now);
}
function accept(s,b,{now,roster,finance,reports,verified,timeline=[]}){
  if(b.rev!==s.rev) throw Object.assign(Error('Workspace changed. Refresh before trying again.'),{status:409});
  const lane=LANES.includes(b.lane)?b.lane:null;
  if (b.type==='staff'){
    if(!lane||!roster.has(b.agentId)) invalid('Choose a current team member and department.');
    if(s.plans.some(p=>!p.closed&&p.agentId===b.agentId&&p.lane!==lane))
      invalid('Finish or release the active research desk before moving departments.');
    s.staff[b.agentId]=lane;
  } else if(b.type==='train'){
    if(typeof b.tree!=='string'||!Object.hasOwn(TREES,b.tree)) invalid('Choose a skill.');
    const level=s.skills[b.tree]||0, cost=10*(level+1);
    if(level>=TREES[b.tree].length-1||s.credits<cost) invalid('Insufficient credits or maximum level reached.');
    s.credits-=cost; s.skills[b.tree]=level+1;
  } else if(b.type==='buy'){
    if(typeof b.item!=='string'||!Object.hasOwn(PRICES,b.item)||s.credits<PRICES[b.item]||s.cosmetics.includes(b.item)) invalid('Upgrade unavailable.');
    s.credits-=PRICES[b.item]; s.cosmetics.push(b.item);
  } else if(b.type==='plan'){
    if(!lane||!roster.has(b.agentId)||s.staff[b.agentId]!==lane)invalid('Assign this specialist to the department first.');
    if(s.plans.filter(p=>!p.closed).length>=capacity(s))invalid('All research desks are occupied.');
    if(s.plans.some(p=>!p.closed&&p.agentId===b.agentId))invalid('That specialist already has an active assignment.');
    if(typeof b.tree!=='string'||!Object.hasOwn(TREES,b.tree)||!Number.isInteger(b.tier)||b.tier<0||b.tier>(s.skills[b.tree]||0))invalid('Unlock the template first.');
    const title=TREES[b.tree][b.tier];
    s.plans.push({id:hash([s.rev,now]),created:now,lane,agentId:b.agentId,tree:b.tree,title,objective:text(b.objective,280)});
    s.plans=s.plans.filter(p=>!p.closed).concat(s.plans.filter(p=>p.closed).slice(-80));
  } else if(b.type==='complete'||b.type==='confirmFinding'||b.type==='cancel'){
    const p=s.plans.find(p=>p.id===b.id&&!p.closed);
    if(!p) invalid('Plan is no longer open.');
    if(b.type==='complete'){
      // Evidence needs both a dated host record and operator acceptance. A green run alone earns nothing.
      const r=reports.find(r=>r.id===b.reportId&&r.agentId===p.agentId&&r.at>=p.created);
      if(!r||!['partial','verified'].includes(r.result)||!r.evidence?.length ||
        !r.evidence.some(e=>e.kind==='citation')) invalid('Choose a fresh, sourced report from this specialist.');
      const proof=hash(r.evidence.filter(e=>e.kind==='citation').map(e=>e.label).sort());
      const review=text(b.review,280);
      awardOnce(s,proof,now,r.runId);
      p.receipt={reportId:r.id,proof,review};
    } else if(b.type==='confirmFinding'){
      // CLI transcripts may omit tool events. Never manufacture a successful
      // tool receipt. Attribute the source and relevance check to the operator.
      const run=timeline.find(t=>t.runId===b.runId&&t.agentId===p.agentId&&t.kind==='run'&&
        t.source!=='routine'&&t.execution==='succeeded'&&t.result!=='blocked'&&
        t.at>=p.created&&(!t.startedAt||t.startedAt>=p.created));
      const label=citation(b.url),seen=date(b.seen,now),review=text(b.review,280);
      if(!run?.runId||!label||review.length<10||b.checked!==true||seen<new Date(p.created).toISOString().slice(0,10))
        invalid('Check a dated public source and explain how this run answered the assignment.');
      const proof=hash([label]);
      awardOnce(s,proof,now,run.runId);
      p.receipt={runId:run.runId,verifiedBy:'operator',seen,label,proof,review};
    }
    p.closed=now;
  } else if (b.type==='collect'){
    const item=verified.find(x=>x.id===b.id);
    if(!item) invalid('Verified achievement unavailable.');
    const id=hash(['journey',item.id]);
    awardOnce(s,id,now,item.runId);
  } else if (b.type==='reconcile'){
    // Attest only to this exact immutable monthly snapshot. Any transaction change invalidates the display.
    if(!finance.eligible||b.digest!==finance.digest||b.confirmed!==true) invalid('Recheck actual entries and remove estimates before confirming.');
    s.confirmation={digest:finance.digest,at:now};
  } else {
    if(b.type==='start'&&s.trial&&s.trial.end<=now){
      s.trials=[...s.trials,s.trial].slice(-12);
      delete s.trial;
    }
    applyTrial(s,b,now);
    if(b.type==='review')earn(s,b.id,now);
  }
  s.rev++;
  return s;
}
function view(s,now,finance,verified){
  const week=weekOf(now);
  const confirmed=finance.eligible&&finance.digest===s.confirmation?.digest;
  const trial=s.trial?{...s.trial,rows:s.trial.rows.map(r=>({...r,missing:missing(r)})),ranks:rank(s.trial.rows)}:null;
  return {schemaVersion:1,at:now,rev:s.rev,lanes:LANES,skills:s.skills,trees:TREES,staff:s.staff,plans:s.plans,
    desks:capacity(s),credits:s.credits,cosmetics:s.cosmetics,prices:PRICES,
    verifiedCount:Object.keys(s.receipts).length,weekly:Object.values(s.receipts).filter(t=>weekOf(t)===week).length,
    rewards:verified.filter(x=>x.id&&!s.receipts[hash(['journey',x.id])]&&!(x.runId&&s.creditedRuns?.[hash(x.runId)])).slice(0,12),
    trial,archives:s.trials.map(t=>({start:t.start,end:t.end,ranks:rank(t.rows)})),
    finance:{...finance,reconciledAt:confirmed?s.confirmation.at:null,realized:confirmed?finance.recordedNet:null}};
}
function createBusiness({root,operations,roster,readBody,respond,clock=Date.now}){
  const store=makeDurableJsonStore({fs,path,fileFor:()=>path.join(root,'_switchyard.business.json')});
  async function business(req,res){
    try{
      let state,b;
      if(req.method==='POST'){
        try { b=JSON.parse(await readBody(req,131072)); } catch { invalid('Invalid request.'); }
        if(!b||typeof b!=='object')invalid('Invalid action.');
      }
      const snapshot=await operations();
      const verified=snapshot.verified||[], reports=snapshot.reports||[];
      const now=clock(),finance=readFinance(root,now);
      if(b){
        state=await store.update('hq',current=>accept(ensure(current),b,{now,roster,finance,verified,reports,timeline:snapshot.timeline}));
      } else {
        const r=store.readKey('hq');
        if(!['ok','absent','recovered'].includes(r.status))throw Error('Business data unavailable.');
        state=ensure(r.status==='absent'?undefined:r.value);
      }
      return respond(res,200,view(state,now,finance,verified));
    }catch(e){return respond(res,e.status||503,{error:e.status?e.message:'Business data unavailable. No changes confirmed.'});}
  }
  business.dropAgent=agentId=>store.update('hq',current=>{
    if(!current)return;
    const s=ensure(current);
    const open=s.plans.filter(p=>p.agentId===agentId&&!p.closed);
    if(!open.length&&!Object.hasOwn(s.staff,agentId))return;
    delete s.staff[agentId];
    for(const p of open){ p.closed=clock();p.reason='Agent removed'; }
    s.rev++;
    return s;
  });
  return business;
}
module.exports={createBusiness,view,accept,fresh,weekOf};
