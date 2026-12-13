'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeGoogleOAuth } = require('../sidecar/providers/google-oauth');

test('unconfigured Google sign-in stops before binding a listener or refreshing a token', async () => {
  const auth = makeGoogleOAuth({
    clientId: '', clientSecret: '',
    listen() { assert.fail('unexpected listener'); }
  });
  await assert.rejects(auth.startDeviceLogin(), { code: 'google_oauth_not_configured' });
  await assert.rejects(auth.refreshTokens({}), { code: 'google_oauth_not_configured' });
});

test('Edge read-aloud stays off without an operator token', async t => {
  const key = 'SWITCHYARD_EDGE_TTS_TOKEN';
  const prior = process.env[key];
  process.env[key] = '';
  t.after(() => {
    if (prior === undefined) delete process.env[key];
    else process.env[key] = prior;
  });
  const voice = require('../sidecar/edgetts.js');
  assert.equal(voice.enabled(), false);
  await assert.rejects(voice.synth('test', {}), /not configured/);
});
