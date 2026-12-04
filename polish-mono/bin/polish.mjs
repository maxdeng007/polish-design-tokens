#!/usr/bin/env node
/**
 * polish — Make AI-generated pages maintainable.
 * Extract · Critique · Apply
 */

import { resolve, join, extname } from 'path';
import { readFileSync, existsSync, writeFileSync } from 'fs';
import { scan } from '../src/scan.js';
import { cross } from '../src/cross.js';
import { plan } from '../src/plan.js';
import { generateDiffs } from '../src/diff.js';
import { confirm as resolveDecisions } from '../src/confirm.js';
import { apply } from '../src/apply.js';
import { rollback } from '../src/rollback.js';
import { seed as runSeed } from '../src/seed.js';
import { vocab, starterVocab } from '../src/vocab.js';
import { instructions } from '../src/instructions.js';
import { preflight } from '../src/preflight.js';
import { POLISH_REPORT_FILENAME } from '../src/lib/artifacts.js';

const USAGE = `polish — Make AI-generated pages maintainable

Start here:
  polish                        Guided wizard
  polish check <target>         Read-only health check
  polish report <target>        Shareable HTML decision report
  polish fix <target> --dry-run Preview safe fixes

Usage:
  polish                                  Launch the interactive wizard
  polish wizard [--target=dir] [--ignore=a,b]   Interactive guided pipeline
  polish audit  <target> [--ignore=a,b] [--summary]  Scan a directory and output findings
  polish check  <target> [--ignore=a,b]              Health check: read-only summary with exit code
  polish fix    <target> [--ignore=a,b] [--dry-run] [--canonical=secondary=primary]
                                           One-shot fix: apply mechanical patches with backup
  polish report <target> [--ignore=a,b] [--output=f] Generate interactive HTML report (default: ./polish-report.html)
  polish plan   <findings.json> [--summary]          Convert findings into ordered action list
  polish diff   <plan.json> [--summary]              Generate mechanical patches from a plan
  polish apply  <patches.json> [--target=dir] [--summary]   Execute patches with backup protection
  polish rollback <backups.json> [--target=dir] [--summary]  Restore files from an apply run's backup manifest
  polish confirm <decisions.json> [--target=dir] [--summary]  Apply designer-confirmed judgmental decisions
  polish seed  <target> [--output=dir] [--force] [--summary]   Generate a draft tokens.css + tokens.seed.json from literal clusters
  polish demo  [--target=dir]                               Generate a reproducible sample AI-generated project (temp dir by default) and print the next commands
  polish init  [target] [--mode=auto|generate|migrate|greenfield] [--starter=brand]
                [--agent=claude|cursor|windsurf|none] [--force] [--summary]
                                           One-command onboarding: detect the mode, write the token contract (+ draft tokens for migrate)
  polish agent init [--claude] [--cursor] [--windsurf] [--target=dir] [--force] [--summary]
                                           Write agent rule files for Claude Code / Cursor / Windsurf
  polish vocab <target|--starter=brand> [--summary]     Read root tokens (or a brand starter) as a vocab
  polish instructions [<target>]                          Print the token contract instructions text
  polish preflight <file> [--vocab=dir] [--summary]      Read-only check of a file against a vocab (exit 1 if drift)
  polish doctor  [--install] [--summary]              Check dependencies, optionally install missing ones
  polish explain <finding-type>                      Explain what a finding type means
  polish mcp                                          Start MCP server (JSON-RPC over stdin/stdout)

Flags:
  --summary     Print human-readable summary instead of JSON
  --output=f    Output path for report or seed (report default: ./polish-report.html)
  --canonical=secondary=primary
                Confirm the canonical token for duplicate-value auto-fixes (repeatable)
  --install     Install missing optional dependencies (doctor only)
  --force       Overwrite existing files (seed, init, agent init)
  --mode=...    init mode: auto|generate|migrate|greenfield
  --agent=...   init's agent rule target: none|claude|cursor|windsurf
  --vocab=dir   Vocab directory/.css for polish preflight

Exit codes:
  0  success
  1  execution failed
  2  usage error`;

