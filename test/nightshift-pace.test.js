'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Autonomy = require('../frontend/app/autonomy');
const night = require('../sidecar/nightshift');

test('extended Night Shift pace is opt-in and leaves existing budgets alone', () => {
  assert.equal(Autonomy.fresh().leashPerDay, 3);
  for (const cap of [1, 3, 6, 12, 24]) {
    const saved = { v: 1, initiative: 'free', reach: 'sandbox', leashPerDay: cap };
    assert.deepEqual(Autonomy.normalize(saved), saved);
  }
  assert.equal(Autonomy.setLeash(Autonomy.fresh(), 25).leashPerDay, 24);
});

test('raising a spent budget retains the count, cadence and stop checks', () => {
  const now = new Date(2026, 11, 14, 12).getTime();
  const input = { now, lastUserActivityAt: now - 3600000, actsUnattended: true, leashPerDay: 3 };
  const spent = { ...night.fresh(now), beatsUsedToday: 3 };
  assert.equal(night.decide(spent, input).binding, 'leash');
  const raised = { ...input, leashPerDay: 24 };
  const gate = night.decide(spent, raised);
  assert.equal(gate.beatsLeft, 21);
  assert.equal(gate.fire, true);
  assert.equal(night.decide(spent, { ...raised, halted: true }).binding, 'halt');
  assert.equal(night.decide(night.recordBeat(spent, now), raised).binding, 'cooldown');
  const end = night.recordBeat({ ...spent, beatsUsedToday: 23 }, now);
  assert.equal(night.decide(end, raised).binding, 'leash');
  assert.equal(night.beatsLeft(end, now + night.DAY_MS, 24), 24);
});

test('browser reads the confirmed limit, changes only pace and rejects an invalid reply', async () => {
  const script = fs.readFileSync(require.resolve('../frontend/app/autonomystore'), 'utf8');
  let server = { initiative: 'free', reach: 'sandbox', leashPerDay: 3 };
  const writes = [];
  let cached = JSON.stringify({ initiative: 'wait', reach: 'observe', leashPerDay: 1 });
  const context = vm.createContext({
    Autonomy,
    localStorage: { getItem: () => cached, setItem: (_, value) => { cached = value; } },
    Harness: { api: {
      get: async () => ({ summary: server }),
      post: async (_, body) => {
        writes.push(body);
        server = body.posture;
        return { ok: true, j: { ok: true, summary: server } };
      }
    } }
  });
  const store = vm.runInContext(script + '\nAutonomyStore', context);
  assert.equal((await store.init()).ok, true);
  assert.equal(writes.length, 0);
  assert.equal((await store.setLeash(24)).ok, true);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].resumeHalt, false);
  assert.deepEqual(server, { v: 1, initiative: 'free', reach: 'sandbox', leashPerDay: 24 });
  assert.equal((await store.refresh()).ok, true);
  assert.equal(JSON.parse(cached).leashPerDay, 24);
  server = { ...server, leashPerDay: 25 };
  assert.equal((await store.refresh()).ok, false);
  assert.equal(store.get().leashPerDay, 24);
});
