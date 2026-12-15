// scripts/lib/cdp.mjs — shared headless-Chrome + DevTools-Protocol plumbing for the
// Switchyard visual/behavioral test harness. Extracted from uishoot.mjs so the screenshotter
// (uishoot/shoot), the interactive driver (uiplay), the probe, and the P2 scenario runner
// all speak one CDP dialect and capture frames the same way.
//
// WHY CDP + a fixed wall-clock wait (not preview_screenshot / --virtual-time-budget):
// Switchyard's canvas animates every rAF and never goes "idle", so the idle-based capture paths
// hang forever. Driving Chrome over CDP and capturing on a timer is the proven unlock.
//
// Zero dependencies: Node 22 has global fetch + global WebSocket.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME_CANDIDATES = [
  process.env.SWITCHYARD_CHROME || process.env.SWITCHYARD_V0_CHROME,
  '/opt/google/chrome/chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  process.env.LOCALAPPDATA + '/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-win64/chrome-headless-shell.exe',
  process.env.LOCALAPPDATA + '/ms-playwright/chromium-1228/chrome-win64/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].filter(Boolean);

export function findChrome() {
  for (const c of CHROME_CANDIDATES) if (existsSync(c)) return c;
  throw new Error('No Chrome/Chromium binary found. Set SWITCHYARD_CHROME.');
}

// Use a fresh profile for each launch. Chrome binds its own port and publishes
// it in that profile, so another process cannot claim a pre-allocated port.
export function launchChrome({ win = '1440,900', profileDir, webgl = false }) {
  const chrome = findChrome();
  const proc = spawn(chrome, [
    '--headless=new', webgl ? '--enable-unsafe-swiftshader' : '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--mute-audio', '--remote-debugging-port=0',
    `--window-size=${win}`, `--user-data-dir=${profileDir}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  return { proc, chrome, ready: connectCDP(proc, profileDir) };
}

// ---- minimal CDP client over the page target's websocket ----
export class CDP {
  constructor(ws) {
    this.ws = ws; this.timeoutMs = 30000; this.id = 0; this.pending = new Map(); this.handlers = new Map();
    const disconnected = () => {
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('CDP connection closed')); }
      this.pending.clear();
    };
    ws.addEventListener('close', disconnected);
    ws.addEventListener('error', disconnected);
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) {
        const { method, resolve, reject, timer } = this.pending.get(m.id); this.pending.delete(m.id); clearTimeout(timer);
        m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result);
      } else if (m.method) { (this.handlers.get(m.method) || []).forEach((h) => h(m.params)); }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); } }, this.timeoutMs);
      this.pending.set(id, { method, resolve, reject, timer });
      try { this.ws.send(JSON.stringify({ id, method, params })); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, new Set());
    const handlers = this.handlers.get(method);
    handlers.add(fn);
    return () => handlers.delete(fn);
  }
}

// A navigation command can return while the old JS context is still active.
// Observe the new main document before issuing any Runtime.evaluate probes.
export async function loadDocument(cdp, url) {
  const { frameTree: { frame } } = await cdp.send('Page.getFrameTree');
  const method = url ? 'Page.navigate' : 'Page.reload';
  const ready = Promise.withResolvers();
  const unsubscribe = cdp.on('Page.lifecycleEvent', ({ name, frameId, loaderId }) => {
    if (name === 'DOMContentLoaded' && frameId === frame.id && loaderId && loaderId !== frame.loaderId) {
      ready.resolve(loaderId);
    }
  });
  let timer;
  try {
    const result = await cdp.send(method, url ? { url } : { ignoreCache: true });
    if (result.errorText) throw new Error(method + ': ' + result.errorText);
    timer = setTimeout(() => ready.reject(new Error(method + ': timed out waiting for the new document')), cdp.timeoutMs);
    const loaderId = await ready.promise;
    if (result.loaderId && result.loaderId !== loaderId) throw new Error(method + ': unexpected document loaded');
  } finally {
    clearTimeout(timer);
    unsubscribe();
  }
}

async function openPage(url, signal) {
  signal.throwIfAborted();
  const ws = new WebSocket(url);
  const { promise, resolve, reject } = Promise.withResolvers();
  const abort = () => reject(signal.reason);
  signal.addEventListener('abort', abort, { once: true });
  ws.onopen = resolve;
  ws.onerror = e => reject(e.error || new Error('CDP WebSocket handshake failed'));
  ws.onclose = () => reject(new Error('CDP WebSocket closed during handshake'));
  try {
    await promise;
    return new CDP(ws);
  } catch (error) {
    ws.close();
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    ws.onopen = ws.onerror = ws.onclose = null;
  }
}

export async function connectCDP(proc, profileDir, timeoutMs = 30000) {
  const startup = new AbortController();
  const { signal } = startup;
  const timer = setTimeout(() => startup.abort(new Error(`timed out after ${timeoutMs}ms`)), timeoutMs);
  const failed = error => startup.abort(error);
  const closed = (code, sig) => failed(new Error('Chrome exited with ' + (sig || 'code ' + code)));
  let stderr = '', lastError = 'waiting for DevToolsActivePort';
  const collect = chunk => { stderr = (stderr + chunk).slice(-4096); };
  proc.stderr.on('data', collect);
  proc.once('error', failed);
  proc.once('close', closed);
  try {
    while (!signal.aborted) {
      try {
        const file = await readFile(join(profileDir, 'DevToolsActivePort'), { encoding: 'utf8', signal });
        const port = Number(/^(\d+)\r?\n/.exec(file)?.[1]);
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Incomplete DevToolsActivePort');
        lastError = 'waiting for the CDP target list on port ' + port;
        const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal });
        if (!response.ok) throw new Error('CDP target list HTTP ' + response.status);
        const page = (await response.json()).find(t => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) {
          lastError = 'waiting for the CDP WebSocket handshake';
          return await openPage(page.webSocketDebuggerUrl, signal);
        }
        lastError = 'no page target yet';
      } catch (error) {
        if (!signal.aborted && error.code !== 'ENOENT') lastError = error.cause?.message || error.message;
      }
      if (!signal.aborted) await sleep(100);
    }
  } finally {
    clearTimeout(timer);
    proc.off('error', failed);
    proc.off('close', closed);
    proc.stderr.off('data', collect);
  }
  throw new Error(`Could not connect to CDP: ${signal.reason.message}. Last probe: ${lastError}\n${stderr.trim()}`);
}

// Evaluate an expression in the page and return its value by-value (throws on page exception).
export async function evalJS(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result?.value;
}

// Capture a PNG of the current viewport to <outDir>/<name>.png. Returns the path + size.
export async function capture(cdp, outDir, name) {
  mkdirSync(outDir, { recursive: true });
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const path = join(outDir, `${name}.png`);
  const buf = Buffer.from(r.data, 'base64');
  writeFileSync(path, buf);
  return { path, kb: Math.round(buf.length / 1024) };
}

// Attach console + exception collectors to a CDP session. Returns the arrays it fills.
export function collectDiagnostics(cdp) {
  const consoleMsgs = [], exceptions = [];
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error' || p.type === 'warning')
      consoleMsgs.push({ type: p.type, text: (p.args || []).map(a => a.value ?? a.description ?? a.type).join(' ').slice(0, 240) });
  });
  cdp.on('Runtime.exceptionThrown', (p) =>
    exceptions.push((p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || 'exception').slice(0, 240)));
  return { consoleMsgs, exceptions };
}
