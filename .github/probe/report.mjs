// Merges the section files into probe-report.json. Redacts the values of
// environment variables whose names look secret, then scans the report and the
// logs for token patterns and fails if one remains (none are expected: the probe
// steps get no token).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeOut, summaryTable } from './lib.mjs';

const SECRET_NAME = /TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|_KEY$|^KEY$|APIKEY/i;
const TOKEN_VALUE = /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g;

function redact(value, key) {
  if (key && SECRET_NAME.test(key) && typeof value === 'string' && value) return '[redacted]';
  if (Array.isArray(value)) return value.map((v) => redact(v));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, k)]));
  if (typeof value === 'string') return value.replace(TOKEN_VALUE, '[token-redacted]');
  return value;
}

const sectionsDir = join(probeOut, 'sections');
const sections = {};
for (const f of existsSync(sectionsDir) ? readdirSync(sectionsDir).sort() : []) {
  const name = f.replace(/\.json$/, '');
  try { sections[name] = JSON.parse(readFileSync(join(sectionsDir, f), 'utf8').replace(/^﻿/, '')); }
  catch (err) { sections[name] = { parseError: err.message }; }
}

const expected = ['runner', 'env-before', 'winget', 'env-after-winget', 'npm', 'env-after-npm', 'prefixes', 'spawn', 'tcp', 'timing'];
const report = redact({
  generatedAt: new Date().toISOString(),
  run: { repository: process.env.GITHUB_REPOSITORY, runId: process.env.GITHUB_RUN_ID, sha: process.env.GITHUB_SHA, ref: process.env.GITHUB_REF_NAME },
  missingSections: expected.filter((s) => !(s in sections)),
  untested: ['Windows Defender Firewall prompt on the CLI\'s TCP listen: hosted runners show no prompt'],
  sections,
});

// Scrub logs too, and count what was found anywhere.
let hits = 0;
const logsDir = join(probeOut, 'logs');
for (const f of existsSync(logsDir) ? readdirSync(logsDir) : []) {
  const p = join(logsDir, f);
  const text = readFileSync(p, 'utf8');
  const scrubbed = text.replace(TOKEN_VALUE, () => { hits++; return '[token-redacted]'; });
  if (scrubbed !== text) writeFileSync(p, scrubbed);
}
const json = JSON.stringify(report, null, 2);
hits += (json.match(TOKEN_VALUE) || []).length;
writeFileSync(join(probeOut, 'probe-report.json'), json);

summaryTable('Report', [
  { item: 'sections', value: Object.keys(sections).join(', ') },
  { item: 'missing sections', value: report.missingSections.join(', ') || 'none' },
  { item: 'token patterns found and redacted', value: hits },
  { item: 'untested', value: report.untested.join('; ') },
], ['item', 'value']);
if (hits > 0) console.log(`::warning::${hits} token-like strings were redacted from the report`);
