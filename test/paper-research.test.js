'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBusiness } = require('../sidecar/business');
const { withReports, sourceReceipts } = require('../sidecar/operations-reports');
const { loadEnvelope, toEnvelope } = require('../sidecar/cron-store');
const { targets } = require('../sidecar/paper-research');
const { entryUntrusted } = require('../sidecar/run-origin');
const { postTaintBoundary } = require('../sidecar/taint');
const NightResearch = require('../sidecar/nightshift-research');
const now = Date.UTC(2026, 9, 11, 12);
const row = { title:'Box',url:'https://shop.example.org/item',ask:10,seen:'2026-10-10',
  sold:25,comp:'https://sale.example.org/box',soldAt:'2026-10-08',notes:'Matched edition',quality:'limited' };
const source = 'https://shop.example.org/prices?ref=PRIVATE';
const routine = { id:'weekly',agentId:'opportunist',enabled:true,name:'Compare prices',
  prompt:'Research and drafts only. Compare two sources.',deliver:'local',schedule:{kind:'cron'} };
const opts = { runId:'one',cronJobId:'weekly',streamId:'cron-one',trigger:'schedule',
  surface:'autonomous',agentId:'opportunist',messages:[{role:'user',content:routine.prompt}] };
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'switchyard-trial-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const f = { jobs:[structuredClone(routine)],now,worker:false };
  f.start = () => f.app=createBusiness({
    root,clock:()=>f.now,operations:async()=>({}),roster:new Set(['opportunist']),
    routines:()=>f.jobs,workerSelected:()=>f.worker,readBody:async r=>JSON.stringify(r.b),
    respond:(res,status,body)=>({status,body})
  });
  f.start();
  f.post = async (type,arg={},status=200) => {
    const result=await f.app({method:type?'POST':'GET',b:{rev:f.b?.rev,type,...arg}});
    assert.equal(result.status,status,JSON.stringify(result.body.error));
    if(status===200) f.b=result.body;
    return result.body;
  };
  f.assign = async () => {
    await f.post();
    await f.post('start',{rows:[row]});
    f.id=f.b.trial.rows[0].id;
    return f.post('assignCheck',{jobId:routine.id,ids:[f.id]});
  };
  f.fire = (values=[],options={})=>{
    const reads=sourceReceipts();
    const run={runId:'one',agentId:'opportunist',cronJobId:'weekly',outcome:'succeeded',
      toolTrace:[{name:'fs_write',ok:false,summary:'denied'}]};
    reads.observe(options.readId||'one',{name:'web_fetch',args:{url:source}},
      {ok:true,summary:options.trace||'400 chars via direct'},now);
    const output=values.map(v=>'SY_FINDING '+JSON.stringify({listing:f.id,source,...v})).join('\n');
    const job={...f.jobs[0],lastStatus:'ok',lastOutcome:'succeeded',lastRunId:'one',lastRunAt:now+200,
      lastOutput:'BLOCKED: unrelated lead\n'+output,...options.job};
    f.jobs = loadEnvelope(JSON.stringify(toEnvelope(withReports([job],()=>[run],reads)))).jobs;
  };
  return f;
}
const confirm = {runId:'one',checked:true,review:'Verified price and region against original source.'};
test('a source-backed exclusion waits for operator confirmation, survives restart and stays out of rankings',async t=>{
  const f=fixture(t);
  await f.assign();
  const initial=f.b.finance;
  const {hash}=require('../sidecar/business-finance');
  const {screen,canPass,...legacyRow}=f.b.trial.rows[0];
  assert.equal(hash(legacyRow),f.b.research.check.rows[0].basis);
  await f.post('pass',{...confirm,id:f.id},400);
  const dispatch=await f.app.prepareRoutine(opts);
  assert.match(dispatch.messages[0].content,/illustrativeMaxBuyUSD/);
  f.fire([{field:'shipping',usd:11}]);
  await f.post();
  assert.equal(f.b.research.check.proposals[0].canPass,true);
  assert.equal(f.b.credits,0);
  assert.equal(f.app.researchSignal(),'');
  const decision={id:f.id,...confirm,review:'Checked the shipping cost of this exact product.',confirmPass:true};
  await f.post('acceptCheck',{...decision,checked:false},400);
  await f.post('acceptCheck',decision);
  const signal=f.app.researchSignal();
  assert.ok(signal);
  f.start();
  await f.post();
  assert.equal(f.b.trial.rows[0].pass.reason,'costs');
  assert.deepEqual(f.b.trial.ranks,[]);
  assert.equal(f.b.trial.reviews[0].runId,'one');
  assert.deepEqual(f.b.research.targets,[]);
  assert.equal(f.b.credits,10);
  assert.deepEqual(f.b.finance,initial);
  assert.equal(f.app.researchSignal(),signal);
  assert.equal(f.app.researchSignal({includePaper:false}),'');
  const assignment=NightResearch.assignment({researchKey:'proof',includePaper:true},f.app.researchContext);
  assert.match(assignment.context,/"passed":"costs"/);
  assert.match(assignment.context,/"rankable":false/);
  assert.doesNotMatch(assignment.context,/PRIVATE|Checked the shipping/);
  await f.post('acceptCheck',decision,400);
});
test('operator cannot force an exclusion by passing an inconclusive agent proposal',async t=>{
  const f=fixture(t);
  await f.assign();
  await f.app.prepareRoutine(opts);
  f.fire([{field:'fees',usd:1.20}]);
  await f.post();
  await f.post('acceptCheck',{id:f.id,...confirm,confirmPass:true},400);
  await f.post();
  assert.equal(f.b.trial.rows[0].fees,null);
  assert.equal(f.b.credits,0);
  await f.post('acceptCheck',{id:f.id,...confirm});
  assert.equal(f.b.trial.rows[0].pass,undefined);
});
test('assigned listings keep the untrusted entry boundary under Full Access for manual and scheduled runs',async t=>{
  for(const trigger of ['manual','schedule']){
    const f=fixture(t);
    await f.assign();
    const run=await f.app.prepareRoutine({...opts,trigger,untrustedEntry:false});
    const policy={surface:run.surface,taintedBy:run.initialTaint,fullAccess:true,untrustedEntry:entryUntrusted(run)};
    assert.equal(postTaintBoundary({name:'shell.exec'},policy).allow,false);
    assert.equal(postTaintBoundary({name:'web_fetch',capability:'web'},policy).allow,true);
    // The assignment is single-use. A later format-only run keeps its original authority.
    assert.equal(entryUntrusted(await f.app.prepareRoutine(opts)),false);
    const inherited=await f.app.prepareRoutine({...opts,untrustedEntry:true,initialTaint:'upstream'});
    assert.equal(entryUntrusted(inherited),true);
    assert.equal(inherited.initialTaint,'upstream');
  }
});

