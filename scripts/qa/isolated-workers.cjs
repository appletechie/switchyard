'use strict';
// Exercise the real pinned CLIs, socket and review store without credentials or
// a provider call. The IPC directory is the only host path the worker sees.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { makeWorkers, fingerprint, RESERVED } = require('../../sidecar/runtime-workers');
const { exchange, OUTPUT_LIMIT } = require('../../sidecar/runtime-transport');

const engine = process.argv[2] || 'podman';
const image = process.argv[3] || 'localhost/switchyard-runtime:staging';
assert(['podman','docker'].includes(engine));
assert.match(image, /^[a-zA-Z0-9][a-zA-Z0-9_./:@-]*$/);
const container = (...args) => execFileSync(engine, args, { encoding:'utf8', timeout:30000 }).trim();
const prompt = 'Summarize only the attached public test observations for a human reviewer. Identify missing costs. ' +
  'Synthetic listing A, 2026-01-02, ask 20, sold 25, https://example.invalid/A, shipment estimate missing.';
const draft = 'Fixture A has a gross spread of 5. Shipping costs remain unknown.';
const token = 'synthetic-controller-only-secret';

// Realistic stream envelopes let the CLI handle input, SSE and usage reporting.
function providerEvents(runtime, model) {
  const message = { id:'msg_test', role:'assistant', type:'message', model, content:[], usage:{ input_tokens:10, output_tokens:0 } };
  const item = { id:'msg_test', type:'message', role:'assistant', status:'completed',
    content:[{type:'output_text', text:draft, annotations:[]}] };
  const response = { id:'resp_test', object:'response', model, created_at:1700000000 };
  const events = runtime==='claude-code' ? [
    {type:'message_start',message},
    {type:'content_block_start', index:0, content_block:{type:'text', text:''}},
    {type:'content_block_delta', index:0, delta:{type:'text_delta', text:draft}},
    {type:'content_block_stop', index:0},
    {type:'message_delta', delta:{stop_reason:'end_turn',stop_sequence:null}, usage:{output_tokens:8}},
    {type:'message_stop'}
  ] : [
    {type:'response.created', response:{...response, status:'in_progress', output:[]}},
    {type:'response.output_item.added', output_index:0, item:{...item, status:'in_progress', content:[]}},
    {type:'response.output_text.delta', output_index:0, item_id:item.id, content_index:0, delta:draft},
    {type:'response.output_item.done', output_index:0, item},
    {type:'response.completed', response:{...response, status:'completed', output:[item],
      usage:{input_tokens:10, output_tokens:8,total_tokens:18}}}
  ];
  return new Response(events.map(e => 'event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n').join(''),
    {headers:{'content-type':'text/event-stream'}});
}

async function pilot(root, socketPath, runtime, model) {
  const job = {agentId:'scout',id:'test-'+runtime,name:'Synthetic comparison',prompt,enabled:true,schedule:'every 1h'};
  const grant = {jobId:job.id,kind:'summary',runtime,model,fingerprint:fingerprint(job),
    expiresAt:new Date(Date.now()+180000).toISOString(), maxStarts:4};
  const env = { SWITCHYARD_WORKER_MODE:'pilot', SWITCHYARD_WORKER_POLICY:JSON.stringify([grant]),
    [runtime==='codex'?'SWITCHYARD_WORKER_OPENAI_KEY':'SWITCHYARD_WORKER_ANTHROPIC_KEY']:token };
  let calls=0, senderCancelled=false;
  const stop = new AbortController();
  const notices=[],records=[];
  const host = { emit:(type,event)=>notices.push({type,event}), record:row=>records.push(row),
    active:()=>true, remaining:()=>RESERVED };
  const opts = {runId:'r1', idempotencyScope:'occurrence-1', cronJobId:job.id, agentId:job.agentId,
    trigger:'schedule',surface:'autonomous', messages:[{role:'user',content:prompt}], signal:AbortSignal.timeout(30000)};
  const open = () => makeWorkers({root, jobs:()=>[job], env, connected:()=>fs.statSync(socketPath).isSocket(),
    write:(file,rows)=>fs.writeFileSync(file,JSON.stringify(rows)),
    exchange:(brief,key,options)=>exchange(brief,key,{...options,socketPath,send:async(url,init)=>{
      calls++;
      assert.equal(url,runtime==='codex'?'https://api.openai.com/v1/responses':'https://api.anthropic.com/v1/messages');
      assert.equal(init.redirect,'error');
      const body=JSON.parse(init.body);
      assert.equal(body.model,model);
      assert.equal(body.input || body.messages[0].content,prompt);
      assert.equal(body.max_tokens || body.max_output_tokens,OUTPUT_LIMIT);
      assert.equal(body.tools,undefined);
      assert(!init.body.includes(token));
      // Cancel the second allowed occurrence while the real CLI is still
      // waiting for a stream. Verify cancellation also reaches the sender.
      if (calls===2) {
        stop.abort();
        senderCancelled=init.signal.aborted;
      }
      return providerEvents(runtime,model);
    }}) });
  const worker = open();
  assert(worker.canClaim(job));
  assert(!worker.canClaim({...job,prompt:'different'}));
  assert(!worker.canClaim({...job,workdir:'/private'}));
  const result = await worker.run(opts,host);
  assert.equal(calls,1,runtime+' did not request one stream');
  assert.deepEqual(result,{reason:'done',text:''});
  assert.equal(records[0].harness,runtime);
  assert.equal(records[0].model,model);
  assert(records[0].tokens>0);
  const resumed=open();
  assert.equal(resumed.review('r1').text,draft);
  assert(!resumed.canClaim(job));
  assert(!JSON.stringify([notices,records,resumed.describe()]).includes(draft));
  resumed.review('r1','keep');
  assert(resumed.describe().migrationReady);
  assert.equal((await resumed.run({...opts,runId:'r2'},host)).reason,'error');
  assert.equal(calls,1);
  const interrupted = await resumed.run({...opts,runId:'r3',idempotencyScope:'occurrence-2',
    signal:AbortSignal.any([stop.signal,AbortSignal.timeout(30000)])},host);
  assert.equal(calls,2);
  assert(senderCancelled,'cancellation did not reach the provider stream');
  assert.equal(interrupted.reason,'cancelled');
  assert.equal(open().review('r3').state,'cancelled');
  assert.equal(open().review('r3').text,undefined);
  assert.equal(open().charges().length,2);
  console.log(runtime,'verified policy, model, streaming, persistent review, replay suppression and cancellation');
}

