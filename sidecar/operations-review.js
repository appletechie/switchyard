'use strict';

const { unavailable } = require('./loopjob');

// Keep file names, tool arguments, source contents and user text out of the
// aggregate. Repeated writes are review signals, never proof of duplication.
function summarize(rows, loops, now = Date.now(), startedAt = now) {
  const since = now - 86400000;
  const counts = {
    since, through: now, sampleLimit: 500, sampleLimited: rows.length > 500,
    sinceRestart: { since: Math.max(since, startedAt), searches: 0, searchesWithResults: 0, navigations: 0, failedNavigations: 0 },
    runs: 0, succeeded: 0, unmetered: 0, tokens: 0, durationMs: 0,
    calls: 0, failedCalls: 0, searches: 0, throttled: 0, searchesWithResults: 0,
    fetches: 0, unavailableFetches: 0, navigations: 0, failedNavigations: 0,
    explicitBlockers: 0, researchWithoutHits: 0, workshopRuns: 0, repeatedWorkshopFiles: 0,
    mostPassesOnOneFile: 0, pausedLoops: 0, dormantLoops: 0, blockedPasses: 0,
    runsByAgent: Object.create(null)
  };
  const paths = new Map();
  for (const r of rows.slice(0, 500)) {
    if (!r || !(r.ts >= since && r.ts <= now)) continue;
    counts.runs++;
    const id = /^[a-z0-9_-]{1,48}$/i.test(r.agentId || '') ? r.agentId : 'other';
    counts.runsByAgent[id] = (counts.runsByAgent[id] || 0) + 1;
    if (r.outcome === 'succeeded') counts.succeeded++;
    if (r.unmetered || r.unpriced || r.usageMissing || r.spendUnknown) counts.unmetered++;
    if (Number.isFinite(r.tokens)) counts.tokens += r.tokens;
    if (Number.isFinite(r.durationMs)) counts.durationMs += r.durationMs;
    if (/^\s*(?:\*\*)?BLOCKED(?:\*\*)?\s*:/im.test(r.deliveryText || '')) counts.explicitBlockers++;
    let research = false, hit = false;
    for (const t of r.toolTrace || []) {
      if (!t) continue;
      counts.calls++;
      if (t.ok === false || t.isError) counts.failedCalls++;
      const recent = (t.startedAt || r.startedAt || r.ts) >= counts.sinceRestart.since;
      if (t.name === 'web_search') {
        if (recent) counts.sinceRestart.searches++;
        research = true;
        counts.searches++;
        if (/^engines throttled/i.test(t.summary)) counts.throttled++;
        if (!unavailable(t) && /^[1-9]\d* result/i.test(t.summary)) {
          if (recent) counts.sinceRestart.searchesWithResults++;
          counts.searchesWithResults++;
          hit = true;
        }
      } else if (t.name === 'web_fetch') {
        research = true;
        counts.fetches++;
        if (unavailable(t)) counts.unavailableFetches++;
        else if (t.ok && /^[1-9]\d* chars/i.test(t.summary)) hit = true;
      } else if (t.name === 'browser_navigate') {
        counts.navigations++;
        if (recent) counts.sinceRestart.navigations++;
        if (unavailable(t)) {
          counts.failedNavigations++;
          if (recent) counts.sinceRestart.failedNavigations++;
        }
      }
    }
    if (research && !hit) counts.researchWithoutHits++;
    if (!String(r.streamId).startsWith('nightshift-act-')) continue;
    counts.workshopRuns++;
    const pass = new Set();
    for (const f of r.artifacts || []) {
      const match = /(?:^|\/)workshop\/[^/]+\/(.+)$/.exec(f && f.path);
      if (match && !/^(probe\.txt|readme\.md)$/i.test(match[1])) pass.add(match[1]);
    }
    for (const path of pass) paths.set(path, (paths.get(path) || 0) + 1);
  }
  for (const n of paths.values()) {
    if (n > 1) counts.repeatedWorkshopFiles++;
    counts.mostPassesOnOneFile = Math.max(counts.mostPassesOnOneFile, n);
  }
  for (const l of loops || []) {
    if (l.state === 'paused') counts.pausedLoops++;
    if (l.state === 'dormant') counts.dormantLoops++;
    for (const it of l.iterations || []) {
      const end = Date.parse(it.endedAt);
      if (it.outcome === 'blocked' && end >= since && end <= now) counts.blockedPasses++;
    }
  }
  return counts;
}

// Normal chains must wait for every dependency. The local review's job is to
// report missing inputs. Never make that exception for a privileged run.
function isReview(job) {
  return !!job && job.deliver === 'local' && !job.script && !job.noAgent &&
    !job.unattendedGrants?.length && String(job.prompt).includes('[operations-review]');
}

function inputFor(job, src, id, count, scrub, now = Date.now()) {
  const review = isReview(job);
  if (!src && !review) throw new Error('upstream routine ' + id + ' does not exist');
  const text = String(src?.lastOutput || '').trim();
  const missing = src?.lastStatus !== 'ok' || !text || text === '[SILENT]';
  if (!review) {
    if (missing) throw new Error('upstream routine ' + (src.name || id) + ' has no successful output');
    return scrub(String(src.lastOutput));
  }
  const date = Date.parse(src?.lastRunAt);
  if (src && !src.lastRunAt && !src.lastStatus) {
    const next = Date.parse(src.nextRunAt);
    return 'MISSING — no recorded run yet.' + (Number.isFinite(next) ? ' Next scheduled ' + new Date(next).toISOString() + '.' : '');
  }
  if (missing || !Number.isFinite(date) || date > now) return 'MISSING — no successful dated output. Report the gap.';
  const stamp = new Date(date).toISOString();
  if (now - date > 7 * 86400000) return 'STALE — last output ' + stamp + '. Excluded from the review.';
  // Share the 24k context allowance. One long report must not crowd out a
  // later failure. The host still wraps every block as untrusted data.
  const clean = scrub(text), cap = Math.floor(24000 / count) - 100;
  return 'Recorded ' + stamp + '\n' + clean.slice(0, cap) + (clean.length > cap ? '\n[truncated]' : '');
}

// A held local operator review can still leave a bounded receipt. The ledger
// accepts a shallow set of primitives. Never copy the prompt, upstream text,
// titles or free-form errors into it, or mark the routine itself as delivered.
function briefReceipt(job, jobs, review) {
  if (!isReview(job) || job.runsLine || !review) return {};
  const sources = Array.isArray(job.contextFrom) ? job.contextFrom : [];
  let missing = 0, oldest = null;
  for (const id of sources) {
    const src = jobs.find(j => j?.id === id);
    const at = Date.parse(src?.lastRunAt);
    const content = String(src?.lastOutput || '').trim();
    if (src?.lastStatus !== 'ok' || !Number.isFinite(at) || at > review.through ||
        !content || content === '[SILENT]' || review.through - at > 7 * 86400000) missing++;
    else oldest = oldest == null ? at : Math.min(oldest, at);
  }
  return {
    briefRuns: review.runs, briefSucceeded: review.succeeded, briefLimited: review.sampleLimited,
    briefCalls: review.calls, briefFailures: review.failedCalls, briefLoops: review.pausedLoops,
    briefSources: sources.length, briefMissing: missing, briefOldest: oldest
  };
}

module.exports = { summarize, isReview, inputFor, briefReceipt };
