'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

async function fixture(t) {
  const { connectCDP } = await import('../scripts/lib/cdp.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'cdp-startup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const proc = Object.assign(new EventEmitter(), { stderr: new EventEmitter() });
  return {
    proc,
    publish: text => writeFileSync(join(dir, 'DevToolsActivePort'), text),
    connect: ms => connectCDP(proc, dir, ms),
  };
}

test('CDP waits for the browser-selected port and the first page target', async t => {
  const { connect, publish } = await fixture(t);
  const urls = [];
  const page = 'ws://127.0.0.1:39813/devtools/page/mock';
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url);
    return Response.json(urls.length === 1 ? [] : [{ type: 'page', webSocketDebuggerUrl: page }]);
  });
  t.mock.method(globalThis, 'WebSocket', function (url) {
    const ws = Object.assign(new EventTarget(), { url });
    queueMicrotask(() => ws.onopen());
    return ws;
  });
  const ready = connect(3000);
  publish('39813\n/devtools/browser/mock');
  const cdp = await ready;
  assert.equal(cdp.ws.url, page);
  assert.deepEqual(urls, Array(2).fill('http://127.0.0.1:39813/json/list'));
});

test('Chrome exit reports the cause and a bounded stderr tail', async t => {
  const { connect, proc } = await fixture(t);
  const ready = connect(3000);
  proc.stderr.emit('data', 'x'.repeat(8000) + 'profile error');
  proc.emit('close', 17, null);
  await assert.rejects(ready, error => {
    assert.match(error.message, /Chrome exited with code 17/);
    assert.match(error.message, /profile error$/);
    assert.ok(error.message.length < 4500);
    return true;
  });
});

test('a missing DevToolsActivePort is bounded by the startup deadline', async t => {
  const { connect } = await fixture(t);
  await assert.rejects(connect(20), /timed out after 20ms.*DevToolsActivePort/);
});

test('a browser crash interrupts a stalled WebSocket handshake', async t => {
  const { connect, publish, proc } = await fixture(t);
  publish('39813\r\n/devtools/browser/mock');
  t.mock.method(globalThis, 'fetch', async () => Response.json([
    { type: 'page', webSocketDebuggerUrl: 'ws://127.0.0.1:39813/devtools/page/mock' },
  ]));
  const close = t.mock.fn();
  t.mock.method(globalThis, 'WebSocket', function () {
    queueMicrotask(() => proc.emit('close', null, 'SIGTERM'));
    return { close };
  });
  await assert.rejects(connect(3000), /Chrome exited with SIGTERM.*WebSocket handshake/);
  assert.equal(close.mock.callCount(), 1);
});
