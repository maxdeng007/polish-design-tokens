/**
 * vocab.js — read-only structured vocabulary from a project's root tokens.
 *
 * The vocabulary is the set of base tokens (scope 'root') an agent must
 * follow when generating code. Categories are exactly the literal kinds
 * of the whitelist: color, space, radius, font-size. Kind is derived from
 * the token name using the project convention --{kind}-…; names that do
 * not match are listed under `other`.
 */

import fs from 'fs';
import path from 'path';

import { scan } from './scan.js';
import { parseSource } from './lib/parse.js';
import { BUNDLED_BRANDS } from './handlers/bundled-design-md.js';

export const VOCAB_KINDS = ['color', 'space', 'radius', 'font-size'];

const KIND_RE = /^--(color|space|radius|font-size)(-|$)/;

/** Derive a token's kind from its name (spec §5.1). */
export function kindOfName(name) {
  const m = KIND_RE.exec(String(name || ''));
  return m ? m[1] : 'other';
}

/** Collect root-scope declarations from a directory or a .css file. */
export function readVocab(source) {
  const resolved = path.resolve(source);
  let declarations;
  if (fs.statSync(resolved).isFile()) {
    const text = fs.readFileSync(resolved, 'utf8');
    declarations = parseSource(text, path.basename(resolved)).declarations;
  } else {
    declarations = scan(resolved).declarations;
  }
  const seen = new Set();
  const tokens = [];
  for (const d of declarations) {
    if (d.scope !== 'root') continue;
    if (seen.has(d.name)) continue;
    seen.add(d.name);
    tokens.push({ name: d.name, kind: kindOfName(d.name), value: d.raw });
  }
  return { source: resolved, tokens };
}

/** Build the full vocab object from a target directory or file. */
export function vocab(target) {
  const { source, tokens } = readVocab(target);
  const byKind = { color: [], space: [], radius: [], 'font-size': [] };
  const other = [];
  for (const t of tokens) {
    if (byKind[t.kind]) byKind[t.kind].push(t);
    else other.push(t);
  }
  const kindCounts = {};
  for (const k of VOCAB_KINDS) {
    const n = byKind[k].length;
    if (n > 0) kindCounts[k] = n;
  }
  const gaps = VOCAB_KINDS.filter(k => byKind[k].length === 0);
  return {
    target: String(target),
    starter: null,
    tokens,
    byKind,
    other,
    gaps,
    summary: { tokenCount: tokens.length, kindCounts, gapCount: gaps.length }
  };
}

/** Build a starter vocab from one of the bundled brand reference sets. */
export function starterVocab(brand) {
  const entry = BUNDLED_BRANDS.find(b => b.name === brand);
  if (!entry) {
    const available = BUNDLED_BRANDS.map(b => b.name).join(', ');
    throw new Error(`Unknown starter brand "${brand}". Available brands: ${available}`);
  }
  const tokens = [];
  for (const [key, value] of Object.entries(entry.colors || {})) {
    tokens.push({ name: `--color-${key}`, kind: 'color', value });
  }
  if (entry.typography && entry.typography.baseSize) {
    tokens.push({ name: '--font-size-base', kind: 'font-size', value: entry.typography.baseSize });
  }
  if (entry.spacing && entry.spacing.baseUnit) {
    tokens.push({ name: '--space-base', kind: 'space', value: entry.spacing.baseUnit });
  }
  const byKind = { color: [], space: [], radius: [], 'font-size': [] };
  for (const t of tokens) byKind[t.kind].push(t);
  const kindCounts = {};
  for (const k of VOCAB_KINDS) {
    const n = byKind[k].length;
    if (n > 0) kindCounts[k] = n;
  }
  const gaps = VOCAB_KINDS.filter(k => byKind[k].length === 0);
  return {
    target: null,
    starter: { brand, source: 'bundled' },
    tokens,
    byKind,
    other: [],
    gaps,
    summary: { tokenCount: tokens.length, kindCounts, gapCount: gaps.length }
  };
}
