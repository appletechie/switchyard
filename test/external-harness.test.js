'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { SidecarFixture } = require('./helpers/sidecar-fixture.js');
const { decoder, inputFor, execute, catalog, registry } = require('../sidecar/external-harness.js');
const Models = require('../sidecar/harness-models.js');

test('a model override is one argument and leaves each built-in default intact', () => {
  const specs = registry({ PATH: '' });
  for (const id of ['claude-code', 'codex', 'pi', 'omp', 'antigravity']) {
    const spec = specs.get(id);
    const original = spec.args.slice();
    assert.equal(Models.withModel(spec, undefined), spec);
    assert.equal(Models.withModel(spec, ''), spec);
    const model = id === 'pi' || id === 'omp' ? 'local/demo-1:fast' : 'demo-1';
    const picked = Models.withModel(spec, model);
    assert.equal(picked.model, model);
    assert.deepEqual(picked.args, id === 'codex'
      ? [...original.slice(0, -1), '--model', model, '-'] : [...original, '--model', model]);
    assert.deepEqual(spec.args, original);
    for (const bad of [null, 5, '--foo', 'a b', '$$', 'a/../b', 'a//b', 'x'.repeat(161)]) {
      assert.throws(() => Models.withModel(spec, bad), /Invalid harness model/);
    }
  }
  const custom = { id: 'custom', args: [], selection: Models.customOptions({models:['mini'], modelFlag:'-m'}) };
  assert.deepEqual(Models.withModel(custom, 'mini').args, ['-m', 'mini']);
  assert.throws(() => Models.withModel(custom, 'other'), /does not offer/);
  assert.throws(() => Models.customOptions({models:['mini'], modelFlag:'-m other'}), /Invalid/);
});

test('Codex discovery uses only visible cached entries and labels offline suggestions', async () => {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'harness-models-'));
  const previous = process.env.CODEX_HOME;
  const spec = registry({ PATH: '' }).get('codex');
  try {
    process.env.CODEX_HOME = home;
    const fallback = await Models.choices(spec);
    assert.equal(fallback.source, 'suggestions');
    assert.ok(fallback.models.length);
    fs.writeFileSync(path.join(home, 'models_cache.json'), JSON.stringify({ models: [
      { slug:'gpt-test', visibility:'list' }, { slug:'private', visibility:'hide' }, { slug:'--bad', visibility:'list' }
    ] }));
    assert.deepEqual(await Models.choices(spec), { models:['gpt-test'], source:'cache', manual:true });
  } finally {
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
    fs.rmSync(home, { recursive:true, force:true });
  }
});

test('local CLI catalogs retain provider identifiers and skip table headers', () => {
  assert.deepEqual(Models.parseList('pi', 'provider    model    context   output\nlocal   demo   32k    4k\n'), ['local/demo']);
  assert.deepEqual(Models.parseList('omp', JSON.stringify({ models: [
    {provider:'local', id:'demo', selector:'local/demo-fast'}, {provider:'cloud', id:'mini'}
  ] })), ['local/demo-fast', 'cloud/mini']);
  assert.deepEqual(Models.parseList('antigravity', 'Slug    Name\ngemini-test   Gemini Test'), ['gemini-test']);
});

