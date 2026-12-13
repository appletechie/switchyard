// Exercise fresh start, route review and resume against a disposable sidecar.
// The fixture adapter offers a fixed model list. No model turn or account sign-in is needed.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { launchChrome, connectCDP, evalJS, sleep, capture } from '../lib/cdp.mjs';
import { SidecarFixture, allocatePort } from '../../test/helpers/sidecar-fixture.js';

const webgl = process.argv.includes('--3d');
const dir = await mkdtemp(join(tmpdir(), 'switchyard-setup-'));
const registry = join(dir, 'harnesses.json');
const env = { SWITCHYARD_HARNESSES_FILE: registry };
for (const id of ['CLAUDE_CODE', 'CODEX', 'PI', 'ANTIGRAVITY', 'OMP']) {
  env['SWITCHYARD_HARNESS_' + id + '_BIN'] = join(dir, 'missing');
}
const host = SidecarFixture.create({ env, timeoutMs: 20000 });
let chrome, cdp;
try {
  await writeFile(registry, JSON.stringify([{ id: 'fixture', label: 'Fixture CLI', command: process.execPath, models: ['small', 'large'] }]));
  await host.start();
  const cdpPort = await allocatePort();
  chrome = launchChrome({ cdpPort, webgl, profileDir: join(dir, 'chrome') }).proc;
  cdp = await connectCDP(cdpPort);
  const js = expr => evalJS(cdp, expr);
  async function until(expr) {
    for (let i = 0; i < 150; i++) {
      if (await js(expr)) return;
      await sleep(100);
    }
    throw new Error('Timed out waiting for ' + expr);
  }
  async function click(selector) {
    const el = 'document.querySelector(' + JSON.stringify(selector) + ')';
    await until(el + '?.getClientRects().length');
    await js(el + '.click()');
  }
  const errors = new Set();
  cdp.on('Network.responseReceived', ({ response }) => {
    if (response.status >= 400) errors.add(response.status + ' ' + new URL(response.url).pathname);
  });
  cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) => errors.add(exceptionDetails.exception?.description || exceptionDetails.text));
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: host.baseUrl + (webgl ? '/?renderer=3d' : '/?renderer=2d') });
  await until("document.querySelector('#sp-harnesses')?.innerText.includes('Fixture CLI')");
  assert.equal(await js('document.title'), 'Switchyard');
  assert.equal(await js('document.activeElement.id'), 'sp-press');
  for (const [width,height] of [[390,844],[1440,900]]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width,height,deviceScaleFactor:1,mobile:false });
    assert.ok(await js("document.querySelector('#screen-splash').scrollWidth <= document.querySelector('#screen-splash').clientWidth"));
  }
  await click('#sp-press');
  await js("document.querySelector('#in-name').value = 'Techie'");
  await click('#btn-setup-next');
  assert.equal(await js("document.querySelector('#btn-wake').hidden"), true);
  await click('#setup-harness');
  await click('[data-harness=fixture]');
  await click('[data-harness-model=large]');
  await click('#btn-back');
  await click('#btn-setup-next');
  assert.equal(await js("document.querySelector('#setup-cli-model').textContent"), 'large');
  await click('#setup-reset');
  await click('.prov[data-prov=openai]');
  await click('#ov-change-provider');
  await click('#setup-harness');
  await click('[data-harness=fixture]');
  await click('[data-harness-model=small]');
  await click('#btn-wake');
  const routed = "document.querySelector('#screen-game.active') && HarnessPicker.current() === 'fixture' && HarnessPicker.modelForStream(Workstreams.active()) === 'small'";
  await until(routed);
  assert.ok(await js('HarnessPicker.needsProfile(Workstreams.active())'));
  if (webgl) await until("document.querySelector('#stage-3d-host canvas')");
  if (process.env.SWITCHYARD_SCREENSHOTS) {
    await sleep(3500);
    await capture(cdp, process.env.SWITCHYARD_SCREENSHOTS, webgl ? 'workspace' : 'fallback');
  }
  await js("window.__beforeResume = true");
  await cdp.send('Page.reload', { ignoreCache:true });
  await until('!window.__beforeResume && ' + routed);
  if (webgl) await until("document.querySelector('#stage-3d-host canvas')");
  assert.deepEqual([...errors], []);
  console.log('Switchyard setup passed with a custom harness, explicit model, safe profile and resume.');
} finally {
  cdp?.ws.close();
  if (chrome && chrome.exitCode === null && !chrome.signalCode) {
    const closed = once(chrome,'exit');
    chrome.kill();
    await closed;
  }
  await host.dispose();
  await rm(dir, {recursive:true,force:true,maxRetries:3});
}
