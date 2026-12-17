'use strict';

const { summarize } = require('./operations-review');
const { timestamp, findings, fromFire, verified, runtime, guidance } = require('./operations-reports');

const array = x => Array.isArray(x) ? x : [];
const text = (x, max = 140) => typeof x === 'string' ? x.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, max) : '';
const newest = (a, b) => b.at - a.at;
const count = n => Number.isFinite(n) && n >= 0 ? n : null;

// A tee on the host's existing validated run boundary. Only hold the names of
// currently open calls. Parallel calls can close in a different order.
function liveTools(notify, now = Date.now) {
  const active = new Map();
  let timer;
  function invalidate() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      try { notify({ at: now() }); } catch (_) { /* a disconnected UI cannot stop a run */ }
    }, 200);
    timer.unref?.();
  }
  function observe(name, payload, provider) {
    const id = payload?.runId;
    if (!id) return;
    if (name === 'agent.run.start') {
      if (active.size >= 512) active.delete(active.keys().next().value);
      active.set(id, {
        model: text(payload.model), harness: text(payload.harness) || 'switchyard',
        provider: text(payload.provider || provider), calls: new Map()
      });
    } else if (name === 'agent.run.end') {
      active.delete(id);
    } else if (name === 'agent.tool_call' || name === 'agent.tool_result') {
      const calls = active.get(id)?.calls;
      if (!calls || !payload.callId) return;
      if (name === 'agent.tool_result') calls.delete(payload.callId);
      else {
        if (calls.size >= 100) calls.delete(calls.keys().next().value);
        calls.set(payload.callId, { tool: text(payload.name, 80), toolAt: now() });
      }
    } else return;
    invalidate();
  }
  function tee(emit, provider) {
    return (name, payload) => {
      try { observe(name, payload, provider); } catch (_) { /* diagnostics never gate execution */ }
      return emit(name, payload);
    };
  }
  function get(runId) {
    const row = active.get(runId);
    if (!row) return {};
    return { model: row.model, harness: row.harness, provider: row.provider, ...Array.from(row.calls.values()).at(-1) };
  }
  return { get, tee, invalidate };
}

const LABELS = {
  'halt': 'Emergency stop', 'posture': 'Unattended work disabled',
  'present': 'Waiting for inactivity', 'leash': 'Daily cycle limit reached',
  'cooldown': 'Between cycles', 'concurrency': 'Agent already working', 'in-flight': 'Cycle in progress',
  'awaiting-verdict': 'Workshop decision pending', 'unattended-rail': 'Rolling token limit reached',
  'research-evidence': 'Waiting for new research evidence',
  'concurrency-cap': 'Waiting for a free slot', 'no-capability': 'Missing capability',
  'paused': 'Routine paused', 'stale-fast-forward': 'Missed scheduled time',
  'lease-reclaim': 'Expired run lease', 'schedule': 'Scheduled attempt',
  'window-reserve': 'Provider usage reserve', 'readiness': 'More context needed',
  'routing-held': 'Routing needs review', 'budget': 'Spending limit reached',
  'spend-unknown': 'Spend history unavailable', 'no-provider': 'Provider unavailable',
  'precheck-error': 'Readiness check unavailable', 'persist-failed': 'Unable to record the cycle'
};

