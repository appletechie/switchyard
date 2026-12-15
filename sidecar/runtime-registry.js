'use strict';
// Agent creation identity scopes a preference, never an execution grant. Keep
// approvals outside the saved game, browser state and writable agent folders.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const External = require('./external-harness');
const Models = require('./harness-models');
const { makeWorkers } = require('./runtime-workers');

// A local marker cannot establish account validity. Never open credentials,
// inspect the keychain, read provider keys or execute a CLI for discovery.
function signInHint(spec, env = process.env) {
  if (spec.id !== 'codex' && spec.id !== 'claude-code') return undefined;
  if (!spec.installed) return { status:'unavailable', verified:false };
  try {
    const codex = spec.id === 'codex';
    const dir = codex ? env.CODEX_HOME || path.join(os.homedir(), '.codex')
      : env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
    if (path.isAbsolute(dir)) {
      const stat = fs.lstatSync(path.join(dir, codex ? 'auth.json' : '.credentials.json'));
      if (stat.isFile() && stat.size > 0) return { status:'unverified', evidence:'local-file', verified:false };
    }
  } catch { /* Missing and inaccessible files are both inconclusive. */ }
  return { status:'unknown', verified:false };
}

function makeRegistry({ root, write, agents, jobs, externalOnly = false, ...deps }) {
  const file = path.join(root, '.runtime-assignments.json');
  const worker = makeWorkers({ root, write, jobs, externalOnly, ...deps });
  function read() {
    let rows;
    try { rows = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return []; throw Error('Unable to read runtime assignments.'); }
    if (!Array.isArray(rows)) throw Error('Runtime assignments need repair.');
    return rows;
  }
  function describe() {
    const assignments = read().filter(r => agents().has(r.agentId));
    const runtimes = [{ id:'switchyard', label:'Switchyard', installed:true, kind:'managed',
      capabilities:['chat','teams','tools','schedules'], permission:'station' }];
    for (const spec of External.catalog()) {
      runtimes.push({ ...spec, kind:'cli', capabilities:['chat'], permission:'once', signIn:signInHint(spec, deps.env),
        modelSelection: !!spec.modelSelection, isolatedDrafts:['claude-code','codex'].includes(spec.id) });
    }
    if (externalOnly) Object.assign(runtimes[0], { installed:false, capabilities:[],
      unavailable:['managed chat','groups','delegation','Night Shift','loops','auxiliary models'] });
    return { mode:externalOnly ? 'external-only' : 'mixed',
      runtimes, assignments, agentIds:Array.from(agents().keys()), worker: worker.describe() };
  }
  function assign({ agentId, createdAt, runtime, model = '', revision }) {
    if (!agents().has(agentId) || !Number.isSafeInteger(createdAt) || createdAt < 0) throw Error('Select a saved agent first.');
    if (runtime === 'switchyard') {
      if (externalOnly) throw Error('Managed chat is disabled in external-only mode.');
      if (model !== '') throw Error('Set the managed model in the provider controls.');
    } else {
      const spec = External.registry().get(runtime);
      if (!spec?.file) throw Error('This runtime is unavailable on the host.');
      Models.withModel(spec, model);
    }
    const rows = read();
    const old = rows.find(x => x.agentId === agentId);
    if ((revision || '') !== (old?.revision || '')) throw Error('Runtime changed in another window. Reopen the picker.');
    const record = { agentId, createdAt, runtime, model, revision:randomUUID(), updatedAt:Date.now() };
    const next = rows.filter(x => x.agentId !== agentId && agents().has(x.agentId));
    next.push(record);
    write(file, next);
    return record;
  }
  // Legacy clients and groups continue to pass explicit route ids. Never infer
  // an executable from a server-side save or silently fall back on a race.
  function check(body) {
    if (!body?.assignmentRevision) return;
    const row = read().find(x => x.agentId === (body.agentId || 'agent'));
    if (row?.revision !== body.assignmentRevision || row.runtime !== (body.harness || 'switchyard') ||
        row.model !== (body.harnessModel || '')) throw Error('The selected runtime has changed. Refresh the picker and retry.');
  }
  function dropAgent(agentId) {
    // A damaged preferences file must not prevent retiring worker approvals.
    try {
      const rows = read();
      const remaining = rows.filter(r => r.agentId !== agentId);
      if (remaining.length !== rows.length) write(file,remaining);
    } finally {
      worker.dropAgent(agentId);
    }
  }
  return { describe, assign, check, worker, dropAgent };
}
module.exports = { makeRegistry, signInHint };