// Run inside the scratch image as the worker's unprivileged user. Check the
// live boundary rather than relying on the arguments passed to the engine.
async function inspectWorker() {
  const assert = require('node:assert/strict'), fs = require('node:fs');
  const read = file => fs.readFileSync(file,'utf8').trim();
  assert.equal(process.getuid(),1000);
  const digest=require('node:crypto').createHash('sha256').update(fs.readFileSync('/opt/runtime-container.js')).digest('hex');
  assert.equal(digest,process.argv[2],'rebuild the worker image for this checkout');
  assert.match(read('/proc/self/status'),/^CapEff:\s+0+$/m);
  assert.match(read('/proc/self/status'),/^NoNewPrivs:\s+1$/m);
  assert.match(read('/proc/mounts'),/^\S+ \/ \S+ ro,/m);
  assert.equal(+read('/sys/fs/cgroup/memory.max'),768*1024*1024);
  assert.equal(+read('/sys/fs/cgroup/pids.max'),80);
  const [quota,period]=read('/sys/fs/cgroup/cpu.max').split(' ');
  assert.equal(+quota/+period,1);
  assert.deepEqual(Object.keys(require('node:os').networkInterfaces()),['lo']);
  for(const file of ['/var/run/docker.sock','/home/node','/bin/sh',process.argv[1]]) {
    assert(!fs.existsSync(file),'unexpected worker access to '+file);
  }
  assert.deepEqual(fs.readdirSync('/run/switchyard-runtime'),['worker.sock']);
  assert(!Object.keys(process.env).some(key=>/SWITCHYARD|OPENAI|ANTHROPIC/.test(key)));
  // A cancelled CLI can still be exiting while its controller gets the receipt.
  for (let i=0;i<100&&fs.readdirSync('/tmp').length;i++) await require('node:timers/promises').setTimeout(50);
  assert.deepEqual(fs.readdirSync('/tmp'),[]);
}

async function main() {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'worker-check-'));
  const ipc=path.join(root,'ipc'), socket=path.join(ipc,'worker.sock');
  let id;
  try {
    const marker=path.join(root,'controller-data');
    fs.writeFileSync(marker,token);
    const digest=createHash('sha256').update(fs.readFileSync(require.resolve('../../sidecar/runtime-container'))).digest('hex');
    fs.mkdirSync(ipc,{mode:0o700});
    id=container('run','--pull=never','--detach','--init','--network=none','--read-only',
      '--user=1000:1000',...(engine==='podman'?['--userns=keep-id:uid=1000,gid=1000','--http-proxy=false']:[]),
      '--cap-drop=all','--security-opt=no-new-privileges','--cpus=1','--memory=768m','--pids-limit=80',
      '--tmpfs=/tmp:size=64m,mode=1777,nosuid,nodev,noexec','--volume='+ipc+':/run/switchyard-runtime',image);
    for (let i=0; i<100&&!fs.existsSync(socket);i++) await delay(50);
    assert(fs.statSync(socket,{throwIfNoEntry:false})?.isSocket(),'worker failed to create its IPC socket');
    const inspect = () => container('exec',id,'/opt/node','-e','('+inspectWorker.toString()+')()',marker,digest);
    inspect();
    for(const [runtime,model] of [['codex','gpt-5.4'],['claude-code','claude-sonnet-4-6']]){
      const dir=path.join(root,runtime);
      fs.mkdirSync(dir);
      await pilot(dir,socket,runtime,model);
      inspect();
      console.log(runtime,'verified container limits, private filesystem, no external interface and clean temporary storage');
    }
  } finally {
    try { if (id) container('rm','--force',id); }
    finally { fs.rmSync(root,{recursive:true,force:true}); }
  }
}
main().catch(err=>{ console.error(err); process.exitCode=1; });
