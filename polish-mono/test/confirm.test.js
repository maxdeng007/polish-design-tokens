import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scan } from '../src/scan.js';
import { confirm } from '../src/confirm.js';
import { apply } from '../src/apply.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '.confirm-tmp');

function makeProject(cssContent, extraFiles = {}) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const file = path.join(TMP_DIR, 'tokens.css');
  fs.writeFileSync(file, cssContent, 'utf8');
  for (const [name, content] of Object.entries(extraFiles)) {
    fs.writeFileSync(path.join(TMP_DIR, name), content, 'utf8');
  }
  return TMP_DIR;
}

function cleanup() {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

test('confirm resolves a delete decision to a delete patch', () => {
  const dir = makeProject(':root {\n  --primary: #4f46e5;\n  --bg: #ffffff;\n}\n');
  const graph = scan(dir);
  const { patches } = confirm([{ action: 'delete', token: '--primary' }], graph, dir);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].type, 'delete');
  assert.equal(patches[0].findingId, 'orphan');
  const decl = graph.declarations.find(d => d.name === '--primary');
  assert.equal(patches[0].file, decl.file);
  assert.equal(patches[0].line, decl.line);
  cleanup();
});

test('confirm resolves an alias decision to a replace patch', () => {
  const dir = makeProject(':root {\n  --text: #111827;\n  --heading: #111827;\n}\n');
  const graph = scan(dir);
  const { patches } = confirm([{ action: 'alias', from: '--heading', to: '--text' }], graph);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].type, 'replace');
  assert.equal(patches[0].after, 'var(--text)');
  assert.equal(patches[0].before, '#111827');
  const decl = graph.declarations.find(d => d.name === '--heading');
  assert.equal(patches[0].file, decl.file);
  assert.equal(patches[0].line, decl.line);
  cleanup();
});

test('confirm resolves a rename decision to one rewrite patch per file', () => {
  const dir = makeProject(
    ':root {\n  --bg: #ffffff;\n}\n.hero {\n  background: var(--bg);\n}\n',
    { 'page.html': '<div style="color: var(--bg);"></div>\n' }
  );
  const graph = scan(dir);
  const { patches } = confirm([{ action: 'rename', from: '--bg', to: '--background' }], graph);
  const files = new Set(patches.map(p => p.file));
  assert.equal(patches.length, files.size, 'one patch per file, no duplicates');
  assert.ok(patches.length >= 2, 'should cover both the CSS and HTML files');
  for (const p of patches) {
    assert.equal(p.type, 'rewrite');
    assert.equal(p.before, '--bg');
    assert.equal(p.after, '--background');
    assert.equal(p.findingId, 'namespace');
  }
  cleanup();
});

test('confirm reports decisions for tokens not found in the graph as unmatched', () => {
  const dir = makeProject(':root {\n  --bg: #ffffff;\n}\n');
  const graph = scan(dir);
  const { patches, unmatched } = confirm([{ action: 'delete', token: '--nonexistent' }], graph, dir);
  assert.equal(patches.length, 0);
  assert.equal(unmatched.length, 1);
  assert.equal(unmatched[0].decision.token, '--nonexistent');
  cleanup();
});

test('confirm handles a mix of decision types', () => {
  const dir = makeProject(':root {\n  --primary: #4f46e5;\n  --text: #111827;\n  --heading: #111827;\n  --bg: #ffffff;\n}\n');
  const graph = scan(dir);
  const { patches } = confirm([
    { action: 'delete', token: '--primary' },
    { action: 'alias', from: '--heading', to: '--text' }
  ], graph, dir);
  assert.equal(patches.length, 2);
  const types = patches.map(p => p.type).sort();
  assert.deepEqual(types, ['delete', 'replace']);
  cleanup();
});

test('confirm returns an empty array for empty decisions', () => {
  const dir = makeProject(':root {\n  --bg: #ffffff;\n}\n');
  const graph = scan(dir);
  const { patches } = confirm([], graph);
  assert.deepEqual(patches, []);
  cleanup();
});

