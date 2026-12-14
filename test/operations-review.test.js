'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('../sidecar/operations-review');
const store = require('../sidecar/loopjob-store');

function pass(text, toolTrace) {
  const ctx = { runId: 'run', now: Date.now() };
  const loops = store.startIteration([store.makeLoop({
    id: 'audit', objective: 'check sources', gate: 'auto', exitOn: 'empty-digests'
  })], 'audit', ctx);
  return store.settleIteration(loops, 'audit', { status: 'ok', runId: ctx.runId, text, toolTrace }, ctx)[0];
}
const refused = { name: 'web_search', ok: true, summary: 'engines throttled — no results' };
const ok = { name: 'web_search', ok: true, summary: '2 result(s) via browser' };

test('blocked research cannot converge, auto-approve or spend another iteration', () => {
  for (const [text, trace] of [
    ['DIGEST: 0 findings', [refused]],
    ['NOTHING-TO-DO', [{ name: 'browser_navigate', ok: false }]],
    ['DIGEST: 0 findings', [{ name: 'web_fetch', ok: true, summary: 'site declined (403)' }]],
    ['**BLOCKED:** missing input', []],
    ['BLOCKED: read permission required\nDIGEST: 1 finding', [ok]]
  ]) {
    const l = pass(text, trace);
    assert.equal(l.state, 'paused');
    assert.equal(l.enabled, false);
    assert.equal(l.dryStreak, 0);
    assert.equal(l.iterations[0].outcome, 'blocked');
    assert.ok(!l.iterations[0].verdict);
  }
});
test('clean zero and recovered checks can converge, real findings remain candidates', () => {
  assert.equal(pass('DIGEST: 0 findings', []).iterations[0].outcome, 'noop');
  assert.equal(pass('NOTHING-TO-DO', [refused, ok]).iterations[0].outcome, 'noop');
  assert.equal(pass('DIGEST: 2 findings', [ok, refused]).iterations[0].outcome, 'candidate');
});
test('daily review counts distinct passes on an artifact, misses, usage and window boundaries', () => {
  const now = Date.now();
  const artifact = id => ({ path: 'workshop/' + id + '/private.txt' });
  const report = summarize([
    { ts: now, agentId: 'scout', outcome: 'succeeded', toolTrace: [refused, { name: 'web_fetch', summary: 'dead link (404)' }],
      streamId: 'nightshift-act-a', artifacts: [artifact('a'), artifact('a')], tokens: 310, unmetered: true },
    { ts: now - 1, agentId: 'scout', toolTrace: [ok], deliveryText: 'BLOCKED: private', streamId: 'nightshift-act-b', artifacts: [artifact('b')] },
    { ts: now - 86400001, tokens: 44 }
  ], [{ state: 'paused', iterations: [{ endedAt: new Date(now).toISOString(), outcome: 'blocked' }] }], now);
  assert.equal(report.runsByAgent.scout, 2);
  assert.equal(report.tokens, 310);
  assert.equal(report.mostPassesOnOneFile, 2);
  for (const key of ['succeeded', 'researchWithoutHits', 'unmetered', 'blockedPasses', 'explicitBlockers',
    'throttled', 'searchesWithResults', 'unavailableFetches', 'repeatedWorkshopFiles']) assert.equal(report[key], 1, key);
  assert.ok(!JSON.stringify(report).includes('private'));
});

test('missing, old and long upstream material cannot suppress the local review', () => {
  const { inputFor } = require('../sidecar/operations-review');
  const local = { deliver: 'local', prompt: '[operations-review]' };
  const now = Date.now();
  const read = (src, job = local) => inputFor(job, src, 'source', 8, t => t.replace('secret', 'removed'), now);
  assert.match(read(null), /^MISSING/);
  assert.match(read({ lastStatus: 'error', lastOutput: 'irrelevant' }), /^MISSING/);
  const old = { lastStatus: 'ok', lastRunAt: new Date(now - 8 * 86400000).toISOString(), lastOutput: 'secret' };
  assert.match(read(old), /^STALE/);
  const recent = { ...old, lastRunAt: new Date(now).toISOString(), lastOutput: 'secret' + 'a'.repeat(7000) };
  assert.ok(read(recent).length < 3000);
  assert.match(read(recent), /removed.*\n\[truncated\]$/);
  for (const patch of [{ prompt: 'normal' }, { deliver: 'origin' }, { unattendedGrants: ['workbench'] }, { script: 'work.js' }]) {
    assert.throws(() => read(null, { ...local, ...patch }), /does not exist/);
    assert.throws(() => read({}, { ...local, ...patch }), /no successful output/);
    assert.equal(read(recent, { ...local, ...patch }).length, 7007);
  }
});

test('failed HTTP status and denied clicks invalidate empty checks even on a successful tool transport', () => {
  for (const summary of ['navigated (failed)', 'verification wall 200', 'navigated 403']) {
    const t = [{ name: 'browser_navigate', summary, ok: true }];
    assert.equal(pass('DIGEST: 0 findings', t).iterations[0].outcome, 'blocked');
    assert.equal(summarize([{ ts: Date.now(), toolTrace: t }], []).failedNavigations, 1);
  }
  assert.equal(pass('NOTHING-TO-DO', [{ name: 'browser_click', ok: false }]).state, 'paused');
});
