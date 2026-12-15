'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { validate } = require('../shared/events.js');
const { makeOrchestrationTools } = require('../sidecar/tools/builtin/orchestration.js');

// Attach the actual floor event handlers without starting a browser, WebGL or
// the network bridge. All agent bodies and overlap bookkeeping are real.
function floor() {
  const bus = new EventEmitter();
  const script = readFileSync(join(__dirname, '../frontend/app/world.js'), 'utf8');
  const source = script.replace('return wakeOnCall({ init,', 'connectHandoffs(); return wakeOnCall({ init,');
  const world = runInNewContext(source + '\nWorld', {
    performance, DATA: { DEFAULT_SKIN: 'blank' },
    U: { bus, irnd: a => a, pick: items => items[0], hash: () => 1, chance: () => false },
  });
  for (const id of ['lead-a', 'lead-b', 'mira', 'noah']) world.spawnAgent({ id, name: id, color: '#abcdef' });
  return { bus, world, links: () => [...world._dbgActivity().liveLinks].sort() };
}

test('team.dispatch forwards the host parent on worker starts and no tool arguments', async () => {
  const { bus, links } = floor();
  const events = [];
  const tools = makeOrchestrationTools({
    roster: () => new Map([['mira', { name: 'Mira', model: 'fixture' }]]),
    newId: () => 'child-a', model: 'fixture', key: 'fixture',
    runOnce: async o => {
      const identity = { agentId: o.agentId, runId: o.runId };
      const start = Object.freeze({ ...identity, trigger: o.trigger, model: o.model });
      o.emit('agent.run.start', start);
      o.emit('agent.tool_call', { ...identity, name: 'read', callId: 'call_0', args: { data: 'private' } });
      o.emit('agent.run.end', { ...identity, reason: 'done' });
      return { reason: 'done', text: 'Done' };
    },
  });
  await tools.dispatchTool.run({ workers: [{ agentId: 'mira', prompt: 'Check the listing' }] }, {
    agentId: 'lead-a', runId: 'parent-a',
    emit(name, payload) {
      bus.emit(name, payload);
      events.push({ name, payload, active: links() });
    },
  });
  assert.deepEqual(events.map(e => e.name), ['agent.run.start', 'crew.tool_step', 'agent.run.end']);
  assert.deepEqual(events[0].payload, {
    runId: 'child-a', agentId: 'mira', model: 'fixture', trigger: 'directive',
    delegatedBy: 'lead-a', parentRunId: 'parent-a',
  });
  assert.ok(validate('agent.run.start', events[0].payload).ok);
  assert.ok(!validate('agent.run.start', { ...events[0].payload, delegatedBy: ['wrong'] }).ok);
  assert.deepEqual(events[0].active, ['lead-a>mira']);
  assert.equal(events[1].payload.args, undefined);
  assert.deepEqual(events[2].active, []);
});

test('overlapping leads share a worker without claiming unrelated chats or routines', () => {
  const { bus, links, world } = floor();
  const child = { agentId: 'mira', trigger: 'directive', runId: 'child-a', parentRunId: 'parent-a', delegatedBy: 'lead-a' };
  const other = { ...child, runId: 'child-b', parentRunId: 'parent-b', delegatedBy: 'lead-b' };
  const start = p => bus.emit('agent.run.start', p);
  const end = (agentId, runId) => bus.emit('agent.run.end', { agentId, runId, reason: 'done' });
  for (const agentId of ['lead-a', 'lead-b']) {
    bus.emit('agent.tool_call', { name: 'team.dispatch', callId: 'call_0', agentId });
  }
  start({ agentId: 'mira', trigger: 'directive', runId: 'chat' });
  start({ agentId: 'noah', trigger: 'schedule', runId: 'cron' });
  start({ ...child, runId: 'unplaced', delegatedBy: 'absent' });
  start({ ...child, runId: 'incomplete', parentRunId: '' });
  assert.deepEqual(links(), []);
  end('mira', 'unplaced');
  end('mira', 'incomplete');
  start(child);
  start(other);
  start(child);
  assert.deepEqual(links(), ['lead-a>mira', 'lead-b>mira']);
  end('mira', 'chat');
  end('noah', 'cron');
  end('lead-b', 'parent-b');
  assert.deepEqual(links(), ['lead-a>mira', 'lead-b>mira']);
  end('mira', 'child-a');
  assert.deepEqual(links(), ['lead-b>mira']);
  assert.equal(world.agentRunsLive('mira'), 1);
  end('mira', 'child-b');
  assert.equal(world.agentRunsLive('mira'), 0);
  assert.deepEqual(links(), []);
});