const assistant = { role: 'assistant', content: [{ type: 'text', text: 'Answer' }, { type: 'thinking', thinking: 'private' }] };
const cases = {
  'claude-code': [{ type: 'assistant', message: assistant }, { type: 'result', subtype: 'success', result: 'Answer' }],
  codex: [{ type: 'item.completed', item: { type: 'reasoning', text: 'private' } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'Answer' } }, { type: 'turn.completed' }],
  pi: [{ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'Ans' } },
    { type: 'message_end', message: assistant }, { type: 'agent_end', messages: [assistant] }],
  antigravity: [{ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: 'Answer' } },
    { event: 'result', result: { response: 'Answer', status: 'SUCCESS' } }]
};
cases.omp = cases.pi;
for (const [id, rows] of Object.entries(cases)) {
  test(id + ' returns one public answer', () => {
    const events = [];
    const parser = decoder(id, (name, p) => events.push(p));
    for (const row of rows) parser.line(JSON.stringify(row));
    assert.equal(parser.finish().text, 'Answer');
    assert.equal(events.map(e => e.delta).join(''), 'Answer');
  });
}
test('incomplete and failed streams cannot claim success', () => {
  const parser = decoder('codex', () => {});
  parser.line(JSON.stringify(cases.codex[1]));
  assert.throws(() => parser.finish(), /complete reply/);
  parser.line(JSON.stringify({ type: 'turn.failed', error: { message: 'failed' } }));
  assert.throws(() => parser.finish(), /failed/);
  assert.throws(() => inputFor([{ role: 'user', content: 'hello', attachments: [{}] }]), /attachment/);
  assert.throws(() => catalog({ SWITCHYARD_HARNESSES_FILE: './unsafe' }), /absolute/);
});
test('the output limit counts diagnostics without publishing them', async () => {
  const events = [];
  const run = size => execute({
    file: process.execPath, format: 'text',
    args: ['-e', 'process.stderr.write(Buffer.alloc(' + size + ', 120)); process.stdout.write("ok")']
  }, { input: 'hello', onEvent: (_, event) => events.push(event.delta), timeoutMs: 10000 });
  const limit = 8 * 1024 * 1024;
  assert.equal((await run(limit - 2)).text, 'ok');
  assert.deepEqual(events, ['ok']);
  await assert.rejects(run(limit - 1), /exceeded its output limit/);
  assert.ok(events.every(delta => delta === 'ok'));
});

test('cancelled CLI exits promptly', async () => {
  const ac = new AbortController();
  const task = execute({ file: process.execPath, args: ['-e', 'setInterval(()=>{},5000)'], format: 'text' },
    { input: 'hello', signal: ac.signal, onEvent: () => {}, timeoutMs: 4000 });
  setTimeout(() => ac.abort(), 100);
  await assert.rejects(task, /Cancelled/);
});
test('a terminated CLI reports its signal and a timed-out CLI retains the timeout reason', async () => {
  const run = (script, timeoutMs) => execute({
    label: 'Fixture', file: process.execPath, args: ['-e', script], format: 'text'
  }, { input: 'hello', onEvent: () => {}, timeoutMs });
  await assert.rejects(run('setInterval(() => {}, 5000)', 100), /timed out/);
  await assert.rejects(run('process.exit(2)', 4000), /exited with code 2/);
  await assert.rejects(run('process.kill(process.pid, "SIGTERM")', 4000),
    process.platform === 'win32' ? /exited with code [0-9]+/ : /SIGTERM/);
});

