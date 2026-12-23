'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { SidecarFixture } = require('./helpers/sidecar-fixture');

test('refusal logs identify the route without including private URL details', async t => {
  const fx = SidecarFixture.create();
  t.after(() => fx.dispose());
  await fx.start();
  const status = await new Promise((resolve, reject) => {
    http.get(fx.baseUrl + '/view/~t/sample-ticket/agent/notes/private.html?ticket=sample-query',
      { headers: { Host: 'example.invalid' } }, res => {
        res.resume();
        res.once('end', () => resolve(res.statusCode));
      }).on('error', reject);
  });
  assert.equal(status, 403);
  await fx.stop();
  const line = fx.output().split('\n').find(s => s.includes('[api] refused GET /view/'));
  assert.ok(line);
  assert.doesNotMatch(line, /sample-ticket|private\.html|sample-query/);
});
