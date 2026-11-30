import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { seed } from '../src/seed.js';

const TMP = path.join(path.dirname(fileURLToPath(import.meta.url)), '.seed-tmp');

function writeFixture() {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(
    path.join(TMP, 'a.css'),
    'a { color: #fff; }\nb { color: #fff; }\nc { padding: 8px; }\nd { padding: 8px; }\n',
    'utf8'
  );
}

test('seed writes tokens.css and tokens.seed.json with derived decisions', () => {
  writeFixture();
  const result = seed(TMP);
  const seedJson = JSON.parse(fs.readFileSync(result.seedFile, 'utf8'));
  assert.equal(seedJson.values.length, 2);
  // colour: property signal only (selectors a/b are not components) →
  // medium role-only name; 8px maps onto the default space scale → medium.
  assert.deepEqual(seedJson.map.map(m => m.chosenName), ['--color-text', '--space-2']);
  assert.equal(seedJson.decisions.length, 2);
  assert.deepEqual(seedJson.decisions, [
    { action: 'tokenize', value: '#fff', kind: 'color', to: '--color-text' },
    { action: 'tokenize', value: '8px', kind: 'space', to: '--space-2' }
  ]);
  assert.deepEqual(seedJson.map.map(m => m.kind), ['color', 'space'], 'map[] carries the cluster kind');
  assert.deepEqual(seedJson.map.map(m => m.namingConfidence), ['medium', 'medium']);
  assert.equal(result.tokenCount, 2);
  assert.equal(result.clusterCount, 2);
  assert.deepEqual(result.naming, { high: 0, medium: 2, low: 0 });
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('seed tokens.css is a :root draft with provisional comments', () => {
  writeFixture();
  const result = seed(TMP);
  const css = fs.readFileSync(result.tokensCss, 'utf8');
  assert.match(css, /:root \{/);
  assert.match(css, /--color-text: #fff; \/\* provisional — from literal #fff \(2× in 1 file\); naming medium \*\//);
  assert.match(css, /--space-2: 8px; \/\* provisional — from literal 8px \(2× in 1 file\); naming medium \*\//);
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('seed refuses to overwrite existing files without --force', () => {
  writeFixture();
  seed(TMP);
  assert.throws(
    () => seed(TMP),
    (err) => {
      assert.equal(err.code, 'SEED_EXISTS');
      assert.equal(err.conflicting.length, 2);
      assert.match(err.message, /--force/);
      return true;
    }
  );
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('seed --force overwrites existing files', () => {
  writeFixture();
  seed(TMP);
  const result = seed(TMP, { force: true });
  assert.equal(result.tokenCount, 2);
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('seed --output redirects the generated files', () => {
  writeFixture();
  const out = path.join(TMP, 'nested-out');
  const result = seed(TMP, { output: out });
  assert.equal(result.tokensCss, path.join(out, 'tokens.css'));
  assert.equal(result.seedFile, path.join(out, 'tokens.seed.json'));
  assert.ok(fs.existsSync(result.seedFile));
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('seed on a token-less project writes no decisions', () => {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(path.join(TMP, 'a.css'), 'a { color: #fff; }\n', 'utf8');
  const result = seed(TMP);
  assert.equal(result.clusterCount, 0);
  assert.equal(result.tokenCount, 0);
  const seedJson = JSON.parse(fs.readFileSync(result.seedFile, 'utf8'));
  assert.deepEqual(seedJson.decisions, []);
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('seed: property + component selector yields a high-confidence name that confirm applies', async () => {
  const target = path.join(TMP, 'high');
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(
    path.join(target, 'a.css'),
    '.card { background-color: #fff; }\n.card { background-color: #fff; }\n',
    'utf8'
  );
  const result = seed(target);
  const seedJson = JSON.parse(fs.readFileSync(result.seedFile, 'utf8'));
  // Two signals: background-color → surface, selector .card → variant card.
  assert.deepEqual(seedJson.map.map(m => m.chosenName), ['--color-surface-card']);
  assert.deepEqual(seedJson.map.map(m => m.namingConfidence), ['high']);
  assert.deepEqual(result.naming, { high: 1, medium: 0, low: 0 });

  const { confirm: resolveDecisions } = await import('../src/confirm.js');
  const { apply } = await import('../src/apply.js');
  const { scan } = await import('../src/scan.js');
  const decisions = seedJson.map.map(m => ({ action: 'tokenize', value: m.value, kind: m.kind, to: m.chosenName }));
  const resolved = resolveDecisions(decisions, scan(target), target);
  assert.equal(resolved.unmatched.length, 0);
  const applied = await apply(resolved.patches, target);
  assert.equal(applied.failed.length, 0);
  const css = fs.readFileSync(path.join(target, 'a.css'), 'utf8');
  assert.match(css, /background-color: var\(--color-surface-card\)/);
  assert.equal(css.match(/var\(--color-surface-card\)/g).length, 2);
  const tokensCss = fs.readFileSync(result.tokensCss, 'utf8');
  assert.match(tokensCss, /--color-surface-card: #fff; \/\* from literal #fff \(2× in 1 file\); naming high \*\//);
  assert.doesNotMatch(tokensCss, /--color-surface-card: #fff; \/\* provisional/);
  fs.rmSync(TMP, { recursive: true, force: true });
});

test('seed keeps same-value-different-kind clusters as two tokens in tokens.css', () => {
  const target = path.join(TMP, 'split');
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(
    path.join(target, 'a.css'),
    'a { padding: 24px; }\nb { padding: 24px; }\nc { font-size: 24px; }\nd { font-size: 24px; }\n',
    'utf8'
  );
  const result = seed(target);
  const seedJson = JSON.parse(fs.readFileSync(result.seedFile, 'utf8'));
  assert.equal(seedJson.map.length, 2, '24px becomes a space and a font-size map entry');
  const byKind = new Map(seedJson.map.map(m => [m.kind, m]));
  assert.match(byKind.get('space').chosenName, /^--space-/);
  assert.match(byKind.get('font-size').chosenName, /^--font-size-/);
  const css = fs.readFileSync(result.tokensCss, 'utf8');
  assert.match(css, new RegExp(`${byKind.get('space').chosenName}: 24px;`));
  assert.match(css, new RegExp(`${byKind.get('font-size').chosenName}: 24px;`));
  fs.rmSync(TMP, { recursive: true, force: true });
});