test('watched CLI uses the real consent broker, run stream and isolated directory', { timeout: 35000 }, async () => {
  const fx = SidecarFixture.create({ prefix: 'harness-run-' });
  const config = path.join(fx.workspace, 'test-harness.json');
  const file = path.join(fx.workspace, 'agent', 'harness', 'called');
  const spec = { id: 'demo', label: 'Demo harness', command: process.execPath, args: ['-e', `
    let input = ''; process.stdin.on('data', s => input += s).on('end', () => {
      require('fs').writeFileSync('called', JSON.stringify({input, args:process.argv.slice(1), leaked:process.env.SWITCHYARD_TEST_SECRET || ''}));
      process.stdout.write('The harness answered.');
    })`] };
  const choice = { ...spec, id: 'choice', args: [...spec.args, '--'], models: ['local/demo', 'small'] };
  const traced = { id:'traced', label:'Tool trace', command:process.execPath, format:'codex', args:['-e', `
    const item = { type:'command_execution', id:'one', command:'private-command', aggregated_output:'private-result' };
    for (const row of [{type:'item.started', item}, {type:'item.completed', item:{...item,exit_code:1}},
        {type:'item.completed',item:{type:'agent_message',text:'Tool failed.'}},
        {type:'turn.completed',usage:{input_tokens:11,output_tokens:6}}]) console.log(JSON.stringify(row));
  `] };
  fs.writeFileSync(config, JSON.stringify([choice, traced, spec]));
  fs.writeFileSync(path.join(fx.workspace, 'agent.roster.json'), JSON.stringify({ version: 1, updatedAt: Date.now(),
    agents: [
      { agentId:'agent', name:'Demo', system:'Demo', model:'test-model', approvalMode:'ask', executionProfile:'this-computer' },
      { agentId:'limited', name:'Limited', system:'Limited', model:'test-model', approvalMode:'ask', executionProfile:'trusted-project' }
    ] }));
  const body = { harness: 'demo', agentId: 'agent', streamId: 'sample', messages: [
    { role: 'system', content: 'do not forward' }, { role: 'user', content: 'prior' },
    { role: 'assistant', content: 'history' }, { role: 'user', content: 'test $HOME; echo hello' }] };
  try {
    await fx.start({ SWITCHYARD_HARNESSES_FILE: config, SWITCHYARD_TEST_SECRET: 'private-test-secret' });
    const list = await fx.json('GET', '/api/harnesses');
    assert.equal(list.status, 200, list.text);
    assert.deepEqual(list.body.harnesses.at(-1), {id: spec.id, label:spec.label, installed:true});
    assert.equal(list.body.harnesses.find(h => h.id === 'choice').modelSelection, true);
    const choices = await fx.json('GET', '/api/harnesses/models?id=choice');
    assert.deepEqual(choices.body, {models: choice.models, manual:false, source:'registry'});
    for (const harness of ['choice', 'demo']) {
      assert.equal((await fx.json('POST', '/api/run', { ...body, harness, harnessModel:'other' })).status, 400);
    }
    for (const invalid of [{ harness: 'unknown' }, { harness: null }, { agentId: '../outside' }, { projectRoot: 'relative' }, { internal: true }, { goalContinuation:true }, { recipeId: 'x' }]) {
      assert.equal((await fx.json('POST', '/api/run', { ...body, ...invalid })).status, 400);
    }
    assert.equal((await fx.json('POST', '/api/run', { ...body, projectRoot: fx.profile })).status, 403);
    async function turn(decision, request = body) {
      const response = await fx.request('/api/run', { method:'POST', headers: { 'Content-Type':'application/json' }, body:JSON.stringify(request), signal:AbortSignal.timeout(12000) });
      assert.equal(response.status, 200);
      let pending = '', events = [], runId;
      for await (const chunk of response.body) {
        const lines = (pending + Buffer.from(chunk).toString()).split('\n');
        pending = lines.pop();
        for (const line of lines.filter(Boolean)) {
          const ev = JSON.parse(line);
          events.push(ev);
          if (ev.name === 'agent.run.start') runId = ev.payload.runId;
          if (ev.name === 'permission.prompt') {
            assert.ok(decision, 'unauthorized profile must not reach the consent broker');
            assert.ok(ev.payload.fresh);
            assert.doesNotMatch(ev.payload.argsSummary, /history|echo hello/);
            const inspectPath = '/api/consent/args?runId=' + runId + '&promptId=' + ev.payload.promptId;
            const preview = (await fx.json('GET', inspectPath)).body.args;
            assert.match(preview, /Executable: .*node/);
            assert.match(preview, /Working directory: .*harness/);
            assert.match(preview, /history/);
            assert.match(preview, /echo hello/);
            if (request.harnessModel) assert.ok(ev.payload.argsSummary.includes(request.harnessModel));
            assert.equal(ev.payload.tool, 'harness.launch');
            assert.ok(!fs.existsSync(file));
            const answer = await fx.json('POST','/api/consent',{ runId, promptId: ev.payload.promptId, decision });
            assert.equal(answer.status, 200, answer.text);
          }
        }
      }
      assert.equal(events.filter(e => e.name === 'agent.run.end').length, 1);
      return events;
    }
    const restricted = await turn(null, { ...body, agentId: 'limited', streamId: 'other' });
    assert.equal(restricted.at(-1).payload.reason, 'error');
    assert.match(restricted.find(e => e.name === 'agent.run.error').payload.message, /This Computer/);
    const no = await turn('deny');
    assert.equal(no.at(-1).payload.reason, 'cancelled', JSON.stringify(no).slice(-980));
    assert.equal(fs.existsSync(file), false);
    const yes = await turn('once');
    assert.equal(yes.at(-1).payload.reason, 'done', JSON.stringify(yes).slice(-980));
    assert.equal(yes.filter(e => e.name === 'agent.token').map(e => e.payload.delta).join(''), 'The harness answered.');
    const sent = JSON.parse(fs.readFileSync(file));
    const records = fs.readFileSync(path.join(fx.workspace, 'runs.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
    const saved = records.find(row => row.runId === yes.at(-1).payload.runId);
    assert.equal(saved.provider, 'external');
    assert.equal(saved.model, 'harness/demo');
    assert.equal(saved.spendUnknown, true);
    assert.equal(saved.deliveryText, 'The harness answered.');
    assert.equal(sent.leaked, '');
    assert.match(sent.input, /history/);
    assert.match(sent.input, /test \$HOME; echo hello/);
    assert.doesNotMatch(sent.input, /do not forward/);
    assert.deepEqual(sent.args, []);
    fs.unlinkSync(file);
    const chosen = await turn('once', { ...body, harness:'choice', harnessModel:'local/demo' });
    assert.equal(chosen.at(-1).payload.reason, 'done');
    assert.equal(chosen.find(e => e.name === 'agent.run.start').payload.model, 'local/demo');
    assert.deepEqual(JSON.parse(fs.readFileSync(file)).args, ['--model', 'local/demo']);
    fs.unlinkSync(file);
    const tracedTurn = await turn('once', { ...body, harness:'traced' });
    const history = await fx.json('GET','/api/runs?agent=agent&runId='+tracedTurn.at(-1).payload.runId);
    const row = history.body.runs[0];
    assert.equal(row.harness,'traced');
    assert.equal(row.telemetry,'external');
    assert.equal(row.spendUnknown,true);
    assert.equal(row.tokens,17);
    assert.equal(row.toolTrace[0].name,'external.command_execution');
    assert.equal(row.toolTrace[0].isError,true);
    assert.doesNotMatch(JSON.stringify(row), /private-command|private-result/);
  } finally { await fx.dispose(); }
});

test('interrupted CLI turns cannot replay into the station provider', () => {
  const recovery = require('../sidecar/run-recovery.js');
  const state = { status: 'resumable', meta: { externalHarness: 'demo' } };
  assert.throws(() => recovery.automaticContinuationPlan(state), /CLI workspace/);
  assert.throws(() => recovery.continuationPlan(state), /CLI workspace/);
});

test('a CLI tool exposes its name and outcome without leaking its input or output', () => {
  const events = [];
  const parser = decoder('codex', (name,p) => events.push({name,p}));
  const item = { id: 'a', type: 'command_execution', command: 'private', aggregated_output: 'private' };
  parser.line(JSON.stringify({ type: 'item.started', item }));
  parser.line(JSON.stringify({ type: 'item.completed', item: { ...item, exit_code: 1 } }));
  for (const row of cases.codex) parser.line(JSON.stringify(row));
  assert.equal(parser.finish().text, 'Answer');
  assert.deepEqual(events.map(e => e.name), ['agent.tool_call', 'agent.tool_result', 'agent.token']);
  assert.equal(events[0].p.callId, events[1].p.callId);
  assert.equal(events[1].p.ok, false);
  assert.doesNotMatch(JSON.stringify(events), /private/);
});

test('the local selection is per agent creation and never routes a group', () => {
  const vm = require('node:vm');
  const agents = [{id:'agent', createdAt:1, executionProfile:'trusted-project'}, {id:'second', createdAt:5}];
  const src = fs.readFileSync(require.resolve('../frontend/app/harness-picker.js'),'utf8');
  const storage = new Map();
  const load = () => vm.runInNewContext(src + '\nHarnessPicker', {
    App: {agents: () => agents}, localStorage: { getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v), removeItem:k=>storage.delete(k) }
  });
  load().remember(agents[0], 'pi', 'local/demo');
  const ui = load();
  assert.equal(ui.forStream({agentId:'agent'}), 'pi');
  assert.equal(ui.modelForStream({agentId:'agent'}), 'local/demo');
  ui.remember(agents[0], 'codex', 'other');
  assert.equal(ui.modelForStream({agentId:'agent'}), 'other');
  ui.remember(agents[0], 'pi');
  assert.equal(ui.modelForStream({agentId:'agent'}), 'local/demo');
  assert.equal(ui.modelForStream({agentId:'second'}), '');
  assert.equal(ui.modelForStream({agentId:'agent', conversationMode:'group'}), '');
  ui.remember(agents[0], 'pi', '');
  assert.equal(load().modelForStream({agentId:'agent'}), '');
  assert.equal(ui.needsProfile({agentId:'agent'}), true);
  assert.equal(ui.forStream({agentId:'second'}), '');
  assert.equal(ui.forStream({agentId:'agent', conversationMode:'group'}), '');
  agents[0].createdAt++;
  assert.equal(ui.forStream({agentId:'agent'}), '');
});

test('runtime discovery recovers from a single lost GET and surfaces persistent or HTTP failures', async () => {
  const src = fs.readFileSync(require.resolve('../frontend/app/harness-picker.js'),'utf8');
  const agent = { id:'agent', createdAt:9 };
  const row = {agentId:'agent',createdAt:9,runtime:'codex',model:'fixture',revision:'rev'};
  let attempts = 0, mode = 'interrupted';
  const Harness = { async apiFetch(url, init) {
    assert.equal(url, '/api/runtimes');
    assert.ok(!init.method);
    attempts++;
    if (mode === 'offline' || attempts === 1) throw TypeError('Failed to fetch');
    if (mode === 'denied') return {ok:false,status:403,json:async()=>({error:'Denied'})};
    return {ok:true,status:200,json:async()=>({assignments:[row]})};
  }};
  const picker = require('node:vm').runInNewContext(src + '\nHarnessPicker', {Harness,App:{agents:()=>[agent]}});
  const check = () => picker.verify('agent','codex','fixture');
  assert.equal(await check(), 'rev');
  assert.equal(attempts, 2);
  mode = 'offline';
  await assert.rejects(check(), /Failed to fetch/);
  assert.equal(attempts, 4);
  mode = 'denied';
  await assert.rejects(check(), /Denied/);
  assert.equal(attempts, 5);
});

test('setup for a recreated agent drops the deleted assignment revision', async () => {
  const src = fs.readFileSync(require.resolve('../frontend/app/harness-picker.js'), 'utf8');
  const agent = { id:'agent', createdAt:1 };
  let assignment = { agentId:agent.id, createdAt:1, runtime:'pi', model:'small', revision:'first' };
  const Harness = { async apiFetch(url, init) {
    if (url === '/api/runtimes') {
      return { ok:true, json:async () => ({ assignments:assignment ? [assignment] : [], agentIds:[agent.id] }) };
    }
    assert.equal(url, '/api/runtimes/assign');
    const body = JSON.parse(init.body);
    assert.equal(body.revision, '');
    assignment = { ...body, revision:'second' };
    return { ok:true, json:async () => assignment };
  }};
  const picker = require('node:vm').runInNewContext(src + '\nHarnessPicker', { Harness, App:{ agents:() => [agent] } });
  assert.equal(await picker.verify(agent.id, 'pi', 'small'), 'first');
  assignment = null;
  agent.createdAt = 2;
  picker.remember(agent, 'codex', 'large');
  assert.equal(await picker.verify(agent.id, 'codex', 'large'), 'second');
  assert.equal(assignment.runtime, 'codex');
});
