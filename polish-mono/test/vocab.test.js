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
