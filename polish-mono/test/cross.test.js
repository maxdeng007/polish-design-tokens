import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { scan } from '../src/scan.js';
import { cross } from '../src/cross.js';
import { measure } from '../src/measure.js';
import { plan } from '../src/plan.js';
import { generateDiffs } from '../src/diff.js';

const DEMO = fileURLToPath(new URL('../../examples/walkthrough/demo-project/', import.meta.url));
const TMP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '.cross-tmp');

function getGraph() {
  return scan(DEMO);
}

test('cross produces findings without observation', () => {
  const report = cross(getGraph());
  assert.ok(Array.isArray(report.findings), 'findings should be an array');
  assert.ok(report.findings.length >= 4, 'should find at least 4 findings');
});

test('cross finds conflict as error severity', () => {
  const report = cross(getGraph());
  const conflict = report.findings.find(f => f.id === 'conflict');
  assert.ok(conflict, 'should find conflict');
  assert.equal(conflict.severity, 'error');
});

test('cross finds dangling as error severity', () => {
  const report = cross(getGraph());
  const dangling = report.findings.find(f => f.id === 'dangling');
  assert.ok(dangling, 'should find dangling');
  assert.equal(dangling.severity, 'error');
});

test('cross finds duplicate-value with evidence', () => {
  const report = cross(getGraph());
  const dup = report.findings.find(f => f.id === 'duplicate-value');
  assert.ok(dup, 'should find duplicate-value');
  assert.ok(dup.evidence.length >= 1, 'should have evidence');
  assert.ok(dup.evidence[0].primary, 'evidence should have primary');
  assert.ok(dup.evidence[0].secondary, 'evidence should have secondary');
});

test('cross finds orphan finding', () => {
  const report = cross(getGraph());
  const orphan = report.findings.find(f => f.id === 'orphan');
  assert.ok(orphan, 'should find orphan');
});

test('cross finds namespace finding', () => {
  const report = cross(getGraph());
  const ns = report.findings.find(f => f.id === 'namespace');
  assert.ok(ns, 'should find namespace');
});

test('cross detects runtime-drift with observation', () => {
  const observation = measure([
    { label: 'page-a', theme: 'light', variables: { '--bg': '#1a1a2e', '--fg': '#e0e0e0' } },
    { label: 'page-b', theme: 'light', variables: { '--bg': '#1a1a2e', '--fg': '#ffffff' } }
  ]);
  const report = cross(getGraph(), observation);
  const drift = report.findings.find(f => f.id === 'runtime-drift');
  assert.ok(drift, 'should detect runtime-drift when --fg differs across pages');
  assert.equal(drift.severity, 'error');
});

test('cross detects hardcoded with observation', () => {
  const observation = measure([
    { label: 'page-a', theme: 'light', variables: { '--bg': '#1a1a2e', '--fg': '#e0e0e0' } },
    { label: 'page-b', theme: 'light', variables: { '--bg': '#1a1a2e', '--fg': '#e0e0e0' } }
  ]);
  const report = cross(getGraph(), observation);
  const hardcoded = report.findings.find(f => f.id === 'hardcoded');
  assert.ok(hardcoded, 'should detect hardcoded colors not matching any token');
});

test('cross summary includes runtime stats when observation is provided', () => {
  const observation = measure([
    { label: 'page-a', theme: 'light', variables: { '--bg': '#1a1a2e' } }
  ]);
  const report = cross(getGraph(), observation);
  assert.equal(report.summary.runtimeDocuments, 1);
  assert.ok(report.summary.runtimeVariables > 0);
});

test('cross summary shows zero runtime stats without observation', () => {
  const report = cross(getGraph());
  assert.equal(report.summary.runtimeDocuments, 0);
  assert.equal(report.summary.runtimeVariables, 0);
});

test('cross findings are sorted by severity', () => {
  const report = cross(getGraph());
  const rank = { error: 0, warn: 1, info: 2 };
  for (let i = 1; i < report.findings.length; i++) {
    const prev = report.findings[i - 1];
    const curr = report.findings[i];
    assert.ok(rank[prev.severity] <= rank[curr.severity], 'findings should be severity-sorted');
  }
});

