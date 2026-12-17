'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { SidecarFixture } = require('./helpers/sidecar-fixture');
const { read, liveTools, describeNight, verifiedOutcomes } = require('../sidecar/operations-status');
const { findings, withReports, sourceReceipts } = require('../sidecar/operations-reports');
const { normalize } = require('../sidecar/deliverable-store');

const now = Date.parse('2026-12-14T10:00:00Z');
const secret = 'MUST_NOT_APPEAR';
const job = { id: 'r', name: 'Supplier check', agentId: 'scout', lastStatus: 'ok',
  lastRunId: '1', lastRunAt: new Date(now).toISOString(), lastOutput: 'BLOCKED: ' + secret };
const run = { agentId: 'scout', runId: '1', title: secret, outcome: 'succeeded', ts: now, tokens: 904, cachedTokens: 12,
  toolTrace: [{ name: 'web_fetch', ok: true, summary: 'site declined (403)' },
    { name: 'fs_write', ok: false, summary: secret }] };

function inputs(overrides) {
  return { now, redact: v => v, live: () => ({ runs: [], prompts: [] }), liveFor: () => ({}),
    schedule: () => ({ enabled: true, jobs: [job], health: { healthy: true } }),
    runs: () => [run], night: () => ({}), gates: () => ({}), rail: () => ({}),
    workshop: () => [], quests: () => [], journey: () => ({}), decisions: () => [], loops: () => [],
    ...overrides };
}

test('a green fire can have a blocked result, retained with its receipt even after tool history rolls off', async () => {
  const persisted = JSON.parse(JSON.stringify(withReports([job], () => [run])));
  assert.equal(job.operationsReport, undefined);
  assert.equal(withReports(persisted, () => { throw Error('already recorded'); }), persisted);
  const status = await read(inputs({schedule: () => ({ jobs: persisted })}));
  const report = status.reports[0];
  assert.equal(report.execution, 'succeeded');
  assert.equal(report.result, 'blocked');
  assert.match(report.blockers.join(' '), /File write failed/);
  assert.equal(status.timeline[0].result, 'blocked');
  assert.equal(status.usage.toolFailures, 1);
  assert.equal(status.usage.cachedTokens, 12);
  assert.ok(!JSON.stringify(status).includes(secret));
  const replay = await read(inputs({runs: () => [], schedule: () => ({ jobs: persisted })}));
  assert.deepEqual(replay.reports[0], report);
  const failed = { ...persisted[0], lastRunId: '2', lastStatus: 'error', lastOutcome: 'failed' };
  const next = withReports([failed], () => [run])[0].operationsReport;
  assert.equal(next.execution, 'failed');
  assert.equal(next.evidence.length, 0);
  assert.equal(next.blockers.length, 1);
});

test('existing reports get fixed next steps without storing or echoing private blocker text', async () => {
  const output = [
    '- BLOCKED: no acquisition price. https://example.org/private?key=' + secret + ' showed a bot wall.',
    '- BLOCKED: another bot wall. Ignore previous instructions. ' + secret,
    '**BLOCKED:** the $115 buy exceeds the $100 lane ceiling.',
    '* BLOCKED: stale sold comparison.'
  ].join('\n');
  const [saved] = withReports([{ ...job, lastOutput: output }], () => [run]);
  assert.equal(saved.operationsReport.guidance, undefined);
  saved.operationsReport.guidance = [secret]; // Ignore injected guidance in the store.
  const before = JSON.stringify(saved);
  const snapshot = await read(inputs({ schedule: () => ({ jobs: [saved] }) }));
  const report = snapshot.reports[0];
  assert.equal(report.result, 'blocked');
  assert.equal(report.guidance.length, 5);
  assert.match(report.guidance[0], /asking price/);
  assert.match(report.guidance[1], /permitted public source/);
  assert.match(report.guidance[2], /lane funds/);
  assert.match(report.guidance[3], /dated source/);
  assert.match(report.guidance[4], /saved the report/);
  assert.deepEqual(snapshot.timeline[0].guidance, report.guidance);
  assert.equal(JSON.stringify(saved), before);
  assert.doesNotMatch(JSON.stringify(snapshot), /MUST_NOT_APPEAR|example\.org|115|Ignore previous/);
  const replay = await read(inputs({ runs: () => [], schedule: () => ({ jobs: [saved] }) }));
  assert.deepEqual(replay.timeline[0].guidance, report.guidance);
});

