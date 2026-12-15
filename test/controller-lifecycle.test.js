'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const recovery = require('../sidecar/station-recovery');
const { makeRegistry } = require('../sidecar/runtime-registry');
const { fingerprint } = require('../sidecar/runtime-workers');
const { fresh } = require('../sidecar/business');
const { SidecarFixture } = require('./helpers/sidecar-fixture');

const BUSINESS = '_switchyard.business.json';
const WORKERS = '.runtime-reviews.json';
const ASSIGNMENTS = '.runtime-assignments.json';
const CRON = 'cron.jobs.json';
const now = Date.UTC(2026,11,15);
const write = (f,v) => fs.writeFileSync(f,JSON.stringify(v));
const read = (dir,f) => JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));
const team = new Map(['agent','scout'].map(agentId => [agentId,{agentId,name:agentId,system:'Test',approvalMode:'ask'}]));
const job = {id:'recap',agentId:'scout',name:'Weekly summary',prompt:'Write a short summary.',
  enabled:false,state:'paused',schedule:'every 1h',lastRunAt:now,lastRunId:'run1',lastStatus:'ok',
  operationsReport:{id:'routine:recap:run1',jobId:'recap',runId:'run1',agentId:'scout',at:now,
    execution:'succeeded',result:'partial',summary:'Manual review required',evidence:[{kind:'artifact',label:'1 file recorded'}]}};
const grant = {jobId:job.id,kind:'summary',fingerprint:fingerprint(job),runtime:'codex',model:'test',
  maxStarts:4,expiresAt:new Date(now+86400000).toISOString()};
function seed(root){
  const business = fresh();
  Object.assign(business,{staff:{scout:'pod',agent:'arbitrage'},rev:8,credits:30,confirmation:{at:now,digest:'confirmed'}});
  business.plans.push({id:'plan',agentId:'scout',lane:'pod',created:now},{id:'previous',agentId:'scout',closed:now-1});
  write(path.join(root,BUSINESS),business);
  write(path.join(root,ASSIGNMENTS),Array.from(team.keys(),agentId => ({
    agentId,runtime:'switchyard',createdAt:1,revision:'rev-'+agentId,model:''
  })));
  write(path.join(root,WORKERS),['kept','pending','reserved'].map((state,i) => ({
    ...grant,agentId:'scout',state,at:now-i,runId:'r'+i,text:'Private draft '+i
  })).concat({agentId:'agent',state:'pending',at:now,runId:'other',text:'Another draft'}));
  write(path.join(root,CRON),{version:1,jobs:[job]});
  write(path.join(root,'agent.roster.json'),{version:1,updatedAt:now,agents:[...team.values()]});
}
function registry(root) {
  return makeRegistry({root,agents:()=>team,jobs:()=>[{...job,enabled:true}],write,now:()=>now,connected:()=>true,
    env:{SWITCHYARD_WORKER_MODE:'only',SWITCHYARD_WORKER_OPENAI_KEY:'fixture',SWITCHYARD_WORKER_POLICY:JSON.stringify([grant])}});
}
function scratch(t){
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'sy-lifecycle-'));
  t.after(()=>fs.rmSync(root,{force:true,recursive:true}));
  return root;
}
test('portable recovery preserves controller data and reservations but cannot authorize workers or confirm profit', t=>{
  const dir = scratch(t), root = path.join(dir,'current'), restored = path.join(dir,'restored');
  fs.mkdirSync(root);
  seed(root);
  write(path.join(root,'agent.save.json'),{version:5,agent:{id:'agent'}});
  assert.equal(registry(root).worker.describe().migrationReady,true);
  const bundle = recovery.capture({workspaceRoot:root,now});
  assert.equal(recovery.validate(bundle).ok,true);
  recovery.restore({bundle,targetRoot:restored});
  assert.deepEqual(read(restored,ASSIGNMENTS),read(root,ASSIGNMENTS));
  assert.deepEqual(read(restored,CRON).jobs[0].operationsReport,job.operationsReport);
  const {confirmation,...expected} = read(root,BUSINESS);
  assert.ok(confirmation);
  assert.deepEqual(read(restored,BUSINESS),expected);
  const worker = registry(restored).worker;
  assert.equal(worker.describe().migrationReady,false);
  assert.equal(worker.charges().length,4);
  assert.equal(worker.review('r0').text,'Private draft 0');
  worker.review('r1','keep');
  assert.equal(worker.describe().migrationReady,false);
  assert.equal(registry(root).worker.describe().migrationReady,true);
  assert.equal(registry(root).worker.review('r1').state,'pending');
});

