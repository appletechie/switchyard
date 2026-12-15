'use strict';
// This entry point is only for the shell-free, network-less worker image.
// Its CLI sees a temporary empty home and a loopback streaming provider.
// No executable, URL, CLI options, paths or environment come from the socket.
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const { execute } = require('./external-harness');
const { validId } = require('./harness-models');
const { SOCKET } = require('./runtime-transport');

function launchSpec({ runtime, model }, url) {
  if (!validId(model)) throw Error('Invalid model');
  if (runtime === 'claude-code') return { file:'/opt/claude', label:'Claude Code', format:'claude-code',
    args:['-p','--model',model,'--verbose','--output-format','stream-json','--tools','',
      '--strict-mcp-config','--mcp-config','{"mcpServers":{}}','--disable-slash-commands',
      '--setting-sources','','--no-session-persistence','--max-turns','1'] };
  if (runtime === 'codex') return { file:'/opt/codex', label:'Codex', format:'codex',
    args:['exec','--model',model,'--json','--ephemeral','--skip-git-repo-check','--sandbox','read-only',
      '-c','model_provider="worker"','-c','model_providers.worker.name="worker"',
      '-c','model_providers.worker.base_url="' + url + '/v1"','-c','model_providers.worker.wire_api="responses"',
      '-c','features.shell_tool=false','-c','web_search="disabled"','-'] };
  throw Error('Unrecognized runtime');
}
function serve(socketPath = SOCKET, run = execute) {
  let busy = false;
  const server = net.createServer(socket => {
    if (busy) return socket.destroy();
    busy = true;
    const ac = new AbortController();
    let buf = '', started = false, response, child;
    const stop = () => socket.destroy();
    const write = value => socket.write(JSON.stringify(value) + '\n');
    const proxy = http.createServer((req, res) => {
      req.resume(); // No CLI headers, tool definitions or request bytes cross the boundary.
      if (response || req.method !== 'POST' || req.url.split('?')[0] !== route) {
        res.writeHead(403); res.end(); return;
      }
      response = res;
      res.writeHead(200, { 'Content-Type':'text/event-stream', 'Cache-Control':'no-store' });
      write({ kind:'request' });
    });
    let route;
    socket.setTimeout(95000, stop);
    socket.on('error', stop);
    socket.once('close', () => {
      ac.abort();
      proxy.closeAllConnections();
      proxy.close();
      // Don't let a second run overlap a cancelled process.
      Promise.resolve(child).finally(() => { busy = false; });
    });
    async function launch(job) {
      const home = fs.mkdtempSync('/tmp/switchyard-');
      try {
        const base = 'http://127.0.0.1:' + proxy.address().port;
        const spec = launchSpec(job, base);
        const result = await run(spec, { signal:ac.signal, cwd:home, timeoutMs:85000,
          env:{ HOME:home, CODEX_HOME:home, PATH:'/opt', ANTHROPIC_BASE_URL:base, ANTHROPIC_API_KEY:'offline',
            DISABLE_TELEMETRY:'1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1', DISABLE_AUTOUPDATER:'1' },
          input:job.prompt, onEvent: name => { if (name === 'agent.tool_call') ac.abort(); } });
        if (!ac.signal.aborted) write({ ...result, kind:'result' });
      } finally {
        fs.rmSync(home, { recursive:true, force:true });
      }
    }
    socket.setEncoding('utf8');
    socket.on('data', s => {
      buf += s;
      let n;
      while ((n = buf.indexOf('\n')) >= 0) {
        if (n > 128 * 1024) return stop();
        let e;
        try { e = JSON.parse(buf.slice(0, n)); } catch { return stop(); }
        buf = buf.slice(n + 1);
        if (e?.kind === 'job' && !started && typeof e.prompt === 'string' && e.prompt.length <= 8192) {
          started = true;
          route = e.runtime === 'codex' ? '/v1/responses' : '/v1/messages';
          proxy.on('error', stop).listen(0, '127.0.0.1', () => {
            if (ac.signal.aborted) return proxy.close();
            child = launch(e).catch(stop);
          });
        } else if (e?.kind === 'chunk' && response && typeof e.data === 'string') {
          response.write(Buffer.from(e.data, 'base64'));
        } else if (e?.kind === 'eof' && response) response.end();
        else return stop();
      }
      if (buf.length > 128 * 1024) stop();
    });
  });
  return server.listen(socketPath);
}

if (require.main === module) {
  process.umask(0o077);
  if (fs.existsSync(SOCKET) && fs.lstatSync(SOCKET).isSocket()) fs.unlinkSync(SOCKET);
  serve();
}
module.exports = { serve, launchSpec };