function describeNight(n, gates, rail, now) {
  const constraints = [];
  const seen = new Set();
  function add(id, until, detail) {
    if (!id || seen.has(id)) return;
    seen.add(id);
    constraints.push({ id, label: LABELS[id] || 'Night Shift on hold', detail: text(detail, 200),
      until: until > now ? until : null, active: true });
  }
  const used = count(n.beatsUsedToday), limit = count(n.leashPerDay);
  if (n.halted) add('halt', null, 'Only an explicit operator action can resume automation.');
  if (gates.enabled === false) add('posture', null, 'Review the autonomy settings.');
  if (n.away === false) add('present', n.awayAt, 'Interaction restarts the idle timer.');
  if (limit !== null && used >= limit) add('leash', n.leashResetsAt, 'This allowance is shared across the workspace.');
  if (n.nextEligibleAt > now) add('cooldown', n.nextEligibleAt, 'Minimum interval between cycles.');
  if (n.inFlight) add('in-flight');
  if (gates.busy) add('concurrency');
  if (gates.applies && rail.liftsAt > now) add('unattended-rail', rail.liftsAt, 'Weighted usage over the last 24 hours. This is separate from the daily cycle count.');
  if (gates.window) {
    const w = gates.window;
    add('window-reserve', w.resetsAt, Number.isFinite(w.usedPct)
      ? [text(w.provider), text(w.window), w.usedPct + '% used at the last reading'].filter(Boolean).join(' · ') : '');
  }
  if (gates.waiting) add('awaiting-verdict', null, gates.waiting);
  if (gates.routing) add('routing-held');
  if (gates.spend) add(gates.spend);
  if (gates.missingProvider) add('no-provider');
  if (n.readiness && n.readiness.tier !== 'hot') add('readiness');
  if (n.researchHold) add('research-evidence', null, n.researchHold);
  if (n.binding) add(n.binding, n.hold?.why?.liftsAt || n.hold?.why?.resetsAt, n.waitingOn?.title);
  // This is eligibility if no other work starts, never a promise of a run.
  const earliest = n.active && !constraints.some(c => !c.until) ? Math.max(now, ...constraints.map(c => c.until)) : null;
  return { constraints, night: {
    active: n.active ?? null, away: n.away ?? null, binding: n.binding ?? null,
    used, limit, resetsAt: timestamp(n.leashResetsAt), awayAt: timestamp(n.awayAt),
    nextEligibleAt: earliest, focus: text(n.focus?.label), halted: n.halted ?? null,
    inFlight: n.inFlight ?? null, mode: text(n.buildMode), tokensPerBeat: count(n.tokensPerBeat?.tokens)
  } };
}

function verifiedOutcomes(journey, quests, runs = []) {
  const byQuest = new Map(quests.map(q => [q.id, q]));
  const seen = new Set(), out = [];
  for (const item of array(journey?.outcomes)) {
    if (!item?.sourceId || seen.has(item.sourceId) || !item.evidence || !timestamp(item.at)) continue;
    if (!['commander-confirmed', 'harness-contract'].includes(item.verifiedBy)) continue;
    const q = byQuest.get(item.questId);
    seen.add(item.sourceId);
    out.push({ id: text(item.sourceId), kind: text(item.kind), at: item.at, agentId: text(item.agentId),
      runId: text(q?.attest?.runId || q?.runId), title: text(item.title), verifiedBy: item.verifiedBy });
  }
  // The run store validates the host's non-serializable assessment authority.
  // Never credit the same run twice when its quest is already in the journey.
  const credited = new Set(out.map(r => r.runId).filter(Boolean));
  for (const row of runs) {
    if (!row.runId || row.internal || credited.has(row.runId) || !verified(row) ||
        findings(row,row.deliveryText,row.outcome).result!=='verified') continue;
    credited.add(row.runId);
    out.push({ id: 'run:' + text(row.runId), kind: 'run', at: timestamp(row.endedAt || row.ts),
      agentId: text(row.agentId), runId: text(row.runId), title: text(row.deliverable?.title) || 'Completion checks passed',
      verifiedBy: 'harness-contract' });
  }
  return out.sort(newest);
}

