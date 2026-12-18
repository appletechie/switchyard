'use strict';

// A fire can finish successfully and still be blocked on evidence. Keep this
// projection out of the retry, delivery and approval decisions. Never preserve
// raw output, commands, URLs, model reasoning or tool arguments in this record.
const { fingerprint, findingsFor } = require('./research-findings');
const { unavailable } = require('./loopjob');
const { createHash } = require('node:crypto');

// A source is eligible for *review* only when the same routine both read
// the page and cited it. Never persist a full URL or a query string here.
function citation(value) {
  if (typeof value !== 'string' || value.length > 3000) return '';
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port ||
        !/^[a-z0-9.-]+\.[a-z]{2,24}$/.test(u.hostname) || /\.(?:local|internal|localhost|lan)$/.test(u.hostname)) return '';
    const scope = u.hostname + u.pathname.replace(/\/+$/, '');
    const digest = createHash('sha256').update(scope).digest('hex').slice(0, 16);
    return u.hostname.slice(0, 85) + ' · ' + digest;
  } catch (_) { return ''; }
}

function sourceReceipts() {
  const byRun = new Map();
  return {
    observe(runId, call, result, at = Date.now()) {
      if (!runId || !result?.ok || result.isError || call?.name !== 'web_fetch' ||
          !/^[1-9]\d* chars via /i.test(result.summary || '')) return;
      const label = citation(call.args?.url);
      if (!label) return;
      if (!byRun.has(runId)) {
        if (byRun.size >= 256) byRun.delete(byRun.keys().next().value);
        byRun.set(runId, new Set());
      }
      const reads = byRun.get(runId);
      if (reads.size >= 24 || reads.urls?.size >= 24) return;
      reads.add(label);
      // Ordinary citation labels intentionally ignore queries. A proposed
      // listing change needs an exact URL match, including the query.
      (reads.urls ??= new Map()).set(fingerprint(call.args.url), { label, at });
    },
    get(runId) { return byRun.get(runId); }
  };
}

function timestamp(value) {
  const ms = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}
const array = value => Array.isArray(value) ? value : [];
const blockedLine = /^\s*(?:[-*] )?(?:\*\*)?BLOCKED(?:\*\*)?\s*:/im;
const writeFailure = 'File write failed or was denied. Review the routine reply.';
function verified(row) {
  const proof = row?.completionEvidence;
  const checks = array(proof?.checks);
  return row?.outcome === 'succeeded' && proof?.completionVerdict === 'completed_verified'
    && proof.contract?.authority === 'commander' && checks.length > 0
    && checks.length === array(proof.contract.requirements).length
    && checks.every(c => c?.status === 'passed');
}

