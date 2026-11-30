# Generation-Side Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the generation-side bridge for v1.11.0 — `polish vocab`, `polish instructions`, `polish preflight` (all read-only), the MCP prompts capability, starter vocabularies from bundled brands, and the supporting types/exports/CI/docs.

**Architecture:** Three new read-only modules (`src/vocab.js`, `src/instructions.js`, `src/preflight.js`) reuse the existing `parseSource` text-level parser and `scan()`; they are exposed via CLI commands, two new MCP tools (`polish_vocab`, `polish_preflight` → 12 tools), and one MCP prompt (`polish_token_contract`). The candidate escape hatch (`/* polish: candidate */` / `// polish: candidate` / `<!-- polish: candidate -->`) is recognized per-language by preflight.

**Tech Stack:** Node.js ≥ 18, ESM, `node:test` + `node:assert/strict`, no new runtime dependencies. TypeScript (devDependency) for `tsc` declaration checks.

**Spec:** `docs/superpowers/specs/2026-11-27-generation-side-integration-design.md` — the plan argues from the spec; executors read both.

## Global Constraints

- **The generation-side layer is strictly read-only**: `vocab`, `instructions`, `preflight` never write files (spec §3.7). Covered by a snapshot test.
- **Candidate marker forms (verbatim, case-sensitive)**: CSS/SCSS/LESS `/* polish: candidate */`; JS/TS `// polish: candidate`; HTML `<!-- polish: candidate -->`; Vue/Svelte accept all three (spec §3.3, §5.3).
- **Preflight suggestion naming**: `--{kind}-{n}`, per kind, unmatched clusters sorted by normalized value, numbered from 1 (spec §3.4).
- **vocab kind derivation**: name must match `^--(color|space|radius|font-size)(-|$)`; the four categories are exactly `['color', 'space', 'radius', 'font-size']` in that fixed order (spec §5.1).
- **MCP tool count is 12** after this plan (10 existing + `polish_vocab` + `polish_preflight`); `polish instructions` is CLI-only plus the MCP prompt (spec §3.1).
- **No token values from `BUNDLED_BRANDS` may be duplicated into new source files** — starter mode reads the bundled module at runtime. Generic CSS literal examples (`#fff`, `8px`) in tests/specs are fine.
- **`HANDOFF.md` and `polish-design-tokens-evaluation.md` are never committed, pushed, or uploaded.**
- Version becomes **1.11.0**; `package.json` and `package-lock.json` versions must be synced and committed **before** any release tag (release-pipeline lesson).
- Tests run with `node --test test/*.test.js` from `polish-mono/`; typecheck with `npx tsc` from `polish-mono/`.

## File Structure

| File | Responsibility |
|---|---|
| `polish-mono/src/vocab.js` (new) | `readVocab`, `vocab`, `starterVocab`, `VOCAB_KINDS`, `kindOfName` |
| `polish-mono/src/instructions.js` (new) | `instructions(opts)` → contract text |
| `polish-mono/src/preflight.js` (new) | `detectCandidates`, `preflight` |
| `polish-mono/src/handlers/polish-vocab.js` (new) | MCP handler for `polish_vocab` |
| `polish-mono/src/handlers/polish-preflight.js` (new) | MCP handler for `polish_preflight` |
| `polish-mono/src/mcp-server.js` | +2 tools, +prompts capability |
| `polish-mono/bin/polish.mjs` | +`vocab`, `instructions`, `preflight` commands |
| `polish-mono/src/index.js` / `src/index.d.ts` / `src/types.d.ts` | Node API exports + types |
| `polish-mono/src/format.js` | +`formatVocab`, `formatPreflight` |
| `polish-mono/package.json` | exports `./vocab`, `./instructions`, `./preflight`; version 1.11.0 |
| `polish-mono/test/vocab.test.js`, `test/instructions.test.js`, `test/preflight.test.js`, `test/cli-generation.test.js` (new) | module + CLI tests |
| `polish-mono/test/mcp.test.js`, `test/index.test.js` | extended |
| `.github/workflows/ci.yml` | tool count 12, prompts handshake, subpath list |
| `CHANGELOG.md`, README ×4, `polish-mono/docs/mcp-integration.*` | docs sync |

---

### Task 1: vocab core (`src/vocab.js`)

**Files:**
- Create: `polish-mono/src/vocab.js`
- Modify: `polish-mono/src/format.js` (append `formatVocab`)
- Test: `polish-mono/test/vocab.test.js`

**Interfaces:**
- Consumes: `scan` from `./scan.js`; `parseSource` from `./lib/parse.js`; `BUNDLED_BRANDS` from `./handlers/bundled-design-md.js`.
- Produces (used by later tasks):
  - `export const VOCAB_KINDS = ['color', 'space', 'radius', 'font-size']`
  - `export function kindOfName(name: string): string` — returns one of the four kinds, or `'other'`.
  - `export function readVocab(source: string): { source: string, tokens: Array<{ name: string, kind: string, value: string }> }` — `source` is a directory or a `.css` file; returns root-scope declarations (`scope === 'root'`), deduplicated by name (first declaration wins).
  - `export function vocab(target: string): Vocab` — full vocab object.
  - `export function starterVocab(brand: string): Vocab` — throws on unknown brand.

`Vocab` shape (spec §5.1):
```ts
{
  target: string,
  starter: null | { brand: string, source: 'bundled' },
  tokens: Array<{ name: string, kind: string, value: string }>,
  byKind: { color: VocabToken[], space: VocabToken[], radius: VocabToken[], font-size: VocabToken[] },
  other: VocabToken[],
  gaps: string[],          // subset of VOCAB_KINDS with zero tokens, fixed order
  summary: { tokenCount: number, kindCounts: Record<string, number>, gapCount: number }
}
```

- [ ] **Step 1: Write the failing test**

