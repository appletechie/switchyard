'use strict';
// Only an operator-controlled, immutable deployment policy can assign a
// scheduled routine. Neither the picker, an agent, nor a save may grant it.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const transport = require('./runtime-transport');
const { validId } = require('./harness-models');
const DAY = 86400000;
const RESERVED = 12288; // 8 KiB brief + 2048 output tokens + protocol headroom
const MAX_PENDING = 32;
function fingerprint(j) {
  return crypto.createHash('sha256').update(JSON.stringify([j.id, j.agentId, j.name, j.prompt, j.schedule,
    j.deliver || 'local', j.provider || '', j.model || ''])).digest('hex');
}
function eligible(j) {
  return !!j && !j.script && !j.noAgent && !j.workdir && !j.runsLine && !j.dockId && !j.monitorMode &&
    !j.attachToSession && !j.skills?.length && !j.contextFrom?.length && !j.unattendedGrants?.length &&
    !j.enabledToolsets?.length && !j.meta?.postconditions && !j.meta?.workshop && !j.meta?.appId &&
    !j.meta?.recipeId && (!j.deliver || j.deliver === 'local') &&
    typeof j.prompt === 'string' && j.prompt.trim() && !/^\s*\//.test(j.prompt) &&
    !j.prompt.includes('[operations-review]') && Buffer.byteLength(j.prompt) <= 8192;
}

function parsePolicy(env) {
  const mode = env.SWITCHYARD_WORKER_MODE || 'off';
  const grants = new Map();
  if (mode === 'off') return { mode, grants };
  try {
    if (!['pilot','only'].includes(mode)) throw Error();
    const rows = JSON.parse(env.SWITCHYARD_WORKER_POLICY || '[]');
    if (!Array.isArray(rows) || rows.length > 64) throw Error();
    for (const r of rows) {
      if (!r || typeof r.jobId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(r.jobId) ||
          grants.has(r.jobId) || !['draft','summary'].includes(r.kind) || !['claude-code','codex'].includes(r.runtime) ||
          !validId(r.model) || !/^[a-f0-9]{64}$/.test(r.fingerprint) || !Number.isInteger(r.maxStarts) ||
          r.maxStarts < 1 || r.maxStarts > 24 || !Number.isFinite(Date.parse(r.expiresAt))) throw Error();
      grants.set(r.jobId, r);
    }
    return { mode, grants };
  } catch { return { mode:'invalid', grants:new Map() }; }
}

