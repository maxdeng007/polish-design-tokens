import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { scan } from '../src/scan.js';

const DEMO = fileURLToPath(new URL('../../examples/walkthrough/demo-project/', import.meta.url));

function makeDir(t, files) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'polish-scan-'));
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(tmp, name)), { recursive: true });
    fs.writeFileSync(path.join(tmp, name), content);
  }
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  return tmp;
}

test('scan finds declarations and references', () => {
  const graph = scan(DEMO);
  assert.ok(graph.declarations.length > 0, 'should have declarations');
  assert.ok(graph.references.length > 0, 'should have references');
});

test('scan detects conflicts', () => {
  const graph = scan(DEMO);
  assert.ok(graph.conflicts.length >= 1, 'should detect --card conflict');
  const cardConflict = graph.conflicts.find(c => c.name === '--card');
  assert.ok(cardConflict, '--card should have a conflict');
  assert.ok(cardConflict.variants.length === 2, '--card should have 2 variants');
});

test('scan detects dangling references', () => {
  const graph = scan(DEMO);
  assert.ok(graph.dangling.length >= 1, 'should detect --btn-bg as dangling');
  const btnBg = graph.dangling.find(d => d.name === '--btn-bg');
  assert.ok(btnBg, '--btn-bg should be dangling');
});

test('scan detects orphans', () => {
  const graph = scan(DEMO);
  assert.ok(graph.orphans.length >= 1, 'should detect orphan tokens');
});

test('scan summary counts are consistent', () => {
  const graph = scan(DEMO);
  assert.equal(graph.summary.declarations, graph.declarations.length);
  assert.equal(graph.summary.conflicts, graph.conflicts.length);
  assert.equal(graph.summary.dangling, graph.dangling.length);
  assert.equal(graph.summary.orphans, graph.orphans.length);
});

test('scan resolves alias chains', () => {
  const graph = scan(DEMO);
  const bg = graph.declarations.find(d => d.name === '--bg');
  assert.ok(bg, '--bg should be declared');
  assert.ok(bg.resolved, '--bg should have a resolved value');
  assert.equal(bg.resolved, '#1a1a2e');
});

test('scan skips node_modules and binary files', () => {
  const graph = scan(DEMO);
  assert.ok(!graph.files.some(f => f.includes('node_modules')), 'should not scan node_modules');
});

test('scan collects literals into the graph with a summary count', async (t) => {
  const dir = makeDir(t, {
    'a.css': 'a{color:#fff}\nb{padding:8px 16px}',
    'b.css': 'c{color:#fff}'
  });
  const graph = scan(dir);
  assert.equal(graph.literals.length, 4);
  assert.equal(graph.summary.literals, 4);
  const fff = graph.literals.filter(l => l.normalized === '#ffffff');
  assert.equal(fff.length, 2);
  assert.deepEqual(fff.map(l => l.file).sort(), ['a.css', 'b.css']);
  assert.equal(graph.literals.find(l => l.value === '8px').kind, 'space');
});

test('scan does not flag white and its hex equivalent as a conflict', (t) => {
  const dir = makeDir(t, {
    'a.css': ':root { --c1: white; }\n.a { --c1: #ffffff; }\n'
  });
  const graph = scan(dir);
  const c1 = graph.conflicts.find(c => c.name === '--c1');
  assert.equal(c1, undefined, 'white / #ffffff are the same value after normalization');
});

test('scan still flags genuinely different colors as conflicts', (t) => {
  const dir = makeDir(t, {
    'a.css': ':root { --c1: white; }\n.a { --c1: #000000; }\n'
  });
  const graph = scan(dir);
  const c1 = graph.conflicts.find(c => c.name === '--c1');
  assert.ok(c1, 'white / #000000 must remain a conflict');
  assert.equal(c1.variants.length, 2);
});
test('scan skips a polish-generated report even with a custom filename', (t) => {
  const dir = makeDir(t, {
    'tokens.css': ':root { --color-text: #111; }\n.a { color: var(--color-text); }\n',
    'custom-report.html': '<!doctype html>\n<!-- polish:generated-report -->\n<style>:root { --report-only: #fff; }</style>\n'
  });
  const graph = scan(dir);
  assert.deepEqual(graph.files, ['tokens.css']);
  assert.ok(!graph.declarations.some(d => d.name === '--report-only'));
});

test('scan skips the legacy default report filename', (t) => {
  const dir = makeDir(t, {
    'tokens.css': ':root { --color-text: #111; }\n.a { color: var(--color-text); }\n',
    'polish-report.html': '<!doctype html><style>:root { --legacy-report: #fff; }</style>\n'
  });
  const graph = scan(dir);
  assert.deepEqual(graph.files, ['tokens.css']);
  assert.ok(!graph.declarations.some(d => d.name === '--legacy-report'));
});

test('scan skips a generated report passed as a direct file target', (t) => {
  const dir = makeDir(t, {
    'audit.html': '<!doctype html>\n<!-- polish:generated-report -->\n<style>:root { --report-only: #fff; }</style>\n'
  });
  const graph = scan(path.join(dir, 'audit.html'));
  assert.deepEqual(graph.files, []);
  assert.equal(graph.declarations.length, 0);
});
test('scan treats unquoted setProperty values as dynamic declarations', (t) => {
  const dir = makeDir(t, {
    'app.js': "cell.style.setProperty('--correlation-strength', String(Math.abs(value)));\n",
    'styles.css': '.x { opacity: calc(var(--correlation-strength) * 0.14); }\n'
  });
  const graph = scan(dir);
  const decl = graph.declarations.find(d => d.name === '--correlation-strength');
  assert.ok(decl, 'dynamic setProperty should declare the custom property');
  assert.equal(decl.dynamic, true);
  assert.equal(decl.origin, 'js-setproperty');
  assert.ok(!graph.dangling.some(d => d.name === '--correlation-strength'), 'dynamic token must not be dangling');
});
test('scan skips minified assets in directory scans', (t) => {
  const dir = makeDir(t, {
    'app.js': 'const answer = 42;\n',
    'lib.min.js': 'const a={color:"#000"};const b={color:"#000"};\n',
    'styles.min.css': 'a{color:#000}b{color:#000}\n'
  });
  const graph = scan(dir);
  assert.deepEqual(graph.files, ['app.js']);
});