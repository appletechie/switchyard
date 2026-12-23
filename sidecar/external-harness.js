/* An external harness owns the complete agent loop. Only a local operator can
   register executables or arguments. The HTTP client selects an id, never a command. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('./child-env.js').guardChildProcess(require('node:child_process'));
const { stationChildEnv } = require('./child-env.js');

const Models = require('./harness-models.js');
const BUILTINS = [
  ['claude-code', 'Claude Code', 'claude', ['-p', '--verbose', '--output-format', 'stream-json', '--no-session-persistence']],
  ['codex', 'Codex', 'codex', ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-']],
  ['pi', 'Pi', 'pi', ['--print', '--mode', 'json', '--no-session']],
  ['antigravity', 'Antigravity', 'agy', ['--input-format', 'stream-json', '--output-format', 'stream-json']],
  ['omp', 'Oh My Pi', 'omp', ['--print', '--mode', 'json', '--no-session']]
];
const FORMATS = new Set([...BUILTINS.map(row => row[0]), 'text']);
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_REPLY = 512 * 1024;

function executable(bin, env) {
  const windows = process.platform === 'win32';
  const dirs = path.isAbsolute(bin) ? [''] : (env.PATH || '').split(path.delimiter).filter(p => path.isAbsolute(p));
  for (const dir of dirs) {
    const file = dir ? path.join(dir, bin + (windows ? '.exe' : '')) : bin;
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch { /* not installed on this path */ }
  }
  return '';
}

function registry(env = process.env) {
  const entries = new Map();
  function add(id, label, bin, args, format, selection) {
    entries.set(id, { id, label, bin, file: executable(bin, env), args, format, selection });
  }
  for (const [id, label, bin, args] of BUILTINS) {
    const override = env['SWITCHYARD_HARNESS_' + id.replace(/-/g, '_').toUpperCase() + '_BIN'];
    if (override && !path.isAbsolute(override)) throw new Error('Harness executable overrides require an absolute path.');
    add(id, label, override || bin, args, id, { flag: '--model' });
  }
  const config = env.SWITCHYARD_HARNESSES_FILE;
  if (config) {
    if (!path.isAbsolute(config)) throw new Error('SWITCHYARD_HARNESSES_FILE requires an absolute path.');
    let rows;
    try { rows = JSON.parse(fs.readFileSync(config, 'utf8')); }
    catch { throw new Error('Could not read the harness registry. Check SWITCHYARD_HARNESSES_FILE.'); }
    if (!Array.isArray(rows) || rows.length > 64) throw new Error('The harness registry must be a JSON array of up to 64 entries.');
    for (const row of rows) {
      const { id, label, command, args = [], format = 'text' } = row || {};
      if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(id) || entries.has(id) || id === 'switchyard' ||
          typeof label !== 'string' || !label.trim() || label.length > 52 || /[\x00-\x1f]/.test(label) ||
          typeof command !== 'string' || !path.isAbsolute(command) || !Array.isArray(args) ||
          !args.every(v => typeof v === 'string' && !v.includes('\0')) || !FORMATS.has(format)) {
        throw new Error('Invalid or duplicate local harness entry. Check the id, label, absolute command, arguments and format.');
      }
      add(id, label.trim(), command, args, format, Models.customOptions(row));
    }
  }
  return entries;
}

function catalog(env) {
  return Array.from(registry(env).values(), ({ id, label, file, selection }) => ({ id, label, installed: !!file, ...(selection ? { modelSelection: true } : {}) }));
}

// Replay only the visible text of this conversation. Never use a CLI's global
// "continue latest" which could cross a project, agent or concurrent session.
function inputFor(messages) {
  const current = messages.at(-1);
  if (current?.role !== 'user' || typeof current.content !== 'string' || !current.content.trim() ||
      current.attachments?.length) throw new Error('Local harnesses accept text turns. Remove the attachment or use the Switchyard harness.');
  const previous = [];
  let left = 48000;
  for (let i = messages.length - 2; i >= 0 && previous.length < 24 && left > 0; i--) {
    const m = messages[i];
    if (!m || !['assistant','user'].includes(m.role) || typeof m.content !== 'string' || !m.content || m.tool_calls?.length) continue;
    previous.unshift({ role: m.role, text: m.content.slice(-left) });
    left -= m.content.length;
  }
  return (previous.length ? 'Earlier conversation for context only (JSON):\n' + JSON.stringify(previous) + '\n\n' : '') +
    'Current user request:\n' + current.content + '\n';
}

