'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

async function fixture() {
  const { CDP, loadDocument } = await import('../scripts/lib/cdp.mjs');
  const socket = new EventTarget();
  const cdp = new CDP(socket);
  const command = Promise.withResolvers();
  const receive = message => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  socket.send = text => {
    const request = JSON.parse(text);
    if (request.method === 'Page.getFrameTree') {
      receive({ id: request.id, result: { frameTree: { frame: { id: 'main', loaderId: 'previous' } } } });
    } else command.resolve(request);
  };
  const loaded = (frameId, loaderId) => receive({
    method: 'Page.lifecycleEvent', params: { name: 'DOMContentLoaded', frameId, loaderId },
  });
  return { cdp, load: url => loadDocument(cdp, url), command: command.promise, receive, loaded };
}

test('reload waits for a new main document after Chrome acknowledges the command', async () => {
  const { load, command, receive, loaded } = await fixture();
  const ready = load();
  const { id, method, params } = await command;
  assert.equal(method, 'Page.reload');
  assert.deepEqual(params, { ignoreCache: true });
  receive({ id, result: {} });
  loaded('main', 'previous');
  loaded('iframe', 'child');
  assert.equal(await Promise.race([ready, new Promise(r => setImmediate(r, 'waiting'))]), 'waiting');
  loaded('main', 'next');
  await ready;
});

test('navigation observes a new document even if it loads before the command reply', async () => {
  const { load, command, receive, loaded } = await fixture();
  const ready = load('http://localhost/');
  const { id, method } = await command;
  assert.equal(method, 'Page.navigate');
  loaded('main', 'next');
  receive({ id, result: { loaderId: 'next' } });
  await ready;
});

test('a missing replacement document times out and releases its listener', async () => {
  const { load, command, receive, cdp } = await fixture();
  cdp.timeoutMs = 50;
  const ready = load();
  receive({ id: (await command).id, result: {} });
  await assert.rejects(ready, /Page.reload: timed out waiting for the new document/);
  assert.equal(cdp.handlers.get('Page.lifecycleEvent').size, 0);
});