test('cross duplicate-value evidence covers all secondary names, not just the first', () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(TMP_DIR, 'tokens.css'),
    ':root {\n  --bg: #123456;\n  --one: #123456;\n  --two: #123456;\n}\n',
    'utf8'
  );
  const report = cross(scan(TMP_DIR));
  const dup = report.findings.find(f => f.id === 'duplicate-value');
  assert.ok(dup, 'should find duplicate-value');
  // Three names sharing one value → two secondary names → two evidence entries
  assert.equal(dup.evidence.length, 2, 'should produce one evidence entry per secondary name');
  const secondaries = dup.evidence.map(e => e.secondary);
  assert.ok(secondaries.includes('--one'), 'evidence should cover --one');
  assert.ok(secondaries.includes('--two'), 'evidence should cover --two');
  for (const ev of dup.evidence) {
    assert.equal(ev.primary, '--bg', 'primary should be the first name');
    assert.ok(ev.secondaryFile, 'each evidence entry should have a secondaryFile');
    assert.ok(ev.secondaryLine, 'each evidence entry should have a secondaryLine');
  }
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('cross adds a no-tokens note to the summary when the project has no tokens', () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(TMP_DIR, 'page.css'),
    'body {\n  color: #3B82F6;\n  padding: 8px;\n}\n',
    'utf8'
  );
  const report = cross(scan(TMP_DIR));
  assert.equal(report.findings.length, 0, 'a token-less project should produce no findings');
  assert.equal(report.summary.declarations, 0);
  assert.ok(
    report.summary.notes.some(n => n.includes('No design tokens found')),
    'summary.notes should carry the no-tokens warning'
  );
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('cross reports literal-cluster for values used 2+ times', () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(TMP_DIR, 'a.css'),
    'a { color: #fff; }\nb { color: #fff; }\n',
    'utf8'
  );
  const report = cross(scan(TMP_DIR));
  const lit = report.findings.filter(f => f.id === 'literal-cluster');
  assert.equal(lit.length, 1, 'should report one cluster');
  const f = lit[0];
  assert.equal(f.severity, 'info');
  assert.equal(f.evidence.length, 1);
  assert.equal(f.evidence[0].value, '#fff');
  assert.equal(f.evidence[0].count, 2);
  assert.equal(f.evidence[0].files.length, 1);
  assert.deepEqual(f.evidence[0].files[0], { file: 'a.css', lines: [1, 2] });
  assert.match(f.evidence[0].suggestedName, /^--color-text$/);
  assert.equal(f.evidence[0].namingConfidence, 'medium');
  assert.match(f.evidence[0].suggestionBasis, /property=color→text/);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('cross does not report literals used only once', () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(TMP_DIR, 'a.css'),
    'a { color: #fff; }\n',
    'utf8'
  );
  const report = cross(scan(TMP_DIR));
  assert.equal(report.findings.filter(f => f.id === 'literal-cluster').length, 0);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('cross clusters basic named colors with their hex equivalent', () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(TMP_DIR, 'a.css'),
    'a { color: white; }\nb { color: white; }\nc { color: #fff; }\nd { color: #fff; }\n',
    'utf8'
  );
  const report = cross(scan(TMP_DIR));
  const lit = report.findings.filter(f => f.id === 'literal-cluster');
  assert.equal(lit.length, 1, 'white and #fff cluster together');
  assert.equal(lit[0].evidence[0].count, 4);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('cross keeps unmapped named colors out of hex clusters', () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(TMP_DIR, 'a.css'),
    'a { color: rebeccapurple; }\nb { color: rebeccapurple; }\nc { color: #800080; }\nd { color: #800080; }\n',
    'utf8'
  );
  const report = cross(scan(TMP_DIR));
  const lit = report.findings.filter(f => f.id === 'literal-cluster');
  assert.equal(lit.length, 2, 'rebeccapurple and #800080 stay separate clusters');
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('cross clusters spaced functional colors with their comma form', () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(TMP_DIR, 'a.css'),
    'a { color: rgba(0 0 0 .5); }\nb { color: rgba(0 0 0 .5); }\nc { color: rgba(0, 0, 0, .5); }\n',
    'utf8'
  );
  const report = cross(scan(TMP_DIR));
  const lit = report.findings.filter(f => f.id === 'literal-cluster');
  assert.equal(lit.length, 1, 'spaced and comma rgba forms cluster together');
  assert.equal(lit[0].evidence[0].count, 3);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('cross splits clusters by kind: same value under different properties stays separate', () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(TMP_DIR, 'a.css'),
    'a { padding: 24px; }\nb { padding: 24px; }\nc { font-size: 24px; }\nd { font-size: 24px; }\n',
    'utf8'
  );
  const report = cross(scan(TMP_DIR));
  const clusters = report.findings
    .filter(f => f.id === 'literal-cluster')
    .map(f => f.evidence[0]);
  assert.equal(clusters.length, 2, '24px splits into a space cluster and a font-size cluster');
  const space = clusters.find(c => /^--space-/.test(c.suggestedName));
  const fontSize = clusters.find(c => /^--font-size-/.test(c.suggestedName));
  assert.ok(space, 'a space-named cluster exists');
  assert.ok(fontSize, 'a font-size-named cluster exists');
  assert.equal(space.count, 2);
  assert.equal(fontSize.count, 2);
  assert.equal(space.files[0].lines.join(','), '1,2');
  assert.equal(fontSize.files[0].lines.join(','), '3,4');
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('cross suggested names are semantic with deterministic ordinal fallback', () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(TMP_DIR, 'a.css'),
    'a { color: #111; color: #222; color: #333; padding: 8px; padding: 16px; }\n',
    'utf8'
  );
  fs.writeFileSync(
    path.join(TMP_DIR, 'b.css'),
    'b { color: #111; color: #222; color: #333; padding: 8px; padding: 16px; }\n',
    'utf8'
  );
  const report = cross(scan(TMP_DIR));
  const clusters = report.findings
    .filter(f => f.id === 'literal-cluster')
    .map(f => f.evidence[0]);
  const names = clusters.map(c => c.suggestedName).sort();
  // #111 → --color-text (medium: property signal only). #222/#333 collide
  // on that name → ordinal fallback, numbered over all colour clusters.
  // 8px/16px map onto default-scale steps (no component selector → medium).
  assert.deepEqual(names, ['--color-2', '--color-3', '--color-text', '--space-2', '--space-4']);
  const byValue = new Map(clusters.map(c => [c.value, c]));
  assert.equal(byValue.get('#111').namingConfidence, 'medium');
  assert.equal(byValue.get('#222').namingConfidence, 'low');
  assert.equal(byValue.get('8px').namingConfidence, 'medium');
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