function loadJson(filePath) {
  if (!existsSync(filePath)) {
    console.error(`Error: file not found: ${filePath}`);
    process.exit(1);
  }
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (e) {
    console.error(`Error: invalid JSON in ${filePath}: ${e.message}`);
    process.exit(1);
  }
}

const LANG_BY_EXT = {
  css: 'css', scss: 'scss', less: 'less', html: 'html',
  js: 'js', jsx: 'jsx', ts: 'ts', tsx: 'tsx', mjs: 'mjs', cjs: 'cjs',
  vue: 'vue', svelte: 'svelte'
};

function langFromFile(file) {
  return LANG_BY_EXT[extname(file).slice(1).toLowerCase()] || null;
}

/** Scan a CLI target, exiting with a concise message instead of a stack trace. */
function scanOrExit(target, ignore = []) {
  try {
    return scan(target, { ignore });
  } catch (e) {
    console.error(`Error: cannot scan "${target}": ${e.message}`);
    process.exit(1);
  }
}

async function main() {
  const args = process.argv.slice(2);

  if (args[0] === '--help' || args[0] === '-h') {
    console.log(USAGE);
    process.exit(0);
  }

  // Parse --ignore=a,b, --target=dir, --summary, and --install flags
  let ignoreFlag = null;
  let targetFlag = null;
  let summaryFlag = false;
  let installFlag = false;
  let dryRunFlag = false;
  let outputFlag = null;
  let forceFlag = false;
  let vocabFlag = null;
  let starterRequested = null;
  let modeFlag = null;
  let agentFlag = null;
  let claudeFlag = false;
  let cursorFlag = false;
  let windsurfFlag = false;
  const canonical = {};
  const addCanonical = (pair) => {
    const idx = pair.indexOf('=');
    if (idx <= 0 || idx === pair.length - 1) {
      console.error(`Error: --canonical expects secondary=primary, got "${pair}"`);
      process.exit(2);
    }
    canonical[pair.slice(0, idx)] = pair.slice(idx + 1);
  };
  const canonicalOptions = () => Object.keys(canonical).length ? { canonical } : undefined;
  const positional = [];
  for (let i = 1; i < args.length; i++) {
    if (args[i].startsWith('--ignore=')) {
      ignoreFlag = args[i].slice('--ignore='.length);
    } else if (args[i] === '--ignore') {
      ignoreFlag = args[i + 1] || null;
      i++;
    } else if (args[i].startsWith('--target=')) {
      targetFlag = args[i].slice('--target='.length);
    } else if (args[i] === '--target') {
      targetFlag = args[i + 1] || null;
      i++;
    } else if (args[i].startsWith('--output=')) {
      outputFlag = args[i].slice('--output='.length);
    } else if (args[i] === '--output') {
      outputFlag = args[i + 1] || null;
      i++;
    } else if (args[i] === '--summary') {
      summaryFlag = true;
    } else if (args[i] === '--install') {
      installFlag = true;
    } else if (args[i] === '--dry-run') {
      dryRunFlag = true;
    } else if (args[i] === '--force') {
      forceFlag = true;
    } else if (args[i].startsWith('--vocab=')) {
      vocabFlag = args[i].slice('--vocab='.length);
    } else if (args[i] === '--vocab') {
      vocabFlag = args[i + 1] || null;
      i++;
    } else if (args[i].startsWith('--starter=')) {
      starterRequested = args[i].slice('--starter='.length);
    } else if (args[i].startsWith('--mode=')) {
      modeFlag = args[i].slice('--mode='.length);
    } else if (args[i].startsWith('--agent=')) {
      agentFlag = args[i].slice('--agent='.length);
    } else if (args[i].startsWith('--canonical=')) {
      addCanonical(args[i].slice('--canonical='.length));
    } else if (args[i] === '--canonical') {
      addCanonical(args[i + 1] || '');
      i++;
    } else if (args[i] === '--claude') {
      claudeFlag = true;
    } else if (args[i] === '--cursor') {
      cursorFlag = true;
    } else if (args[i] === '--windsurf') {
      windsurfFlag = true;
    } else {
      positional.push(args[i]);
    }
  }

  // Bare `polish` launches the interactive wizard.
  if (args.length === 0 || args[0] === 'wizard') {
    const { runWizard } = await import('../src/wizard.js');
    const ignore = ignoreFlag ? ignoreFlag.split(',').map(s => s.trim()).filter(Boolean) : [];
    const result = await runWizard({ target: targetFlag, ignore });
    process.exit(result.status === 'error' ? 1 : 0);
  }

  const cmd = args[0];

  if (cmd === 'audit') {
    const target = resolve(positional[0] || '.');
    const ignore = ignoreFlag ? ignoreFlag.split(',').map(s => s.trim()).filter(Boolean) : [];
    const graph = scanOrExit(target, ignore);
    const report = cross(graph, null, canonicalOptions());
    if (summaryFlag) {
      const { formatAudit } = await import('../src/format.js');
      console.log(formatAudit(report, { canonical }));
    } else {
      console.log(JSON.stringify(report, null, 2));
    }
    process.exit(0);
  }

  if (cmd === 'check') {
    const target = resolve(positional[0] || '.');
    const ignore = ignoreFlag ? ignoreFlag.split(',').map(s => s.trim()).filter(Boolean) : [];
    const graph = scanOrExit(target, ignore);
    const report = cross(graph, null, canonicalOptions());
    const { formatCheck } = await import('../src/format.js');
    console.log(formatCheck(report, { canonical }));
    const hasErrors = (report.findings || []).some(f => f.severity === 'error');
    process.exit(hasErrors ? 1 : 0);
  }

  if (cmd === 'fix') {
    const target = resolve(positional[0] || '.');
    const ignore = ignoreFlag ? ignoreFlag.split(',').map(s => s.trim()).filter(Boolean) : [];
    const graph = scanOrExit(target, ignore);
    const report = cross(graph, null, canonicalOptions());
    const findings = report.findings || [];
    const actions = plan(findings);
    const patches = generateDiffs(actions);

    let result;
    if (dryRunFlag) {
      result = { applied: [], failed: [], backupCount: 0, dryRun: true, patches };
    } else {
      result = await apply(patches, target);
    }

    const { formatFix } = await import('../src/format.js');
    console.log(formatFix(report, result, { canonical }));
    process.exit(result.failed.length > 0 ? 1 : 0);
  }

  if (cmd === 'report') {
    const target = resolve(positional[0] || '.');
    const ignore = ignoreFlag ? ignoreFlag.split(',').map(s => s.trim()).filter(Boolean) : [];
    const graph = scanOrExit(target, ignore);
    const report = cross(graph, null, canonicalOptions());
    const { generateReport } = await import('../src/report.js');
    const html = generateReport(report);
    const outFile = resolve(outputFlag || join(process.cwd(), POLISH_REPORT_FILENAME));
    writeFileSync(outFile, html, 'utf8');
    console.log(`Report written to ${outFile}`);
    process.exit(0);
  }

  const file = resolve(positional[0] || '');

  if (cmd === 'plan') {
    const data = loadJson(file);
    const findings = data.findings || data;
    const result = plan(findings);
    if (summaryFlag) {
      const { formatPlan } = await import('../src/format.js');
      console.log(formatPlan(result));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
    process.exit(0);
  }

  if (cmd === 'diff') {
    const data = loadJson(file);
    const planItems = data.plan || data;
    const result = generateDiffs(planItems);
    if (summaryFlag) {
      const { formatDiff } = await import('../src/format.js');
      console.log(formatDiff(result));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
    process.exit(0);
  }

  if (cmd === 'apply') {
    const data = loadJson(file);
    const patches = data.patches || data;
    const target = resolve(targetFlag || process.cwd());
    const result = await apply(patches, target);
    if (summaryFlag) {
      const { formatApply } = await import('../src/format.js');
      console.log(formatApply(result));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
    process.exit(result.failed.length > 0 ? 1 : 0);
  }

  if (cmd === 'rollback') {
    const data = loadJson(file);
    const backups = data.backups || data;
    const target = resolve(targetFlag || process.cwd());
    const result = await rollback(backups, target);
    if (summaryFlag) {
      const { formatRollback } = await import('../src/format.js');
      console.log(formatRollback(result));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
    process.exit(result.failed.length > 0 ? 1 : 0);
  }

  if (cmd === 'confirm') {
    const data = loadJson(file);
    // Seed files carry the naming map, and the CLI prompt tells the user to
    // edit map[].chosenName — so that field is authoritative. Rebuild the
    // tokenize decisions from the map; keep any hand-written non-tokenize
    // decisions from the cached `decisions` array.
    const decisions = Array.isArray(data.map)
      ? [
          ...data.map.map(m => ({ action: 'tokenize', value: m.value, kind: m.kind, to: m.chosenName })),
          ...(Array.isArray(data.decisions)
            ? data.decisions.filter(d => d.action !== 'tokenize')
            : [])
        ]
      : data.decisions || data;
    // Medium-confidence names are semantic guesses from a single signal —
    // surface them for review before the run applies anything (spec §3.3).
    if (Array.isArray(data.map)) {
      const medium = data.map.filter(m => m.namingConfidence === 'medium');
      if (medium.length) {
        console.error(`Note: ${medium.length} suggestion(s) carry medium-confidence names — review map[].chosenName before applying:`);
        for (const m of medium.slice(0, 5)) {
          console.error(`  - ${m.value} → ${m.chosenName} (${m.suggestionBasis})`);
        }
        if (medium.length > 5) console.error(`  … and ${medium.length - 5} more`);
      }
    }
    const target = resolve(targetFlag || process.cwd());
    const graph = scanOrExit(target);
    let patches;
    let unmatched = [];
    try {
      const resolved = resolveDecisions(decisions, graph, target);
      patches = resolved.patches;
      unmatched = resolved.unmatched;
    } catch (e) {
      console.error(`Error: ${e.message}`);
      process.exit(1);
    }
    if (unmatched.length) {
      console.error(`Unmatched decisions (${unmatched.length}):`);
      for (const u of unmatched) console.error(`  - ${u.reason}`);
    }
    const result = await apply(patches, target);
    if (summaryFlag) {
      const { formatApply } = await import('../src/format.js');
      console.log(formatApply(result, { unmatched: unmatched.length }));
    } else {
      console.log(JSON.stringify({ ...result, unmatched }, null, 2));
    }
    process.exit(result.failed.length > 0 || unmatched.length > 0 ? 1 : 0);
  }

  if (cmd === 'seed') {
    const target = resolve(positional[0] || '.');
    const ignore = ignoreFlag ? ignoreFlag.split(',').map(s => s.trim()).filter(Boolean) : [];
    let result;
    try {
      result = runSeed(target, {
        output: outputFlag ? resolve(outputFlag) : undefined,
        force: forceFlag,
        ignore
      });
    } catch (e) {
      console.error(`Error: ${e.message}`);
      process.exit(1);
    }
    if (summaryFlag) {
      const { formatSeed } = await import('../src/format.js');
      console.log(formatSeed(result));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
    process.exit(0);
  }

  if (cmd === 'demo') {
    let result;
    try {
      const { createDemo } = await import('../src/demo.js');
      result = createDemo(targetFlag ? { target: resolve(targetFlag) } : {});
    } catch (e) {
      console.error(`Error: ${e.message}`);
      process.exit(1);
    }
    const { formatDemo } = await import('../src/format.js');
    console.log(formatDemo(result));
    process.exit(0);
  }

  if (cmd === 'init') {
    const target = resolve(positional[0] || '.');
    let result;
    try {
      const { init } = await import('../src/init.js');
      result = await init(target, {
        mode: modeFlag,
        starter: starterRequested,
        agent: agentFlag,
        force: forceFlag
      });
    } catch (e) {
      console.error(`Error: ${e.message}`);
      process.exit(1);
    }
    if (summaryFlag) {
      const { formatInit } = await import('../src/format.js');
      console.log(formatInit(result));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
    process.exit(0);
  }

  if (cmd === 'agent') {
    if (positional[0] !== 'init') {
      console.error(`Error: unknown agent command "${positional[0] || ''}"\n`);
      console.log('Usage: polish agent init [--claude] [--cursor] [--windsurf] [--target=dir] [--force]');
      process.exit(2);
    }
    const platforms = [
      claudeFlag ? 'claude' : null,
      cursorFlag ? 'cursor' : null,
      windsurfFlag ? 'windsurf' : null
    ].filter(Boolean);
    if (platforms.length === 0) {
      console.error('Error: no agent platform selected\n');
      console.log('Usage: polish agent init [--claude] [--cursor] [--windsurf] [--target=dir] [--force]');
      process.exit(2);
    }
    const target = resolve(targetFlag || positional[1] || '.');
    let result;
    try {
      const { agentInit } = await import('../src/agent-rule.js');
      result = await agentInit(target, { platforms, force: forceFlag });
    } catch (e) {
      console.error(`Error: ${e.message}`);
      process.exit(1);
    }
    if (summaryFlag) {
      const { formatAgentInit } = await import('../src/format.js');
      console.log(formatAgentInit(result));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
    process.exit(0);
  }

  if (cmd === 'vocab') {
    if (positional.length === 0 && !starterRequested) {
      console.error('Error: missing target\n');
      console.log('Usage: polish vocab <target|--starter=brand>');
      process.exit(2);
    }
    let result;
    try {
      result = starterRequested
        ? starterVocab(starterRequested)
        : vocab(resolve(positional[0] || '.'));
    } catch (e) {
      console.error(`Error: ${e.message}`);
      process.exit(1);
    }
    if (summaryFlag) {
      const { formatVocab } = await import('../src/format.js');
      console.log(formatVocab(result));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
    process.exit(0);
  }

  if (cmd === 'instructions') {
    let text;
    try {
      text = instructions(positional[0] ? { target: resolve(positional[0]) } : {});
    } catch (e) {
      console.error(`Error: ${e.message}`);
      process.exit(1);
    }
    process.stdout.write(text);
    process.exit(0);
  }

  if (cmd === 'preflight') {
    const file = resolve(positional[0] || '');
    if (!file || !existsSync(file)) {
      console.error(`Error: file not found: ${file || '(missing)'}\n`);
      console.log('Usage: polish preflight <file> [--vocab=dir]');
      process.exit(2);
    }
    const lang = langFromFile(file);
    if (!lang) {
      console.error(`Error: cannot infer language from file extension: ${file}\n`);
      console.log('Usage: polish preflight <file> [--vocab=dir]');
      process.exit(2);
    }
    let result;
    try {
      result = preflight({
        code: readFileSync(file, 'utf8'),
        lang,
        vocab: vocabFlag ? resolve(vocabFlag) : null
      });
    } catch (e) {
      console.error(`Error: ${e.message}`);
      process.exit(1);
    }
    if (summaryFlag) {
      const { formatPreflight } = await import('../src/format.js');
      console.log(formatPreflight(result));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
    process.exit(result.clean ? 0 : 1);
  }

  if (cmd === 'mcp') {
    await import('../src/mcp-server.js');
    return;
  }

  if (cmd === 'explain') {
    const type = positional[0];
    if (!type) {
      console.error('Error: missing finding type\n');
      console.log('Usage: polish explain <finding-type>');
      console.log('');
      const { listFindingTypes } = await import('../src/explain.js');
      console.log('Available types:');
      for (const t of listFindingTypes()) console.log(`  ${t}`);
      process.exit(2);
    }
    const { formatExplanation } = await import('../src/explain.js');
    console.log(formatExplanation(type));
    process.exit(0);
  }

  if (cmd === 'doctor') {
    const { polish_doctor } = await import('../src/handlers/polish-doctor.js');
    const report = await polish_doctor({ install: installFlag }, {});
    if (summaryFlag) {
      const { formatDoctor } = await import('../src/format.js');
      console.log(formatDoctor(report));
    } else {
      console.log(JSON.stringify(report, null, 2));
    }
    process.exit(0);
  }

  console.error(`Error: unknown command "${cmd}"\n`);
  console.log(USAGE);
  process.exit(2);
}

main();