function reportsFor(jobs, runs) {
  const byId = new Map(runs.map(r => [r.runId, r]));
  return jobs.filter(j => j?.lastRunId && j.lastRunAt).map(j => {
    const saved = j.operationsReport;
    const report = saved?.runId === j.lastRunId && saved.jobId === j.id
      ? saved : fromFire(j, byId.get(j.lastRunId));
    return {
      id: text(report.id, 240), jobId: text(j.id), runId: text(j.lastRunId), agentId: text(report.agentId),
      at: timestamp(report.at), title: text(j.name), execution: text(report.execution, 30),
      ...runtime(report.runtime || byId.get(j.lastRunId)),
      result: text(report.result, 30), summary: text(report.summary, 240),
      evidence: array(report.evidence).slice(0, 8).map(e => ({ kind: text(e.kind, 40), label: text(e.label) })),
      blockers: array(report.blockers).slice(0, 8).map(b => text(b)),
      guidance: guidance(j, report)
    };
  }).sort(newest).slice(0, 100);
}

function runEvent(row, report) {
  const source = row.cronJobId || report ? 'routine' : /^nightshift-/.test(row.streamId) ? 'nightshift'
    : /^loop-/.test(row.streamId) ? 'loop' : text(row.surface, 32) || 'run';
  const status = report || findings(row, row.deliveryText, row.outcome);
  const duplicates = array(row.toolTrace).filter(t => Number.isSafeInteger(t?.duplicatesSuppressed) && t.duplicatesSuppressed > 0);
  const suppressed = duplicates.reduce((n, t) => n + t.duplicatesSuppressed, 0);
  // Do not echo a prompt (run.title), answer, raw command or transcript here.
  const title = report?.title || text(row.deliverable?.title) ||
    (source === 'nightshift' ? 'Night Shift' : source === 'loop' ? 'Goal loop' : source === 'routine' ? 'Scheduled routine' : 'Agent run');
  return {
    id: 'run:' + row.runId, kind: 'run', at: timestamp(row.endedAt || row.ts), startedAt: timestamp(row.startedAt),
    runId: text(row.runId), agentId: text(row.agentId), streamId: text(row.streamId, 180),
    ...(source === 'routine' ? { jobId: text(row.cronJobId || report?.jobId) } : {}),
    source, title, detail: status.summary, execution: text(report?.execution || row.outcome, 32),
    result: status.result, evidence: status.evidence, blockers: status.blockers,
    guidance: report?.agentId === (row.agentId || 'agent') ? report.guidance : [],
    ...(suppressed ? { suppressed, malformedRepeat: duplicates.some(t => t.summary === 'invalid-arguments') } : {}),
    ...runtime(row)
  };
}

function cause(binding) {
  return Object.hasOwn(LABELS, binding) ? LABELS[binding] : 'Automation hold';
}

function routineStatus(jobs, decisions) {
  const previous = new Map();
  for (const d of decisions) {
    if (d.source !== 'cron' || !d.jobId || !['fire','skip','defer'].includes(d.kind)) continue;
    if (!previous.has(d.jobId) || previous.get(d.jobId).ts < d.ts) previous.set(d.jobId, d);
  }
  return jobs.map(j => {
    const last = previous.get(j.id);
    const runAt = timestamp(j.lastRunAt);
    const holdAt = timestamp(j.lastHold?.at);
    const deliveredAt = timestamp(j.lastDeliveryOk === true ? j.lastDeliveryAt : j.lastSuccessfulDeliveryAt);
    let attempt = runAt ? { at: runAt, execution: text(j.lastOutcome || j.lastStatus, 30) || 'unknown' } : null;
    if (holdAt && holdAt >= runAt) {
      attempt = { at: holdAt, execution: j.schedule?.kind === 'once' ? 'held' : 'skipped', reason: cause(j.lastHold.binding) };
    }
    if (last && last.ts >= (attempt?.at || 0)) {
      if (last.kind !== 'fire') {
        attempt = { at: last.ts, execution: last.kind === 'defer' ? 'deferred' :
          j.schedule?.kind === 'once' && j.lastHold ? 'held' : 'skipped', reason: cause(last.binding) };
      } else if (last.runId !== j.lastRunId) {
        attempt = { at: last.ts, execution: 'started' };
      }
    }
    return { id: text(j.id), title: text(j.name), agentId: text(j.agentId || 'agent'), attempt, deliveredAt,
      deliveryFailed: j.lastDeliveryOk === false, nextAt: timestamp(j.nextFireAt) };
  });
}

