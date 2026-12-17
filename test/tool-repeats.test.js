'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { runAgentLoop } = require('../sidecar/loop');
const { makeRunExecutionState } = require('../sidecar/run-execution-state');
const { makeRunStore } = require('../sidecar/runstore');
const { validate } = require('../shared/events');

async function replay(name, args, parallel = false) {
  const events = [], dispatched = [];
  const execution = makeRunExecutionState();
  const result = await runAgentLoop({
    provider: { async *stream() {
      for (const [index, chunk] of args.entries()) {
        yield { type: 'tool_start', name, index, id: 'call' + index };
        yield { type: 'tool_args', index, chunk };
      }
      yield { type: 'done', finishReason: 'tool_calls' };
    } },
    tools: [{ type: 'function', function: { name, parameters: { type: 'object',
      required: ['cmd'], properties: { cmd: { type: 'string' } } } } }],
    limits: { maxIters: 1, grace: false },
    messages: [{ role: 'user', content: 'Exercise the tool' }],
    parallelSafe: () => parallel,
    emit(type, payload) {
      if (!['agent.tool_call', 'agent.tool_result'].includes(type)) return;
      assert.ok(validate(type, payload).ok);
      execution.observeToolEvent(type, payload);
      events.push(type);
    },
    dispatch(call) {
      dispatched.push(call.args);
      return { ok: true, content: 'ok' };
    }
  });
  const store = makeRunStore();
  store.record({ runId: 'r', agentId: 'agent', reason: result.reason, toolTrace: execution.toolTraceList() });
  return { events, dispatched, trace: store.list('agent')[0].toolTrace, messages: result.messages.filter(m => m.role === 'tool') };
}

test('298 malformed shell requests produce one durable diagnostic and zero dispatches', async () => {
  const batch = await replay('shell_exec', Array(298).fill('{}'));
  assert.deepEqual(batch.dispatched, []);
  assert.deepEqual(batch.events, ['agent.tool_call', 'agent.tool_result']);
  assert.equal(batch.trace.length, 1);
  assert.equal(batch.trace[0].duplicatesSuppressed, 297);
  assert.equal(batch.trace[0].summary, 'invalid-arguments');
  assert.equal(batch.trace[0].ok, false);
  assert.equal(batch.messages.length, 1);
  assert.match(batch.messages[0].content, /298.*before execution.*cmd/);
  assert.doesNotMatch(batch.messages[0].content, /ran ONCE/);
});

test('parallel duplicates preserve valid calls and ordering while rejecting invalid shapes', async () => {
  const batch = await replay('sample_read', ['{"cmd":12}', '{"cmd":12}', '{"cmd":"a","x":1}', '{"x":1,"cmd":"a"}'], true);
  assert.deepEqual(batch.dispatched, [{ cmd: 'a', x: 1 }]);
  assert.deepEqual(batch.trace.map(t => [t.ok, t.duplicatesSuppressed]), [[false, 1], [true, 1]]);
  assert.deepEqual(batch.messages.map(m => m.tool_call_id), ['call0', 'call2']);
});

test('identical broken JSON is coalesced separately, and intentional input events repeat', async () => {
  const invalid = await replay('shell_exec', ['{"cmd":"cut', '{"cmd":"cut', '{"cmd":"valid"}']);
  assert.deepEqual(invalid.dispatched, [{ cmd: 'valid' }]);
  assert.equal(invalid.trace[0].summary, 'invalid-arguments');
  assert.equal(invalid.trace[0].duplicatesSuppressed, 1);
  const input = await replay('browser_press', ['{"cmd":"ArrowDown"}', '{"cmd":"ArrowDown"}']);
  assert.equal(input.dispatched.length, 2);
  assert.ok(input.trace.every(t => !t.duplicatesSuppressed));
});