test('confirm delete patches carry the original line for stale-safe verification', () => {
  const dir = makeProject(':root {\n  --primary: #4f46e5;\n  --bg: #ffffff;\n}\n');
  const graph = scan(dir);
  const { patches } = confirm([{ action: 'delete', token: '--primary' }], graph, dir);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].type, 'delete');
  assert.equal(patches[0].before, '  --primary: #4f46e5;');
  cleanup();
});

test('confirm skips a delete when the declaration line no longer contains the token', () => {
  const dir = makeProject(':root {\n  --primary: #4f46e5;\n  --bg: #ffffff;\n}\n');
  const graph = scan(dir);
  // The file changes between scan and confirm — the target line is now
  // a different token, so the delete must not be generated at all.
  fs.writeFileSync(path.join(dir, 'tokens.css'), ':root {\n  --accent: #4f46e5;\n  --bg: #ffffff;\n}\n', 'utf8');
  const { patches } = confirm([{ action: 'delete', token: '--primary' }], graph, dir);
  assert.equal(patches.length, 0, 'stale delete should be skipped at confirm time');
  cleanup();
});

test('apply rejects a delete patch whose target line changed since generation', async () => {
  const dir = makeProject(':root {\n  --primary: #4f46e5;\n  --bg: #ffffff;\n}\n');
  const graph = scan(dir);
  const { patches } = confirm([{ action: 'delete', token: '--primary' }], graph, dir);
  assert.equal(patches.length, 1);

  // File edited after the patch was generated — a stale delete must be
  // refused rather than removing the wrong line.
  fs.writeFileSync(path.join(dir, 'tokens.css'), ':root {\n  --primary: #111827;\n  --bg: #ffffff;\n}\n', 'utf8');
  const result = await apply(patches, dir);
  assert.equal(result.applied.length, 0);
  assert.equal(result.failed.length, 1);
  assert.ok(result.failed[0].error.includes('stale delete'));
  const content = fs.readFileSync(path.join(dir, 'tokens.css'), 'utf8');
  assert.ok(content.includes('--primary: #111827;'), 'the changed line must survive');
  cleanup();
});

test('apply accepts a delete patch when the line still matches', async () => {
  const dir = makeProject(':root {\n  --primary: #4f46e5;\n  --bg: #ffffff;\n}\n');
  const graph = scan(dir);
  const { patches } = confirm([{ action: 'delete', token: '--primary' }], graph, dir);
  const result = await apply(patches, dir);
  assert.equal(result.applied.length, 1);
  assert.equal(result.failed.length, 0);
  cleanup();
});

test('confirm merges two tokenize substitutions on the same line into one patch', () => {
  const dir = makeProject(':root {\n  --space-1: 8px;\n  --space-2: 16px;\n}\n', {
    'a.css': 'a { padding: 8px 16px; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [
      { action: 'tokenize', value: '8px', to: '--space-1' },
      { action: 'tokenize', value: '16px', to: '--space-2' }
    ],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0);
  assert.equal(patches.length, 1, 'one merged replace patch');
  const p = patches[0];
  assert.equal(p.type, 'replace');
  assert.equal(p.file, 'a.css');
  assert.equal(p.line, 1);
  assert.equal(p.before, 'a { padding: 8px 16px; }');
  assert.equal(p.after, 'a { padding: var(--space-1) var(--space-2); }');
  assert.equal(p.findingId, 'literal-cluster');
  cleanup();
});

test('confirm adds a declaration patch when the token is undeclared', () => {
  const dir = makeProject(':root {\n}\n', {
    'a.css': 'a { color: #fff; }\nb { color: #fff; }\n'
  });
  const graph = scan(dir);
  const { patches } = confirm([{ action: 'tokenize', value: '#fff', to: '--color-1' }], graph, dir);
  const add = patches.find(p => p.type === 'add');
  assert.ok(add, 'should add the declaration to tokens.css');
  assert.equal(add.file, 'tokens.css');
  assert.equal(add.after, '  --color-1: #fff;');
  assert.equal(add.line, 2, 'add must land inside the :root block, before its closing brace');
  cleanup();
});