function makeWorkers({ root, jobs, write, externalOnly = false, env = process.env, now = Date.now, redact = x => x,
  exchange = transport.exchange, connected = () => {
    try { return fs.lstatSync(transport.SOCKET).isSocket(); } catch { return false; }
  } }) {
  const { mode, grants } = parsePolicy(env);
  const file = path.join(root, '.runtime-reviews.json');
  let busy = false;
  function read() {
    let rows;
    try { rows = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return []; throw Error('Worker review history is unavailable.'); }
    if (!Array.isArray(rows)) throw Error('Worker review history needs repair.');
    return rows;
  }
  function save(rows) {
    // Retain a single verified cutover receipt per matching policy, even if
    // hundreds of other jobs have completed since the pilot.
    const kept = new Set();
    write(file, rows.filter((r, i) => {
      const g = grants.get(r.jobId);
      if (g && r.state === 'kept' && r.fingerprint === g.fingerprint && r.runtime === g.runtime &&
          r.model === g.model && !kept.has(r.jobId)) {
        kept.add(r.jobId);
        return true;
      }
      return r.state === 'pending' || r.at >= now() - DAY || i < 64;
    }));
  }
  function charges() {
    return read().filter(r => r.at >= now() - DAY).map(r => ({ origin:'routine', at:r.at, uncachedIn:RESERVED }));
  }
  // A replacement agent may reuse the same ID. Retain the old drafts and
  // rolling budget reservations without carrying a pending or accepted pilot.
  function dropAgent(agentId) {
    const rows = read();
    let changed = false;
    for (const row of rows) {
      if (row.agentId !== agentId || !['kept','pending','reserved'].includes(row.state)) continue;
      row.state = 'archived';
      delete row.fingerprint;
      changed = true;
    }
    if (changed) write(file,rows);
  }
  const secret = r => env[r.runtime === 'codex' ? 'SWITCHYARD_WORKER_OPENAI_KEY' : 'SWITCHYARD_WORKER_ANTHROPIC_KEY'];
  // An invalid pilot fails closed on model work. Script-only jobs remain on
  // the independently pinned, zero-model script path.
  const selected = job => job && !job.noAgent && (externalOnly || mode === 'invalid' || mode === 'only' || grants.has(job.id));
  function verified(job, rows) {
    const grant = grants.get(job.id);
    return !!(grant && eligible(job) && grant.fingerprint === fingerprint(job) && secret(grant) &&
      Date.parse(grant.expiresAt) > now() && rows.some(r => r.jobId === job.id && r.state === 'kept' &&
        r.fingerprint === grant.fingerprint && r.model === grant.model && r.runtime === grant.runtime));
  }
  function migrationReady(rows) {
    const active = jobs().filter(j => j.enabled && !j.noAgent);
    return active.length > 0 && active.every(j => verified(j, rows));
  }
  function block(job, grant, rows) {
    if (externalOnly && mode !== 'only') return 'External-only mode requires verified worker migration';
    if (mode === 'invalid') return 'Invalid worker policy';
    if (!grant) return 'No worker approval';
    if (!eligible(job)) return 'Only local, standalone text briefs are supported';
    if (fingerprint(job) !== grant.fingerprint) return 'Routine changed since approval';
    if (Date.parse(grant.expiresAt) <= now()) return 'Approval expired';
    if (!secret(grant)) return 'Dedicated provider credential missing';
    if (!connected()) return 'Isolated worker unavailable';
    if (mode === 'only' && (!migrationReady(rows) || !verified(job, rows))) return 'Review a pilot for every enabled model routine first';
    if (rows.some(r => r.jobId === job.id && r.state === 'pending')) return 'Review the previous draft first';
    if (rows.filter(r => r.state === 'pending').length >= MAX_PENDING) return 'Review queue full';
    const recent = rows.filter(r => r.at >= now() - DAY);
    if (recent.length >= 24 || recent.filter(r => r.jobId === job.id).length >= grant.maxStarts) return 'Rolling start limit reached';
    return '';
  }
  function describe() {
    const rows = read();
    return { mode, connected:mode !== 'off' && connected(), busy, migrationReady:migrationReady(rows),
      routines:jobs().map(j => {
        const g = grants.get(j.id);
        return { jobId:j.id, name:j.name, agentId:j.agentId, fingerprint:fingerprint(j), eligible:!!eligible(j),
          runtime:selected(j) ? (g?.runtime || 'blocked') : (j.noAgent ? 'script' : 'switchyard'),
          model:g?.model, kind:g?.kind, expiresAt:g?.expiresAt, maxStarts:g?.maxStarts, verified:verified(j,rows),
          reason:selected(j) ? block(j, g, rows) : '' };
      }),
      reviews:rows.filter((r,i) => i < 20 || r.state === 'pending').map(({ text, ...r }) => r) };
  }
  function review(id, decision) {
    const rows = read();
    const row = rows.find(x => x.runId === id);
    if (!row) throw Error('Unknown review.');
    if (decision !== undefined) {
      if (row.state !== 'pending' || !['keep','discard'].includes(decision)) throw Error('Review already settled or invalid decision.');
      row.state = decision === 'keep' ? 'kept' : 'discarded';
      if (decision === 'discard') delete row.text;
      row.decidedAt = now();
      save(rows);
    }
    return row;
  }
  async function run(o, { emit, record, active, remaining }) {
    const { agentId, streamId, runId, cronJobId } = o;
    const grant = grants.get(cronJobId);
    const job = jobs().find(j => j.id === cronJobId);
    const id = { agentId, streamId, runId, cronJobId, startedAt:now(), surface:'autonomous', trigger:'schedule',
      harness:grant?.runtime || 'blocked', provider:'isolated', model:grant?.model || 'unavailable',
      requestedModel:grant?.model || '', telemetry:'worker' };
    const say = (type, data) => emit(type, { agentId, runId, ...data });
    let reason = 'error', message = '', reserved = false, result = null, reviewId;
    say('agent.run.start', id);
    try {
      const rows = read();
      message = block(job, grant, rows);
      if (message) throw Error();
      if (busy || !active() || o.signal.aborted || remaining() < RESERVED || !job.enabled ||
          job.agentId !== agentId || o.surface !== 'autonomous' || o.trigger !== 'schedule' ||
          o.messages?.length !== 1 || o.messages[0]?.content !== job.prompt || redact(job.prompt) !== job.prompt ||
          o.cronScript || o.unattendedGrants?.length || o.workdir || o.runsLine || o.initialTaint ||
          rows.some(r => r.runId === runId || (o.idempotencyScope && r.scope === o.idempotencyScope))) {
        message = 'Worker admission paused. Check the schedule, budget and previous attempt.';
        throw Error();
      }
      // Persist the full reservation BEFORE contacting a process. On crash,
      // cancellation or missing usage this conservatively holds for 24 hours.
      save([{ runId, jobId:job.id, agentId, at:id.startedAt, scope:o.idempotencyScope || '',
        name:job.name, runtime:grant.runtime, model:grant.model, fingerprint:grant.fingerprint, state:'reserved' }, ...rows]);
      busy = reserved = true;
      result = await exchange({ runtime:grant.runtime, model:grant.model, prompt:job.prompt },
        secret(grant), { signal:o.signal });
      if (o.signal.aborted || !active() || Date.parse(grant.expiresAt) <= now() ||
          !jobs().some(j => j.enabled && eligible(j) && fingerprint(j) === grant.fingerprint)) throw Error();
      const current = read();
      const pending = current.find(r => r.runId === runId && r.state === 'reserved');
      pending.state = 'pending';
      pending.text = redact(result.text);
      save(current);
      reviewId = runId;
      // No proposal content or file is forwarded into cron, a downstream
      // chain, transcript, tool, notifier or agent context.
      say('agent.token', { delta:'Draft awaiting human review in Runtimes.' });
      reason = 'done';
    } catch {
      if (o.signal.aborted) reason = 'cancelled';
      else say('agent.run.error', { message:message || 'Isolated draft failed. Review the worker and provider settings.', transient:false });
      if (reserved) {
        try {
          const current = read(), item = current.find(r => r.runId === runId && r.state === 'reserved');
          if (item) { item.state = reason; save(current); }
        } catch { /* Keep the reservation if saving the terminal status failed. */ }
      }
    } finally {
      if (reserved) busy = false;
      const endedAt = now();
      const end = { reason, turns:reserved ? 1 : 0, tokens:result?.tokens || 0, usd:0, unpriced:reserved,
        usageMissing:reserved && !result?.tokens, spendUnknown:reserved, reviewId, reportedModel:result?.reportedModel || '' };
      say('agent.run.end', end);
      record({ ...id, ...end, title:job?.name || 'Worker draft', endedAt, durationMs:endedAt-id.startedAt });
    }
    return { reason, text:'' };
  }
  function canClaim(job) {
    if (!selected(job)) return true;
    if (busy || !job.enabled) return false;
    try { return !block(job, grants.get(job.id), read()); }
    catch { return false; }
  }
  return { selected, canClaim, describe, review, charges, run, mode, dropAgent };
}
module.exports = { makeWorkers, fingerprint, eligible, parsePolicy, RESERVED };
