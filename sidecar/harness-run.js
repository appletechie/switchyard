/* A watched COMMS turn can use the built-in loop or a locally registered CLI.
   Keep the conversation queue, run id, stop signal, permission broker, durable
   turn identity and stream transport on the Switchyard side of that boundary. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const External = require('./external-harness.js');
const { makeRunTranscript } = require('./transcript-run.js');
const TurnDirective = require('./turn-directive.js');
const TurnKinds = require('../shared/turnkinds.js');

function select(body) {
  if (!body || !Object.prototype.hasOwnProperty.call(body, 'harness') || body.harness === 'switchyard') return null;
  const spec = External.registry().get(body.harness);
  if (!spec) throw new Error('Unknown harness. Choose one registered on this station.');
  if (!spec.file) throw new Error(spec.label + ' was not found on the station host.');
  if (body.internal || body.client || body.recovery || body.goalContinuation || body.connectorContinuationOf ||
      body.questId || body.recipeId || body.taskAction || body.postconditions || body.quotesStream) {
    throw new Error('Local harnesses run direct COMMS turns only. Use Switchyard for this workflow.');
  }
  if (!Array.isArray(body.messages) || !body.messages.length ||
      (body.agentId !== undefined && (typeof body.agentId !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(body.agentId))) ||
      typeof body.streamId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(body.streamId)) {
    throw new Error('Select an agent and a conversation first.');
  }
  if (body.projectRoot != null && (typeof body.projectRoot !== 'string' || body.projectRoot.length > 4096 ||
      !path.isAbsolute(body.projectRoot) || body.projectRoot.trim() !== body.projectRoot)) {
    throw new Error('Choose an approved project folder.');
  }
  return require('./harness-models.js').withModel(spec, body.harnessModel);
}

async function run(o, host) {
  const { agentId = 'agent', runId, streamId, signal, externalHarness: spec, projectRoot } = o;
  const { messages, runStartExtra: extra, runStartedAt: startedAt, directive, turnReuse, emit,
    transcriptStore, runStore, runJournal, transcriptLiveRuns, redact } = host;
  const id = { agentId, runId };
  const model = spec.model || 'harness/' + spec.id;
  const identity = { ...id, harness: spec.id, requestedModel: spec.model || '', streamId, trigger: 'directive', model, provider: 'external' + (spec.model ? '/' + spec.id : ''), surface: 'interactive', startedAt };
  const title = redact(TurnDirective.title(directive, ''));
  const kinds = TurnKinds.ofRun(o, { internal: false, trigger: 'directive' });
  const tx = makeRunTranscript({ store: transcriptStore, streamId, agentId, runId, stamp: true,
    turnId: () => extra.turnId, rowKind: kinds.rowKind, directiveKind: kinds.directiveKind, taint: () => 'external harness' });
  // Persist exactly the public metadata emitted by the adapter. Tool arguments,
  // result bodies and process output must never be copied into a run trace.
  const trace = new Map();
  const say = (name, fields) => {
    if (name === 'agent.tool_call' && trace.size < 512) {
      trace.set(fields.callId, { callId: fields.callId, name: fields.name, startedAt: Date.now(),
        summary: 'Outcome unknown', incomplete: true });
    } else if (name === 'agent.tool_result' && trace.has(fields.callId)) {
      Object.assign(trace.get(fields.callId), { ok: fields.ok, isError: fields.isError,
        summary: fields.ok ? 'Completed' : 'Failed', ms: fields.ms, endedAt: Date.now(), incomplete: false });
    }
    emit(name, { ...id, ...fields });
  };
  const start = () => emit('agent.run.start', { ...identity, ...extra, harness: spec.id });
  let started = false, journal = false, reason = 'error', text = '', tokens = 0, launched = false;
  let transcriptAck = false, reportedModel = '';
  function validate() {
    if (!host.canLaunch()) throw new Error('Local harnesses need the This Computer profile on a local agent. Change the execution profile first.');
    if (projectRoot && !host.blessed(projectRoot)) throw new Error('This project is no longer approved. Reconnect it before launching a CLI.');
    if (signal.aborted) throw new Error('Cancelled');
  }
  try {
    validate();
    const input = External.inputFor(messages);
    const cwd = projectRoot || path.join(host.workspaces, agentId, 'harness');
    const reused = TurnDirective.reuse(transcriptStore, { found: turnReuse, streamId, agentId, runId, retryOf: o.retryOf,
      messages, directive, latestUserText: host.latestUserText, redact, keys: host.keys, rekey: t => { extra.turnId = t; },
      onRetractFailure: error => { throw error; } });
    transcriptStore.markPersisted(messages);
    TurnDirective.install(tx, directive, host.latestUserText(messages), kinds.directiveKind, [], reused);
    runJournal.begin({ ...identity, externalHarness: spec.id, turnId: extra.turnId || '', directiveTitle: title, userTitle: title, untrustedEntry: true });
    runJournal.checkpoint(runId, { phase: 'initial', turn: 0, messages });
    journal = true;
    transcriptLiveRuns.add(runId);
    tx.drain(messages);
    transcriptAck = true;
    TurnDirective.echo(extra, tx, reused, f => runStore.noteIdentity(runId, f));
    start();
    started = true;
    const decision = await o.loginPrompt({
      tool: 'harness.launch', scope: 'write', fresh: true,
      argsSummary: spec.label + (spec.model ? ' · ' + spec.model : '') + ' with recent chat text. Its tools and billing run outside station limits.',
      argsFull: { text: redact('Executable: ' + spec.file + '\nArguments: ' + JSON.stringify(spec.args) +
        '\nWorking directory: ' + cwd + '\n\n' + input) }
    });
    if (decision !== 'once' || signal.aborted) { reason = 'cancelled'; return; }
    validate(); // project and profile may have changed while the permission was open
    if (!projectRoot) {
      const root = fs.realpathSync(host.workspaces);
      const dir = path.join(root, agentId, 'harness');
      for (const part of [path.dirname(dir), dir]) {
        fs.mkdirSync(part, { recursive: true, mode: 0o700 });
        if (fs.realpathSync(part) !== part) throw new Error('The harness workspace is a redirected folder.');
      }
    }
    launched = true;
    const result = await External.execute(spec, { cwd, input, signal, onEvent: say });
    if (signal.aborted) { reason = 'cancelled'; return; }
    text = redact(result.text);
    tokens = result.tokens;
    reportedModel = result.reportedModel || '';
    transcriptAck = false;
    tx.drain([{ role: 'assistant', content: text }]);
    transcriptAck = true;
    reason = 'done';
  } catch (e) {
    if (!started) start();
    reason = signal.aborted ? 'cancelled' : 'error';
    if (reason === 'error') say('agent.run.error', { message: redact(String(e.message || 'Local harness failed.')), transient: false });
  } finally {
    transcriptLiveRuns.delete(runId);
    const endedAt = Date.now();
    const end = { reason, reportedModel, harness: spec.id, turns: launched ? 1 : 0, tokens, usd: 0, usageMissing: launched && !tokens, unpriced: launched, spendUnknown: launched };
    say('agent.run.end', end);
    const toolTrace = Array.from(trace.values());
    runStore.record({ ...identity, ...end, title, toolTrace, toolsOk: toolTrace.filter(t => t.ok).length,
      telemetry: 'external', projectRoot, turnId: extra.turnId, deliveryText: text, endedAt, durationMs: endedAt - startedAt });
    if (journal && transcriptAck) runJournal.finishAndRetire(runId, { ...end, transcriptAck });
  }
  return { reason, text, tokens };
}

module.exports = { select, run };