test('confirm does not add a declaration patch when the token is declared', () => {
  const dir = makeProject(':root {\n  --color-1: #fff;\n}\n', {
    'a.css': 'a { color: #fff; }\nb { color: #fff; }\n'
  });
  const graph = scan(dir);
  const { patches } = confirm([{ action: 'tokenize', value: '#fff', to: '--color-1' }], graph, dir);
  assert.equal(patches.some(p => p.type === 'add'), false);
  assert.equal(patches.filter(p => p.type === 'replace').length, 2);
  cleanup();
});

test('confirm renames the provisional declaration instead of adding a duplicate', async () => {
  const dir = makeProject(':root {\n  --color-1: #fff;\n}\n', {
    'a.css': 'a { color: #fff; }\nb { color: #fff; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [{ action: 'tokenize', value: '#fff', to: '--color-canvas' }], graph, dir
  );
  assert.equal(unmatched.length, 0);
  assert.equal(patches.some(p => p.type === 'add'), false, 'no duplicate add for a renamed provisional');
  const rename = patches.find(p => p.type === 'rewrite');
  assert.ok(rename, 'should rename the provisional declaration');
  assert.equal(rename.file, 'tokens.css');
  assert.equal(rename.before, '--color-1');
  assert.equal(rename.after, '--color-canvas');
  const result = await apply(patches, dir);
  assert.equal(result.failed.length, 0);
  const css = fs.readFileSync(path.join(dir, 'tokens.css'), 'utf8');
  assert.ok(css.includes('--color-canvas: #fff;'), 'provisional renamed in place');
  assert.ok(!css.includes('--color-1'), 'old name gone from tokens.css');
  assert.ok(css.indexOf('--color-canvas') < css.lastIndexOf('}'), 'declaration stays inside :root');
  const a = fs.readFileSync(path.join(dir, 'a.css'), 'utf8');
  assert.ok(a.includes('var(--color-canvas)'), 'source literal tokenized');
  cleanup();
});

test('confirm places a genuine add inside the :root block end-to-end', async () => {
  const dir = makeProject(':root {\n  --keep: #000;\n}\n', {
    'a.css': 'a { color: #fff; }\nb { color: #fff; }\n'
  });
  const graph = scan(dir);
  const { patches } = confirm([{ action: 'tokenize', value: '#fff', to: '--color-1' }], graph, dir);
  const result = await apply(patches, dir);
  assert.equal(result.failed.length, 0);
  const css = fs.readFileSync(path.join(dir, 'tokens.css'), 'utf8');
  assert.ok(css.includes('  --color-1: #fff;'), 'new declaration present');
  assert.ok(css.indexOf('--color-1') < css.lastIndexOf('}'), 'new declaration inside :root, not at EOF');
  assert.ok(css.includes('--keep: #000;'), 'existing declaration untouched');
  cleanup();
});

test('confirm refuses the whole run on ambiguous tokenize decisions', () => {
  const dir = makeProject(':root {\n  --a: #fff;\n  --b: #fff;\n}\n', {
    'a.css': 'a { color: #fff; }\nb { color: #fff; }\n'
  });
  const graph = scan(dir);
  assert.throws(
    () => confirm([
      { action: 'tokenize', value: '#fff', to: '--a' },
      { action: 'tokenize', value: '#fff', to: '--b' }
    ], graph, dir),
    /Ambiguous/
  );
  cleanup();
});

test('confirm refuses the whole run when two values map to the same token', () => {
  const dir = makeProject(':root {\n  --a: #fff;\n}\n', {
    'a.css': 'a { color: #fff; }\nb { color: #000; }\n'
  });
  const graph = scan(dir);
  assert.throws(
    () => confirm([
      { action: 'tokenize', value: '#fff', to: '--x' },
      { action: 'tokenize', value: '#000', to: '--x' }
    ], graph, dir),
    /Ambiguous/
  );
  cleanup();
});

test('confirm reports a tokenize decision whose value is gone as unmatched', () => {
  const dir = makeProject(':root {\n  --color-1: #fff;\n}\n', {
    'a.css': 'a { color: #000; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm([{ action: 'tokenize', value: '#fff', to: '--color-1' }], graph, dir);
  assert.equal(patches.length, 0);
  assert.equal(unmatched.length, 1);
  assert.match(unmatched[0].reason, /not found in re-scan/);
  cleanup();
});

test('confirm tokenize kind constraint: a space decision never rewrites font-size occurrences', () => {
  const dir = makeProject(':root {\n  --space-1: 24px;\n}\n', {
    'a.css': 'a { padding: 24px; }\nb { font-size: 24px; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [{ action: 'tokenize', value: '24px', kind: 'space', to: '--space-1' }],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0);
  const byFile = new Map(patches.filter(p => p.type === 'replace').map(p => [p.file, p]));
  assert.equal(byFile.get('a.css').after, 'a { padding: var(--space-1); }');
  assert.equal(byFile.has('b.css'), false, 'font-size occurrences are not touched by a space decision');
  cleanup();
});

test('confirm resolves same-value-different-kind decisions to two tokens, zero unmatched', async () => {
  const dir = makeProject(':root {\n  --space-6: 24px;\n  --font-size-6: 24px;\n}\n', {
    'a.css': 'a { padding: 24px; }\n',
    'b.css': 'b { font-size: 24px; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [
      { action: 'tokenize', value: '24px', kind: 'space', to: '--space-6' },
      { action: 'tokenize', value: '24px', kind: 'font-size', to: '--font-size-6' }
    ],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0);
  const result = await apply(patches, dir);
  assert.equal(result.failed.length, 0);
  const a = fs.readFileSync(path.join(dir, 'a.css'), 'utf8');
  const b = fs.readFileSync(path.join(dir, 'b.css'), 'utf8');
  assert.ok(a.includes('padding: var(--space-6)'), 'padding tokenized to the space token');
  assert.ok(b.includes('font-size: var(--font-size-6)'), 'font-size tokenized to the font-size token');
  assert.ok(!b.includes('--space-6'), 'font-size must not reference a space token');
  cleanup();
});

test('confirm keeps kind-less tokenize decisions matching by value alone (legacy seed files)', () => {
  const dir = makeProject(':root {\n  --space-1: 24px;\n}\n', {
    'a.css': 'a { padding: 24px; }\nb { padding: 24px; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [{ action: 'tokenize', value: '24px', to: '--space-1' }],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0);
  assert.equal(patches.filter(p => p.type === 'replace').length, 2);
  cleanup();
});

test('confirm keeps same-line same-value different-kind substitutions distinct', async () => {
  const dir = makeProject(':root {\n  --space-6: 24px;\n  --font-size-6: 24px;\n}\n', {
    'a.css': '.x { padding: 24px; font-size: 24px; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [
      { action: 'tokenize', value: '24px', kind: 'space', to: '--space-6' },
      { action: 'tokenize', value: '24px', kind: 'font-size', to: '--font-size-6' }
    ],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0);
  assert.equal(patches.filter(p => p.type === 'replace').length, 1, 'same line composes ONE replace patch');
  const result = await apply(patches, dir);
  assert.equal(result.failed.length, 0);
  const css = fs.readFileSync(path.join(dir, 'a.css'), 'utf8');
  assert.equal(css, '.x { padding: var(--space-6); font-size: var(--font-size-6); }\n');
  cleanup();
});

test('confirm keeps JS camelCase same-line same-value different-kind substitutions distinct', async () => {
  const dir = makeProject(':root {\n  --space-6: 24px;\n  --font-size-6: 24px;\n}\n', {
    'a.js': "const s = { padding: '24px', fontSize: '24px' };\n"
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [
      { action: 'tokenize', value: '24px', kind: 'space', to: '--space-6' },
      { action: 'tokenize', value: '24px', kind: 'font-size', to: '--font-size-6' }
    ],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0);
  const result = await apply(patches, dir);
  assert.equal(result.failed.length, 0);
  const js = fs.readFileSync(path.join(dir, 'a.js'), 'utf8');
  assert.equal(js, "const s = { padding: 'var(--space-6)', fontSize: 'var(--font-size-6)' };\n");
  cleanup();
});

test('confirm keeps multi-component and same-value different-kind substitutions distinct on one line', async () => {
  const dir = makeProject(':root {\n  --space-2: 8px;\n  --space-4: 16px;\n  --font-size-4: 16px;\n}\n', {
    'a.css': '.x { padding: 8px 16px; font-size: 16px; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [
      { action: 'tokenize', value: '8px', kind: 'space', to: '--space-2' },
      { action: 'tokenize', value: '16px', kind: 'space', to: '--space-4' },
      { action: 'tokenize', value: '16px', kind: 'font-size', to: '--font-size-4' }
    ],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0);
  const result = await apply(patches, dir);
  assert.equal(result.failed.length, 0);
  const css = fs.readFileSync(path.join(dir, 'a.css'), 'utf8');
  assert.equal(css, '.x { padding: var(--space-2) var(--space-4); font-size: var(--font-size-4); }\n');
  cleanup();
});

test('confirm kind-less decisions claim only occurrences no kinded decision claimed', async () => {
  const dir = makeProject(':root {\n  --space-6: 24px;\n  --font-size-6: 24px;\n}\n', {
    'a.css': '.x { padding: 24px; font-size: 24px; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [
      { action: 'tokenize', value: '24px', to: '--space-6' },
      { action: 'tokenize', value: '24px', kind: 'font-size', to: '--font-size-6' }
    ],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0);
  const result = await apply(patches, dir);
  assert.equal(result.failed.length, 0);
  const css = fs.readFileSync(path.join(dir, 'a.css'), 'utf8');
  assert.equal(css, '.x { padding: var(--space-6); font-size: var(--font-size-6); }\n');
  cleanup();
});

test('confirm reports an invalid token name as unmatched', () => {
  const dir = makeProject(':root {\n  --color-1: #fff;\n}\n', {
    'a.css': 'a { color: #fff; }\nb { color: #fff; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm([{ action: 'tokenize', value: '#fff', to: 'color-1' }], graph, dir);
  assert.equal(patches.length, 0);
  assert.equal(unmatched.length, 1);
  assert.match(unmatched[0].reason, /must start with/);
  cleanup();
});

test('confirm reports a tokenize decision as unmatched when tokens.css is missing', () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(path.join(TMP_DIR, 'a.css'), 'a { color: #fff; }\nb { color: #fff; }\n', 'utf8');
  const graph = scan(TMP_DIR);
  const { patches, unmatched } = confirm([{ action: 'tokenize', value: '#fff', to: '--color-1' }], graph, TMP_DIR);
  assert.equal(patches.length, 0);
  assert.equal(unmatched.length, 1);
  assert.match(unmatched[0].reason, /tokens\.css not found/);
  cleanup();
});

test('tokenize patches apply end-to-end with backups', async () => {
  const dir = makeProject(':root {\n}\n', {
    'a.css': 'a { color: #fff; }\nb { color: #fff; }\n'
  });
  const graph = scan(dir);
  const { patches } = confirm([{ action: 'tokenize', value: '#fff', to: '--color-1' }], graph, dir);
  const result = await apply(patches, dir);
  assert.equal(result.status, 'applied');
  assert.equal(result.backupCount, 2);
  const css = fs.readFileSync(path.join(dir, 'a.css'), 'utf8');
  assert.match(css, /var\(--color-1\)/);
  assert.ok(fs.existsSync(path.join(dir, 'tokens.css.backup')), 'tokens.css should be backed up');
  cleanup();
});

test('tokenize patches roll back when a later file fails', async () => {
  const dir = makeProject(':root {\n  --color-1: #fff;\n}\n', {
    'a.css': 'a { color: #fff; }\n',
    'b.css': 'b { color: #fff; }\n'
  });
  const graph = scan(dir);
  const { patches } = confirm([{ action: 'tokenize', value: '#fff', to: '--color-1' }], graph, dir);
  // Corrupt the second file after patch generation so the merged replace on
  // it fails pre-validation — the whole run must abort before any write.
  fs.writeFileSync(path.join(dir, 'b.css'), 'b { color: #000; }\n', 'utf8');
  const result = await apply(patches, dir);
  assert.equal(result.status, 'aborted');
  const css = fs.readFileSync(path.join(dir, 'a.css'), 'utf8');
  assert.match(css, /color: #fff;/, 'aborted run must not touch a.css');
  cleanup();
});

test('confirm anchors setProperty calls on the same line as object literals', async () => {
  const dir = makeProject(':root {\n  --space-6: 24px;\n  --font-size-6: 24px;\n}\n', {
    'a.js': "const s = { padding: '24px', fontSize: '24px' }; el.style.setProperty('padding', '24px'); el.style.setProperty('font-size', '24px');\n"
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [
      { action: 'tokenize', value: '24px', kind: 'space', to: '--space-6' },
      { action: 'tokenize', value: '24px', kind: 'font-size', to: '--font-size-6' }
    ],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0);
  assert.equal(patches.filter(p => p.type === 'replace').length, 1, 'same line composes ONE replace patch');
  const result = await apply(patches, dir);
  assert.equal(result.status, 'applied');
  const js = fs.readFileSync(path.join(dir, 'a.js'), 'utf8');
  assert.equal(
    js,
    "const s = { padding: 'var(--space-6)', fontSize: 'var(--font-size-6)' }; el.style.setProperty('padding', 'var(--space-6)'); el.style.setProperty('font-size', 'var(--font-size-6)');\n"
  );
  cleanup();
});

test('confirm anchors setProperty-only lines', async () => {
  const dir = makeProject(':root {\n  --space-6: 24px;\n  --font-size-6: 24px;\n}\n', {
    'a.js': "el.style.setProperty('padding', '24px'); el.style.setProperty('font-size', '24px');\n"
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [
      { action: 'tokenize', value: '24px', kind: 'space', to: '--space-6' },
      { action: 'tokenize', value: '24px', kind: 'font-size', to: '--font-size-6' }
    ],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0);
  const result = await apply(patches, dir);
  assert.equal(result.status, 'applied');
  const js = fs.readFileSync(path.join(dir, 'a.js'), 'utf8');
  assert.equal(
    js,
    "el.style.setProperty('padding', 'var(--space-6)'); el.style.setProperty('font-size', 'var(--font-size-6)');\n"
  );
  cleanup();
});

test('confirm anchors setProperty with double-quoted arguments', async () => {
  const dir = makeProject(':root {\n  --space-6: 24px;\n}\n', {
    'a.js': 'el.style.setProperty("padding", "24px");\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [{ action: 'tokenize', value: '24px', kind: 'space', to: '--space-6' }],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0);
  const result = await apply(patches, dir);
  assert.equal(result.status, 'applied');
  const js = fs.readFileSync(path.join(dir, 'a.js'), 'utf8');
  assert.equal(js, 'el.style.setProperty("padding", "var(--space-6)");\n');
  cleanup();
});

test('confirm tokenizes a named-color decision collected as a different literal form', () => {
  const dir = makeProject(':root {\n  --color-text: #ffffff;\n}\n', {
    'a.css': 'a { color: white; }\nb { color: white; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [{ action: 'tokenize', value: 'white', to: '--color-text' }],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0, 'named-color decision must match the collected literal');
  assert.equal(patches.length, 2, 'one replace patch per occurrence line');
  const [p1, p2] = patches;
  for (const p of [p1, p2]) {
    assert.equal(p.type, 'replace');
    assert.equal(p.file, 'a.css');
    assert.equal(p.before.includes('color: white;'), true);
    assert.equal(p.after.includes('color: var(--color-text);'), true);
  }
  cleanup();
});

test('confirm tokenizes a decision whose value is hex but occurrences are named colors', () => {
  const dir = makeProject(':root {\n  --color-text: #ffffff;\n}\n', {
    'a.css': 'a { color: white; }\n'
  });
  const graph = scan(dir);
  const { patches, unmatched } = confirm(
    [{ action: 'tokenize', value: '#ffffff', to: '--color-text' }],
    graph,
    dir
  );
  assert.equal(unmatched.length, 0, 'hex decision value must match white occurrences');
  assert.equal(patches.length, 1);
  assert.equal(patches[0].after, 'a { color: var(--color-text); }');
  cleanup();
});