// The ledger's binding identifies the mechanism for *every* decision. A
// successful scheduled or manual fire has one too. Only negative decisions
// indicate a wait, and an expired wait belongs in history, not current issues.
function decisionEvents(decisions, constraints, routines, now, unknown) {
  const events = [], groups = new Map(), released = new Set();
  const jobs = new Map(routines.map(r => [r.id, r]));
  for (const e of decisions.slice().sort((a,b) => b.ts - a.ts)) {
    if (e.ts < now - 86400000 || e.ts > now || !(e.source === 'nightshift' || e.binding)) continue;
    const code = e.binding || e.reason;
    const verdict = e.source === 'loop' && e.binding === 'commander';
    const wait = !verdict && ['skip', 'defer', 'decline'].includes(e.kind);
    if (e.source === 'nightshift' && e.detail?.phase === 'verdict' && e.runId) released.add(e.runId);
    if (e.source === 'loop' && e.kind === 'fire' && e.jobId) released.add('loop:' + e.jobId);
    const job = e.source === 'cron' ? jobs.get(e.jobId) : null;
    const until = timestamp(e.detail?.resetsAt || e.detail?.liftsAt);
    const expired = until && until <= now;
    const constraint = constraints.find(c => c.id === code);
    const resolved = wait && !!(expired ||
      (code === 'awaiting-verdict' && released.has(e.detail?.waitingRunId)) ||
      (e.source === 'loop' && released.has('loop:' + e.jobId)) ||
      (e.source === 'nightshift' && !unknown && (!constraint || (until && constraint.until !== until))) ||
      (job?.attempt && job.attempt.at > e.ts && !['skipped','deferred','held'].includes(job.attempt.execution)));
    const grouped = wait && JSON.stringify([e.source, e.jobId, e.agentId, e.runId, e.kind, code, until, e.detail?.waitingRunId]);
    if (grouped && groups.has(grouped)) {
      groups.get(grouped).repeats++;
      continue;
    }
    const label = e.kind === 'fire' ? (code === 'run-now' ? 'Manual start' : e.source === 'loop' ? 'Loop started' : 'Scheduled start')
      : verdict ? (e.kind === 'earn' ? 'Loop result accepted' : 'Loop result declined')
      : e.source === 'loop' && e.kind === 'act' ? 'Loop pass recorded'
      : e.source === 'loop' && code === 'paused' ? 'Loop paused'
      : wait ? cause(code) : ({
        'duplicate-backlog': 'Duplicate work skipped', 'duplicate-veto': 'Duplicate work reviewed',
        'approved': 'Workshop result accepted', 'denied': 'Workshop result declined',
        'built': 'Workshop output ready', 'delivered': 'Output delivered'
      })[code] || (e.kind === 'act' ? 'Cycle started' : 'Automation decision');
    const execution = e.kind === 'fire' ? 'started' : e.kind === 'defer' ? 'deferred'
      : e.kind === 'skip' || e.detail?.delivered === false ? 'skipped' : wait ? 'held' : 'recorded';
    const blocked = wait && !resolved && !['present','cooldown','in-flight','concurrency','posture'].includes(code);
    const event = {
      id: [e.source, e.ts, e.kind, code, e.runId || e.jobId || ''].join(':'),
      at: e.ts, kind: 'decision', agentId: text(e.agentId), runId: text(e.runId), source: text(e.source),
      title: job?.title ? job.title + ' · ' + label : label, detail: text(e.detail?.waitingOn || e.detail?.title),
      execution, result: blocked ? 'blocked' : 'unverified', evidence: [], resolved,
      ...(wait ? { repeats: 1, until } : {})
    };
    if (grouped) groups.set(grouped, event);
    events.push(event);
  }
  return events;
}