// Map only public answers and tool status. Raw tool bodies, prompts, reasoning
// events and arbitrary event names from a process never reach the station bus.
function decoder(format, onEvent) {
  let answer = '', terminal = format === 'text', failure = '', tokenCount = 0;
  const active = new Map();
  let serial = 0, reportedModel = '';
  function delta(text) {
    if (typeof text !== 'string' || !text) return;
    if (answer.length + text.length > MAX_REPLY) throw new Error('Harness reply is too large.');
    answer += text;
    onEvent('agent.token', { delta: text });
  }
  function final(text) {
    if (typeof text !== 'string' || !text || text === answer) return;
    if (text.startsWith(answer)) return delta(text.slice(answer.length));
    // A new terminal answer supersedes earlier progress messages.
    if (answer) { onEvent('agent.token', { delta: '', replace: true }); answer = ''; }
    delta(text);
  }
  function tool(id, name) {
    if (!id || active.has(id)) return;
    const callId = 'ext-' + (++serial);
    active.set(id, { callId, at: Date.now() });
    onEvent('agent.tool_call', { callId, name: 'external.' + String(name || 'tool').replace(/[^\w.-]/g, '_').slice(0, 60), argsSummary: 'Managed by the local harness' });
    answer = '';
  }
  function result(id, ok) {
    const item = active.get(id);
    if (!item) return;
    active.delete(id);
    onEvent('agent.tool_result', { callId: item.callId, ok, isError: !ok, ms: Date.now() - item.at, summary: ok ? 'Completed' : 'Failed' });
  }
  function count(usage) {
    if (!usage) return;
    const n = Number(usage.input_tokens || 0) + Number(usage.output_tokens || 0);
    if (Number.isSafeInteger(n) && n > 0) tokenCount = n;
  }
  const textOf = m => Array.isArray(m?.content) ? m.content.filter(b => b.type === 'text').map(b => b.text).join('') : '';
  function line(raw) {
    if (!raw.trim()) return;
    let e;
    try { e = JSON.parse(raw); } catch { return; }
    if (!e || typeof e !== 'object') return;
    const t = e.type;
    const reported = format === 'claude-code' ? e.message?.model || (t === 'system' && e.model)
      : format === 'codex' ? e.turn?.model
      : format === 'antigravity' ? e.result?.model
      : e.message?.role === 'assistant' && e.message?.model;
    if (Models.validId(reported)) reportedModel = reported;
    if (format === 'codex') {
      const i = e.item || {};
      if (t === 'item.completed' && i.type === 'agent_message') final(i.text);
      if (['command_execution', 'file_change', 'mcp_tool_call', 'web_search'].includes(i.type)) {
        if (t === 'item.started' || t === 'item.completed') tool(i.id, i.tool || i.type);
        if (t === 'item.completed') result(i.id, i.status !== 'failed' && !i.exit_code && !i.error);
      }
      if (t === 'turn.completed') { terminal = true; count(e.usage); }
      if (t === 'turn.failed') failure = e.error?.message || 'Codex turn failed.';
    } else if (format === 'claude-code') {
      if (t === 'assistant') {
        for (const b of e.message?.content || []) if (b.type === 'tool_use') tool(b.id, b.name);
        if (!active.size) final(textOf(e.message));
      }
      if (t === 'user' && Array.isArray(e.message?.content)) {
        for (const b of e.message.content) if (b.type === 'tool_result') result(b.tool_use_id, !b.is_error);
      }
      if (t === 'result') {
        terminal = true; count(e.usage);
        if (e.is_error || e.subtype !== 'success') failure = e.result || 'Claude Code reported an error.';
        else final(e.result);
      }
    } else if (format === 'antigravity') {
      const s = e.step_update;
      if (e.event === 'step_update' && s?.step_type === 'agent_response') delta(s.text_delta);
      if (e.event === 'step_update' && s?.step_type === 'tool') {
        const id = 'step-' + s.step_index;
        tool(id, s.tool_name);
        if (s.state === 'DONE' || s.state === 'ERROR') result(id, s.state === 'DONE' && !s.error);
      }
      if (e.event === 'result') {
        terminal = true; count(e.result?.usage);
        if (e.result?.status !== 'SUCCESS') failure = e.result?.error || 'Antigravity reported an error.';
        else final(e.result.response);
      }
    } else {
      if (t === 'tool_execution_start') tool(e.toolCallId, e.toolName);
      if (t === 'tool_execution_end') result(e.toolCallId, !e.isError);
      if (t === 'message_update' && e.assistantMessageEvent?.type === 'text_delta') delta(e.assistantMessageEvent.delta);
      if (t === 'message_end' && e.message?.role === 'assistant') {
        if (['error', 'aborted'].includes(e.message.stopReason)) failure = e.message.errorMessage || 'The harness stopped.';
        else if (e.message.stopReason !== 'toolUse') final(textOf(e.message));
      }
      if (t === 'agent_end') {
        terminal = true;
        if (Array.isArray(e.messages)) {
          for (const m of e.messages) {
            const n = m?.usage?.totalTokens;
            if (m?.role === 'assistant' && Number.isSafeInteger(n) && n > 0 && Number.isSafeInteger(tokenCount + n)) tokenCount += n;
          }
        }
        const last = e.messages?.at(-1);
        if (last?.role === 'assistant') {
          if (['error', 'aborted'].includes(last.stopReason)) failure = last.errorMessage || 'The harness stopped.';
          else final(textOf(last));
        }
      }
    }
  }
  return { line, delta, finish() {
    if (failure) throw new Error(String(failure).slice(0, 360));
    if (!terminal || !answer.trim()) throw new Error('Local harness exited without a complete reply. Check its sign-in and CLI version.');
    return { text: answer, tokens: tokenCount, reportedModel };
  }};
}