test('restore sanitizes old unfiltered rows again and leaves user files with matching basenames alone',t=>{
  const root=scratch(t);
  seed(root);
  const files = [WORKERS,BUSINESS,'agent/'+BUSINESS].map(name => ({
    path:name,data:fs.readFileSync(path.join(root,path.basename(name))).toString('base64')
  }));
  const rows = {};
  const plan = recovery._internals.restorePlan({files},r=>rows[r.rel]=JSON.parse(r.data));
  assert.equal(rows[WORKERS].some(r=>r.fingerprint),false);
  assert.equal(rows[BUSINESS].confirmation,undefined);
  assert.ok(rows['agent/'+BUSINESS].confirmation);
  assert.deepEqual(plan.reauth.map(r=>r.id).sort(),[WORKERS,BUSINESS].sort());
});

test('cross-workspace recovery verifies its staged copies and cannot revive an older confirmation from .bak', t=>{
  const { copyVerified, inventory } = require('../sidecar/workspace-recovery')._internals;
  const dir = scratch(t), source = path.join(dir,'old'), stage = path.join(dir,'stage');
  fs.mkdirSync(source);
  seed(source);
  fs.copyFileSync(path.join(source,BUSINESS),path.join(source,BUSINESS+'.bak'));
  const before = inventory(source);
  const reauthentication = [];
  const receipt = copyVerified(source,stage,{reauthentication});
  assert.deepEqual(inventory(source),before);
  assert.deepEqual(inventory(stage),receipt);
  assert.equal(read(stage,BUSINESS+'.bak').confirmation,undefined);
  assert.equal(read(stage,BUSINESS).confirmation,undefined);
  assert.deepEqual(read(stage,ASSIGNMENTS),read(source,ASSIGNMENTS));
  assert.deepEqual(read(stage,CRON),read(source,CRON));
  assert.equal(registry(source).worker.describe().migrationReady,true);
  assert.equal(registry(stage).worker.describe().migrationReady,false);
  assert.deepEqual(reauthentication.map(r=>r.id).sort(),[WORKERS,BUSINESS].sort());
});

test('deleting a specialist closes their desk, retires assignments and preserves history across restart',async t=>{
  const fx = SidecarFixture.create({prefix:'sy-agent-lifecycle-'});
  t.after(()=>fx.dispose());
  seed(fx.workspace);
  const env = {SWITCHYARD_WORKER_MODE:'off'};
  await fx.start(env);
  const before = await fx.json('GET','/api/operations/status');
  assert.equal(before.status,200);
  assert.equal(before.body.reports.find(r=>r.runId==='run1')?.summary,job.operationsReport.summary);
  const deleted = await fx.json('POST','/api/agent/delete',{agentId:'scout'});
  assert.equal(deleted.status,200,deleted.text);
  assert.equal(deleted.body.rosterRemoved,true);
  await fx.restart(env);
  const b = await fx.json('GET','/api/business');
  assert.equal(b.status,200,b.text);
  assert.equal(b.body.rev,9);
  assert.equal(b.body.credits,30);
  assert.deepEqual(b.body.staff,{agent:'arbitrage'});
  assert.ok(b.body.plans.find(p=>p.id==='plan').closed);
  assert.equal(b.body.plans.find(p=>p.id==='previous').closed,now-1);
  assert.deepEqual(read(fx.workspace,ASSIGNMENTS).map(r=>r.agentId),['agent']);
  const worker = registry(fx.workspace).worker;
  assert.equal(worker.describe().migrationReady,false);
  assert.equal(worker.charges().length,4);
  assert.equal(worker.review('r0').text,'Private draft 0');
  for (const id of ['r0','r1','r2']) assert.equal(worker.review(id).state,'archived');
  assert.throws(()=>worker.review('r1','keep'));
  assert.equal(worker.review('other').state,'pending');
  assert.equal((await fx.json('GET','/api/operations/status')).body.reports.some(r=>r.agentId==='scout'),false);
});

test('emergency stop prevents fresh manual and CLI launches across restart until explicit resume', async t=>{
  const fx=SidecarFixture.create();
  t.after(()=>fx.dispose());
  await fx.start();
  assert.equal((await fx.json('POST','/api/halt',{})).status,200);
  for (const pass of [1,2]) {
    if(pass===2)await fx.restart();
    assert.equal((await fx.json('GET','/api/operations/status')).body.launchesPaused,true);
    for(const harness of ['', 'codex']){
      const rejected=await fx.json('POST','/api/run',{agentId:'agent',harness,prompt:'Synthetic'});
      assert.equal(rejected.status,409);
      assert.equal(rejected.body.code,'emergency_stop');
    }
    assert.equal((await fx.json('POST','/api/halt/resume',{})).status,400);
  }
  const resumed=await fx.json('POST','/api/halt/resume',{confirm:true});
  assert.equal(resumed.body.ok,true);
  assert.equal((await fx.json('GET','/api/operations/status')).body.launchesPaused,false);
});