function savedBrief(decisions) {
  const entry = decisions.filter(e => e.source === 'cron' && e.kind === 'skip' && count(e.detail?.briefRuns) !== null)
    .sort((a, b) => b.ts - a.ts)[0];
  if (!entry) return null;
  const d = entry.detail;
  return { at: timestamp(entry.ts), jobId: text(entry.jobId), reason: cause(entry.binding),
    runs: count(d.briefRuns), succeeded: count(d.briefSucceeded), sampleLimited: d.briefLimited === true,
    calls: count(d.briefCalls), failedCalls: count(d.briefFailures), pausedLoops: count(d.briefLoops),
    sources: count(d.briefSources), missing: count(d.briefMissing), oldestAt: timestamp(d.briefOldest) };
}

function compose(snapshot) {
  const { now, live, schedule, runs, night, gates, rail, workshop, quests, journey, decisions, loops, unavailable } = snapshot;
  const reports = reportsFor(array(schedule.jobs), runs);
  const reportMap = new Map(reports.map(r => [r.runId, r]));
  const events = runs.slice(0, 100).map(r => runEvent(r, reportMap.get(r.runId)));
  const shown = new Set(events.map(e => e.runId));
  // Script-only routines have a real receipt without a model run.
  for (const item of reports) {
    if (item.at >= now - 86400000 && !shown.has(item.runId)) {
      events.push({ ...item, kind: 'routine', source: 'routine', detail: item.summary });
    }
  }
  const shift = describeNight(night, gates, rail, now);
  const routines = routineStatus(array(schedule.jobs), decisions);
  const unknown = ['night','gates','rail'].some(id => unavailable.includes(id));
  const history = decisionEvents(decisions, shift.constraints, routines, now, unknown);
  const timeline = events.concat(history).sort(newest).slice(0, 100);
  const counters = summarize(runs, loops, now);
  const recent = runs.slice(0, counters.sampleLimit);
  const usage = {
    since: counters.since, sampleLimited: counters.sampleLimited, tokens: counters.tokens,
    cachedTokens: recent.reduce((sum, r) => sum + (count(r.cachedTokens) || 0), 0),
    usd: !unavailable.includes('runs') && !counters.unmetered && recent.every(r => count(r.usd) !== null)
      ? recent.reduce((sum, r) => sum + r.usd, 0) : null,
    unmetered: counters.unmetered, runs: counters.runs, toolCalls: counters.calls, toolFailures: counters.failedCalls,
    weightedTokens: count(rail.tokens), weightedLimit: count(rail.limit), liftsAt: timestamp(rail.liftsAt)
  };
  if (unavailable.includes('runs')) {
    for (const k of ['tokens', 'cachedTokens', 'unmetered', 'runs', 'toolCalls', 'toolFailures']) usage[k] = null;
  }
  const scheduleHeld = schedule.scheduler?.held || schedule.halted || schedule.enabled === false;
  const nextWork = scheduleHeld ? [] : array(schedule.jobs)
    .filter(j => j.enabled && timestamp(j.nextFireAt))
    .map(j => ({ id: text(j.id), kind: 'routine', title: text(j.name), agentId: text(j.agentId || 'agent'),
      at: timestamp(j.nextFireAt) })).sort((a, b) => a.at - b.at).slice(0, 32);
  const active = array(live.runs).map(r => {
    const tools = snapshot.liveFor(r.runId);
    return { runId: text(r.runId), agentId: text(r.agentId), source: text(r.source), streamId: text(r.streamId, 180),
      startedAt: timestamp(r.startedAt), tool: text(tools.tool, 80), toolAt: timestamp(tools.toolAt),
      harness: text(tools.harness), model: text(tools.model), provider: text(tools.provider), stoppable: !!r.stoppable };
  });
  const approvals = array(live.prompts).map(p => ({
    id: text(p.promptId), kind: 'prompt', runId: text(p.runId), agentId: text(p.agentId),
    title: text(p.tool, 80) || 'Operator approval', at: timestamp(p.askedAt)
  })).concat(array(live.summons).map(p => ({
    id: text(p.requestId), kind: 'summon', runId: text(p.runId), agentId: text(p.agentId), title: 'Team request', at: null
  })));
  const outputs = workshop.slice(0, 80).map(w => ({
    id: text(w.id, 200), runId: text(w.runId), agentId: text(w.agentId), status: text(w.status, 30),
    placement: w.status === 'kept' && ['branch', 'saved'].includes(w.placement) ? w.placement : 'unknown',
    branch: text(w.branch, 100), commit: text(w.commit, 64), title: text(w.title), at: timestamp(w.updatedAt || w.createdAt)
  }));
  for (const w of outputs.filter(w => w.status === 'pending')) approvals.push({
    id: w.id, runId: w.runId, agentId: w.agentId, kind: 'workshop', title: w.title, at: w.at
  });
  const goals = quests.filter(q => q.status !== 'dismissed').map(q => {
    if (q.status === 'open' && q.attest && q.attest.confirmed == null) approvals.push({
      id: q.id, runId: text(q.attest.runId), agentId: text(q.attest.agentId), kind: 'quest',
      title: text(q.title), at: timestamp(q.attest.at)
    });
    return { id: text(q.id), title: text(q.title), status: text(q.status, 20), agentId: text(q.agentId),
      steps: array(q.steps).map(s => ({
        key: text(s.key, 40), label: text(s.label), status: s.done ? (s.verifiedAt ? 'verified' : 'reported') : 'pending',
        at: timestamp(s.verifiedAt || s.reportedAt)
      })) };
  });
  const health = {
    healthy: schedule.health?.healthy ?? null,
    scheduler: schedule.enabled == null ? null : scheduleHeld ? 'paused' : 'enabled',
    lastTickAt: timestamp(schedule.health?.lastTickAt)
  };
  return {
    schemaVersion: 1, at: now, active, timeline, approvals, workshop: outputs, usage,
    ...shift, nextWork, reports, routines, quests: goals, health, unavailable,
    localBrief: {
      succeeded: unavailable.includes('runs') ? null : counters.succeeded,
      pausedLoops: unavailable.includes('loops') ? null : counters.pausedLoops,
      blocked: unavailable.includes('schedule') ? null : reports.filter(r => r.result === 'blocked').length,
      partial: unavailable.includes('schedule') ? null : reports.filter(r => r.result === 'partial').length,
      verified: unavailable.includes('schedule') ? null : reports.filter(r => r.result === 'verified').length,
      unverified: unavailable.includes('schedule') ? null : reports.filter(r => r.result === 'unverified').length,
      oldestAt: timestamp(reports.at(-1)?.at)
    },
    savedBrief: savedBrief(decisions),
    queues: array(live.queues).map(q => ({ agentId: text(q.agentId), depth: count(q.depth) })),
    verified: verifiedOutcomes(journey, quests, runs),
    loops: loops.map(l => ({ id: text(l.id), title: text(l.name), agentId: text(l.agentId), state: text(l.state, 32),
      reason: text(l.stopReason, 200) }))
  };
}

// Each section fails independently. A missing source is explicitly unknown,
// and a failed read cannot turn completion or approval into a positive event.
async function read(deps) {
  const unavailable = [];
  const snapshot = { now: deps.now, unavailable, liveFor: deps.liveFor };
  await Promise.all(['live', 'schedule', 'runs', 'night', 'gates', 'rail', 'workshop', 'quests', 'journey', 'decisions', 'loops']
    .map(async name => {
      try { snapshot[name] = await deps[name](); }
      catch (_) {
        unavailable.push(name);
        snapshot[name] = ['runs', 'workshop', 'quests', 'decisions', 'loops'].includes(name) ? [] : {};
      }
    }));
  const result = compose(snapshot);
  if (['night', 'rail', 'gates'].some(id => unavailable.includes(id))) result.night.nextEligibleAt = null;
  return deps.redact(result);
}

module.exports = { read, liveTools, describeNight, verifiedOutcomes };