test('cross 0-token note points at polish seed', () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(path.join(TMP_DIR, 'page.css'), 'body { color: #3B82F6; }\n', 'utf8');
  const report = cross(scan(TMP_DIR));
  const note = report.summary.notes.find(n => n.includes('No design tokens found'));
  assert.ok(note, 'note should still exist');
  assert.match(note, /polish seed/);
  assert.match(note, /:root/);
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});
test('duplicate-value canonical is a suggestion until explicitly confirmed', () => {
  const graph = getGraph();
  const suggested = cross(graph).findings.find(f => f.id === 'duplicate-value');
  assert.ok(suggested.evidence.length > 0);
  assert.ok(suggested.evidence.every(ev => ev.primaryConfirmed === false));

  const confirmed = cross(graph, null, {
    canonical: { '--background': '--bg', '--gold': '--accent' }
  }).findings.find(f => f.id === 'duplicate-value');
  assert.ok(confirmed.evidence.length > 0);
  assert.ok(confirmed.evidence.every(ev => ev.primaryConfirmed === true));
  assert.equal(confirmed.evidence.find(ev => ev.secondary === '--background').primary, '--bg');
  assert.equal(confirmed.evidence.find(ev => ev.secondary === '--gold').primary, '--accent');

  const patches = generateDiffs(plan([confirmed]));
  assert.ok(patches.length > 0, 'confirmed canonical decisions should produce patches');
  assert.ok(patches.every(p => p.after === 'var(--bg)' || p.after === 'var(--accent)'));
});
function withTempProject(files, fn) {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '.cross-namespace-tmp');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  try {
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, name), content);
    }
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('cross does not treat ordinary token categories as competing namespaces', () => {
  withTempProject({
    'tokens.css': ':root {\n  --color-primary: #3366ff;\n  --space-sm: 8px;\n  --radius-md: 4px;\n}\n.a { color: var(--color-primary); padding: var(--space-sm); border-radius: var(--radius-md); }\n'
  }, (dir) => {
    const report = cross(scan(dir));
    assert.equal(report.findings.find(f => f.id === 'namespace'), undefined);
  });
});

test('cross does not flag semantic color roles as competing namespaces', () => {
  withTempProject({
    'tokens.css': ':root {\n  --color-primary: #3366ff;\n  --bg-primary: #3366ff;\n}\n.a { color: var(--color-primary); background: var(--bg-primary); }\n'
  }, (dir) => {
    const report = cross(scan(dir));
    assert.equal(report.findings.find(f => f.id === 'namespace'), undefined);
  });
});

test('cross flags multiple unrecognized namespace prefixes', () => {
  withTempProject({
    'tokens.css': ':root {\n  --nm-primary: #3366ff;\n  --widget-primary: #3366ff;\n}\n.a { color: var(--nm-primary); background: var(--widget-primary); }\n'
  }, (dir) => {
    const report = cross(scan(dir));
    const ns = report.findings.find(f => f.id === 'namespace');
    assert.ok(ns, 'two unknown prefixes should be flagged');
    assert.ok(ns.evidence.some(e => e.family === 'nm'));
    assert.ok(ns.evidence.some(e => e.family === 'widget'));
  });
});

test('cross allows one unrecognized namespace prefix', () => {
  withTempProject({
    'tokens.css': ':root {\n  --space-sm: 8px;\n  --widget-primary: #3366ff;\n}\n.a { padding: var(--space-sm); color: var(--widget-primary); }\n'
  }, (dir) => {
    const report = cross(scan(dir));
    assert.equal(report.findings.find(f => f.id === 'namespace'), undefined);
  });
});
test('cross does not flag a semantic token taxonomy as a namespace problem', () => {
  withTempProject({
    'tokens.css': ':root {\n  --bg: #f4f5f2;\n  --surface: #fff;\n  --ink: #17201c;\n  --brand: #176b4d;\n  --buy: #c94b38;\n  --sell: #18845e;\n  --amber: #a56616;\n  --danger: #b43c35;\n}\n.a { color: var(--ink); background: var(--bg); border-color: var(--brand); }\n'
  }, (dir) => {
    const report = cross(scan(dir));
    assert.equal(report.findings.find(f => f.id === 'namespace'), undefined);
  });
});