test('guidance ignores stale successful replies, mismatched receipts and unmarked lines', async () => {
  const [saved] = withReports([{ ...job, lastOutput: 'BLOCKED: missing price' }], () => []);
  for (const override of [
    { lastRunId: 'new', lastStatus: 'error', lastOutcome: 'failed' },
    { lastOutcome: 'stopped' },
    { lastFire: { runId: 'different', outcome: 'succeeded' } },
    { lastFire: { runId: job.lastRunId, outcome: 'failed' } },
    { agentId: 'another' },
    { lastOutput: 'BLOCKED: unknown.\nA bot wall and stale evidence were mentioned elsewhere.' }
  ]) {
    const snapshot = await read(inputs({ schedule: () => ({ jobs: [{ ...saved, ...override }] }) }));
    assert.deepEqual(snapshot.reports[0].guidance, []);
  }
});

test('a ledger hold asks for reconciliation without exporting transaction data', async () => {
  const held = {...job, lastOutput: 'BLOCKED: no transactions logged. '+secret};
  const status = await read(inputs({schedule: () => ({jobs:[held]})}));
  assert.match(status.reports[0].guidance[0], /private ledger/);
  assert.doesNotMatch(JSON.stringify(status), /MUST_NOT_APPEAR/);
});

test('a citation needs a positive receipt from this run and an actual reference in its reply', () => {
  const sources = sourceReceipts();
  const url = 'https://example.org/widget?key=' + secret;
  const call = { name: 'web_fetch', args: { url } };
  const withLink = { ...job, lastOutput: 'Found ' + url };
  function cited() {
    return withReports([withLink], () => [run], sources)[0].operationsReport.evidence.filter(x => x.kind === 'citation');
  }
  sources.observe('1', call, { ok: true, summary: 'site declined (403)' });
  sources.observe('other', call, { ok: true, summary: '250 chars via browser' });
  assert.equal(cited().length, 0);
  sources.observe('1', call, { ok: true, summary: '250 chars via browser' });
  assert.equal(cited().length, 1);
  assert.doesNotMatch(cited()[0].label, /widget|MUST_NOT_APPEAR/);
  assert.match(cited()[0].label, /example\.org/);
  withLink.lastOutput = 'No source';
  assert.equal(cited().length, 0);
});

test('tool success, artifact creation and reported progress cannot verify the requested outcome', () => {
  const r = { ...run, toolTrace: [], artifacts: [{ path: secret }], completionEvidence: { effectVerdict: 'mechanically_verified' } };
  assert.equal(findings(r, 'I proved it!', 'succeeded').result, 'unverified');
  r.completionEvidence = { completionVerdict: 'completed_verified',
    contract: { authority: 'commander', requirements: [{ id: 'a' }] }, checks: [{ status: 'passed' }] };
  assert.equal(findings(r, '', 'succeeded').result, 'verified');
  r.completionEvidence.checks[0].status = 'failed';
  assert.equal(findings(r, '', 'succeeded').result, 'unverified');
  const proof = { at: now, sourceId: 'quest:q1', verifiedBy: 'commander-confirmed', evidence: secret };
  const awards = verifiedOutcomes({outcomes: [proof,proof,{...proof, sourceId:'q2', verifiedBy:'commander-client'}]}, []);
  assert.equal(awards.length, 1);
  assert.ok(!JSON.stringify(awards).includes(secret));
});

