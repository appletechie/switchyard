'use strict';
// One socket per job. The worker has no network. It can request one inference,
// but never chooses the API URL, prompt, headers, tools, or token ceiling.
// Reconstruct the request from the pinned controller-side job. Only provider
// response bytes travel back. No model-generated instructions are executed.
const net = require('node:net');
const { validId } = require('./harness-models');
const SOCKET = '/run/switchyard-runtime/worker.sock';
const OUTPUT_LIMIT = 2048;
const FRAME_LIMIT = 128 * 1024;
const WIRE_LIMIT = 2 * 1024 * 1024;
const BRIEF = 'Produce one draft for human review using only the supplied brief. You have no tools or external data. Label missing evidence explicitly. Do not claim to have taken actions.';

function providerRequest(job, key) {
  const claude = job.runtime === 'claude-code';
  const endpoint = claude ? 'https://api.anthropic.com/v1/messages' : 'https://api.openai.com/v1/responses';
  const headers = claude ? { 'x-api-key': key, 'anthropic-version':'2023-06-01' } : { Authorization: 'Bearer ' + key };
  const body = claude ? { system: BRIEF, messages: [{ role:'user', content: job.prompt }], max_tokens: OUTPUT_LIMIT }
    : { instructions: BRIEF, input: job.prompt, max_output_tokens: OUTPUT_LIMIT, store:false };
  return { endpoint, headers: { ...headers, 'Content-Type':'application/json' }, body: { ...body, model:job.model, stream:true } };
}

function exchange(job, key, { signal, socketPath = SOCKET, send = fetch } = {}) {
  const control = new AbortController();
  const abort = AbortSignal.any([control.signal, AbortSignal.timeout(90000), ...(signal ? [signal] : [])]);
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    let settled = false, requested = false, delivered = false, buf = '';
    function finish(value) {
      if (settled) return;
      settled = true;
      abort.removeEventListener('abort', cancel);
      control.abort();
      socket.destroy();
      if (value) resolve(value);
      else reject(Error('Worker stopped or returned no complete draft.'));
    }
    const cancel = () => finish();
    socket.on('close', cancel).on('error', cancel);
    if (abort.aborted) return cancel();
    abort.addEventListener('abort', cancel, { once:true });
    const write = value => socket.write(JSON.stringify(value) + '\n');
    socket.on('connect', () => write({ kind:'job', runtime:job.runtime, model:job.model, prompt:job.prompt }));
    async function forward() {
      const req = providerRequest(job, key);
      const response = await send(req.endpoint, { method:'POST', headers:req.headers, redirect:'error',
        body:JSON.stringify(req.body), signal:abort });
      if (!response.ok || !response.headers.get('content-type')?.startsWith('text/event-stream')) return cancel();
      let bytes = 0;
      for await (const data of response.body) {
        bytes += data.byteLength;
        if (bytes > WIRE_LIMIT || settled) return cancel();
        for (let i = 0; i < data.byteLength; i += 32768) {
          write({ kind:'chunk', data:Buffer.from(data.subarray(i, i + 32768)).toString('base64') });
        }
      }
      delivered = true;
      write({ kind:'eof' });
    }
    socket.setEncoding('utf8');
    socket.on('data', s => {
      buf += s;
      if (buf.length > FRAME_LIMIT) return cancel();
      let n;
      while (!settled && (n = buf.indexOf('\n')) >= 0) {
        let event;
        try { event = JSON.parse(buf.slice(0, n)); } catch { return cancel(); }
        buf = buf.slice(n + 1);
        if (event?.kind === 'request' && !requested) {
          requested = true;
          forward().catch(cancel);
        } else if (event?.kind === 'result' && delivered && typeof event.text === 'string' &&
                   event.text.trim() && event.text.length <= 32000) {
          finish({ text:event.text, reportedModel:validId(event.reportedModel) ? event.reportedModel : '',
            tokens:Number.isSafeInteger(event.tokens) && event.tokens > 0 && event.tokens < 1000000 ? event.tokens : 0 });
        } else return cancel();
      }
    });
  });
}
module.exports = { exchange, providerRequest, SOCKET, OUTPUT_LIMIT };
