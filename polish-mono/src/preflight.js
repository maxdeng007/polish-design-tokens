/**
 * preflight.js — read-only generation-time literal detection.
 *
 * Checks code TEXT (never files on disk) against a vocabulary: every
 * whitelisted literal is reported as matched (a vocab token already
 * covers it), unmatched (suggest a --{kind}-{n} name), or candidate
 * (same-line escape-hatch marker). Never writes files (spec §5.3).
 */

import { parseSource, normalizeLiteral, isAlias } from './lib/parse.js';
import { readVocab } from './vocab.js';

const LANG_EXT = {
  css: 'css', scss: 'scss', less: 'less', html: 'html',
  js: 'js', jsx: 'jsx', ts: 'ts', tsx: 'tsx', mjs: 'mjs', cjs: 'cjs',
  vue: 'vue', svelte: 'svelte'
};

const MARKER_FORMS = {
  block: { re: /\/\*\s*polish:\s*candidate\s*\*\//, text: '/* polish: candidate */' },
  line: { re: /\/\/\s*polish:\s*candidate/, text: '// polish: candidate' },
  html: { re: /<!--\s*polish:\s*candidate\s*-->/, text: '<!-- polish: candidate -->' }
};

const FORMS_BY_LANG = {
  css: ['block'], scss: ['block'], less: ['block'],
  js: ['line'], jsx: ['line'], ts: ['line'], tsx: ['line'], mjs: ['line'], cjs: ['line'],
  html: ['html'],
  vue: ['block', 'line', 'html'], svelte: ['block', 'line', 'html']
};

/** Find candidate-marker lines for a language (spec §5.3 table). */
export function detectCandidates(text, lang) {
  const forms = FORMS_BY_LANG[lang] || [];
  const found = [];
  const lines = String(text).split('\n');
  lines.forEach((line, i) => {
    for (const form of forms) {
      const m = MARKER_FORMS[form].re.exec(line);
      if (m) {
        found.push({ line: i + 1, marker: m[0] });
        break;
      }
    }
  });
  return found;
}

/**
 * Run a read-only preflight check on code text.
 * @param {object} opts - { code: string, lang: string, vocab?: string | null }
 * @returns {object} PreflightResult
 * @throws {Error} usage error (message starts with "Usage:") for invalid lang
 */
export function preflight(opts) {
  const { code, lang, vocab } = opts;
  if (!LANG_EXT[lang]) {
    throw new Error(`Usage: unsupported lang "${lang}". Valid: ${Object.keys(LANG_EXT).join(', ')}`);
  }
  const ext = LANG_EXT[lang];
  const parsed = parseSource(String(code), `input.${ext}`);

  const vocabInfo = { tokenCount: 0, source: null };
  const valueToToken = new Map();
  if (vocab) {
    const { source, tokens } = readVocab(vocab);
    vocabInfo.source = source;
    vocabInfo.tokenCount = tokens.length;
    for (const t of tokens) {
      if (isAlias(t.value)) continue;
      const key = normalizeLiteral(t.value);
      if (key && !valueToToken.has(key)) valueToToken.set(key, t.name);
    }
  }

  const markerByLine = new Map(detectCandidates(code, lang).map(c => [c.line, c.marker]));
  const literals = [];
  const candidates = [];
  for (const lit of parsed.literals) {
    if (markerByLine.has(lit.line)) {
      candidates.push({
        line: lit.line,
        marker: markerByLine.get(lit.line),
        value: lit.value,
        kind: lit.kind
      });
      continue;
    }
    const key = normalizeLiteral(lit.normalized);
    const token = valueToToken.get(key);
    if (token) {
      literals.push({
        value: lit.value, normalized: lit.normalized, kind: lit.kind,
        property: lit.property, line: lit.line, status: 'matched', token
      });
    } else {
      literals.push({
        value: lit.value, normalized: lit.normalized, kind: lit.kind,
        property: lit.property, line: lit.line, status: 'unmatched'
      });
    }
  }

  // Suggest names: per kind, unmatched clusters sorted by normalized
  // value, numbered from 1 (spec §3.4, same rule as polish seed).
  const byKind = new Map();
  for (const lit of literals) {
    if (lit.status !== 'unmatched') continue;
    if (!byKind.has(lit.kind)) byKind.set(lit.kind, []);
    byKind.get(lit.kind).push(lit);
  }
  for (const [kind, list] of byKind) {
    list.sort((a, b) => (a.normalized < b.normalized ? -1 : a.normalized > b.normalized ? 1 : 0));
    list.forEach((lit, i) => {
      lit.suggestion = `--${kind}-${i + 1}`;
    });
  }

  const matchedCount = literals.filter(l => l.status === 'matched').length;
  const unmatchedCount = literals.filter(l => l.status === 'unmatched').length;
  return {
    target: null,
    lang,
    vocab: vocabInfo,
    literals,
    candidates,
    clean: unmatchedCount === 0,
    summary: {
      literalCount: literals.length,
      matchedCount,
      unmatchedCount,
      candidateCount: candidates.length
    }
  };
}
