'use strict';
// The report archive carries typed observations only. Private URLs, prose and
// tool arguments stay in the run's existing transcript.
const { createHash } = require('node:crypto');
const fingerprint = url => createHash('sha256').update(new URL(url).href).digest('hex');
const COSTS = ['fees', 'shipping', 'returns'];
const day = ms => new Date(ms).toISOString().slice(0, 10);

function findingsFor(text, receipts, at) {
  if (!Number.isFinite(at) || !receipts?.urls?.size) return [];
  const findings = [], seen = new Set();
  for (const line of text.slice(0, 32000).split(/\r?\n/)) {
    if (!line.startsWith('SY_FINDING ') || line.length > 1500 || findings.length >= 10) continue;
    try {
      const item = JSON.parse(line.slice(11));
      if (typeof item.source !== 'string') continue;
      const sourceId = fingerprint(item.source);
      const read = receipts.urls.get(sourceId);
      if (!read || !Number.isFinite(read.at) || read.at > at) continue;
      const field = item.field;
      const listing = item.listing;
      if (typeof listing !== 'string' || !/^(?:[a-f0-9]{64}|[1-9])$/.test(listing)) continue;
      const key = listing + '/' + field;
      if (seen.has(key)) continue;
      const confidence = ['low', 'medium', 'high'].includes(item.confidence) ? item.confidence : 'unknown';
      const result = { listing, field, source: read.label, sourceId, observed: day(read.at), confidence };
      if (field === 'sale' || COSTS.includes(field)) {
        if (listing.length !== 64 || typeof item.usd !== 'number' ||
            !/^\d{1,7}(?:\.\d{1,2})?$/.test(String(item.usd))) continue;
        result.cents = Math.round(item.usd * 100);
        if (field === 'sale') {
          if (!result.cents || typeof item.soldAt !== 'string' ||
              !/^\d{4}-\d\d-\d\d$/.test(item.soldAt) ||
              day(Date.parse(item.soldAt)) !== item.soldAt || item.soldAt > result.observed) continue;
          result.soldAt = item.soldAt;
        }
      } else if (!['observed', 'rejected'].includes(field)) continue;
      seen.add(key);
      findings.push(result);
    } catch { /* Malformed lines remain in the reply and cannot become evidence. */ }
  }
  return findings;
}

function history(jobs) {
  return jobs.flatMap(job => {
    const records = [job.operationsReport, ...(job.operationsHistory || [])];
    return records.filter(r => r && r.jobId === job.id && r.agentId === job.agentId)
      .map(r => ({ id:r.id, jobId:r.jobId, agentId:r.agentId, runId:r.runId, at:r.at,
        title:job.name, result:r.result, execution:r.execution, summary:r.summary,
        harness:r.runtime?.harness, model:r.runtime?.model, tool:r.runtime?.tool, tokens:r.runtime?.tokens,
        evidence:r.evidence, blockers:r.blockers, findings:r.findings || [] }));
  }).sort((a,b) => b.at - a.at);
}
module.exports = { fingerprint, findingsFor, history, COSTS };