test('Night Shift recognizes changed evidence for the same URL across trials without replaying identical reviews',async t=>{
  const f=fixture(t);
  await f.post();
  const quest={id:'margin',domain:'research',title:'Rank by margin',
    contract:{type:'artifact',key:'ranked_opportunity_shortlist.md'}};
  const consumed=[];
  const admit=()=>NightResearch.admit({kind:'quest',ref:quest.id},[quest],f.app.researchSignal,consumed);
  async function review(values){
    await f.post('start',{rows:[{...row,fees:3,shipping:4,returns:1,...values}]});
    assert.equal(f.app.researchSignal(),'');
    const id=f.b.trial.rows[0].id;
    await f.post('review',{id});
    return id;
  }
  const id=await review({});
  assert.equal(f.b.trial.rows[0].net,700);
  const first=admit();
  assert.equal(first.ok,true);
  consumed.push(first.researchKey);
  await f.post('outcome',{id,outcome:30});
  f.start();
  assert.equal(admit().ok,false);
  f.now=f.b.trial.end;
  await review({});
  assert.equal(admit().ok,false);
  f.now=f.b.trial.end;
  assert.equal(await review({sold:33,seen:'2026-11-06'}),id);
  assert.equal(f.b.trial.rows[0].net,1500);
  const next=admit();
  assert.equal(next.ok,true);
  assert.notEqual(next.researchKey,first.researchKey);
  consumed.push(next.researchKey);
  assert.equal(admit().ok,false);
  assert.equal(f.app.researchSignal({includePaper:false}),'');
});

