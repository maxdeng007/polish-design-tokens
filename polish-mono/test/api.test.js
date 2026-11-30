import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { vocab, starterVocab, instructions, preflight } from '../src/index.js';

const TMP = path.join(path.dirname(fileURLToPath(import.meta.url)), '.api-tmp');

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
  assert.equal(v.starter.brand, 'vercel');
  assert.ok(Array.isArray(v.tokens));
  assert.deepEqual(v.gaps, ['radius']);
});

test('preflight checks a code string inline', () => {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(
    path.join(TMP, 'tokens.css'),
    ':root {\n  --color-bg: #fff;\n}\n',
    'utf8'
  );
  const result = preflight({ code: 'a { color: #fff; }', lang: 'css', vocab: TMP });
  assert.equal(typeof result.clean, 'boolean');
  assert.equal(result.summary.matchedCount, 1);
  fs.rmSync(TMP, { recursive: true, force: true });
});