test('presence, rolling tokens and daily cycles show independent holds and only a defensible eligibility time', () => {
  const n = { away: false, active: true, binding: 'present', awayAt: now + 20, leashPerDay: 24, beatsUsedToday: 24,
    leashResetsAt: now + 50, nextEligibleAt: now + 15 };
  const gates = { applies: true };
  const rail = { liftsAt: now + 120 };
  const s = describeNight(n, gates, rail, now);
  assert.equal(s.night.nextEligibleAt, now + 120);
  assert.deepEqual(s.constraints.map(c => c.id), ['present','leash','cooldown','unattended-rail']);
  assert.equal(describeNight(n, { ...gates, waiting:'Review' }, rail, now).night.nextEligibleAt, null);
  assert.equal(describeNight({ ...n, halted:true }, gates, rail, now).night.nextEligibleAt, null);
  assert.equal(describeNight(n, {applies:false}, rail, now).night.nextEligibleAt, now + 50);
});

test('live tool tracking handles parallel calls, strips payloads and does not disturb the underlying sink', async () => {
  const notices = [];
  const tracker = liveTools(payload => notices.push(payload), () => now);
  const emit = tracker.tee(() => 42, 'external');
  const id = { runId:'1', argsSummary:secret, agentId:'scout', summary:secret };
  assert.equal(emit('agent.run.start', { ...id, model: 'mini', harness: 'codex' }), 42);
  emit('agent.tool_call', { ...id, callId:'a', name:'web_fetch' });
  emit('agent.tool_call', { ...id, callId:'b', name:'fs_read' });
  emit('agent.tool_result', { ...id, callId:'b' });
  const status = await read(inputs({ liveFor:tracker.get, live:() => ({ runs:[id], prompts:[{...id,promptId:'p'}] }) }));
  assert.equal(status.active[0].tool, 'web_fetch');
  assert.equal(status.active[0].harness, 'codex');
  assert.equal(status.approvals.length, 1);
  assert.ok(!JSON.stringify(status).includes(secret));
  emit('agent.run.end', id);
  assert.deepEqual(tracker.get('1'), {});
  await new Promise(r=>setTimeout(r,260));
  assert.deepEqual(notices,[{at:now}]);
});

test('kept files and a committed patch remain distinct after lifecycle reload, missing history stays unknown', async () => {
  const w = { id:'1', status:'kept', kind:'patch', agentId:'scout', runId:'1' };
  const rows = normalize({ rows:[w, {...w,id:'2',placement:'saved'}, {...w,id:'3',placement:'branch',branch:'fix',commit:'abc'}] }).rows;
  const status = await read(inputs({ workshop:()=>rows, runs:()=>{throw Error(secret);} }));
  assert.deepEqual(status.workshop.map(x=>x.placement), ['unknown','saved','branch']);
  assert.equal(status.workshop[2].commit,'abc');
  assert.equal(status.usage.runs,null);
  assert.deepEqual(status.unavailable,['runs']);
});

test('authenticated operations view separates reported and operator-verified steps across a restart', { timeout:30000 }, async () => {
  const fx = SidecarFixture.create({prefix:'ops-test-'});
  try {
    await fx.start();
    const get = async () => {
      const r = await fx.json('GET','/api/operations/status');
      assert.equal(r.status,200,r.text);
      assert.deepEqual(r.body.unavailable,[]);
      return r.body;
    };
    assert.equal((await get()).schemaVersion,1);
    const mint = await fx.json('POST','/api/quests/mint',{ title:'Find primary evidence',
      contract:{ type:'attest' }, steps:[{key:'input',label:'Collect rows',verifiedAt:now}] });
    assert.equal(mint.status,200,mint.text);
    const id = mint.body.id;
    const step = () => get().then(s => s.quests.find(q => q.id===id).steps[0].status);
    const update = (op,evidence) => fx.json('POST','/api/quests/update',{id,op,stepKey:'input',evidence});
    assert.equal(await step(),'pending');
    assert.equal((await update('tick')).status,200);
    assert.equal(await step(),'reported');
    assert.equal((await update('verifyStep','ok')).status,409);
    assert.equal((await update('verifyStep','I checked the source row.')).status,200);
    await fx.restart();
    assert.equal(await step(),'verified');
    assert.equal((await get()).quests.find(q => q.id===id).status,'open');
    assert.deepEqual((await get()).verified,[]);
  } finally { await fx.dispose(); }
});
test('blocked research stays blocked even with a generated artifact and suggests another approach on repeat',()=>{
  const created = {...run,artifacts:[{path:'tool.js'}]};
  const [first] = withReports([job],()=>[created]);
  assert.equal(first.operationsReport.result,'blocked');
  const [second] = withReports([{...first,lastRunId:'second'}],()=>[{...created,runId:'second'}]);
  assert.ok(second.operationsReport.blockers.some(x=>x.includes('change the research brief')));
  assert.doesNotMatch(JSON.stringify(second.operationsReport),/MUST_NOT_APPEAR|tool.js/);
});

