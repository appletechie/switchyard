// Exercise fresh start, route review and resume against a disposable sidecar.
// The fixture adapter offers a fixed model list. No model turn or account sign-in is needed.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { launchChrome, loadDocument, evalJS, sleep, capture } from '../lib/cdp.mjs';
import { SidecarFixture } from '../../test/helpers/sidecar-fixture.js';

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
  const browser = launchChrome({ webgl, profileDir: join(dir, 'chrome') });
  chrome = browser.proc;
  cdp = await browser.ready;
  // Software WebGL can stall Chrome's main thread during shader compilation
  // and context teardown on reload. Scope the extra time to this scenario.
  if (webgl) cdp.timeoutMs = 120_000;
  const js = async expr => {
    try { return await evalJS(cdp, expr); }
    catch (cause) {
      throw new Error('Setup probe failed: ' + expr.trim().split('\n')[0].slice(0, 160), { cause });
    }
  };
  async function until(expr) {
    for (let i = 0; i < 150; i++) {
      if (await js(expr)) return;
      await sleep(100);
    }
    const status = await js("document.querySelector('dialog.mc-harness[open] [role=status]')?.innerText || document.querySelector('#hq-error')?.innerText");
    throw new Error('Timed out waiting for ' + expr + ' ' + JSON.stringify([...errors]) + ' ' + (status || '') + ' ' + lastFetchFailure);
  }
  async function click(selector) {
    const el = 'document.querySelector(' + JSON.stringify(selector) + ')';
    await until(el + '?.getClientRects().length && !' + el + '.disabled');
    await js(el + '.click()');
  }
  async function checkFloor() {
    if (!webgl) {
      assert.equal(await js('World.is3D()'), false);
      return;
    }
    // A canvas can exist before the first draw, or after WebGL has failed.
    await until(`(() => {
      const stats = World.get3D()?.stats();
      const gl = document.querySelector('#stage-3d-host .w3d-canvas')?.getContext('webgl2');
      return stats?.ready && stats.drawCalls > 0 && stats.stations.length === 5 &&
        gl && !gl.isContextLost() && gl.drawingBufferWidth > 0 && gl.drawingBufferHeight > 0;
    })()`);
  }
  const errors = new Set();
  let lastFetchFailure = '';
  cdp.on('Network.loadingFailed', ({ type, errorText }) => {
    if (type === 'Fetch') lastFetchFailure = errorText;
  });
  cdp.on('Network.responseReceived', ({ response }) => {
    if (response.status >= 400) errors.add(response.status + ' ' + new URL(response.url).pathname);
  });
  cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) => errors.add(exceptionDetails.exception?.description || exceptionDetails.text));
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.setLifecycleEventsEnabled', { enabled: true });
  await loadDocument(cdp, host.baseUrl + (webgl ? '/?renderer=3d' : '/?renderer=2d'));
  await until("document.readyState === 'complete' && document.querySelector('#sp-harnesses')?.innerText.includes('Fixture CLI')");
  assert.equal(await js('document.title'), 'Switchyard');
  assert.equal(await js('document.activeElement.id'), 'sp-press');
  for (const [width,height] of [[390,844],[1440,900]]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width,height,deviceScaleFactor:1,mobile:false });
    assert.ok(await js("document.querySelector('#screen-splash').scrollWidth <= document.querySelector('#screen-splash').clientWidth"));
  }
  if (process.env.SWITCHYARD_SCREENSHOTS) await capture(cdp, process.env.SWITCHYARD_SCREENSHOTS, 'welcome');
  await click('#sp-press');
  await js("document.querySelector('#in-name').value = 'Techie'");
  await click('#btn-setup-next');
  assert.equal(await js("document.querySelector('#btn-wake').hidden"), true);
  await click('#setup-harness');
  // Interrupt one read before it reaches the synthetic server. Never retry a mutation.
  await js(`{
    const original=window.fetch;
    window.fetch=function(url,options){
      if(String(url).includes('/api/harnesses/models?id=fixture') && (!options?.method||options.method==='GET')){
        window.fetch=original;
        window.__catalogInterrupted=true;
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return original.apply(this,arguments);
    };
  }`);
  await click('[data-harness=fixture]');
  await click('[data-harness-model=large]');
  assert.equal(await js('window.__catalogInterrupted'),true);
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
  await checkFloor();
  const screen = async name => {
    if (!process.env.SWITCHYARD_SCREENSHOTS) return;
    await sleep(500);
    await capture(cdp, process.env.SWITCHYARD_SCREENSHOTS, name);
  };
  await until("document.querySelector('#hq-connection')?.dataset.live==='true'");
  console.log('Operations connected with ' + (webgl ? 'WebGL2' : '2D'));
  await screen(webgl?'workspace':'fallback');
  const action = id => click('[data-hq="'+id+'"]');
  const navigate = id => click('#hq-top [data-id="'+id+'"]');
  // Navigation on the floor must work without a 3D context or a mouse.
  assert.ok(await js("document.querySelector('#hq-inspector').hidden && document.querySelector('#hq-history').hidden"));
  await action('roster');
  assert.ok(await js("document.querySelector('#hq-team .hq-resources').getClientRects().length"));
  await action('select');
  await until("document.querySelector('#hq-inspector:not([hidden]) .hq-profile')");
  await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  assert.ok(await js("document.querySelector('#hq-inspector').hidden"));
  await action('activity');
  assert.ok(await js("!document.querySelector('#hq-history').hidden"));
  await action('activity');
  await action('issues');
  await until("document.querySelector('#hq-inspector:not([hidden])')?.innerText.includes('Agent holds')");
  await action('dismiss');
  await action('limits');
  await until("document.querySelector('#hq-modal[open]')?.innerText.includes('Rolling weighted tokens')");
  await action('close');
  await action('stop');
  await action('halt');
  await until("document.querySelector('#hq-modal[open]')?.innerText.includes('Stop requested')");
  await action('close');
  await action('resume');
  await action('confirmResume');
  await until("!document.querySelector('#hq-modal[open]') && !document.querySelector('[data-hq=resume]')");
  await navigate('Missions');
  const coveredFrames = webgl && await js('World.renderStats().frames');
  await action('draft');
  await until("Array.from(document.querySelectorAll('dialog[open]')).some(d=>d.innerText.includes('Isolated workers are off'))");
  await js("document.querySelector('dialog[open]').close()");
  await navigate('Missions');
  await until("document.querySelector('#hq-page [data-hq=plan]')");
  assert.ok(await js("document.querySelector('#hq-page').innerText.includes('Operator brief')"));
  await screen('missions');
  await navigate('Team');
  await action('staff');
  await js("document.querySelector('#hq-modal select').value='arbitrage'");
  await click('#hq-modal form button');
  await until("!document.querySelector('#hq-modal[open]')");
  await screen('team');
  await navigate('Missions');
  await action('plan');
  await js("document.querySelector('#hq-modal input[name=objective]').value='Compare 3 verified quotes'");
  await click('#hq-modal form button');
  await until("document.querySelector('#hq-page [data-hq=assignment]')");
  // A future slot in the disposable scheduler. Never launch a model.
  const roster=await host.json('POST','/api/roster',{agents:[
    {agentId:'agent',name:'Techie'},{agentId:'opportunist',name:'Resale specialist'}
  ]});
  assert.ok(roster.body.ok,roster.text);
  const research=await host.json('POST','/api/cron',{agentId:'opportunist',name:'Resale evidence',
    prompt:'Compare two public sales. Research and drafts only.',schedule:'in 5 days',deliver:'local'});
  assert.equal(research.status,200,research.text);
  await navigate('Finance');
  await action('start');
  await until("document.querySelector('#hq-page [data-hq=add]')");
  await screen('finance');
  await action('ceiling');
  await js(`{
    const el=document.querySelector('.paper-calculator');
    el.querySelector('select').value='building';
    el.querySelector('[name=sold]').value='50';
    el.querySelector('[name=ask]').value='34';
    el.dispatchEvent(new Event('input',{bubbles:true}));
  }`);
  assert.ok(await js("document.querySelector('.paper-calculator').innerText.includes('Match set number')"));
  assert.ok(await js("document.querySelector('[data-result]').innerText.includes('Below target')"));
  await screen('calculator');
  await action('close');
  await action('add');
  await js("for (let [k,v] of Object.entries({title:'Sample item',url:'https://example.org/item',ask:'7.99'}))document.querySelector('#hq-modal input[name='+k+']').value=v");
  await click('#hq-modal form button');
  await until("document.querySelector('#hq-page .paper-desk [data-hq=listing]')");
  await action('listing');
  assert.equal(await js("!!document.querySelector('#hq-modal [data-hq=verify]')"), false);
  await action('close');
  await action('import');
  await js(`{
    const transfer = new DataTransfer();
    const today = new Date().toISOString().slice(0,10);
    const sample = [{title:'Second item',url:'https://example.org/second',seen:today,
      ask:10,comp:'https://example.org/sold',soldAt:today,sold:20,quality:'limited',notes:'Matching condition and size.'}];
    transfer.items.add(new File([JSON.stringify(sample)],'test.json',{type:'application/json'}));
    document.querySelector('#hq-modal input[name=file]').files = transfer.files;
  }`);
  await click('#hq-modal form button');
  await until("document.querySelectorAll('#hq-page .paper-desk [data-hq=listing]').length===2");
  await until("document.querySelector('#hq-page').innerText.includes('Recent positive spreads')");
  await screen('evidence');
  await navigate('Missions');
  await screen('funnel');
  await click('#hq-page [data-hq=stage][data-id=costs]');
  await until("document.querySelector('.paper-filters [data-id=costs][aria-pressed=true]')");
  await action('assignCheck');
  assert.equal(await js("document.querySelectorAll('#hq-modal input[name=ids]:checked').length"),1);
  assert.ok(await js("document.querySelector('#hq-modal input[name=ids]:checked').parentElement.innerText.includes('Second item')"));
  await screen('assignment');
  await click('#hq-modal form button');
  await until("document.querySelector('#hq-page [data-hq=releaseCheck]')");
  await action('releaseCheck');
  await click('#hq-modal form button');
  await until("document.querySelector('#hq-page [data-hq=assignCheck]')");

  await click('[data-hq=trial-filter][data-id=sources]');
  assert.equal(await js("document.querySelectorAll('#hq-page .paper-desk [data-hq=listing]').length"),1);
  await click('[data-hq=trial-filter][data-id=costs]');
  await action('costs');
  await js(`{
    const f=document.querySelector('#hq-modal form');
    for (const [k,v] of Object.entries({feesPct:10,fixedFee:0.4,returnsPct:5,shipping:3,note:'Synthetic paper comparison.'})) f.elements[k].value=v;
    f.elements.confirmed.click();
  }`);
  assert.equal(await js("document.querySelector('[data-preview]').textContent"),'$3.60');
  await click('#hq-modal form button');
  await until("!document.querySelector('#hq-modal[open]') && document.querySelector('#hq-page .paper-row')?.innerText.includes('Estimated')");
  await action('listing');
  assert.ok(await js("document.querySelector('#hq-modal [data-hq=verify]') && document.querySelector('#hq-modal').innerText.includes('Synthetic paper comparison.')"));
  await click('.paper-decision summary');
  await js(`{
    const f=document.querySelector('#hq-modal form[data-type=pass]');
    f.elements.review.value='Shipping and fees leave only an 18% margin.';
    f.elements.checked.click();
    f.scrollIntoView({block:'center'});
  }`);
  await screen('pass-review');
  await click('#hq-modal form[data-type=pass] button');
  await until("!document.querySelector('#hq-modal[open]')");
  await click('[data-hq=trial-filter][data-id=passed]');
  assert.ok(await js("document.querySelector('.paper-row')?.innerText.includes('18% margin')"));
  await click('[data-hq=trial-filter][data-id=ranked]');
  assert.equal(await js("document.querySelectorAll('#hq-page .paper-desk [data-hq=listing]').length"),0);
  await click('[data-hq=trial-filter][data-id=all]');
  if (webgl) assert.equal(await js('World.renderStats().frames'), coveredFrames, 'Hidden floor kept drawing');
  await action('research');
  await until("document.body.classList.contains('hq-chat')");
  const draft=await js("document.querySelector('#chat-input').value");
  assert.ok(draft.includes('https://example.org/item') && !draft.includes('/second'));
  await js("document.querySelector('#chat-input').value=''");
  await click('#topbar .hq-back');
  if (webgl) await until('World.renderStats().frames > ' + coveredFrames);
  await click('#hq-team [data-hq=chat]');
  await until("document.body.classList.contains('hq-chat')");
  await click('#topbar .hq-back');
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  for(const [width,height] of [[390,844],[768,550],[1440,900]]){
    await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await sleep(200);
    assert.ok(await js("document.querySelector('#screen-game').scrollWidth<=document.querySelector('#screen-game').clientWidth+1"));
    assert.ok(await js("document.querySelector('#stage-wrap').clientWidth>=document.querySelector('#screen-game').clientWidth*.9"));
    assert.ok(await js("document.querySelector('#hq-strip').scrollWidth<=document.querySelector('#hq-strip').clientWidth+1"));
    if(width===390) await screen('mobile');
  }
  await js("window.__beforeResume = true");
  console.log('Reloading the workspace to check resume');
  await loadDocument(cdp);
  await until('!window.__beforeResume && ' + routed);
  await until("document.querySelector('#hq-connection')?.dataset.live==='true'");
  await checkFloor();
  await navigate('Finance');
  await until("document.querySelectorAll('#hq-page .paper-desk [data-hq=listing]').length===2");
  assert.ok(await js("document.querySelector('.paper-filters [data-id=passed]').innerText.includes('1')"));
  await action('ceiling');
  await js("document.querySelector('.paper-calculator select').value='cards'");
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
  await until("document.querySelector('#hq-modal').scrollWidth<=document.querySelector('#hq-modal').clientWidth+1");
  await action('scout');
  await until("document.body.classList.contains('hq-chat')");
  assert.ok(await js("document.querySelector('#chat-input').value.includes('trading cards')"));
  assert.deepEqual([...errors], []);
  console.log('Switchyard setup, operations, team, paper trial and resume passed.');
} finally {
  cdp?.ws.close();
  if (chrome?.pid && chrome.exitCode === null && !chrome.signalCode) {
    const closed = once(chrome,'exit');
    chrome.kill();
    await closed;
  }
  await host.dispose();
  await rm(dir, {recursive:true,force:true,maxRetries:3});
}
