// Shared helpers for the Node probe scripts (see common.ps1 for the layout).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const probeOut = process.env.PROBE_OUT || join(process.env.RUNNER_TEMP || '.', 'probe-out');
mkdirSync(join(probeOut, 'sections'), { recursive: true });
mkdirSync(join(probeOut, 'logs'), { recursive: true });

export function saveSection(name, data) {
  writeFileSync(join(probeOut, 'sections', `${name}.json`), JSON.stringify(data, null, 2));
}

export function saveLog(name, text) {
  writeFileSync(join(probeOut, 'logs', `${name}.log`), text);
}

function cell(v) {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'string' ? v : JSON.stringify(v);
  s = s.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  return s.length > 400 ? `${s.slice(0, 400)}…` : s;
}

export function summaryTable(title, rows, columns, note) {
  const lines = [`### ${title}`, ''];
  if (note) lines.push(note, '');
  if (!rows.length) lines.push('_No rows._');
  else {
    const cols = columns || Object.keys(rows[0]);
    lines.push(`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`);
    for (const r of rows) lines.push(`| ${cols.map((c) => cell(r[c])).join(' | ')} |`);
  }
  lines.push('', '');
  const text = lines.join('\n');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  else process.stdout.write(text);
}

export const firstLine = (s) => (s || '').split(/\r?\n/).find((l) => l.trim()) || '';