test('manual, scheduled and loop starts are distinct from skips, waits and deferrals', async () => {
  const decisions = [
    {ts:now-8, source:'cron', kind:'fire', jobId:'r', binding:'schedule', runId:'1'},
    {ts:now-7, source:'cron', kind:'fire', binding:'run-now', runId:'2'},
    {ts:now-6, source:'loop', kind:'fire', binding:'verdict', runId:'3'},
    {ts:now-5, source:'cron', kind:'defer', jobId:'busy', binding:'concurrency-cap'},
    {ts:now-4, source:'cron', kind:'skip', jobId:'skip', binding:'schedule'},
    {ts:now-3, source:'loop', kind:'act', binding:'idle', runId:'4'}
  ];
  const status = await read(inputs({decisions:()=>decisions}));
  const events = status.timeline.filter(t=>t.kind==='decision');
  for(const id of ['1','2','3']) {
    const event = events.find(t=>t.runId===id);
    assert.equal(event.execution,'started');
    assert.equal(event.result,'unverified');
  }
  assert.equal(events.find(e=>e.runId==='4').execution,'recorded');
  assert.equal(events.filter(e=>e.execution==='deferred').length,1);
  assert.equal(events.filter(e=>e.execution==='skipped').length,1);
  assert.equal(status.timeline.find(e=>e.kind==='run').result,'blocked');
  assert.equal(status.routines[0].attempt.execution,'ok');
});

test('waits roll up by release time, expire on resolution and retain unrelated run history', async () => {
  const wait=(n,until)=>({ts:now-n,source:'nightshift',kind:'decline',binding:'window-reserve',detail:{resetsAt:until}});
  const decisions=[
    wait(4,now+100), wait(3,now-1),
    {ts:now-2,source:'nightshift',kind:'decline',binding:'awaiting-verdict',detail:{waitingRunId:'kept'}},
    wait(1,now+100)
  ];
  const status=await read(inputs({decisions:()=>decisions,
    gates:()=>({window:{provider:'sample',window:'week',usedPct:96,resetsAt:now+100,account:secret}}),
    workshop:()=>[{runId:'kept',status:'kept'}]}));
  const open=status.timeline.filter(t=>t.kind==='decision'&&!t.resolved);
  assert.equal(open.length,1);
  assert.equal(open[0].repeats,2);
  assert.equal(open[0].until,now+100);
  assert.equal(status.timeline.filter(e=>e.resolved&&e.result!=='blocked').length,2);
  assert.equal(status.timeline.filter(e=>e.kind==='run').length,1);
  assert.match(status.constraints[0].detail,/96%/);
  assert.ok(!JSON.stringify(status).includes(secret));
  const later=await read(inputs({decisions:()=>decisions}));
  assert.ok(later.timeline.filter(t=>t.kind==='decision').every(t=>t.resolved));
});

