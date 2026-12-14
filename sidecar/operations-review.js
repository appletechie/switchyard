'use strict';

const { unavailable } = require('./loopjob');

// Keep file names, tool arguments, source contents and user text out of the
// aggregate. Repeated writes are review signals, never proof of duplication.
function summarize(rows, loops, now = Date.now()) {
  const since = now - 86400000;
  const counts = {
    since, through: now, sampleLimit: 500, sampleLimited: rows.length > 500,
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
      if (t.name === 'web_search') {
        research = true;
        counts.searches++;
        if (/^engines throttled/i.test(t.summary)) counts.throttled++;
        if (!unavailable(t) && /^[1-9]\d* result/i.test(t.summary)) {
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
        if (unavailable(t)) counts.failedNavigations++;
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

module.exports = { summarize };
