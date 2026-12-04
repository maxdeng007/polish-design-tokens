/**
 * report.js — generate a self-contained HTML report from an AuditReport.
 *
 * Produces a single HTML file with inline CSS and JS — no external
 * dependencies. Findings are rendered as color-coded cards by severity.
 * Judgmental findings that map to simple decisions (orphan → delete,
 * duplicate-value → alias) get checkboxes; checking them and clicking
 * "Download decisions.json" generates a file ready for `polish confirm`.
 */

import { POLISH_REPORT_GENERATOR, POLISH_REPORT_MARKER } from './lib/artifacts.js';
import { getFindingMeta, isAutoFixable } from './findings.js';

let reportGroupCounter = 0;

/** Which human role should handle a finding. */
function decisionRole(finding) {
  if (isAutoFixable(finding)) return 'auto';
  if (finding.severity === 'error') return 'engineering';
  return 'design';
}

/** Escape HTML special characters to prevent injection. */
function esc(text) {
  if (text == null) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** True when the value is a CSS hex color (#rgb, #rrggbb, #rrggbbaa). */
function isHexColor(value) {
  return typeof value === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value.trim());
}

/** Build the decisions.json entry for a single evidence item, or null if none. */
function decisionFor(finding, ev) {
  if (finding.id === 'orphan' && ev.name) {
    return JSON.stringify({ action: 'delete', token: ev.name });
  }
  if (finding.id === 'duplicate-value' && ev.primary && ev.secondary) {
    return JSON.stringify({ action: 'alias', from: ev.secondary, to: ev.primary });
  }
  return null;
}

/** Build the label for a decision checkbox. */
function decisionLabel(finding, ev) {
  if (finding.id === 'orphan') {
    return `Delete ${ev.name}`;
  }
  if (finding.id === 'duplicate-value') {
    return `Alias ${ev.secondary} → ${ev.primary}`;
  }
  return '';
}

/** Render a single evidence item as a list row. */
function renderEvidence(ev) {
  const parts = [];
  if (ev.file) {
    const loc = ev.line ? `${ev.file}:${ev.line}` : ev.file;
    parts.push(`<code>${esc(loc)}</code>`);
  }
  if (ev.value != null) {
    const swatch = isHexColor(ev.value)
      ? `<span class="swatch" style="background:${esc(ev.value)}"></span>`
      : '';
    parts.push(`${swatch} value <code>${esc(ev.value)}</code>`);
  }
  if (ev.names) {
    parts.push(`tokens ${esc(ev.names.join(' = '))}`);
  }
  if (Array.isArray(ev.files) && ev.files.length) {
    parts.push(ev.files.map(f => {
      const lines = Array.isArray(f.lines) ? f.lines.join(',') : '';
      return `<code>${esc(f.file)}${lines ? ':' + esc(lines) : ''}</code>`;
    }).join(' '));
  }
  if (ev.primary && ev.secondary) {
    parts.push(`${esc(ev.primary)} ← ${esc(ev.secondary)}`);
  }
  if (ev.count != null) {
    parts.push(`count ${esc(ev.count)}`);
  }
  if (ev.declarations != null) {
    parts.push(`declarations ${esc(ev.declarations)}`);
  }
  if (ev.scopes && ev.scopes.length) {
    parts.push(`scopes ${esc(ev.scopes.join(', '))}`);
  }
  if (!parts.length) return '';
  return `<div class="evidence-row">${parts.join(' · ')}</div>`;
}

/** Render a single finding card. */
function renderFinding(finding) {
  const isMechanical = isAutoFixable(finding);
  const sevClass = finding.severity || 'info';

  const header = `
    <div class="card-header">
      <span class="badge severity-${esc(sevClass)}">${esc(sevClass)}</span>
      <span class="finding-id">${esc(finding.id)}</span>
      ${isMechanical ? '<span class="badge mechanical">auto-fixable</span>' : ''}
    </div>`;

  const title = `<h3 class="card-title">${esc(finding.title || finding.id)}</h3>`;

  const detail = finding.detail
    ? `<p class="card-detail">${esc(finding.detail)}</p>`
    : '';

  const evidenceHtml = (finding.evidence || [])
    .map(ev => renderEvidence(ev))
    .filter(Boolean)
    .join('\n');
  const evidence = evidenceHtml
    ? `<div class="evidence">${evidenceHtml}</div>`
    : '';

  const suggestion = finding.suggestion
    ? `<p class="card-suggestion"><strong>Suggestion:</strong> ${esc(finding.suggestion)}</p>`
    : '';

  const meta = getFindingMeta(finding.id);
  const guidance = meta
    ? `<details class="guidance">
        <summary>Why this matters / how to decide</summary>
        <p>${esc(meta.why)}</p>
        <p>${esc(meta.fix)}</p>
      </details>`
    : '';

  // Build decision checkboxes for findings that map to simple decisions.
  // Duplicate-value groups also get a canonical-token selector; changing it
  // updates every alias checkbox in that group before decisions.json is read.
  const decisions = [];
  const canonicalGroups = new Map();
  for (const ev of finding.evidence || []) {
    const dec = decisionFor(finding, ev);
    if (!dec) continue;
    const file = ev.secondaryFile || ev.file || '';
    const line = ev.secondaryLine || ev.line || '';
    const loc = file && line ? `${file}:${line}` : file || '';

    let labelHtml = esc(decisionLabel(finding, ev));
    let groupAttr = '';
    if (finding.id === 'duplicate-value' && Array.isArray(ev.names) && ev.names.length > 1) {
      const key = `${ev.value || ''}|${ev.names.join('|')}`;
      if (!canonicalGroups.has(key)) {
        const id = `dup-${++reportGroupCounter}`;
        canonicalGroups.set(key, { id, names: ev.names, primary: ev.primary });
        const options = ev.names.map(name =>
          `<option value="${esc(name)}"${name === ev.primary ? ' selected' : ''}>${esc(name)}</option>`
        ).join('');
        decisions.push(`
        <div class="canonical-picker">
          <label>Canonical token for <code>${esc(ev.value || 'this value')}</code>:
            <select class="canonical-select" data-group="${id}" aria-label="Canonical token for ${esc(ev.value || 'duplicate value')}">
              ${options}
            </select>
          </label>
        </div>`);
      }
      const group = canonicalGroups.get(key);
      groupAttr = ` data-group-checkbox="${group.id}"`;
      labelHtml = `Alias ${esc(ev.secondary)} → <span class="canonical-target">${esc(ev.primary)}</span>`;
    }

    decisions.push(`
        <label class="decision-row">
          <input type="checkbox" data-decision="${esc(dec)}"${groupAttr}${loc ? ` data-loc="${esc(loc)}"` : ''}>
          ${labelHtml}${loc ? ` <span class="decision-loc">${esc(loc)}</span>` : ''}
        </label>`);
  }
  const decisionsHtml = decisions.length
    ? `<div class="decisions">${decisions.join('\n')}</div>`
    : (finding.id !== 'duplicate-value' && finding.id !== 'orphan' && !isMechanical
      ? '<p class="card-note">No checkbox — this finding needs a custom decision. See <code>polish explain</code> for guidance.</p>'
      : '');

  return `
    <div class="card" data-severity="${esc(sevClass)}" data-count="1">
      ${header}
      ${title}
      ${detail}
      ${evidence}
      ${suggestion}
      ${guidance}
      ${decisionsHtml}
    </div>`;
}

/** Render literal-cluster findings as compact, collapsible tables by kind. */
function renderLiteralGroups(findings) {
  if (!findings.length) return '';
  const groups = new Map();
  for (const f of findings) {
    const ev = (f.evidence && f.evidence[0]) || {};
    const kind = ev.kind || 'other';
    if (!groups.has(kind)) groups.set(kind, []);
    groups.get(kind).push(f);
  }

  const labels = {
    color: 'Color',
    'font-size': 'Font size',
    space: 'Spacing',
    radius: 'Radius',
    other: 'Other'
  };
  const order = ['color', 'font-size', 'space', 'radius', 'other'];
  const sorted = [...groups.entries()].sort((a, b) => {
    const ai = order.indexOf(a[0]);
    const bi = order.indexOf(b[0]);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  return sorted.map(([kind, items]) => {
    const rows = items.map(f => {
      const ev = (f.evidence && f.evidence[0]) || {};
      const swatch = isHexColor(ev.value)
        ? `<span class="swatch" style="background:${esc(ev.value)}"></span>`
        : '';
      const locations = (ev.files || [])
        .map(file => `${file.file}:${(file.lines || []).join(',')}`)
        .join(', ');
      const confidence = ev.namingConfidence || 'low';
      return `<tr>
        <td>${swatch}<code>${esc(ev.value)}</code></td>
        <td>${esc(ev.count)}</td>
        <td><code>${esc(ev.suggestedName || '—')}</code> <span class="confidence confidence-${esc(confidence)}">${esc(confidence)}</span></td>
        <td>${esc(locations)}</td>
      </tr>`;
    }).join('\n');

    return `<details class="card literal-group" data-severity="info" data-count="${items.length}" data-finding-id="literal-cluster">
      <summary>${esc(labels[kind] || kind)} token candidates (${items.length})</summary>
      <table class="literal-table">
        <thead><tr><th>Value</th><th>Uses</th><th>Suggested token</th><th>Locations</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </details>`;
  }).join('\n');
}

/** Render the full HTML document. */
export function generateReport(report) {
  reportGroupCounter = 0;
  const findings = report.findings || [];
  const s = report.summary || {};
  const target = report.target && report.target.value ? report.target.value : '(unknown)';

  const roleCounts = { auto: 0, design: 0, engineering: 0 };
  for (const f of findings) roleCounts[decisionRole(f)]++;

  const stats = [];
  if (s.declarations !== undefined) stats.push(`${s.declarations} declarations`);
  if (s.uniqueTokens !== undefined) stats.push(`${s.uniqueTokens} unique tokens`);
  if (s.runtimeVariables !== undefined) stats.push(`${s.runtimeVariables} runtime vars`);
  if (s.runtimeDocuments !== undefined) stats.push(`${s.runtimeDocuments} runtime docs`);
  if (s.findings !== undefined) stats.push(`${s.findings} findings`);
  stats.push(`${roleCounts.auto} safe to auto-fix`);
  stats.push(`${roleCounts.design} design decision${roleCounts.design === 1 ? '' : 's'}`);
  stats.push(`${roleCounts.engineering} engineering review${roleCounts.engineering === 1 ? '' : 's'}`);

  const bySev = { error: [], warn: [], info: [] };
  for (const f of findings) {
    const sev = f.severity || 'info';
    if (bySev[sev]) bySev[sev].push(f);
  }
  // Surface the most frequent informational token candidates first.
  bySev.info.sort((a, b) => (b.evidence?.[0]?.count || 0) - (a.evidence?.[0]?.count || 0));

  const sections = ['error', 'warn', 'info']
    .filter(sev => bySev[sev].length > 0)
    .map(sev => {
      const items = bySev[sev];
      if (sev !== 'info') {
        return `
      <section class="severity-section severity-${sev}">
        <h2>${sev} (${items.length})</h2>
        ${items.map(renderFinding).join('\n')}
      </section>`;
      }
      const nonLiteral = items.filter(f => f.id !== 'literal-cluster');
      const literal = items.filter(f => f.id === 'literal-cluster');
      return `
      <section class="severity-section severity-${sev}">
        <h2>${sev} (${items.length})</h2>
        ${nonLiteral.map(renderFinding).join('\n')}
        ${renderLiteralGroups(literal)}
      </section>`;
    })
    .join('\n');

  const cleanMessage = findings.length === 0
    ? (s.notes || []).length > 0
      ? `<div class="clean-banner warn">⚠ ${esc(s.notes[0])}</div>`
      : `<div class="clean-banner">✓ No issues found. Your tokens are healthy.</div>`
    : '';

  const hasDecisions = findings.some(f => (f.evidence || []).some(ev => decisionFor(f, ev)));
  const confirmHint = hasDecisions
    ? `<p class="toolbar-hint" id="confirm-hint">Next: run <code>polish confirm decisions.json --target=${esc(target)}</code> — or hand <code>decisions.json</code> to your AI agent to apply.</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
${POLISH_REPORT_MARKER}
<meta name="generator" content="${POLISH_REPORT_GENERATOR}">
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Polish Token Report — ${esc(target)}</title>
<style>
  :root {
    --bg: #f7f8fa;
    --card-bg: #ffffff;
    --text: #1f2937;
    --muted: #6b7280;
    --border: #e5e7eb;
    --error-bg: #fef2f2;
    --error-border: #fca5a5;
    --warn-bg: #fffbeb;
    --warn-border: #fcd34d;
    --info-bg: #f0fdf4;
    --info-border: #86efac;
    --mech-bg: #eff6ff;
    --mech-border: #93c5fd;
    --accent: #4f46e5;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.6;
    padding: 2rem;
  }
  .container { max-width: 900px; margin: 0 auto; }
  header { margin-bottom: 2rem; }
  header h1 { font-size: 1.75rem; margin-bottom: 0.5rem; }
  .stats { display: flex; gap: 1rem; flex-wrap: wrap; color: var(--muted); font-size: 0.875rem; margin-bottom: 0.5rem; }
  .stats span { background: var(--card-bg); padding: 0.25rem 0.75rem; border-radius: 999px; border: 1px solid var(--border); }
  .clean-banner {
    background: var(--info-bg);
    border: 1px solid var(--info-border);
    border-radius: 8px;
    padding: 1.5rem;
    text-align: center;
    font-size: 1.1rem;
    color: #166534;
    margin-bottom: 2rem;
  }
  .clean-banner.warn {
    background: var(--warn-bg);
    border-color: var(--warn-border);
    color: #92400e;
  }
  .severity-section {
    margin-bottom: 2rem;
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: 12px;
  }
  .severity-section h2 {
    font-size: 1.1rem;
    margin-bottom: 1rem;
    padding-top: 0.5rem;
    padding-left: 0.75rem;
    padding-bottom: 0.5rem;
    border-bottom: 2px solid var(--border);
  }
  .card {
    background: var(--card-bg);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 1.25rem;
    margin-top: 1rem;
    margin-right: 1rem;
    margin-bottom: 1rem;
    margin-left: 1rem;
  }
  .card-header { display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem; }
  .badge {
    display: inline-block;
    padding: 0.1rem 0.5rem;
    border-radius: 4px;
    font-size: 0.7rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .severity-error { background: var(--error-bg); color: #b91c1c; border: 1px solid var(--error-border); }
  .severity-warn { background: var(--warn-bg); color: #92400e; border: 1px solid var(--warn-border); }
  .severity-info { background: var(--info-bg); color: #166534; border: 1px solid var(--info-border); }
  .badge.mechanical { background: var(--mech-bg); color: #1e40af; border: 1px solid var(--mech-border); }
  .finding-id { font-family: 'SF Mono', 'Menlo', monospace; font-size: 0.85rem; font-weight: 600; }
  .card-title { font-size: 1rem; margin-bottom: 0.5rem; }
  .card-detail { font-size: 0.875rem; color: var(--muted); margin-bottom: 0.75rem; }
  .evidence { margin-bottom: 0.75rem; }
  .evidence-row { font-size: 0.8rem; color: var(--muted); padding: 0.15rem 0; }
  .evidence-row code {
    background: var(--bg);
    padding: 0.1rem 0.4rem;
    border-radius: 3px;
    font-family: 'SF Mono', 'Menlo', monospace;
    font-size: 0.78rem;
  }
  .swatch {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 3px;
    border: 1px solid var(--border);
    vertical-align: middle;
    margin-right: 0.3rem;
  }
  .card-suggestion { font-size: 0.85rem; color: var(--muted); margin-bottom: 0.75rem; }
  .guidance { font-size: 0.85rem; color: var(--muted); margin-bottom: 0.75rem; }
  .guidance summary { cursor: pointer; color: var(--accent); font-weight: 600; }
  .guidance p { margin-top: 0.4rem; }
  .canonical-picker { margin: 0.5rem 0; font-size: 0.85rem; color: var(--muted); }
  .canonical-select {
    margin-left: 0.4rem;
    padding: 0.25rem 0.4rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--card-bg);
    color: var(--text);
    font-size: 0.85rem;
  }
  .decisions { border-top: 1px solid var(--border); padding-top: 0.75rem; }
  .decision-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.4rem 0;
    cursor: pointer;
    font-size: 0.9rem;
  }
  .decision-row input[type="checkbox"] { width: 16px; height: 16px; accent-color: var(--accent); }
  .decision-loc { color: var(--muted); font-size: 0.8rem; font-family: 'SF Mono', 'Menlo', monospace; }
  .card-note { font-size: 0.8rem; color: var(--muted); font-style: italic; }
  .card-note code { background: var(--bg); padding: 0.1rem 0.3rem; border-radius: 3px; font-size: 0.78rem; }
  .literal-group summary { cursor: pointer; font-weight: 600; color: var(--accent); }
  .literal-table { width: 100%; border-collapse: collapse; margin-top: 0.75rem; font-size: 0.8rem; }
  .literal-table th, .literal-table td { text-align: left; padding: 0.35rem; border-bottom: 1px solid var(--border); vertical-align: top; }
  .literal-table th { color: var(--muted); font-weight: 600; }
  .literal-table td code { font-family: 'SF Mono', 'Menlo', monospace; }
  .confidence { font-size: 0.7rem; color: var(--muted); }
  .confidence-high { color: #166534; }
  .confidence-medium { color: #92400e; }
  .confidence-low { color: var(--muted); }
  .toolbar {
    position: sticky;
    top: 0;
    background: var(--bg);
    padding: 1rem 0;
    border-bottom: 1px solid var(--border);
    margin-bottom: 1.5rem;
    z-index: 10;
  }
.toolbar-inner { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem 1rem; }
  .filter-group { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.75rem; flex: 1 1 26rem; min-width: 0; }
  .filter-input {
    flex: 1 1 14rem;
    min-width: 0;
    padding: 0.4rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--card-bg);
    font-size: 0.875rem;
    color: var(--text);
  }
  .filter-input:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
  .filter-chips { display: flex; flex-wrap: wrap; gap: 0.25rem; }
  .chip {
    background: var(--card-bg);
    color: var(--muted);
    border: 1px solid var(--border);
    padding: 0.3rem 0.7rem;
    border-radius: 999px;
    font-size: 0.8rem;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
  }
  .chip:hover { border-color: var(--accent); }
  .chip.is-active { background: var(--accent); color: #fff; border-color: var(--accent); }
  .filter-empty {
    background: var(--card-bg);
    border: 1px dashed var(--border);
    border-radius: 8px;
    padding: 1.5rem;
    text-align: center;
    color: var(--muted);
    margin-bottom: 1.5rem;
  }
  .toolbar-count { font-size: 0.9rem; color: var(--muted); white-space: nowrap; }
  .download-btn {
    flex-shrink: 0;
    background: var(--accent);
    color: #fff;
    border: none;
    padding: 0.5rem 1.25rem;
    border-radius: 6px;
    font-size: 0.9rem;
    font-weight: 600;
    line-height: 1.3;
    white-space: normal;
    cursor: pointer;
    transition: opacity 0.15s;
  }
  .download-btn:hover { opacity: 0.85; }
  .download-btn:disabled { background: var(--muted); cursor: not-allowed; opacity: 0.5; }
  .copy-btn {
    background: var(--card-bg);
    color: var(--accent);
    border: 1px solid var(--accent);
  }
  .copy-btn:hover { opacity: 0.85; }
  .copy-btn:disabled { background: var(--card-bg); color: var(--muted); border-color: var(--border); cursor: not-allowed; opacity: 0.5; }
  .toolbar-hint { font-size: 0.8rem; color: var(--muted); margin-bottom: 1.5rem; }
  .toolbar-hint code {
    background: var(--bg);
    padding: 0.1rem 0.4rem;
    border-radius: 3px;
    font-family: 'SF Mono', 'Menlo', monospace;
    font-size: 0.78rem;
  }
  footer { margin-top: 2rem; text-align: center; color: var(--muted); font-size: 0.8rem; }
  @media (max-width: 900px) {
    .toolbar { position: static; }
  }
  @media (max-width: 720px) {
    body { padding: 1rem; }
    .toolbar-inner { gap: 0.6rem; }
    .filter-group { flex-basis: 100%; }
    .filter-input { flex-basis: 100%; }
    .toolbar-count { white-space: normal; }
    .download-btn { flex: 1 1 100%; }
  }
</style>
</head>
<body>
<div class="container">
  <header>
    <h1>Token Health Report</h1>
    <div class="stats">${stats.map(s => `<span>${esc(s)}</span>`).join('')}</div>
    <p style="color: var(--muted); font-size: 0.8rem;">Target: <code>${esc(target)}</code></p>
  </header>

  ${cleanMessage}

  <div class="toolbar">
    <div class="toolbar-inner">
      <div class="filter-group">
        <input type="search" id="filter-input" class="filter-input"
          placeholder="Filter by token name or finding…" autocomplete="off"
          aria-label="Filter findings">
        <div class="filter-chips" role="group" aria-label="Filter by severity">
          <button type="button" class="chip is-active" data-severity-filter="all">All</button>
          <button type="button" class="chip" data-severity-filter="error">Error</button>
          <button type="button" class="chip" data-severity-filter="warn">Warn</button>
          <button type="button" class="chip" data-severity-filter="info">Info</button>
        </div>
      </div>
      <span class="toolbar-count" id="finding-count">Showing 0 of 0 findings</span>
      <span class="toolbar-count" id="decision-count">0 decisions selected</span>
      <button class="download-btn" id="download-btn" disabled>Download decisions.json</button>
      <button class="download-btn copy-btn" id="copy-btn" disabled>Copy decisions.json</button>
    </div>
  </div>
  <div class="filter-empty" id="filter-empty" hidden>No findings match your filters.</div>
  ${confirmHint}

  ${sections}

  <footer>
    Generated by <strong>polish</strong> — make AI-generated pages maintainable
  </footer>
</div>

<script>
(function() {
  var checkboxes = document.querySelectorAll('input[type="checkbox"][data-decision]');
  var countEl = document.getElementById('decision-count');
  var btn = document.getElementById('download-btn');
  var copyBtn = document.getElementById('copy-btn');
  var cards = document.querySelectorAll('.card');
  var filterInput = document.getElementById('filter-input');
  var chips = document.querySelectorAll('[data-severity-filter]');
  var findingCount = document.getElementById('finding-count');
  var filterEmpty = document.getElementById('filter-empty');
  var severityFilter = 'all';

  // Keep every alias checkbox in a duplicate group aligned with the chosen
  // canonical token. The downloaded decisions.json is built from these
  // data-decision attributes, so the selector is a real decision input.
  var canonicalSelects = document.querySelectorAll('.canonical-select');
  canonicalSelects.forEach(function(select) {
    select.addEventListener('change', function() {
      var group = select.getAttribute('data-group');
      var boxes = document.querySelectorAll('input[data-group-checkbox="' + group + '"]');
      boxes.forEach(function(cb) {
        var dec;
        try { dec = JSON.parse(cb.getAttribute('data-decision')); } catch (e) { return; }
        dec.to = select.value;
        cb.setAttribute('data-decision', JSON.stringify(dec));
        var target = cb.parentElement.querySelector('.canonical-target');
        if (target) target.textContent = select.value;
      });
      updateCount();
    });
  });

  function visibleCards() {
    var term = filterInput.value.trim().toLowerCase();
    return Array.prototype.filter.call(cards, function(card) {
      if (severityFilter !== 'all' && card.getAttribute('data-severity') !== severityFilter) return false;
      if (term && card.textContent.toLowerCase().indexOf(term) === -1) return false;
      return true;
    });
  }

  function visibleFindingCount() {
    return visibleCards().reduce(function(sum, card) {
      return sum + Number(card.getAttribute('data-count') || 1);
    }, 0);
  }

  function visibleCheckedCheckboxes() {
    var checked = [];
    visibleCards().forEach(function(card) {
      card.querySelectorAll('input[type="checkbox"][data-decision]:checked').forEach(function(cb) {
        checked.push(cb);
      });
    });
    return checked;
  }

  function applyFilter() {
    var visible = visibleCards();
    cards.forEach(function(card) {
      card.style.display = visible.indexOf(card) === -1 ? 'none' : '';
    });
    document.querySelectorAll('.severity-section').forEach(function(section) {
      var anyVisible = Array.prototype.some.call(
        section.querySelectorAll('.card'),
        function(card) { return card.style.display !== 'none'; }
      );
      section.style.display = anyVisible ? '' : 'none';
    });
    findingCount.textContent = 'Showing ' + visibleFindingCount() + ' of ${findings.length} findings';
    filterEmpty.hidden = visible.length !== 0;
    updateCount();
  }

  function buildDecisions() {
    var decisions = [];
    visibleCheckedCheckboxes().forEach(function(cb) {
      try {
        decisions.push(JSON.parse(cb.getAttribute('data-decision')));
      } catch (e) { /* skip malformed */ }
    });
    return decisions;
  }

  function updateCount() {
    var checked = visibleCheckedCheckboxes();
    countEl.textContent = checked.length + ' decision' + (checked.length === 1 ? '' : 's') + ' selected';
    btn.disabled = checked.length === 0;
    copyBtn.disabled = checked.length === 0;
  }

  checkboxes.forEach(function(cb) {
    cb.addEventListener('change', updateCount);
  });

  filterInput.addEventListener('input', applyFilter);

  chips.forEach(function(chip) {
    chip.addEventListener('click', function() {
      chips.forEach(function(c) { c.classList.remove('is-active'); });
      chip.classList.add('is-active');
      severityFilter = chip.getAttribute('data-severity-filter');
      applyFilter();
    });
  });

  btn.addEventListener('click', function() {
    var decisions = buildDecisions();
    if (decisions.length === 0) return;
    var blob = new Blob([JSON.stringify({ decisions: decisions }, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'decisions.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  copyBtn.addEventListener('click', function() {
    var decisions = buildDecisions();
    if (decisions.length === 0) return;
    copyText(JSON.stringify({ decisions: decisions }, null, 2), copyBtn);
  });

  function copyText(text, btn) {
    var flash = function() {
      btn.textContent = 'Copied!';
      setTimeout(function() { btn.textContent = 'Copy decisions.json'; }, 1500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(flash, function() { legacyCopy(text, flash); });
    } else {
      legacyCopy(text, flash);
    }
  }

  function legacyCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    document.body.removeChild(ta);
  }

  applyFilter();
})();
</script>
</body>
</html>`;
}
