/**
 * seed.js — generate a draft token system from detected literal clusters.
 *
 * tokens.seed.json is the single source of truth: map[].chosenName is the
 * field the user edits and `polish confirm` rebuilds its decisions from. The
 * `decisions` array is a generated cache of that map, so the file can be
 * edited and fed straight to `polish confirm`. tokens.css is a derived
 * draft. Refuses to overwrite existing files without --force.
 */

import fs from 'fs';
import path from 'path';

import { scan } from './scan.js';
import { clusterLiterals } from './cross.js';
import { normalizeLiteral } from './lib/parse.js';

const TOKENS_CSS = 'tokens.css';
const SEED_JSON = 'tokens.seed.json';

/** Infer the token kind encoded in a conventional custom-property name. */
function tokenKindFromName(name) {
  if (/^--font-size(?:-|$)/.test(name)) return 'font-size';
  if (/^--(?:space|spacing)(?:-|$)/.test(name)) return 'space';
  if (/^--radius(?:-|$)/.test(name)) return 'radius';
  return null;
}

/** Render the derived tokens.css draft from the naming map (spec §6.4). */
function renderTokensCss(values, map) {
  const byValue = new Map(map.map(m => [`${m.value}|${m.kind}`, m]));
  const lines = [':root {'];
  for (const v of values) {
    const entry = byValue.get(`${v.value}|${v.kind}`);
    if (entry.existingToken) continue; // already defined in the project
    const name = entry.chosenName;
    const files = v.files.length;
    const where = `${v.count}× in ${files} file${files === 1 ? '' : 's'}`;
    // Only non-high names are provisional (spec §3.3) — high names are
    // derived from both signals and are adopted as-is.
    const prefix = entry.namingConfidence === 'high' ? '' : 'provisional — ';
    lines.push(`  ${name}: ${v.value}; /* ${prefix}from literal ${v.value} (${where}); naming ${entry.namingConfidence} */`);
  }
  lines.push('}');
  return lines.join('\n') + '\n';
}

/**
 * Generate a draft token system for a target directory.
 * @param {string} target directory to scan for literal clusters
 * @param {object} [opts] { output?: string, force?: boolean, ignore?: string[] }
 * @returns {object} SeedResult
 */
export function seed(target, opts = {}) {
  const outDir = path.resolve(opts.output || target);
  const graph = scan(target, { ignore: opts.ignore || [] });
  const rootNames = new Set(
    (graph.declarations || []).filter(d => d.scope === 'root').map(d => d.name)
  );
  const clusters = clusterLiterals(graph.literals || [], rootNames);

  // Reuse existing root tokens when a literal already has a canonical value.
  // This keeps seed from inventing `--color-17` for a value that is already
  // `--brand`; tokens.css skips these entries, while tokens.seed.json keeps
  // the tokenize decision so `confirm` can replace the literal with var(--brand).
  const rootValues = new Map();
  for (const d of graph.declarations || []) {
    if (d.scope !== 'root' || d.dynamic) continue;    const value = normalizeLiteral(d.resolved || d.raw);
    const kind = d.kind === 'color' ? 'color' : tokenKindFromName(d.name);
    if (!value || !kind) continue;
    const key = `${kind}|${value}`;
    if (!rootValues.has(key)) rootValues.set(key, d.name);
  }

  const values = clusters.map(c => ({
    value: c.value,
    normalized: c.normalized,
    kind: c.kind,
    count: c.count,
    files: c.files,
    existingToken: rootValues.get(`${c.kind}|${c.normalized}`) || null
  }));
  const map = clusters.map(c => {
    const existingToken = rootValues.get(`${c.kind}|${c.normalized}`) || null;
    return {
      value: c.value,
      kind: c.kind,
      chosenName: existingToken || c.suggestedName,
      provisional: existingToken ? false : c.namingConfidence !== 'high',
      namingConfidence: existingToken ? 'high' : c.namingConfidence,
      suggestionBasis: existingToken
        ? `matches existing token ${existingToken}`
        : c.suggestionBasis,
      existingToken: Boolean(existingToken)
    };
  });
  const decisions = map.map(m => ({ action: 'tokenize', value: m.value, kind: m.kind, to: m.chosenName }));
  const naming = {
    high: map.filter(m => m.namingConfidence === 'high').length,
    medium: map.filter(m => m.namingConfidence === 'medium').length,
    low: map.filter(m => m.namingConfidence === 'low').length
  };
  const existingCount = map.filter(m => m.existingToken).length;
  const newTokenCount = map.length - existingCount;

  const tokensCssPath = path.join(outDir, TOKENS_CSS);
  const seedPath = path.join(outDir, SEED_JSON);
  const existing = [tokensCssPath, seedPath].filter(p => fs.existsSync(p));
  if (existing.length && !opts.force) {
    const err = new Error(
      `Refusing to overwrite existing file(s):\n  ${existing.join('\n  ')}\n` +
      'Re-run with --force to overwrite.'
    );
    err.code = 'SEED_EXISTS';
    err.conflicting = existing;
    throw err;
  }

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(tokensCssPath, renderTokensCss(values, map), 'utf8');
  fs.writeFileSync(
    seedPath,
    JSON.stringify({ target: String(target), values, map, decisions }, null, 2) + '\n',
    'utf8'
  );

  return {
    target: String(target),
    output: outDir,
    tokensCss: tokensCssPath,
    seedFile: seedPath,
    outputFiles: [tokensCssPath, seedPath],
    tokenCount: map.length,
    clusterCount: clusters.length,
    existingCount,
    newTokenCount,
    naming,
    decisions
  };
}
