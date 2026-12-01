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
    code: "style={{ color: '#000' }} // polish: candidate\nconst b = { color: '#111' };",
    lang: 'jsx'
  });
  assert.equal(js.candidates.length, 1);
  assert.equal(js.summary.unmatchedCount, 1);

  const html = preflight({
    code: '<div style="color: #000"><!-- polish: candidate --></div>\n<div style="color: #111"></div>',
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

test('preflight matches named-color vocab tokens against hex literals and vice versa', () => {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(
    path.join(TMP, 'tokens.css'),
    ':root {\n  --color-bg: white;\n  --color-text: #ffffff;\n}\n',
    'utf8'
  );
  // Vocab carries the named color; the source uses hex forms.
  let result = preflight({ code: 'a { color: #fff; b { color: #ffffff; } }', lang: 'css', vocab: TMP });
  let color = result.literals.find(l => l.value === '#fff');
  assert.equal(color.status, 'matched', 'white vocab token matches #fff literal');
  assert.equal(color.token, '--color-bg');
  color = result.literals.find(l => l.value === '#ffffff');
  assert.equal(color.status, 'matched', 'white vocab token matches #ffffff literal');
  assert.equal(color.token, '--color-bg');
  assert.equal(result.summary.matchedCount, 2);
  assert.equal(result.clean, true);

  // Vocab carries hex; the source uses the named color.
  fs.writeFileSync(
    path.join(TMP, 'tokens.css'),
    ':root {\n  --color-text: #ffffff;\n}\n',
    'utf8'
  );
  result = preflight({ code: 'a { color: white; }', lang: 'css', vocab: TMP });
  color = result.literals.find(l => l.value === 'white');
  assert.equal(color.status, 'matched', '#ffffff vocab token matches white literal');
  assert.equal(color.token, '--color-text');
  fs.rmSync(TMP, { recursive: true, force: true });
});