Create `polish-mono/test/vocab.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { vocab, starterVocab, readVocab, VOCAB_KINDS } from '../src/vocab.js';

const TMP = path.join(path.dirname(fileURLToPath(import.meta.url)), '.vocab-tmp');

function writeTokens(css) {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(path.join(TMP, 'tokens.css'), css, 'utf8');
  return TMP;
}

test('vocab reads root tokens, derives kind from name, groups byKind and gaps', () => {
  const dir = writeTokens(
    ':root {\n' +
    '  --color-bg: #0a0a0a;\n' +
    '  --color-text: #fff;\n' +
    '  --space-1: 8px;\n' +
    '}\n'
  );
  const result = vocab(dir);
  assert.deepEqual(result.tokens.map(t => t.name), ['--color-bg', '--color-text', '--space-1']);
  assert.deepEqual(result.byKind.color.map(t => t.name), ['--color-bg', '--color-text']);
  assert.deepEqual(result.byKind.space.map(t => t.name), ['--space-1']);
  assert.deepEqual(result.byKind.radius, []);
  assert.deepEqual(result.byKind['font-size'], []);
  assert.deepEqual(result.gaps, ['radius', 'font-size']);
  assert.equal(result.summary.tokenCount, 3);
  assert.deepEqual(result.summary.kindCounts, { color: 2, space: 1 });
  assert.equal(result.summary.gapCount, 2);
  assert.equal(result.starter, null);
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('vocab is root-only: theme and selector tokens are excluded', () => {
  const dir = writeTokens(
    ':root {\n  --color-bg: #0a0a0a;\n}\n' +
    '[data-theme="dark"] {\n  --color-bg: #000;\n}\n' +
    '.card {\n  --color-bg: #111;\n}\n'
  );
  const result = vocab(dir);
  assert.deepEqual(result.tokens.map(t => t.name), ['--color-bg']);
  assert.equal(result.tokens[0].value, '#0a0a0a');
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('vocab puts non-convention names in other', () => {
  const dir = writeTokens(':root {\n  --color-bg: #0a0a0a;\n  --brandX: #123;\n}\n');
  const result = vocab(dir);
  assert.deepEqual(result.other.map(t => t.name), ['--brandX']);
  assert.equal(result.other[0].kind, 'other');
  assert.equal(result.summary.tokenCount, 2);
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('vocab on an empty project reports all four kinds as gaps', () => {
  fs.mkdirSync(TMP, { recursive: true });
  const result = vocab(TMP);
  assert.deepEqual(result.tokens, []);
  assert.deepEqual(result.gaps, VOCAB_KINDS);
  assert.equal(result.summary.gapCount, 4);
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('starterVocab builds from a bundled brand with --color- prefixes', () => {
  const result = starterVocab('vercel');
  assert.equal(result.starter.brand, 'vercel');
  assert.equal(result.starter.source, 'bundled');
  const names = result.tokens.map(t => t.name);
  assert.ok(names.includes('--color-bg-primary'), 'color keys get --color- prefix');
  assert.ok(names.includes('--font-size-base'), 'baseSize becomes --font-size-base');
  assert.ok(names.includes('--space-base'), 'baseUnit becomes --space-base');
  assert.ok(result.tokens.every(t => t.kind !== 'radius'), 'starter emits no radius tokens');
  assert.ok(result.gaps.includes('radius'), 'radius stays a gap');
  assert.ok(result.summary.tokenCount >= 3);
});

test('starterVocab rejects an unknown brand and lists available brands', () => {
  assert.throws(
    () => starterVocab('not-a-brand'),
    (err) => {
      assert.match(err.message, /not-a-brand/);
      assert.match(err.message, /vercel/);
      return true;
    }
  );
});

test('readVocab accepts a tokens.css file directly', () => {
  const file = path.join(writeTokens(':root {\n  --color-bg: #0a0a0a;\n}\n'), 'tokens.css');
  const { tokens } = readVocab(file);
  assert.deepEqual(tokens.map(t => t.name), ['--color-bg']);
  fs.rmSync(TMP, { recursive: true, force: true });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd polish-mono && node --test test/vocab.test.js`
Expected: FAIL — `Cannot find module '../src/vocab.js'` (or import error).

- [ ] **Step 3: Write minimal implementation**

Create `polish-mono/src/vocab.js`:

```js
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
  for (const k of VOCAB_KINDS) kindCounts[k] = byKind[k].length;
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
  for (const k of VOCAB_KINDS) kindCounts[k] = byKind[k].length;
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
```

- [ ] **Step 4: Add `formatVocab` to `polish-mono/src/format.js`**

Append at the end of `src/format.js`:

```js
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
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd polish-mono && node --test test/vocab.test.js`
Expected: all 7 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add polish-mono/src/vocab.js polish-mono/src/format.js polish-mono/test/vocab.test.js
git commit -m "feat: add polish vocab core with root-token extraction and brand starters"
```

---

### Task 2: instructions contract (`src/instructions.js`)

**Files:**
- Create: `polish-mono/src/instructions.js`
- Test: `polish-mono/test/instructions.test.js`

**Interfaces:**
- Consumes: `readVocab`, `VOCAB_KINDS` from `./vocab.js` (Task 1).
- Produces: `export function instructions(opts?: { target?: string }): string` — returns the contract markdown (spec §5.2 exact wording).

- [ ] **Step 1: Write the failing test**

Create `polish-mono/test/instructions.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { instructions } from '../src/instructions.js';

const TMP = path.join(path.dirname(fileURLToPath(import.meta.url)), '.instructions-tmp');