function findings(row, text, execution, sources) {
  const trace = array(row?.toolTrace).filter(Boolean);
  const reads = trace.filter(t => /^(web_search|web_fetch|browser_navigate|web_request)$/.test(t.name));
  const accessed = reads.filter(t => t.ok === true && !unavailable(t)).length;
  const writeDenied = trace.some(t => /^(?:fs_write|fs_append|fs_edit|fs_patch)$/.test(t.name) && unavailable(t));
  const failures = trace.filter(t => t.isError || t.ok === false).length;
  const count = array(row?.artifacts).length;
  const report = String(text || '').slice(0, 32000);
  const blocked = blockedLine.test(report);
  const held = /\bon hold\b|\bno (?:transactions|qualified (?:items|products|candidates))\b|\bqualified\*{0,2}\s*:\s*\*{0,2}\s*(?:0\b|none\b)/i.test(report);
  const evidence = [];
  const blockers = [];
  if (accessed) evidence.push({ kind: 'access', label: accessed + ' of ' + reads.length + ' web calls returned data' });
  if (sources?.size) {
    const cited = new Set((report.match(/https:\/\/[^\s<>"'()]+/gi) || [])
      .map(url => citation(url.replace(/[.,;:\]!*]+$/, ''))));
    for (const label of sources) {
      if (cited.has(label) && evidence.length < 6) evidence.push({ kind: 'citation', label });
    }
  }
  if (count) evidence.push({ kind: 'artifact', label: count + (count === 1 ? ' file recorded' : ' files recorded') });
  if (reads.length > accessed) blockers.push((reads.length - accessed) + ' web calls returned no usable data');
  if (writeDenied) blockers.push(writeFailure);
  if (blocked) blockers.push('The report identifies a blocker.');
  if (held) blockers.push('The report flags missing evidence or an item on hold.');
  if (execution && execution !== 'succeeded') blockers.push('The run did not finish successfully.');
  if (failures && !blockers.length) blockers.push('Some tool calls failed. Check the run history.');
  // A real, host-assessed postcondition proves its own task. A successful
  // verify.run or a file appearing is not sufficient for this verdict.
  const proven = execution === 'succeeded' && verified(row);
  if (proven) evidence.push({ kind: 'contract', label: 'All required completion checks passed' });
  const inaccessible = reads.length > 0 && accessed === 0 && !evidence.some(e=>e.kind==='citation');
  const result = inaccessible || blocked ? 'blocked' : proven ? 'verified'
    : evidence.some(e => e.kind === 'citation') && execution === 'succeeded' ? 'partial'
    : blockers.length ? (evidence.length && execution === 'succeeded' ? 'partial' : 'blocked')
      : 'unverified';
  const summary = result === 'verified' ? 'All required completion checks passed.'
    : blockers[0] || (count ? 'Files recorded. Verify the result.' : accessed ? 'Source data available for review.' : 'No verified outcome recorded.');
  return { result, summary, evidence, blockers };
}

// Read-time hints only. A failed fire can retain another fire's output.
// Treat the reply as untrusted, returning only fixed copy for recognized gaps.
function guidance(job, report) {
  const fire = job.lastFire;
  if (report.runId !== job.lastRunId || report.jobId !== job.id || report.agentId !== (job.agentId || 'agent') ||
      report.execution !== 'succeeded' || job.lastStatus !== 'ok' ||
      (job.lastOutcome && job.lastOutcome !== 'succeeded') ||
      (fire && (fire.runId !== report.runId || (fire.outcome && fire.outcome !== 'succeeded'))) ||
      !['blocked', 'partial'].includes(report.result)) return [];

  const lines = typeof job.lastOutput === 'string'
    ? job.lastOutput.slice(0, 32000).split(/[\r\n\u2028\u2029]+/).filter(line => blockedLine.test(line)) : [];
  const mentions = pattern => lines.some(line => pattern.test(line));
  const hints = [];
  if (mentions(/\b(?:acquisition|buy|purchase|asking|retail) (?:price|cost)|\b(?:no|missing|unavailable) (?:live )?price\b/i))
    hints.push('Verify the current asking price for the exact item and record the listing URL and observation date.');
  if (mentions(/\b(?:bot wall|captcha|access denied|403|429|rate limit|sign[- ]in required)\b/i))
    hints.push('Use another permitted public source. Leave the item on hold if access is restricted.');
  if (mentions(/\b(?:lane ceiling|spending cap|budget|spend limit)\b/i))
    hints.push('Check remaining lane funds in Finance. Exclude candidates that exceed the limit.');
  if (mentions(/\b(?:expired|stale|undated|outdated|evidence|sold (?:comps?|comparisons?|comparables?))\b/i))
    hints.push('Verify a dated source for the exact item. Replace missing or outdated evidence before review.');
  if (mentions(/\bno transactions (?:logged|recorded)\b/i))
    hints.push('Check the private ledger for missing transactions. Keep realized profit unconfirmed until you reconcile the records.');
  if (mentions(/\b(?:supplier|wholesale)\b/i))
    hints.push('Verify a current supplier quote for the correct quantity and destination, including delivery and duties.');
  if (array(report.blockers).includes(writeFailure))
    hints.push(job.operationsReport === report
      ? 'Switchyard saved the report. Check the routine reply for the missing file contents.'
      : 'Check the routine reply for the missing file contents.');
  if (!hints.length && array(report.blockers).some(s => /web calls returned no usable data/.test(s)))
    hints.push('Check the failed sources in the routine reply. Try a permitted primary source before repeating the work.');
  if (!hints.length && array(report.blockers).includes('The report flags missing evidence or an item on hold.'))
    hints.push('Check the routine reply for missing inputs. Verify the dated evidence before crediting an assignment.');
  return hints;
}

function runtime(row) {
  if (!row) return {};
  const text = (v, max = 140) => typeof v === 'string' ? v.slice(0, max) : '';
  const count = v => Number.isFinite(v) && v >= 0 ? v : null;
  const harness = text(row.harness) || (row.provider === 'external' || /^external\//.test(row.provider)
    ? text(row.provider?.split('/')[1] || row.model?.split('/')[1]) || 'external' : 'switchyard');
  return {
    harness, provider: text(row.provider), requestedModel: text(row.requestedModel),
    reportedModel: text(row.reportedModel), model: text(row.reportedModel || row.model),
    telemetry: text(row.telemetry), tool: text(array(row.toolTrace).at(-1)?.name || row.tool, 80),
    tokens: count(row.tokens), cachedTokens: count(row.cachedTokens),
    unmetered: !!(row.unmetered || row.unpriced || row.usageMissing || row.spendUnknown)
  };
}

function fromFire(job, row, sources) {
  // Failed jobs retain the previous successful lastOutput. Never attach it
  // to the failure or borrow a newer entry run's evidence.
  const execution = job.lastOutcome || job.lastFire?.outcome || (job.lastStatus === 'ok' ? 'succeeded' : 'failed');
  const source = row?.runId === job.lastRunId && (row.agentId || 'agent') === (job.agentId || 'agent') ? row : null;
  return {
    id: 'routine:' + job.id + ':' + job.lastRunId,
    jobId: job.id, runId: job.lastRunId, agentId: job.agentId || 'agent',
    at: timestamp(job.lastRunAt), execution, runtime: source ? runtime(source) : null,
    ...findings(source, execution === 'succeeded' && job.lastStatus === 'ok' ? job.lastOutput : '', execution, sources)
  };
}

// Store the latest structured result atomically with the scheduler's existing
// receipt. This works when the specialist cannot write to the filesystem, and
// respects the same cleanup, restore, lock, and retention rules as the job.
function withReports(jobs, recentRows, sources) {
  const changed = jobs.filter(j => j?.lastRunId && j.lastRunAt && j.lastRunId !== j.operationsReport?.runId);
  if (!changed.length) return jobs;
  const pending = new Set(changed);
  const rows = new Map(recentRows().map(r => [r.runId, r]));
  return jobs.map(j => {
    if(!pending.has(j))return j;
    const report=fromFire(j, rows.get(j.lastRunId), sources?.get(j.lastRunId));
    const previous=j.operationsReport;
    if (report.execution === 'succeeded' && j.lastStatus === 'ok' && rows.get(j.lastRunId)?.outcome === 'succeeded' &&
        rows.get(j.lastRunId)?.cronJobId === j.id &&
        rows.get(j.lastRunId)?.agentId === report.agentId) {
      const items = findingsFor(j.lastOutput || '', sources?.get(j.lastRunId), report.at);
      if (items.length) {
        report.findings = items;
        // A blocked lead need not invalidate a separate, sourced observation.
        // No observation can complete a mission without operator review.
        if (report.result !== 'verified') report.result = 'partial';
        report.summary = items.length + ' sourced observation' + (items.length === 1 ? '' : 's') + ' for review.';
      }
    }
    const citations=r=>array(r.evidence).filter(e=>e.kind==='citation').map(e=>e.label).sort().join('\n');
    if(previous && previous.agentId===report.agentId && previous.jobId===report.jobId &&
      previous.result===report.result && report.result!=='verified' &&
      (citations(report) || report.result==='blocked') && citations(previous)===citations(report) &&
      report.summary===previous.summary) {
      report.blockers.push(citations(report)
        ? 'Same sources as the previous report. Compare an independent source before repeating this search.'
        : 'The previous attempt hit this blocker too. Check source access or change the research brief.');
    }
    const history = [previous, ...(j.operationsHistory || [])].filter(r =>
      r && r.agentId === report.agentId && r.jobId === report.jobId && r.runId !== report.runId).slice(0, 12);
    return {...j, operationsReport:report, operationsHistory:history};
  });
}

module.exports = { timestamp, findings, fromFire, withReports, verified, sourceReceipts, runtime, citation, guidance };