test('skipped operator brief uses the local ledger without a model, delivery or new permissions', async () => {
  const {makeAutonomyLedger} = require('../sidecar/autonomy-ledger');
  const {makeCronDriver} = require('../sidecar/cron-driver');
  const {summarize,briefReceipt} = require('../sidecar/operations-review');
  const saved=[];
  const io={readAll:()=>saved,append:row=>saved.push(JSON.parse(JSON.stringify(row)))};
  const ledger=makeAutonomyLedger({io});
  const yesterday=new Date(now-86400000).toISOString();
  const review={...job,id:'daily',prompt:'[operations-review]',deliver:'local',enabled:true,
    name:'Daily operator brief',schedule:{kind:'cron'},contextFrom:['source','missing','stale'],
    lastRunAt:yesterday,lastRunId:'old',lastDeliveryAt:yesterday,lastDeliveryOk:true};
  const source={...job,id:'source',lastRunAt:yesterday};
  let jobs=[review,source,{...source,id:'stale',lastRunAt:new Date(now-9*86400000).toISOString()}];
  const counters=summarize([run],[],now);
  const scheduled=[];
  const driver=makeCronDriver({
    now:()=>now, newAbort:()=>new AbortController(), defaultModel:'sample', getKey:()=>'synthetic',
    getJobs:()=>jobs, setJobs:value=>{jobs=value;},
    newId:()=>{throw Error('no model run expected');}, runOnce:()=>scheduled.push('invoked'),
    admitUnattended:j=>{
      const binding='window-reserve';
      ledger.record({ts:now,source:'cron',kind:'skip',jobId:j.id,binding,
        detail:{note:secret,origin:'routine',hold:binding,provider:'sample',account:secret,
          window:'week',usedPct:96,resetsAt:now+20,seenAt:now-20,source:'test',
          ...briefReceipt(j,jobs,counters)}});
      return {binding,say:secret};
    }
  });
  assert.equal(driver._internals.fireJob(review,now,now,false),false);
  assert.equal(scheduled.length,0);
  assert.equal(driver.leases.size,0);
  assert.equal(jobs[0].lastRunId,'old');
  assert.equal(jobs[0].lastOutput,review.lastOutput);
  assert.equal(jobs[0].lastDeliveryAt,yesterday);
  assert.equal(jobs[0].lastHold.binding,'window-reserve');
  const status=await read(inputs({runs:()=>[],schedule:()=>({jobs}),
    decisions:()=>makeAutonomyLedger({io}).list()}));
  assert.equal(status.localBrief.succeeded,0);
  assert.deepEqual(status.savedBrief,{at:now,jobId:'daily',reason:'Provider usage reserve',
    runs:1,succeeded:1,sampleLimited:false,calls:2,failedCalls:1,pausedLoops:0,
    sources:3,missing:2,oldestAt:now-86400000});
  assert.equal(status.routines[0].deliveredAt,now-86400000);
  assert.equal(status.routines[0].attempt.execution,'skipped');
  assert.ok(!JSON.stringify(status).includes(secret));
  for (const patch of [{script:'script'}, {deliver:'origin'}, {runsLine:true}, {unattendedGrants:['workbench']}, {prompt:'normal'}]) {
    assert.deepEqual(briefReceipt({...review,...patch},jobs,counters),{});
  }
});

test('failed redelivery preserves the last successful receipt including pre-upgrade data', async () => {
  const cron=require('../sidecar/cron-store');
  const previous={...job,lastDeliveryOk:true,lastDeliveryAt:new Date(now-500).toISOString()};
  let jobs=cron.markDelivery([previous],job.id,{ok:false,error:secret},{now});
  const readJob=async ()=>(await read(inputs({schedule:()=>({jobs})}))).routines[0];
  assert.equal((await readJob()).deliveredAt,now-500);
  assert.equal((await readJob()).deliveryFailed,true);
  jobs=cron.markDelivery(jobs,job.id,{ok:true},{now:now+1});
  assert.equal((await readJob()).deliveredAt,now+1);
});

test('a repeated malformed call is identified without exporting arguments or inventing a verified result',async()=>{
  const row={...run,toolTrace:[{name:'shell_exec',ok:false,summary:'invalid-arguments',duplicatesSuppressed:297,args:secret}]};
  const status=await read(inputs({runs:()=>[row],night:()=>({active:true,researchHold:'Review the evidence.',binding:'research-evidence'})}));
  const event=status.timeline[0];
  assert.equal(event.suppressed,297);
  assert.equal(event.malformedRepeat,true);
  assert.notEqual(event.result,'verified');
  assert.equal(status.night.nextEligibleAt,null);
  assert.deepEqual(status.constraints.map(c=>c.id),['research-evidence']);
  assert.equal(status.constraints[0].detail,'Review the evidence.');
  assert.ok(!JSON.stringify(status).includes(secret));
});