test('generic contract contains the three rules and all three marker forms', () => {
  const text = instructions();
  assert.match(text, /Use tokens, never raw literals/);
  assert.match(text, /var\(--name\)/);
  assert.match(text, /\/\* polish: candidate \*\//);
  assert.match(text, /\/\/ polish: candidate/);
  assert.match(text, /<!-- polish: candidate -->/);
  assert.match(text, /polish preflight/);
  assert.match(text, /polish check/);
  assert.match(text, /polish vocab/);
  assert.doesNotMatch(text, /Allowed tokens/);
});

test('contract with target embeds allowed tokens grouped by kind in fixed order', () => {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(
    path.join(TMP, 'tokens.css'),
    ':root {\n  --color-bg: #0a0a0a;\n  --space-1: 8px;\n  --brandX: #123;\n}\n',
    'utf8'
  );
  const text = instructions({ target: TMP });
  assert.match(text, /## Allowed tokens \(from .*\)/);
  const colorIdx = text.indexOf('- color: --color-bg');
  const spaceIdx = text.indexOf('- space: --space-1');
  assert.ok(colorIdx > -1 && spaceIdx > -1, 'allowed token bullets present');
  assert.ok(colorIdx < spaceIdx, 'color bullet before space bullet (fixed order)');
  assert.doesNotMatch(text, /--brandX/, 'other-kind tokens are not listed');
  fs.rmSync(TMP, { recursive: true, force: true });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd polish-mono && node --test test/instructions.test.js`
Expected: FAIL — `Cannot find module '../src/instructions.js'`.

- [ ] **Step 3: Write minimal implementation**

Create `polish-mono/src/instructions.js`:

```js
/**
 * instructions.js — generate the token-contract text for injection into
 * AGENTS.md / CLAUDE.md (and the MCP polish_token_contract prompt).
 *
 * Read-only: reads root tokens when a target is given, prints text only.
 */

import { readVocab, VOCAB_KINDS } from './vocab.js';

const HEADER = '## Design token contract (generated by `polish instructions`)';

const BODY = [
  '',
  'This project uses design tokens. When writing or editing UI code:',
  '',
  '1. **Use tokens, never raw literals.** Reference colors, spacing, radii,',
  '   and font sizes through `var(--name)`. Never hardcode values such as',
  '   hex colors, `px` dimensions, or named colors in their place.',
  '',
  '2. **Candidate escape hatch.** If a value you need has no token: do not',
  '   hardcode it, and do not add a new token to the token file on your own.',
  '   Mark the line with a candidate marker and continue:',
  '   - CSS: `/* polish: candidate */`',
  '   - JavaScript / TypeScript: `// polish: candidate`',
  '   - HTML: `<!-- polish: candidate -->`',
  '   A marked literal is a recorded gap, not a violation.',
  '',
  '3. **Verify before finishing.** Run `polish preflight` on the code you',
  '   generated (or `polish check` on the project) and fix every unmatched',
  '   literal.'
];

/** Build the allowed-tokens section for a vocab (names only, fixed order). */
function allowedTokensSection(target, tokens) {
  const byKind = { color: [], space: [], radius: [], 'font-size': [] };
  for (const t of tokens) {
    if (t.kind !== 'other' && byKind[t.kind]) byKind[t.kind].push(t.name);
  }
  const lines = ['', `## Allowed tokens (from ${target})`, ''];
  for (const k of VOCAB_KINDS) {
    if (byKind[k].length) lines.push(`- ${k}: ${byKind[k].join(', ')}`);
  }
  return lines.join('\n');
}

/**
 * Generate the token-contract markdown.
 * @param {object} [opts] - { target?: string } — when given, root tokens are
 *   read from the target and embedded as an "Allowed tokens" section.
 * @returns {string} contract text
 */
export function instructions(opts = {}) {
  const parts = [HEADER, ...BODY];
  if (opts.target) {
    const { tokens } = readVocab(opts.target);
    parts.push(allowedTokensSection(opts.target, tokens));
  } else {
    parts.push('', 'No target given — run `polish vocab <target>` to see the project vocabulary.');
  }
  return parts.join('\n');
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd polish-mono && node --test test/instructions.test.js`
Expected: both tests PASS.

- [ ] **Step 5: Commit**

```bash
git add polish-mono/src/instructions.js polish-mono/test/instructions.test.js
git commit -m "feat: add polish instructions contract generator"
```

---

### Task 3: preflight core (`src/preflight.js`)

**Files:**
- Create: `polish-mono/src/preflight.js`
- Modify: `polish-mono/src/format.js` (append `formatPreflight`)
- Test: `polish-mono/test/preflight.test.js`

**Interfaces:**
- Consumes: `parseSource`, `normalizeValue`, `isAlias` from `./lib/parse.js`; `readVocab`, `VOCAB_KINDS` from `./vocab.js` (Task 1).
- Produces:
  - `export function detectCandidates(text: string, lang: string): Array<{ line: number, marker: string }>` — line numbers (1-based) containing a candidate marker for the language, with the matched marker text.
  - `export function preflight(opts: { code: string, lang: string, vocab?: string | null }): PreflightResult` — throws a usage error (message starts with `Usage:`) for invalid/unsupported `lang`.

`PreflightResult` shape (spec §5.3):
```ts
{
  target: string | null,          // file path in file mode, null in --code mode
  lang: string,
  vocab: { tokenCount: number, source: string | null },
  literals: Array<{ value, normalized, kind, property, line, status: 'matched'|'unmatched', token?: string, suggestion?: string }>,
  candidates: Array<{ line, marker, value, kind }>,
  clean: boolean,                 // true iff unmatchedCount === 0
  summary: { literalCount, matchedCount, unmatchedCount, candidateCount }
}
```

- [ ] **Step 1: Write the failing test**

Create `polish-mono/test/preflight.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { preflight, detectCandidates } from '../src/preflight.js';

const TMP = path.join(path.dirname(fileURLToPath(import.meta.url)), '.preflight-tmp');

function writeVocab() {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(
    path.join(TMP, 'tokens.css'),
    ':root {\n  --color-bg: #fff;\n  --space-1: 8px;\n}\n',
    'utf8'
  );
  return TMP;
}

test('detectCandidates is language-aware', () => {
  const css = detectCandidates('a { color: #fff; } /* polish: candidate */', 'css');
  assert.equal(css.length, 1);
  assert.equal(css[0].line, 1);
  assert.match(css[0].marker, /\/\* polish: candidate \*\//);

  const js = detectCandidates('const a = 1; // polish: candidate', 'js');
  assert.equal(js.length, 1);
  assert.match(js[0].marker, /\/\/ polish: candidate/);

  const html = detectCandidates('<!-- polish: candidate -->', 'html');
  assert.equal(html.length, 1);
  assert.match(html[0].marker, /<!-- polish: candidate -->/);

  // CSS does not recognize the JS line form
  assert.equal(detectCandidates('a { color: #fff; } // polish: candidate', 'css').length, 0);
});

test('preflight matches vocab tokens by normalized value', () => {
  const dir = writeVocab();
  const result = preflight({ code: 'a { color: #fff; b { padding: 8px; } }', lang: 'css', vocab: dir });
  assert.equal(result.vocab.tokenCount, 2);
  assert.equal(result.literals.length, 2);
  const color = result.literals.find(l => l.value === '#fff');
  assert.equal(color.status, 'matched');
  assert.equal(color.token, '--color-bg');
  assert.equal(result.summary.matchedCount, 2);
  assert.equal(result.clean, true);
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('preflight suggests --{kind}-{n} for unmatched literals, sorted by value', () => {
  const dir = writeVocab();
  const result = preflight({
    code: 'a { color: #000; color: #111; padding: 4px; }',
    lang: 'css',
    vocab: dir
  });
  const unmatched = result.literals.filter(l => l.status === 'unmatched');
  assert.equal(unmatched.length, 3);
  assert.deepEqual(
    unmatched.map(l => l.suggestion),
    ['--color-1', '--color-2', '--space-1']
  );
  assert.equal(result.clean, false);
  assert.equal(result.summary.unmatchedCount, 3);
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('preflight exempts same-line candidate markers, per language', () => {
  const css = preflight({
    code: 'a { color: #000; } /* polish: candidate */\nb { color: #111; }',
    lang: 'css'
  });
  assert.equal(css.candidates.length, 1);
  assert.equal(css.candidates[0].value, '#000');
  assert.equal(css.summary.candidateCount, 1);
  assert.equal(css.summary.unmatchedCount, 1, 'only the unmarked literal is unmatched');
  assert.equal(css.clean, false);

  const js = preflight({
    code: "style={{ color: '#000' }} // polish: candidate\nconst b = '#111';",
    lang: 'jsx'
  });
  assert.equal(js.candidates.length, 1);
  assert.equal(js.summary.unmatchedCount, 1);

  const html = preflight({
    code: '<div style="color: #000"><!-- polish: candidate --></div><div style="color: #111"></div>',
    lang: 'html'
  });
  assert.equal(html.candidates.length, 1);
  assert.equal(html.summary.unmatchedCount, 1);
});

test('preflight does not exempt literals on lines without the marker', () => {
  const result = preflight({
    code: '/* polish: candidate */\na { color: #000; }',
    lang: 'css'
  });
  assert.equal(result.candidates.length, 0);
  assert.equal(result.summary.unmatchedCount, 1);
});

test('preflight rejects invalid and unsupported langs', () => {
  assert.throws(() => preflight({ code: 'a{}', lang: 'nope' }), /Usage:/);
});

test('preflight never writes files', () => {
  const dir = writeVocab();
  const before = fs.readdirSync(dir).sort();
  const result = preflight({ code: 'a { color: #000; }', lang: 'css', vocab: dir });
  assert.ok(result);
  assert.deepEqual(fs.readdirSync(dir).sort(), before, 'directory state unchanged');
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('preflight skips alias-valued vocab tokens when matching', () => {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(
    path.join(TMP, 'tokens.css'),
    ':root {\n  --color-bg: var(--base);\n  --color-text: #fff;\n}\n',
    'utf8'
  );
  const result = preflight({ code: 'a { color: #fff; }', lang: 'css', vocab: TMP });
  const color = result.literals.find(l => l.value === '#fff');
  assert.equal(color.status, 'matched');
  assert.equal(color.token, '--color-text', 'alias token --color-bg never matches');
  fs.rmSync(TMP, { recursive: true, force: true });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd polish-mono && node --test test/preflight.test.js`
Expected: FAIL — `Cannot find module '../src/preflight.js'`.

- [ ] **Step 3: Write minimal implementation**

Create `polish-mono/src/preflight.js`:

```js
/**
 * preflight.js — read-only generation-time literal detection.
 *
 * Checks code TEXT (never files on disk) against a vocabulary: every
 * whitelisted literal is reported as matched (a vocab token already
 * covers it), unmatched (suggest a --{kind}-{n} name), or candidate
 * (same-line escape-hatch marker). Never writes files (spec §5.3).
 */

import fs from 'fs';
import path from 'path';

import { parseSource, normalizeValue, isAlias } from './lib/parse.js';
import { readVocab, VOCAB_KINDS } from './vocab.js';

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
      const key = normalizeValue(t.value);
      if (key && !valueToToken.has(key)) valueToToken.set(key, t.name);
    }
  }

  const candidateLines = new Set(detectCandidates(code, lang).map(c => c.line));
  const literals = [];
  const candidates = [];
  for (const lit of parsed.literals) {
    if (candidateLines.has(lit.line)) {
      candidates.push({
        line: lit.line,
        marker: detectCandidates(code, lang).find(c => c.line === lit.line).marker,
        value: lit.value,
        kind: lit.kind
      });
      continue;
    }
    const key = normalizeValue(lit.normalized);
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
  const suggestions = new Map();
  for (const [kind, list] of byKind) {
    list.sort((a, b) => (a.normalized < b.normalized ? -1 : a.normalized > b.normalized ? 1 : 0));
    list.forEach((lit, i) => {
      const name = `--${kind}-${i + 1}`;
      lit.suggestion = name;
      suggestions.set(lit, name);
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
```

Note: `detectCandidates(code, lang).find(...)` inside the loop re-scans; the implementation above is correct but slightly wasteful. The implementer may optimize by building a `Map<line, marker>` once and using it for both the set and the candidate entries — behavior must stay identical.

- [ ] **Step 4: Add `formatPreflight` to `polish-mono/src/format.js`**

Append at the end of `src/format.js`:

```js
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
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd polish-mono && node --test test/preflight.test.js`
Expected: all 8 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add polish-mono/src/preflight.js polish-mono/src/format.js polish-mono/test/preflight.test.js
git commit -m "feat: add read-only polish preflight with candidate-marker detection"
```

---

### Task 4: MCP surface — two tools + prompts capability

**Files:**
- Create: `polish-mono/src/handlers/polish-vocab.js`, `polish-mono/src/handlers/polish-preflight.js`
- Modify: `polish-mono/src/mcp-server.js`
- Test: `polish-mono/test/mcp.test.js` (extend)

**Interfaces:**
- Consumes: `vocab`, `starterVocab` from `../vocab.js` (Task 1); `preflight` from `../preflight.js` (Task 3); `instructions` from `../instructions.js` (Task 2).
- Produces: MCP tools `polish_vocab` and `polish_preflight` (12 tools total); MCP prompt `polish_token_contract`; `initialize` advertises `capabilities: { tools: {}, prompts: {} }`.

- [ ] **Step 1: Write the failing tests**

Append to `polish-mono/test/mcp.test.js`:

```js
test('MCP tools/list has 12 tools including the generation-side tools', () => {
  const responses = rpc([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' }
  ]);
  const tools = responses.get(2).result.tools;
  assert.equal(tools.length, 12, `expected 12 tools, got ${tools.length}`);
  const names = tools.map(t => t.name);
  assert.ok(names.includes('polish_vocab'), 'polish_vocab should exist');
  assert.ok(names.includes('polish_preflight'), 'polish_preflight should exist');
  assert.ok(!names.includes('polish_instructions'), 'instructions is CLI-only + prompt');
  for (const t of tools) {
    if (!t.outputSchema) { assert.fail('Tool ' + t.name + ' missing outputSchema'); }
  }
});

test('MCP initialize advertises the prompts capability', () => {
  const responses = rpc([{ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }]);
  const caps = responses.get(1).result.capabilities;
  assert.ok(caps.tools, 'should advertise tools capability');
  assert.ok(caps.prompts, 'should advertise prompts capability');
});

test('MCP prompts/list returns polish_token_contract', () => {
  const responses = rpc([{ jsonrpc: '2.0', id: 1, method: 'prompts/list', params: {} }]);
  const prompts = responses.get(1).result.prompts;
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].name, 'polish_token_contract');
  assert.deepEqual(prompts[0].arguments, [
    { name: 'target', description: expect.stringMatching(/target/), required: false }
  ].map(a => ({ ...a, description: String(a.description) })));
});

test('MCP prompts/get returns the contract text', () => {
  const responses = rpc([
    { jsonrpc: '2.0', id: 1, method: 'prompts/get', params: { name: 'polish_token_contract', arguments: {} } }
  ]);
  const result = responses.get(1).result;
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].role, 'user');
  assert.match(result.messages[0].content.text, /Design token contract/);
  assert.match(result.messages[0].content.text, /\/\* polish: candidate \*\//);
});

test('MCP prompts/get with target embeds the allowed tokens', () => {
  const dir = makeProject(':root {\n  --color-bg: #0a0a0a;\n}\n');
  const responses = rpc([
    { jsonrpc: '2.0', id: 1, method: 'prompts/get', params: { name: 'polish_token_contract', arguments: { target: dir } } }
  ]);
  const text = responses.get(1).result.messages[0].content.text;
  assert.match(text, /--color-bg/);
});

test('MCP unknown prompt returns -32601', () => {
  const responses = rpc([
    { jsonrpc: '2.0', id: 1, method: 'prompts/get', params: { name: 'nope', arguments: {} } }
  ]);
  assert.equal(responses.get(1).error.code, -32601);
});

test('MCP polish_vocab returns structured vocab', () => {
  const dir = makeProject(':root {\n  --color-bg: #0a0a0a;\n  --space-1: 8px;\n}\n');
  const responses = rpc([
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'polish_vocab', arguments: { target: dir } } }
  ]);
  const call = responses.get(1);
  assert.ok(call.result && !call.error, `vocab should succeed: ${JSON.stringify(call)}`);
  const report = JSON.parse(call.result.content[0].text);
  assert.equal(report.summary.tokenCount, 2);
  assert.deepEqual(report.gaps, ['radius', 'font-size']);
  assert.deepEqual(report.vocab || report.starter || null, null);
});

test('MCP polish_vocab rejects missing target and unknown starter', () => {
  const responses = rpc([
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'polish_vocab', arguments: {} } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'polish_vocab', arguments: { starter: 'nope' } } }
  ]);
  assert.equal(responses.get(1).result.isError, true);
  assert.equal(responses.get(2).result.isError, true);
});

test('MCP polish_preflight checks code text end-to-end', () => {
  const dir = makeProject(':root {\n  --color-bg: #fff;\n}\n');
  const responses = rpc([
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
      name: 'polish_preflight',
      arguments: { code: 'a { color: #fff; b { color: #000; } }', lang: 'css', vocab: dir }
    } }
  ]);
  const call = responses.get(1);
  assert.ok(call.result && !call.error, `preflight should succeed: ${JSON.stringify(call)}`);
  const report = JSON.parse(call.result.content[0].text);
  assert.equal(report.summary.matchedCount, 1);
  assert.equal(report.summary.unmatchedCount, 1);
  assert.equal(report.clean, false);
});

test('MCP polish_preflight rejects missing required args', () => {
  const responses = rpc([
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'polish_preflight', arguments: { code: 'a{}' } } }
  ]);
  assert.equal(responses.get(1).result.isError, true);
});
```

Note: the `prompts/list` assertion uses `expect.stringMatching` — replace that line with a plain assertion to avoid the unavailable `expect` global:

```js
  assert.equal(prompts[0].arguments[0].name, 'target');
  assert.equal(prompts[0].arguments[0].required, false);
```

(Use this simpler assertion instead of the `expect.stringMatching` version.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd polish-mono && node --test test/mcp.test.js`
Expected: FAIL — tool count is 10 (not 12), `prompts/list` returns method-not-found, `polish_vocab`/`polish_preflight` unknown tools.

- [ ] **Step 3: Create the two MCP handlers**

Create `polish-mono/src/handlers/polish-vocab.js`:

```js
/**
 * Handle polish_vocab tool call.
 * @param {object} params - { target?: string, starter?: string }
 * @param {object} deps - Dependencies
 * @returns {Promise<object>} Vocab
 */
import { vocab, starterVocab } from '../vocab.js';

export async function polish_vocab(params, deps) {
  try {
    const starter = params.starter;
    const result = starter
      ? starterVocab(starter)
      : vocab(params.target);
    if (!params.starter && !params.target) {
      throw new Error('target is required (or pass starter)');
    }
    return result;
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: err.message || String(err) }]
    };
  }
}
```

Create `polish-mono/src/handlers/polish-preflight.js`:

```js
/**
 * Handle polish_preflight tool call.
 * @param {object} params - { code: string (required), lang: string (required), vocab?: string }
 * @param {object} deps - Dependencies
 * @returns {Promise<object>} PreflightResult
 */
import { preflight } from '../preflight.js';

export async function polish_preflight(params, deps) {
  try {
    if (!params.code) throw new Error('code is required');
    if (!params.lang) throw new Error('lang is required');
    return preflight({ code: params.code, lang: params.lang, vocab: params.vocab || null });
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: err.message || String(err) }]
    };
  }
}
```

- [ ] **Step 4: Wire the MCP server**

In `polish-mono/src/mcp-server.js`:

1. Add imports after the existing handler imports:

```js
import { polish_vocab } from './handlers/polish-vocab.js';
import { polish_preflight } from './handlers/polish-preflight.js';
import { instructions } from './instructions.js';
```

2. Add to the `tools` map after `polish_seed`:

```js
tools['polish_vocab'] = async (args) => { return await polish_vocab(args, {}); };
tools['polish_preflight'] = async (args) => { return await polish_preflight(args, {}); };
```

3. Add the two tool definitions to `toolDefinitions` (before the closing `];`):

```js
  {
    name: 'polish_vocab',
    description: 'Read-only structured vocabulary from a project root tokens: tokens grouped by kind (color/space/radius/font-size) plus gaps (categories with no token). Pass starter for a cold-start vocab from a bundled brand.',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Directory or .css file to read root tokens from' },
        starter: { type: 'string', description: 'Bundled brand name for a starter vocab (e.g. "vercel")' }
      }
    },
    outputSchema: {
      type: 'object',
      properties: {
        target: { type: ['string', 'null'] },
        starter: { type: ['object', 'null'] },
        tokens: { type: 'array' },
        byKind: { type: 'object' },
        other: { type: 'array' },
        gaps: { type: 'array', items: { type: 'string' } },
        summary: { type: 'object' }
      },
      required: ['tokens', 'byKind', 'gaps', 'summary']
    }
  },
  {
    name: 'polish_preflight',
    description: 'Read-only generation-time check of code TEXT: detects hardcoded literals, matches them against a vocab, suggests token names for unmatched ones, and separately categorizes candidate-marker lines. Never writes files.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Code text to check' },
        lang: { type: 'string', description: 'Language: css, scss, less, html, js, jsx, ts, tsx, mjs, cjs, vue, svelte' },
        vocab: { type: 'string', description: 'Optional directory or .css file providing root tokens for matching' }
      },
      required: ['code', 'lang']
    },
    outputSchema: {
      type: 'object',
      properties: {
        target: { type: ['string', 'null'] },
        lang: { type: 'string' },
        vocab: { type: 'object' },
        literals: { type: 'array' },
        candidates: { type: 'array' },
        clean: { type: 'boolean' },
        summary: { type: 'object' }
      },
      required: ['lang', 'vocab', 'literals', 'candidates', 'clean', 'summary']
    }
  }
```

4. Change the `initialize` capabilities to include prompts:

```js
      capabilities: { tools: {}, prompts: {} },
```

5. Add a prompts definition near `toolDefinitions` and handlers in `handleMessage`. After the `toolDefinitions` array, add:

```js
const promptDefinitions = [
  {
    name: 'polish_token_contract',
    description: 'The design token contract: use var(--name) never raw literals; the candidate escape-hatch marker syntax; verify with polish preflight/check.',
    arguments: [
      { name: 'target', description: 'Optional directory or .css file to embed the project root tokens', required: false }
    ]
  }
];

function buildPromptMessages(name, args) {
  const target = args && args.target;
  const text = instructions(target ? { target } : {});
  return {
    description: promptDefinitions[0].description,
    messages: [{ role: 'user', content: { type: 'text', text } }]
  };
}
```

6. In `handleMessage`, after the `tools/call` block, add:

```js
  if (method === 'prompts/list') {
    sendResult(id, { prompts: promptDefinitions });
    return;
  }

  if (method === 'prompts/get') {
    const name = params && params.name;
    if (!name || !promptDefinitions.some(p => p.name === name)) {
      sendError(id, -32601, `Unknown prompt: ${name}`);
      return;
    }
    sendResult(id, buildPromptMessages(name, params.arguments));
    return;
  }
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd polish-mono && node --test test/mcp.test.js`
Expected: all tests PASS (including the pre-existing ones and the new ones).

- [ ] **Step 6: Commit**

```bash
git add polish-mono/src/handlers/polish-vocab.js polish-mono/src/handlers/polish-preflight.js polish-mono/src/mcp-server.js polish-mono/test/mcp.test.js
git commit -m "feat: add polish_vocab and polish_preflight MCP tools plus prompts capability"
```

---

### Task 5: CLI commands — `polish vocab`, `polish instructions`, `polish preflight`

**Files:**
- Modify: `polish-mono/bin/polish.mjs`
- Test: `polish-mono/test/cli.test.js` (extend)

**Interfaces:**
- Consumes: `vocab`, `starterVocab` from `../src/vocab.js` (Task 1); `instructions` from `../src/instructions.js` (Task 2); `preflight` from `../src/preflight.js` (Task 3); `formatVocab`, `formatPreflight` from `../src/format.js` (Tasks 1, 3).
- Produces: three new CLI subcommands wired into `bin/polish.mjs`; updated USAGE text.

- [ ] **Step 1: Write the failing tests**

Append to `polish-mono/test/cli.test.js` (adapt the existing harness pattern — spawn `node bin/polish.mjs <args>` and assert on stdout/exit code):

```js
test('polish vocab --starter=vercel prints starter tokens', () => {
  const { stdout, code } = runCli(['vocab', '--starter=vercel']);
  assert.equal(code, 0);
  const report = JSON.parse(stdout);
  assert.equal(report.starter, 'vercel');
  assert.ok(report.tokens.length > 0);
  assert.deepEqual(report.gaps, ['radius', 'font-size']);
});

test('polish vocab <dir> reads root tokens', () => {
  const dir = makeProject(':root {\n  --color-bg: #fff;\n  --space-1: 8px;\n}\n');
  const { stdout, code } = runCli(['vocab', dir]);
  assert.equal(code, 0);
  const report = JSON.parse(stdout);
  assert.equal(report.summary.tokenCount, 2);
});

test('polish vocab with missing target exits 2', () => {
  const { code, stderr } = runCli(['vocab']);
  assert.equal(code, 2);
  assert.match(stderr, /Usage|target/);
});

test('polish instructions prints the contract', () => {
  const { stdout, code } = runCli(['instructions']);
  assert.equal(code, 0);
  assert.match(stdout, /Design token contract/);
  assert.match(stdout, /\/\* polish: candidate \*\//);
});

test('polish instructions <dir> embeds allowed tokens', () => {
  const dir = makeProject(':root {\n  --color-bg: #fff;\n}\n');
  const { stdout, code } = runCli(['instructions', dir]);
  assert.equal(code, 0);
  assert.match(stdout, /--color-bg/);
});

test('polish preflight <file> checks against vocab', () => {
  const dir = makeProject(':root {\n  --color-bg: #fff;\n}\n');
  const file = path.join(dir, 'comp.css');
  fs.writeFileSync(file, 'a { color: #fff; b { color: #000; } }\n', 'utf8');
  const { stdout, code } = runCli(['preflight', file, '--vocab', dir]);
  assert.equal(code, 1);
  const report = JSON.parse(stdout);
  assert.equal(report.clean, false);
  assert.equal(report.summary.unmatchedCount, 1);
});

test('polish preflight with clean code exits 0', () => {
  const dir = makeProject(':root {\n  --color-bg: #fff;\n}\n');
  const file = path.join(dir, 'comp.css');
  fs.writeFileSync(file, 'a { color: var(--color-bg); }\n', 'utf8');
  const { stdout, code } = runCli(['preflight', file, '--vocab', dir]);
  assert.equal(code, 0);
  const report = JSON.parse(stdout);
  assert.equal(report.clean, true);
});
```

Note: add a `--vocab` flag parser in Step 3 (`--vocab=dir` or `--vocab dir`). If the existing harness uses a `runCli` helper, reuse it; otherwise define one in the test file:

```js
function runCli(args) {
  const { spawnSync } = require('node:child_process');
  const res = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'polish.mjs'), ...args], { encoding: 'utf8' });
  return { stdout: res.stdout, stderr: res.stderr, code: res.status };
}
```

(If the test file is ESM, use `import { spawnSync } from 'node:child_process'` and `import.meta.url`.)

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd polish-mono && node --test test/cli.test.js`
Expected: FAIL — `polish vocab`, `polish instructions`, `polish preflight` are unknown commands (exit 2 / stderr).

- [ ] **Step 3: Wire the CLI commands**

In `polish-mono/bin/polish.mjs`:

1. Add imports alongside the existing ones:

```js
import { vocab, starterVocab } from '../src/vocab.js';
import { instructions } from '../src/instructions.js';
import { preflight } from '../src/preflight.js';
```

2. Update USAGE text — insert after the `seed` line:

```
  polish vocab <target|--starter=brand> [--summary]     Read root tokens (or a brand starter) as a vocab
  polish instructions [<target>]                          Print the token contract instructions text
  polish preflight <file> [--vocab=dir] [--summary]      Read-only check of a file against a vocab (exit 1 if drift)
```

And under Flags add:

```
  --vocab=dir     Vocab directory/.css for polish preflight
```

3. Parse the new flag in the flag-parsing loop (alongside the others):

```js
  let vocabFlag = null;
  ...
  } else if (args[i].startsWith('--vocab=')) {
    vocabFlag = args[i].slice('--vocab='.length);
  } else if (args[i] === '--vocab') {
    vocabFlag = args[i + 1] || null;
    i++;
  }
```

4. Add the three command handlers after the `seed` handler (before `mcp`):

```js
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
```

Where `starterRequested` is captured in the flag-parsing loop:

```js
  let starterRequested = null;
  ...
  } else if (args[i].startsWith('--starter=')) {
    starterRequested = args[i].slice('--starter='.length);
  }
```

`instructions` handler:

```js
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
```

`preflight` handler:

```js
  if (cmd === 'preflight') {
    const file = resolve(positional[0] || '');
    if (!file || !existsSync(file)) {
      console.error(`Error: file not found: ${file || '(missing)'}\n`);
      console.log('Usage: polish preflight <file> [--vocab=dir]');
      process.exit(2);
    }
    let result;
    try {
      result = preflight({
        code: readFileSync(file, 'utf8'),
        vocab: vocabFlag ? resolve(vocabFlag) : null,
        file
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
```

Note: `preflight()` must infer `lang` from the file extension when `lang` is not given (Task 3's `preflight` accepts an optional `file` for extension inference; if Task 3's implementation only accepts `lang`, add `langFromFile(file)` inference here — the plan's Task 3 `preflight` opts already support `file` for extension inference per the spec §5.3).

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd polish-mono && node --test test/cli.test.js`
Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add polish-mono/bin/polish.mjs polish-mono/test/cli.test.js
git commit -m "feat: add polish vocab, instructions, and preflight CLI commands"
```

---

### Task 6: Node API — exports, types, subpaths

**Files:**
- Modify: `polish-mono/src/index.js`, `polish-mono/src/index.d.ts`, `polish-mono/package.json`
- Test: `polish-mono/test/api.test.js` (extend)

**Interfaces:**
- Consumes: `vocab`, `starterVocab` from `./vocab.js` (Task 1); `instructions` from `./instructions.js` (Task 2); `preflight` from `./preflight.js` (Task 3).
- Produces: package-level exports `vocab`, `starterVocab`, `instructions`, `preflight`; new subpath exports `./vocab`, `./instructions`, `./preflight`; matching `index.d.ts` declarations.

- [ ] **Step 1: Write the failing test**

Append to `polish-mono/test/api.test.js` (or create it if none exists — match the existing test style; use the repo's `node --test` convention):

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vocab, starterVocab, instructions, preflight } from '../src/index.js';

test('index re-exports vocab and starterVocab', () => {
  assert.equal(typeof vocab, 'function');
  assert.equal(typeof starterVocab, 'function');
});

test('index re-exports instructions and preflight', () => {
  assert.equal(typeof instructions, 'function');
  assert.equal(typeof preflight, 'function');
});

test('starterVocab("vercel") is a valid vocab object', () => {
  const v = starterVocab('vercel');
  assert.equal(v.starter, 'vercel');
  assert.ok(Array.isArray(v.tokens));
  assert.deepEqual(v.gaps, ['radius', 'font-size']);
});

test('preflight checks a code string inline', () => {
  const v = starterVocab('vercel');
  const result = preflight({ code: 'a { color: #fff; }', lang: 'css', vocab: v });
  assert.equal(typeof result.clean, 'boolean');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd polish-mono && node --test test/api.test.js`
Expected: FAIL — `vocab`, `instructions`, `preflight` not exported from `../src/index.js` (undefined / import error).

- [ ] **Step 3: Add exports to the Node API**

1. In `polish-mono/src/index.js`, add alongside the existing re-exports (match existing style — a block of `export { ... } from '...'` lines):

```js
export { vocab, starterVocab } from './vocab.js';
export { instructions } from './instructions.js';
export { preflight } from './preflight.js';
```

2. In `polish-mono/src/index.d.ts`, add declarations. After the existing export block (near the `seed` declaration), add:

```ts
// Generation-side integration (v1.11.0): vocab / instructions / preflight.
export { vocab, starterVocab } from './vocab.js';
export type { Vocab, VocabToken, VocabSummary } from './vocab.js';
export { instructions } from './instructions.js';
export { preflight } from './preflight.js';
export type { PreflightResult, PreflightLiteral, PreflightCandidate, PreflightSummary } from './preflight.js';
```

3. Add matching `.d.ts` files if Tasks 1/3 did not create them — the type names above must match exactly what `src/vocab.js` and `src/preflight.js` export. If Tasks 1/3 defined the shape only as plain objects (no explicit types), create minimal interfaces in `index.d.ts` directly instead of re-exporting non-existent types:

```ts
/** Vocab report from vocab() / starterVocab(). */
export interface Vocab {
  target: string | null;
  starter: string | null;
  tokens: Array<{ name: string; value: string; kind: string }>;
  byKind: Record<string, Array<{ name: string; value: string; kind: string }>>;
  other: Array<{ name: string; value: string }>;
  gaps: string[];
  summary: { tokenCount: number; byKind: Record<string, number>; gapCount: number };
}

/** Result of preflight(). */
export interface PreflightResult {
  target: string | null;
  lang: string;
  vocab: Vocab | null;
  literals: Array<{ value: string; normalized: string; kind: string; line: number; token: string | null; suggestion: string | null }>;
  candidates: Array<{ line: number; form: string; raw: string }>;
  clean: boolean;
  summary: {
    literalCount: number;
    matchedCount: number;
    unmatchedCount: number;
    suggestionCount: number;
    candidateCount: number;
    clean: boolean;
  };
}
```

(Adjust field names to match the actual Task 1/3 return shapes — the tests in Tasks 1/3 are the ground truth.)

4. In `polish-mono/package.json`, add to the `exports` map (after `"./seed"`):

```json
    "./vocab": "./src/vocab.js",
    "./instructions": "./src/instructions.js",
    "./preflight": "./src/preflight.js"
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd polish-mono && node --test test/api.test.js`
Expected: PASS.

Also verify subpath import works: `cd polish-mono && node -e "import('./src/vocab.js').then(m => console.log(typeof m.vocab))"` prints `function`.

- [ ] **Step 5: Commit**

```bash
git add polish-mono/src/index.js polish-mono/src/index.d.ts polish-mono/package.json polish-mono/test/api.test.js
git commit -m "feat: export vocab, instructions, and preflight from the Node API"
```

---

### Task 7: CI assertions + release preparation

**Files:**
- Modify: `.github/workflows/ci.yml`
- Modify: `polish-mono/package.json` (version bump)
- Test: none (CI-only + package metadata)

**Interfaces:**
- Consumes: Task 4's MCP tool count (12), Task 6's package exports.
- Produces: updated CI assertion (tools.length === 12); package version `1.11.0`.

- [ ] **Step 1: Update the CI tool-count assertion**

In `.github/workflows/ci.yml` (around line 84), the smoke test asserts the MCP tool count. Change:

```yaml
assert.equal(tools.length, 12)
```

Replace the existing `!== 10` check (`tools.length !== 10`) with an equality check for 12:

```yaml
if (tools.length !== 12) {
  throw new Error('Expected 12 MCP tools, got ' + tools.length);
}
```

(The exact syntax follows the surrounding smoke-test style in ci.yml — keep the surrounding lines untouched.)

- [ ] **Step 2: Add subpath smoke imports to CI (if not present)**

In the same CI smoke test, ensure the three new subpaths are imported (the existing CI asserts 13 subpath imports — add three more, for `./vocab`, `./instructions`, `./preflight`, and bump the count assertion from 13 to 16):

```js
await import('polish-design-tokens/vocab');
await import('polish-design-tokens/instructions');
await import('polish-design-tokens/preflight');
```

Update the count assertion accordingly (13 → 16).

- [ ] **Step 3: Bump the package version**

In `polish-mono/package.json`, change:

```json
  "version": "1.11.0",
```

(From `1.10.1`.)

- [ ] **Step 4: Verify the full test suite**

Run: `cd polish-mono && node --test` (runs all tests)
Expected: all tests PASS.

Also run the CI smoke equivalent locally if a script exists, e.g. `node bin/polish.mjs mcp` piped with an initialize + tools/list request (see Task 4 tests for the RPC envelope).

- [ ] **Step 5: Commit**

```bash
git add .github/workflows/ci.yml polish-mono/package.json
git commit -m "ci: assert 12 MCP tools and 16 subpaths; bump to 1.11.0"
```

---

### Task 8: Documentation — README updates

**Files:**
- Modify: `polish-mono/README.md`
- Modify: `polish-mono/README.zh-CN.md`

**Interfaces:**
- Consumes: all tasks' CLI commands and MCP tools.
- Produces: documented `polish vocab`, `polish instructions`, `polish preflight` CLI commands; documented `polish_vocab` / `polish_preflight` MCP tools and the `polish_token_contract` prompt; candidate-marker syntax; v1.11.0 changelog note.

- [ ] **Step 1: Update README.md**

In `polish-mono/README.md`:

1. In the CLI usage table (the section listing `polish audit`, `polish check`, `polish fix`, etc.), add rows:

```
| `polish vocab` | Read root tokens (or a brand starter with `--starter=brand`) as a structured vocab |
| `polish instructions` | Print the token contract instructions text for pasting into an AI tool |
| `polish preflight` | Read-only check of a file against a vocab; exit 1 if hardcoded literals drift |
```

2. Add a subsection under the CLI section (or wherever `polish seed` is documented) titled **Generation-side integration** covering:

```markdown
### Generation-side integration

Polish works in two worlds: it audits what's on disk, and it helps generation
stay token-first before files exist. The generation-side layer is **entirely
read-only** — nothing is rewritten silently.

- `polish vocab <target>` — structured vocab of root tokens, grouped by kind
  (color / space / radius / font-size), with `gaps` listing categories that
  have no token. `--starter=<brand>` emits a starter vocab from a bundled
  brand (vercel, stripe, linear, notion, anthropic, github, shadcn, figma).
- `polish instructions [<target>]` — the token contract text: always use
  `var(--name)`, never raw literals; the candidate escape-hatch marker
  `/* polish: candidate */`; verify with `polish preflight` / `polish check`.
  Pass a target to embed the project's allowed root tokens inline.
- `polish preflight <file> [--vocab=dir]` — checks one file's hardcoded
  literals against a vocab. Unmatched literals get a suggested name
  `--{kind}-{n}`. Lines carrying the candidate marker are listed separately
  and exempted from matching. Exit 0 = clean, 1 = drift found.

The candidate marker:

| Language | Form |
|----------|------|
| CSS / SCSS / Less | `/* polish: candidate */` |
| JS / TS / JSX / TSX / MJS / CJS | `// polish: candidate` |
| HTML | `<!-- polish: candidate -->` |
| Vue / Svelte | any of the three (language-aware) |

The marker is case-sensitive and must appear on the same line as the
hardcoded value it exempts.

**MCP:** the server exposes `polish_vocab` and `polish_preflight` tools plus
the `polish_token_contract` prompt (via the MCP `prompts` capability) so
agents get the contract without pasting it by hand.
```

3. Update the MCP tools list (wherever `polish_scan`/`polish_audit` etc. are listed) to include:

```
- `polish_vocab` — structured vocab of root tokens (or a brand starter).
- `polish_preflight` — read-only generation-time check of code text.
- `polish_token_contract` (prompt) — the token contract text for agents.
```

4. Add a **v1.11.0** entry to the changelog (or "Recent changes" section) noting:
   - `polish vocab` / `polish instructions` / `polish preflight` CLI commands (read-only).
   - `polish_vocab` / `polish_preflight` MCP tools + `polish_token_contract` prompt.
   - Candidate marker escape hatch (`/* polish: candidate */`, `// polish: candidate`, `<!-- polish: candidate -->`).

- [ ] **Step 2: Update README.zh-CN.md**

Mirror the same content in `polish-mono/README.zh-CN.md` — the CLI rows, the **生成侧集成** subsection (same content, translated), the MCP tool list, and the v1.11.0 changelog entry. Keep code blocks (commands, markers) verbatim — only prose is translated.

- [ ] **Step 3: Verify docs render**

Run: `cd polish-mono && node -e "const fs=require('fs'); for (const f of ['README.md','README.zh-CN.md']) { const t=fs.readFileSync(f,'utf8'); if (!t.includes('polish preflight')) throw new Error(f+' missing polish preflight docs'); } console.log('docs ok');"`
Expected: `docs ok`.

- [ ] **Step 4: Commit**

```bash
git add polish-mono/README.md polish-mono/README.zh-CN.md
git commit -m "docs: document generation-side vocab, instructions, and preflight"
```

---

## Final verification

Run the complete test suite across all affected files:

```bash
cd polish-mono && node --test
```

Expected: all tests pass, including the new `test/vocab.test.js`, `test/instructions.test.js`, `test/preflight.test.js`, extended `test/mcp.test.js`, `test/cli.test.js`, and `test/api.test.js`.

Manual smoke of the three new CLI commands against the monorepo's own `polish-mono` tree:

```bash
node bin/polish.mjs vocab --starter=vercel | head -30
node bin/polish.mjs instructions
node bin/polish.mjs preflight polish-mono/src/scan.js --vocab polish-mono
```

Then tag and release per the tag-driven release workflow (`.github/workflows/release.yml`):

```bash
git tag v1.11.0
git push origin v1.11.0
```

The release workflow builds and publishes from the tag. Before tagging, confirm `HANDOFF.md` and `polish-design-tokens-evaluation.md` are not staged (they are never committed).