function execute(spec, { cwd, input, signal, onEvent, env: baseEnv, timeoutMs = 20 * 60 * 1000 }) {
  return new Promise((resolve, reject) => {
    if (!spec.file) return reject(new Error(spec.label + ' is unavailable on this computer.'));
    if (signal?.aborted) return reject(new Error('Cancelled'));
    const env = stationChildEnv(baseEnv);
    env.PWD = cwd;
    delete env.CLAUDECODE;
    delete env.CLAUDE_CODE_ENTRYPOINT;
    const group = process.platform !== 'win32';
    const child = spawn(spec.file, spec.args, { cwd, env, shell: false, windowsHide: true, detached: group, stdio: ['pipe','pipe','pipe'] });
    const stream = decoder(spec.format, onEvent);
    let buffer = '', bytes = 0, error = null, force;
    function kill(sig) {
      if (!child.pid) return;
      try {
        if (group) process.kill(-child.pid, sig);
        else spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, env, stdio: 'ignore' }).on('error', () => child.kill());
      } catch { child.kill(sig); }
    }
    function stop(message) {
      if (error) return;
      error = new Error(message);
      kill('SIGTERM');
      // A process group can outlive its CLI leader when a tool ignores TERM.
      if (group && child.pid) force = setTimeout(() => kill('SIGKILL'), 1200).unref();
    }
    const cancel = () => stop('Cancelled');
    signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => stop('The local harness timed out.'), timeoutMs);
    function countOutput(chunk) {
      if (error) return;
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_BYTES) stop('The local harness exceeded its output limit.');
    }
    child.stderr.on('data', countOutput); // Count diagnostics without retaining their contents.
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      countOutput(chunk);
      if (error) return;
      try {
        if (spec.format === 'text') return stream.delta(chunk);
        const lines = (buffer + chunk).split('\n');
        buffer = lines.pop();
        for (const row of lines) stream.line(row);
      } catch (e) { stop(e.message); }
    });
    child.stdin.on('error', e => { if (e.code !== 'EPIPE') stop('Could not send the turn to the local harness.'); });
    child.on('error', () => stop('Could not start ' + spec.label + '. Check its executable and working directory.'));
    child.on('close', (code, exitSignal) => {
      clearTimeout(timer);
      if (force) {
        try { process.kill(-child.pid, 0); } catch { clearTimeout(force); }
      }
      signal?.removeEventListener('abort', cancel);
      if (error) return reject(error);
      if (exitSignal) return reject(new Error(spec.label + ' was terminated by ' + exitSignal + '.'));
      try {
        if (buffer) stream.line(buffer);
        if (code !== 0) throw new Error(spec.label + ' exited with code ' + code + '. Check its local sign-in, configuration and permissions.');
        resolve(stream.finish());
      } catch (e) { reject(e); }
    });
    child.stdin.end(spec.format === 'antigravity' ? JSON.stringify({ event: 'user', message: { content: input } }) + '\n' : input);
  });
}

module.exports = { registry, catalog, inputFor, decoder, execute };
