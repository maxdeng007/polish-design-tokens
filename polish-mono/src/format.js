/**
 * Human-readable formatting for CLI output.
 * Used by the --summary flag to print plain-language summaries
 * instead of raw JSON, making polish usable by non-technical users.
 *
 * When stdout is a TTY, findings are color-coded by severity for
 * at-a-glance readability. When output is piped or redirected,
 * colors are automatically disabled.
 */

import path from 'path';
import { isAutoFixable } from './findings.js';

const MECHANICAL_IDS = new Set(['duplicate-value']);

/** Quote a value for safe copy-paste into a POSIX-style shell command. */
function shellQuote(value) {
  const s = String(value || '.');
  if (/^[A-Za-z0-9_./=-]+$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function reportTarget(report) {
  return report && report.target && report.target.value ? report.target.value : '.';
}

function canonicalFlags(canonical) {
  return Object.entries(canonical || {})
    .map(([secondary, primary]) => ` --canonical=${shellQuote(`${secondary}=${primary}`)}`)
    .join('');
}

/** Append the full JSON pipeline with a concrete, runnable target. */
function pushPipelineNextSteps(lines, target, canonical) {
  const q = shellQuote(target);
  lines.push('Next steps:');
  lines.push(`  polish audit ${q}${canonicalFlags(canonical)} > findings.json`);
  lines.push('  polish plan findings.json > plan.json');
  lines.push('  polish diff plan.json > patches.json');
  lines.push(`  polish apply patches.json --target=${q}`);
}

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  green: '\x1b[32m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m'
};

/** Returns true when stdout is a TTY (interactive terminal). */
function useColor() {
  return !!(process.stdout && process.stdout.isTTY);
}

/** Wrap text in a color code if colors are enabled, otherwise return plain text. */
function c(code, text) {
  return useColor() ? code + text + ANSI.reset : text;
}

/** Color a text by severity: error → red, warn → yellow, info → green. */
function cSeverity(severity, text) {
  if (severity === 'error') return c(ANSI.red, text);
  if (severity === 'warn') return c(ANSI.yellow, text);
  return c(ANSI.green, text);
}

function countByType(findings) {
  const byType = {};
  for (const f of findings) {
    if (!byType[f.id]) byType[f.id] = { count: 0, title: f.title, severity: f.severity, autoFixable: true };
    byType[f.id].count++;
    byType[f.id].autoFixable = byType[f.id].autoFixable && isAutoFixable(f);
  }
  return byType;
}

/** Format an audit report (output of cross()) as a plain-language summary. */
export function formatAudit(report, opts = {}) {
  const canonical = opts.canonical || {};
  const lines = [];
  lines.push(c(ANSI.bold, 'Token Audit Summary'));
  lines.push(ANSI.bold ? '====================' : '====================');
  lines.push('');

  if (report.target && report.target.value) {
    lines.push(`Target: ${report.target.value}`);
  }

  const s = report.summary || {};
  const tokenInfo = [];
  if (s.declarations !== undefined) tokenInfo.push(`${s.declarations} declarations`);
  if (s.uniqueTokens !== undefined) tokenInfo.push(`${s.uniqueTokens} unique tokens`);
  if (tokenInfo.length) lines.push(`Tokens: ${tokenInfo.join(', ')}`);

  lines.push('');

  const findings = report.findings || [];
  if (findings.length === 0) {
    const note = (s.notes || [])[0];
    lines.push(note ? c(ANSI.yellow, note) : c(ANSI.green, 'No issues found. Your tokens look clean.'));
    return lines.join('\n');
  }

  const literalCount = findings.filter(f => f.id === 'literal-cluster').length;
  const otherCount = findings.length - literalCount;
  if (literalCount && otherCount) {
    lines.push(`Found ${findings.length} findings (${literalCount} token candidate${literalCount === 1 ? '' : 's'}):`);
  } else if (literalCount) {
    lines.push(`Found ${literalCount} token candidate${literalCount === 1 ? '' : 's'}:`);
  } else {
    lines.push(`Found ${findings.length} finding${findings.length === 1 ? '' : 's'}:`);
  }
  lines.push('');

  const byType = countByType(findings);
  for (const [type, info] of Object.entries(byType)) {
    const label = type === 'literal-cluster'
      ? c(ANSI.blue, '[Token candidates]')
      : info.autoFixable
        ? c(ANSI.green, '[Safe to auto-fix]')
        : info.severity === 'error'
          ? c(ANSI.red, '[Needs engineering]')
          : c(ANSI.yellow, '[Needs a decision]');
    const typeName = cSeverity(info.severity, type);
    lines.push(`  ${label} ${info.count} ${typeName}`);
  }

  lines.push('');

  const mechCount = findings.filter(f => isAutoFixable(f)).length;
  if (mechCount > 0) {
    lines.push(c(ANSI.green, `${mechCount} finding${mechCount === 1 ? '' : 's'} can be auto-fixed.`));
    lines.push('');
    pushPipelineNextSteps(lines, reportTarget(report), canonical);
  } else {
    if (literalCount) {
      lines.push(c(ANSI.yellow, 'No automatic fixes available — these are token candidates for review.'));
      lines.push(`Draft tokens: polish seed ${shellQuote(reportTarget(report))}`);
    } else {
      lines.push(c(ANSI.yellow, 'No automatic fixes available — all findings need a decision.'));
      lines.push(`Review decisions: polish report ${shellQuote(reportTarget(report))}`);
    }
  }

  return lines.join('\n');
}

/** Format a plan action array (output of plan()) as a plain-language summary. */
export function formatPlan(actions) {
  const lines = [];
  lines.push(c(ANSI.bold, 'Action Plan'));
  lines.push('===========');
  lines.push('');

  if (!actions || actions.length === 0) {
    lines.push(c(ANSI.green, 'No actions needed. No findings to process.'));
    return lines.join('\n');
  }

  lines.push(`${actions.length} actions ranked by priority:`);
  lines.push('');

  for (const item of actions) {
    const f = item.finding || {};
    const label = item.mechanical
      ? c(ANSI.green, 'safe to auto-fix')
      : item.judgmental ? c(ANSI.yellow, 'needs a decision') : 'unknown';
    const id = cSeverity(f.severity, f.id || 'unknown');
    lines.push(`  ${item.priority}. ${id} (${label}) — ${f.title || 'no title'}`);
  }

  lines.push('');

  const mech = actions.filter(a => a.mechanical).length;
  const judg = actions.filter(a => a.judgmental).length;
  lines.push(`${c(ANSI.green, 'Safe to auto-fix:')} ${mech}`);
  lines.push(`${c(ANSI.yellow, 'Needs a decision:')} ${judg}`);

  return lines.join('\n');
}

/** Format a patch array (output of generateDiffs()) as a plain-language summary. */
export function formatDiff(patches) {
  const lines = [];
  lines.push(c(ANSI.bold, 'Patches Generated'));
  lines.push('================');
  lines.push('');

  if (!patches || patches.length === 0) {
    lines.push(c(ANSI.yellow, 'No mechanical patches to apply. All findings are judgmental.'));
    return lines.join('\n');
  }

  lines.push(`${c(ANSI.green, patches.length)} mechanical patches ready:`);
  lines.push('');

  for (const p of patches) {
    const file = p.file || '?';
    const line = p.line || '?';
    const change = p.before && p.after ? `${p.before} → ${p.after}` : (p.reason || '');
    lines.push(`  ${c(ANSI.cyan, `[${p.type}]`)} ${file}:${line} — ${change}`);
  }

  lines.push('');
  lines.push(c(ANSI.cyan, 'Run `polish apply patches.json --target=<dir>` to apply with backup.'));

  return lines.join('\n');
}

/** Format an apply result (output of apply()) as a plain-language summary.
 *  `opts.unmatched` marks a confirm run where some decisions could not be
 *  resolved: patches were applied, but the run is partial, not a full success. */
export function formatApply(result, opts = {}) {
  const lines = [];
  lines.push(c(ANSI.bold, 'Apply Results'));
  lines.push('=============');
  lines.push('');

  const applied = (result.applied || []).length;
  const failed = (result.failed || []).length;
  const backups = result.backupCount || 0;
  const unmatched = opts.unmatched || 0;

  const status = unmatched > 0 && result.status === 'applied' ? 'partial'
    : result.status || (failed > 0 ? 'aborted'
      : unmatched > 0 ? 'partial' : 'applied');
  const statusLine = status === 'applied'
    ? c(ANSI.green, `Status:  ${status}`)
    : status === 'aborted'
      ? c(ANSI.red, `Status:  ${status} (nothing was written)`)
      : c(ANSI.yellow, `Status:  ${status}`);
  lines.push(statusLine);
  lines.push(`${c(ANSI.green, 'Applied:')}  ${applied} patches`);
  lines.push(`${failed > 0 ? c(ANSI.red, 'Failed:') : 'Failed:'}   ${failed} patches`);
  lines.push(`${c(ANSI.blue, 'Backups:')}  ${backups} files`);
  if (backups > 0) {
    lines.push(`Backup manifest: included in the JSON output (run without --summary)`);
  }

  if ((result.rolledBack || []).length) {
    lines.push(`${c(ANSI.yellow, 'Rolled back:')} ${result.rolledBack.length} files (execution failure)`);
  }
  lines.push('');

  if (status === 'applied') {
    lines.push(c(ANSI.green, 'All patches applied successfully.'));
  } else if (status === 'aborted') {
    lines.push(c(ANSI.red, 'Run aborted during pre-validation — no files were written.'));
    lines.push('');
    lines.push(c(ANSI.red, 'Fix the errors below and re-run to apply anything:'));
    lines.push('');
    for (const f of result.failed) {
      const file = f.file || '?';
      lines.push(`  ${c(ANSI.red, file)}: ${f.error}`);
    }
  } else if (status === 'partial') {
    lines.push(c(ANSI.yellow, `Patches applied, but ${unmatched} decision(s) were unmatched — review the list above and re-run to fulfill them.`));
  } else {
    lines.push(c(ANSI.red, 'Execution failed and the run was rolled back. Review the errors below:'));
    lines.push('');
    for (const f of result.failed) {
      const file = f.file || '?';
      lines.push(`  ${c(ANSI.red, file)}: ${f.error}`);
    }
  }

  return lines.join('\n');
}

/** Format a rollback result (output of rollback()) as a plain-language summary. */
export function formatRollback(result) {
  const lines = [];
  lines.push(c(ANSI.bold, 'Rollback Results'));
  lines.push('================');
  lines.push('');

  const restored = (result.restored || []).length;
  const failed = (result.failed || []).length;

  lines.push(`${c(ANSI.green, 'Restored:')}  ${restored} files`);
  lines.push(`${failed > 0 ? c(ANSI.red, 'Failed:') : 'Failed:'}   ${failed} entries`);
  lines.push('');

  if (failed === 0) {
    lines.push(c(ANSI.green, 'All files restored from backup.'));
  } else {
    lines.push(c(ANSI.red, 'Some entries failed. Review the errors below:'));
    lines.push('');
    for (const f of result.failed) {
      const file = f.file || '?';
      lines.push(`  ${c(ANSI.red, file)}: ${f.error}`);
    }
  }

  return lines.join('\n');
}

/** Format a seed result (output of seed()) as a plain-language summary. */
export function formatSeed(result) {
  const reused = result.existingCount
    ? ` (${result.newTokenCount} new, ${result.existingCount} existing reused)`
    : '';
  const lines = [
    `Seed complete — ${result.clusterCount} cluster(s), ${result.tokenCount} token(s)${reused}.`
  ];
  if (result.naming) {
    const n = result.naming;
    lines.push(`  naming confidence — high: ${n.high}, medium: ${n.medium}, low: ${n.low}`);
  }
  lines.push(
    `  ${result.tokensCss}`,
    `  ${result.seedFile}`,
    '',
    `Edit names in ${result.seedFile}, then run:`,
    `  polish confirm ${shellQuote(result.seedFile)} --target=${shellQuote(result.target)}`
  );
  return lines.join('\n');
}

/** Format the demo command output: where the sample landed and what to run next. */
export function formatDemo(result) {
  const lines = [
    c(ANSI.bold, 'polish demo — sample AI-generated project'),
    `  Written to: ${result.target}`,
    `  ${result.files.join(' · ')}`,
    `  ${result.clusterCount} repeated literal value(s) — ready to tokenize`,
    '',
    'Next:',
    `  polish init ${result.target}                    # migrate mode: draft tokens + contract`,
    `  #   review/edit the names in tokens.seed.json`,
    `  polish confirm tokens.seed.json --target=${result.target}`,
    `  polish check ${result.target} --summary             # re-audit: expect zero literal clusters`,
  ];
  return lines.join('\n');
}

/** Format an init result (output of init()) as a plain-language summary. */
export function formatInit(result) {
  const lines = [];
  lines.push(c(ANSI.bold, `Polish initialized (${result.mode} mode)`));

  if (result.mode === 'migrate') {
    lines.push(`  ${result.literalCount} literal(s) → ${result.clusterCount} candidate tokens in tokens.css`);
    if (result.naming) {
      const n = result.naming;
      lines.push(`  Names inferred with confidence — high: ${n.high}, medium: ${n.medium}, low: ${n.low}; review tokens.seed.json`);
    } else {
      lines.push('  Names are inferred with confidence; review tokens.seed.json');
    }
  } else if (result.mode === 'generate') {
    lines.push(`  ${result.rootTokenCount} root token(s) already present — contract written to AGENTS.md (managed section)`);
  } else {
    if (result.starter) {
      lines.push(`  tokens.css written from starter "${result.starter}" — review the values before use`);
    } else {
      lines.push('  tokens.css scaffold + contract written to AGENTS.md (managed section)');
    }
  }

  const rels = result.writes.map(w => path.basename(w.rel));
  lines.push(`  Written: ${rels.join(', ')}`);
  lines.push(`  ${c(ANSI.blue, `Backups: ${result.backups.length}`)} file(s)`);

  lines.push('');
  lines.push('Next:');
  for (const n of result.next) lines.push(`  ${n}`);

  return lines.join('\n');
}

/** Format an agent rule result (output of agentInit()) as a plain-language summary. */
export function formatAgentInit(result) {
  const lines = [];
  lines.push(c(ANSI.bold, 'Agent rule installed'));
  for (const w of result.written) {
    lines.push(`  ${c(ANSI.cyan, w.platform)} → ${w.rel}`);
  }
  lines.push(`  ${c(ANSI.blue, `Backups: ${result.backups.length}`)} file(s)`);
  lines.push('');
  lines.push('Next:');
  for (const n of result.next) lines.push(`  ${n}`);
  return lines.join('\n');
}

/** Format a doctor report (output of polish_doctor()) as a plain-language summary. */
export function formatDoctor(report) {
  const lines = [];
  lines.push(c(ANSI.bold, 'Dependency Check'));
  lines.push('================');
  lines.push('');

  const deps = report.dependencies || [];
  for (const d of deps) {
    let status;
    if (d.installAttempted) {
      status = d.installResult === 'success' || d.installed
        ? c(ANSI.green, '[INSTALLED]')
        : c(ANSI.red, '[FAILED]  ');
    } else if (d.installed) {
      status = c(ANSI.green, '[OK]      ');
    } else {
      status = c(ANSI.yellow, '[MISSING] ');
    }
    lines.push(`  ${status} ${d.name}`);
  }

  lines.push('');

  const missing = deps.filter(d => !d.installed).length;
  if (missing > 0) {
    lines.push(`${c(ANSI.yellow, missing)} optional skill/tool not installed.`);
    lines.push(c(ANSI.cyan, 'Run `polish doctor --install` to install missing skills.'));
  } else {
    lines.push(c(ANSI.green, 'All dependencies are installed.'));
  }

  return lines.join('\n');
}

/** Count findings by severity. */
function countSeverity(findings) {
  const counts = { error: 0, warn: 0, info: 0 };
  for (const f of findings) {
    if (counts[f.severity] !== undefined) counts[f.severity]++;
  }
  return counts;
}

/** Format a health check report as a concise verdict for `polish check`. */
export function formatCheck(report, opts = {}) {
  const canonical = opts.canonical || {};
  const lines = [];
  lines.push(c(ANSI.bold, 'Token Health Check'));
  lines.push('==================');
  lines.push('');

  const s = report.summary || {};
  const tokenInfo = [];
  if (s.declarations !== undefined) tokenInfo.push(`${s.declarations} declarations`);
  if (s.uniqueTokens !== undefined) tokenInfo.push(`${s.uniqueTokens} unique tokens`);
  if (tokenInfo.length) lines.push(`Tokens: ${tokenInfo.join(', ')}`);

  const findings = report.findings || [];
  if (findings.length === 0) {
    lines.push('');
    const note = (s.notes || [])[0];
    lines.push(note ? c(ANSI.yellow, note) : c(ANSI.green, 'No issues found. Your tokens are healthy.'));
    return lines.join('\n');
  }

  lines.push('');
  lines.push(`Found ${findings.length} finding${findings.length === 1 ? '' : 's'}:`);
  lines.push('');

  const byType = countByType(findings);
  for (const [type, info] of Object.entries(byType)) {
    const typeName = cSeverity(info.severity, type);
    lines.push(`  ${info.count} ${typeName}`);
  }

  lines.push('');

  const sev = countSeverity(findings);
  const target = shellQuote(reportTarget(report));
  const hasMechanical = findings.some(f => isAutoFixable(f));
  if (sev.error > 0) {
    lines.push(c(ANSI.red, `Health: ${sev.error} error${sev.error === 1 ? '' : 's'} need attention.`));
    lines.push('');
  } else if (sev.warn > 0) {
    lines.push(c(ANSI.yellow, `Health: ${sev.warn} warning${sev.warn === 1 ? '' : 's'} — no errors, but review recommended.`));
    lines.push('');
  } else {
    lines.push(c(ANSI.green, 'Health: clean — informational findings only.'));
    return lines.join('\n');
  }

  if (hasMechanical) {
    lines.push(c(ANSI.cyan, `Preview safe fixes: polish fix ${target}${canonicalFlags(canonical)} --dry-run`));
    lines.push('Findings that need a decision will remain for review.');
  } else {
    lines.push(c(ANSI.cyan, `Review findings: polish report ${target}`));
  }

  return lines.join('\n');
}

/** Format a fix result (audit + apply summary + remaining judgmental) for `polish fix`. */
export function formatFix(report, result, opts = {}) {
  const canonical = opts.canonical || {};
  const lines = [];
  lines.push(c(ANSI.bold, 'Token Fix'));
  lines.push('==========');
  lines.push('');

  const s = report.summary || {};
  const tokenInfo = [];
  if (s.declarations !== undefined) tokenInfo.push(`${s.declarations} declarations`);
  if (s.uniqueTokens !== undefined) tokenInfo.push(`${s.uniqueTokens} unique tokens`);
  if (tokenInfo.length) lines.push(`Tokens: ${tokenInfo.join(', ')}`);

  const findings = report.findings || [];
  if (findings.length === 0) {
    lines.push('');
    const note = (s.notes || [])[0];
    lines.push(note ? c(ANSI.yellow, note) : c(ANSI.green, 'No issues found. Your tokens are healthy.'));
    return lines.join('\n');
  }

  const byType = countByType(findings);
  const typeSummary = Object.entries(byType)
    .map(([type, info]) => `${info.count} ${type}`)
    .join(', ');
  lines.push(`Found ${findings.length} finding${findings.length === 1 ? '' : 's'}: ${typeSummary}`);
  lines.push('');

  const mechanicalCount = findings.filter(f => isAutoFixable(f)).length;
  const patchCount = result.dryRun
    ? (result.patches || []).length
    : (result.applied || []).length + (result.failed || []).length;
  if (mechanicalCount > 0) {
    if (result.dryRun) {
      lines.push(c(ANSI.yellow, `Preview: ${patchCount} mechanical patch${patchCount === 1 ? '' : 'es'} would be applied — no files modified. Re-run without --dry-run to apply.`));
      lines.push('');
    } else {
      lines.push(`Applying ${patchCount} mechanical patch${patchCount === 1 ? '' : 'es'}...`);
      lines.push('');

      const applied = (result.applied || []).length;
      const failed = (result.failed || []).length;
      const backups = result.backupCount || 0;
      lines.push(`  ${c(ANSI.green, `Applied: ${applied}`)}  ${failed > 0 ? c(ANSI.red, `Failed: ${failed}`) : `Failed: ${failed}`}  ${c(ANSI.blue, `Backups: ${backups}`)}`);
      if (failed === 0) {
        lines.push(c(ANSI.green, '  All patches applied successfully.'));
      } else {
        for (const f of result.failed) {
          const file = f.file || '?';
          lines.push(`  ${c(ANSI.red, file)}: ${f.error}`);
        }
      }
      lines.push('');
    }
  }

  const judgmental = findings.filter(f => !isAutoFixable(f));
  if (judgmental.length > 0) {
    lines.push(c(ANSI.yellow, 'Remaining findings that need a decision:'));
    lines.push('');

    const jByType = countByType(judgmental);
    for (const [type, info] of Object.entries(jByType)) {
      lines.push(`  ${info.count} ${type} — run \`polish explain ${type}\``);
    }
    lines.push('');
    lines.push(c(ANSI.cyan, 'Use `polish confirm <decisions.json>` or the wizard to resolve them.'));
  }

  lines.push('');
  lines.push(c(ANSI.cyan, `Run \`polish check ${shellQuote(reportTarget(report))}${canonicalFlags(canonical)}\` to verify.`));

  return lines.join('\n');
}

/** Format a vocab report (output of vocab()/starterVocab()) as a plain-language summary. */
export function formatVocab(result) {
  const lines = [];
  if (result.starter) {
    lines.push(`Starter vocab — brand ${result.starter.brand} (bundled)`);
  } else {
    lines.push(`Vocab — ${result.summary.tokenCount} root token(s) in ${result.target}`);
  }
  for (const k of ['color', 'space', 'radius', 'font-size']) {
    const names = result.byKind[k].map(t => t.name);
    lines.push(`  ${k}: ${names.length ? names.join(', ') : '(none)'}`);
  }
  if (result.other.length) {
    lines.push(`  other: ${result.other.map(t => t.name).join(', ')}`);
  }
  if (result.gaps.length) {
    lines.push(`Gaps (no token yet): ${result.gaps.join(', ')}`);
  }
  return lines.join('\n');
}

/** Format a preflight report (output of preflight()) as a plain-language summary. */
export function formatPreflight(result) {
  const lines = [];
  lines.push(`Preflight (${result.lang}) — ${result.summary.literalCount} literal(s), ` +
    `${result.summary.matchedCount} matched, ${result.summary.unmatchedCount} unmatched, ` +
    `${result.summary.candidateCount} candidate(s)`);
  for (const lit of result.literals) {
    if (lit.status === 'matched') {
      lines.push(`  line ${lit.line}: ${lit.value} → ${lit.token} (matched)`);
    } else {
      lines.push(`  line ${lit.line}: ${lit.value} → unmatched, suggest ${lit.suggestion}`);
    }
  }
  for (const c of result.candidates) {
    lines.push(`  line ${c.line}: ${c.value} (candidate — ${c.marker})`);
  }
  lines.push(result.clean ? 'Clean: no unmatched literals.' : 'Not clean: fix unmatched literals or mark them as candidates.');
  return lines.join('\n');
}

export { MECHANICAL_IDS, useColor, ANSI };
