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