test('one local dispatch delivers typed proposals through a denied file write. Acceptance survives restart without ranking or spending',async t=>{
  const f=fixture(t);
  await f.assign();
  const initial=f.b.finance;
  assert.equal(f.app.researchSignal(),'');
  const [a,b]=await Promise.all([f.app.prepareRoutine(opts),f.app.prepareRoutine({...opts,trigger:'manual',runId:'two',streamId:'cron-two'})]);
  assert.match(a.messages[0].content,new RegExp(f.id));
  assert.match(a.messages[0].content,/shipping/);
  assert.ok(a.initialTaint);
  assert.ok(!b.messages[0].content.includes(f.id));
  f.fire([{field:'fees',usd:1.23,confidence:'medium'},{field:'fees',usd:7},{field:'shipping',usd:3},{field:'returns',usd:0}]);
  f.start();
  const state=await f.post();
  assert.equal(state.research.history[0].result,'partial');
  assert.match(state.research.history[0].blockers.join(' '),/File write failed/);
  assert.doesNotMatch(JSON.stringify(state.research),/PRIVATE|prices\?/);
  assert.equal(state.trial.rows[0].fees,null);
  assert.equal(state.research.check.proposals[0].fields.length,3);
  assert.deepEqual(state.research.check.proposals[0].fields.map(v=>v.confidence),['medium','unknown','unknown']);
  await f.post('acceptCheck',{id:f.id,...confirm,rev:1},409);
  await f.post('acceptCheck',{id:f.id,...confirm,runId:'other'},400);
  await f.post('acceptCheck',{id:f.id,...confirm,checked:false},400);
  await f.post('acceptCheck',{id:f.id,...confirm,fees:99});
  f.start();
  await f.post();
  assert.equal(f.b.trial.rows[0].fees,123);
  assert.equal(f.b.trial.rows[0].net,1077);
  assert.equal(f.b.trial.rows[0].stage,'ready');
  assert.equal(f.b.trial.ranks.length,0);
  assert.equal(f.b.trial.reviews[0].agentId,'opportunist');
  assert.equal(f.b.credits,0);
  assert.deepEqual(f.b.finance,initial);
  assert.ok(f.app.researchSignal());
  assert.equal(f.app.researchSignal({includePaper:false}),'');
  assert.deepEqual(JSON.parse(f.app.researchContext({includePaper:false})).paper,[]);
  assert.equal(JSON.parse(f.app.researchContext()).paper[0].net,1077);
  await f.post('acceptCheck',{id:f.id,...confirm},400);
});
test('manual run respects listing revisions. Stale assignments, expired trials and signed worker routes cannot use a selection',async t=>{
  const f=fixture(t);
  await f.assign();
  f.worker=true;
  assert.equal(await f.app.prepareRoutine(opts),opts);
  f.worker=false;
  f.jobs[0].prompt='Compare other sources';
  assert.equal((await f.post()).research.check.state,'stale');
  assert.equal(await f.app.prepareRoutine(opts),opts);
  f.jobs[0].prompt=routine.prompt;
  const o=await f.app.prepareRoutine({...opts,trigger:'manual'});
  assert.ok(o.messages[0].content.includes(f.id));
  f.fire([{field:'fees',usd:3}]);
  await f.post();
  await f.post('add',{...row,ask:8,replace:f.id});
  assert.deepEqual(f.b.research.check.proposals,[]);
  await f.post('acceptCheck',{id:f.id,...confirm},400);
  await f.post('releaseCheck');
  f.now+=15*86400000;
  await f.post('assignCheck',{jobId:'weekly',ids:[f.id]},400);
});
test('inaccessible, invented, cross-run, failed or malformed input cannot propose changes',async t=>{
  for (const options of [{trace:'site declined (403)'},{readId:'two'},{job:{lastStatus:'error',lastOutcome:'failed'}},{}]) {
    const f=fixture(t);
    await f.assign();
    await f.app.prepareRoutine(opts);
    f.fire([{field:'shipping',usd:1,source:Object.keys(options).length?source:source+'2'},
      {field:'fees',usd:-1},{field:'returns',usd:2.222},{field:'ask',usd:1},
      {field:'sale',usd:15,soldAt:'2026-11-01'},{field:'fees',usd:1,listing:'a'.repeat(64)}],options);
    await f.post();
    assert.equal(f.b.research.check.proposals.length,0);
    await f.post('acceptCheck',{id:f.id,...confirm},400);
  }
});
test('replacement sale requires exact receipt and resets cost assumptions',async t=>{
  const f=fixture(t);
  await f.post();
  await f.post('start',{rows:[{...row,soldAt:'2025-01-01',fees:3,shipping:1,returns:0}]});
  f.id=f.b.trial.rows[0].id;
  await f.post('assignCheck',{jobId:'weekly',ids:[f.id]});
  await f.app.prepareRoutine(opts);
  f.fire([{field:'sale',usd:20,soldAt:'2026-10-09'}]);
  await f.post();
  await f.post('acceptCheck',{...confirm,id:f.id,comp:row.comp},400);
  await f.post('acceptCheck',{...confirm,id:f.id,comp:source});
  assert.deepEqual(f.b.trial.rows[0].missing,['fees','shipping','returns']);
  assert.equal(f.b.trial.rows[0].sold,2000);
});
test('prioritizes recent positive spreads, then stale positives, then gaps and retains bounded per-run reports',()=>{
  const rows=[null,600,500,-1,700].map((spread,i)=>({id:String(i),sold:spread===null?null:100+spread,ask:100,
    seen:row.seen,soldAt:i===4?'2026-03-01':row.soldAt,comp:row.comp,quality:'limited'}));
  assert.deepEqual(targets({end:now+100,rows},now).map(r=>r.id),['1','2','4','0','3']);
  let jobs=[routine];
  for(let i=0;i<18;i++)jobs=withReports([{...jobs[0],lastStatus:'ok',lastRunId:String(i),lastRunAt:now+i}],()=>[]);
  assert.equal(jobs[0].operationsHistory.length,12);
  assert.equal(jobs[0].operationsHistory[0].runId,'16');
  assert.equal(jobs[0].operationsReport.runId,'17');
});
test('only a current roster member in arbitrage can receive an assignment, and reassignment releases it',async t=>{
  const f=fixture(t);
  await f.assign();
  await f.post('staff',{agentId:'opportunist',lane:'marketing'});
  assert.equal(f.b.research.check,undefined);
  await f.post('assignCheck',{jobId:'weekly',ids:[f.id]},400);
  f.jobs[0].agentId='former-specialist';
  await f.post('assignCheck',{jobId:'weekly',ids:[f.id]},400);
  assert.equal(await f.app.prepareRoutine(opts),opts);
});
test('refreshing an old sale cannot reuse the old sale or insert a sale after observation',async t=>{
  for (const soldAt of ['2025-10-01','2026-10-11']) {
    const f=fixture(t);
    await f.post();
    await f.post('start',{rows:[{...row,soldAt:'2025-10-01',fees:3,shipping:1,returns:0}]});
    f.id=f.b.trial.rows[0].id;
    await f.post('assignCheck',{jobId:'weekly',ids:[f.id]});
    await f.app.prepareRoutine(opts);
    f.fire([{field:'sale',usd:25,soldAt}]);
    await f.post();
    assert.deepEqual(f.b.research.check.proposals,[]);
    assert.equal(f.b.trial.rows[0].fees,300);
  }
});
test('assignment text is scanned after injection. Exact URL receipts remain bounded even for query variants',async t=>{
  const f=fixture(t);
  await f.post();
  await f.post('start',{rows:[{...row,title:'Te\u200Bst item'}]});
  f.id=f.b.trial.rows[0].id;
  await f.post('assignCheck',{jobId:'weekly',ids:[f.id]});
  const o=await f.app.prepareRoutine(opts);
  assert.match(o.messages[0].content,/Test item/);
  const reads=sourceReceipts();
  for(let i=0;i<60;i++)reads.observe('run',{name:'web_fetch',args:{url:source+i}},{ok:true,summary:'200 chars via direct'});
  assert.equal(reads.get('run').urls.size,24);
});
test('zero-hit searches cannot supply evidence or convert a blocked research pass into success',()=>{
  const { findings }=require('../sidecar/operations-reports');
  assert.equal(findings({toolTrace:[{name:'web_search',ok:true,summary:'0 result(s) via browser'}]},'','succeeded').result,'blocked');
});
