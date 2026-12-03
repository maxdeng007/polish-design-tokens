import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { apply } from '../src/apply.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '.apply-tmp');

function makeTempCss(content) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const file = path.join(TMP_DIR, 'tokens.css');
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

function cleanup() {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

test('apply replaces text on the specified line', async () => {
  const file = makeTempCss(':root {\n  --bg: #1a1a2e;\n  --background: #1a1a2e;\n}\n');
  const result = await apply([
    { type: 'replace', file, line: 3, before: '#1a1a2e', after: 'var(--bg)', reason: 'test', findingId: 'duplicate-value' }
  ]);
  assert.equal(result.applied.length, 1);
  assert.equal(result.failed.length, 0);
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('--background: var(--bg);'));
  cleanup();
});

test('apply creates a backup before modifying', async () => {
  const file = makeTempCss(':root {\n  --bg: #1a1a2e;\n}\n');
  await apply([
    { type: 'replace', file, line: 2, before: '#1a1a2e', after: 'var(--color)', reason: 'test', findingId: 'hardcoded' }
  ]);
  assert.ok(fs.existsSync(file + '.backup'), 'backup should exist');
  const backup = fs.readFileSync(file + '.backup', 'utf8');
  assert.ok(backup.includes('#1a1a2e'), 'backup should contain original content');
  cleanup();
});

test('apply inserts a new line with add type', async () => {
  const file = makeTempCss(':root {\n  --bg: #1a1a2e;\n}\n');
  const result = await apply([
    { type: 'add', file, line: 4, before: '', after: '  --btn-bg: var(--token-default);', reason: 'test', findingId: 'custom' }
  ]);
  assert.equal(result.applied.length, 1);
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('--btn-bg: var(--token-default);'));
  cleanup();
});

test('apply records failed patches when before text is not found', async () => {
  const file = makeTempCss(':root {\n  --bg: #1a1a2e;\n}\n');
  const result = await apply([
    { type: 'replace', file, line: 2, before: 'nonexistent-text', after: 'var(--x)', reason: 'test', findingId: 'hardcoded' }
  ]);
  assert.equal(result.applied.length, 0);
  assert.equal(result.failed.length, 1);
  assert.ok(result.failed[0].error.includes('not found'));
  cleanup();
});

test('apply records failed patches for out-of-range line', async () => {
  const file = makeTempCss(':root {\n  --bg: #1a1a2e;\n}\n');
  const result = await apply([
    { type: 'replace', file, line: 99, before: 'x', after: 'y', reason: 'test', findingId: 'hardcoded' }
  ]);
  assert.equal(result.failed.length, 1);
  assert.ok(result.failed[0].error.includes('out of range'));
  cleanup();
});

test('apply backs up only once per file for multiple patches', async () => {
  const file = makeTempCss(':root {\n  --a: #111;\n  --b: #222;\n}\n');
  const result = await apply([
    { type: 'replace', file, line: 2, before: '#111', after: 'var(--a)', reason: 't1', findingId: 'hardcoded' },
    { type: 'replace', file, line: 3, before: '#222', after: 'var(--b)', reason: 't2', findingId: 'hardcoded' }
  ]);
  assert.equal(result.applied.length, 2);
  assert.equal(result.backupCount, 1, 'should back up once per file');
  cleanup();
});

test('apply handles patch with no file path', async () => {
  const result = await apply([
    { type: 'replace', file: null, line: 1, before: 'x', after: 'y', reason: 'test', findingId: 'hardcoded' }
  ]);
  assert.equal(result.failed.length, 1);
  assert.ok(result.failed[0].error.includes('no file path'));
});

test('apply on demo project produces expected results', async () => {
  // Copy demo project to temp so we don't modify the original
  const src = path.resolve(__dirname, '../../examples/walkthrough/demo-project/src/tokens.css');
  const destDir = path.join(TMP_DIR, 'demo');
  fs.mkdirSync(destDir, { recursive: true });
  const destFile = path.join(destDir, 'tokens.css');
  fs.copyFileSync(src, destFile);

  const { scan } = await import('../src/scan.js');
  const { cross } = await import('../src/cross.js');
  const { plan } = await import('../src/plan.js');
  const { generateDiffs } = await import('../src/diff.js');

  const graph = scan(destDir);
  const report = cross(graph, null, { canonical: { '--background': '--bg', '--gold': '--accent' } });
  const actions = plan(report.findings);
  const patches = generateDiffs(actions);

  // Adjust patch paths to the temp file
  for (const p of patches) {
    if (p.file) p.file = destFile;
  }

  const result = await apply(patches);
  assert.ok(result.applied.length >= 2, 'should apply at least 2 patches');
  assert.equal(result.failed.length, 0, 'no patches should fail on valid demo');

  const content = fs.readFileSync(destFile, 'utf8');
  assert.ok(content.includes('var(--bg)'), 'should have aliased --background to --bg');
  assert.ok(content.includes('var(--accent)'), 'should have aliased --gold to --accent');
  assert.ok(fs.existsSync(destFile + '.backup'), 'should have backup');
  cleanup();
});

test('apply rejects patches outside target directory', async () => {
  const file = makeTempCss(':root {\n  --bg: #1a1a2e;\n}\n');
  const outsideFile = path.join(__dirname, '.apply-outside-test.txt');
  fs.writeFileSync(outsideFile, 'original\n', 'utf8');
  const result = await apply([
    { type: 'replace', file: outsideFile, line: 1, before: 'original', after: 'modified', reason: 'test', findingId: 'custom' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 0);
  assert.equal(result.failed.length, 1);
  assert.ok(result.failed[0].error.includes('outside target directory'));
  // Verify the outside file was NOT modified
  assert.equal(fs.readFileSync(outsideFile, 'utf8'), 'original\n');
  cleanup();
  fs.rmSync(outsideFile, { force: true });
});

test('apply accepts patches within target directory', async () => {
  const file = makeTempCss(':root {\n  --bg: #1a1a2e;\n}\n');
  const result = await apply([
    { type: 'replace', file, line: 2, before: '#1a1a2e', after: 'var(--x)', reason: 'test', findingId: 'custom' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 1);
  assert.equal(result.failed.length, 0);
  cleanup();
});

test('apply sorts patches by line descending so adds do not shift replaces', async () => {
  // Line 1: :root {
  // Line 2:   --a: #111;
  // Line 3:   --b: #222;
  // Line 4:   --c: #333;
  // Line 5:   --d: #444;
  // Line 6: }
  const file = makeTempCss(':root {\n  --a: #111;\n  --b: #222;\n  --c: #333;\n  --d: #444;\n}\n');
  const result = await apply([
    { type: 'add', file, line: 2, before: '', after: '  --new: #000;', reason: 'test', findingId: 'custom' },
    { type: 'replace', file, line: 5, before: '#444', after: 'var(--d)', reason: 'test', findingId: 'custom' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 2, 'both patches should apply');
  assert.equal(result.failed.length, 0, 'no patches should fail');
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('var(--d)'), 'replace at line 5 should succeed despite add at line 2');
  assert.ok(content.includes('--new: #000;'), 'add at line 2 should succeed');
  cleanup();
});

test('apply without target rejects files outside cwd by default', async () => {
  // Write a file in /tmp (definitely outside the project cwd) and verify
  // apply rejects it when no explicit target is passed.
  const outsideFile = path.join('/tmp', `polish-apply-outside-${Date.now()}.txt`);
  fs.writeFileSync(outsideFile, 'original\n', 'utf8');
  const result = await apply([
    { type: 'replace', file: outsideFile, line: 1, before: 'original', after: 'modified', reason: 'test', findingId: 'custom' }
  ]);
  assert.equal(result.applied.length, 0);
  assert.equal(result.failed.length, 1);
  assert.ok(result.failed[0].error.includes('outside target directory'));
  assert.equal(fs.readFileSync(outsideFile, 'utf8'), 'original\n');
  fs.rmSync(outsideFile, { force: true });
});

test('apply resolves symlinks in boundary check so symlinked dirs are accepted', async () => {
  // Create a real directory and a symlink to it. Use the symlink path as
  // the target — without realpath resolution the boundary check would
  // reject the file because the symlink and real paths differ.
  const realDir = path.join(TMP_DIR, 'real-dir');
  const linkDir = path.join(TMP_DIR, 'link-dir');
  fs.mkdirSync(realDir, { recursive: true });
  fs.rmSync(linkDir, { force: true });
  fs.symlinkSync(realDir, linkDir, 'dir');

  // Write the file through the symlink path so its path contains the symlink
  const file = path.join(linkDir, 'tokens.css');
  fs.writeFileSync(file, ':root {\n  --bg: #1a1a2e;\n}\n', 'utf8');

  const result = await apply([
    { type: 'replace', file, line: 2, before: '#1a1a2e', after: 'var(--x)', reason: 'test', findingId: 'custom' }
  ], linkDir);

  assert.equal(result.applied.length, 1, 'symlinked file should be accepted');
  assert.equal(result.failed.length, 0, 'no patches should fail');
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('var(--x)'), 'replace should succeed');

  cleanup();
});

test('apply removes the target line for a delete patch', async () => {
  const file = makeTempCss(':root {\n  --a: #111;\n  --b: #222;\n  --c: #333;\n}\n');
  const result = await apply([
    { type: 'delete', file, line: 3, before: '  --b: #222;', after: '', reason: 'test', findingId: 'orphan' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 1);
  assert.equal(result.failed.length, 0);
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('--a: #111;'), 'line 2 should remain');
  assert.ok(!content.includes('--b: #222;'), 'line 3 should be deleted');
  assert.ok(content.includes('--c: #333;'), 'line 4 should remain');
  cleanup();
});

test('apply creates a backup when deleting a line', async () => {
  const file = makeTempCss(':root {\n  --a: #111;\n  --b: #222;\n}\n');
  await apply([
    { type: 'delete', file, line: 3, before: '  --b: #222;', after: '', reason: 'test', findingId: 'orphan' }
  ], TMP_DIR);
  assert.ok(fs.existsSync(file + '.backup'), 'backup should exist');
  const backup = fs.readFileSync(file + '.backup', 'utf8');
  assert.ok(backup.includes('--b: #222;'), 'backup should contain the deleted line');
  cleanup();
});

test('apply records failed delete for out-of-range line', async () => {
  const file = makeTempCss(':root {\n  --a: #111;\n}\n');
  const result = await apply([
    { type: 'delete', file, line: 99, before: '  --a: #111;', after: '', reason: 'test', findingId: 'orphan' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 0);
  assert.equal(result.failed.length, 1);
  assert.ok(result.failed[0].error.includes('out of range'));
  cleanup();
});

test('apply deletes lines in descending order so line numbers stay valid', async () => {
  const file = makeTempCss(':root {\n  --a: #111;\n  --b: #222;\n  --c: #333;\n  --d: #444;\n}\n');
  const result = await apply([
    { type: 'delete', file, line: 2, before: '  --a: #111;', after: '', reason: 't1', findingId: 'orphan' },
    { type: 'delete', file, line: 4, before: '  --c: #333;', after: '', reason: 't2', findingId: 'orphan' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 2);
  assert.equal(result.failed.length, 0);
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(!content.includes('--a: #111;'), 'line 2 should be deleted');
  assert.ok(content.includes('--b: #222;'), 'line 3 should remain');
  assert.ok(!content.includes('--c: #333;'), 'line 4 should be deleted');
  assert.ok(content.includes('--d: #444;'), 'line 5 should remain');
  cleanup();
});

test('apply replaces all token references for a rewrite patch', async () => {
  const file = makeTempCss(':root {\n  --bg: #ffffff;\n}\n.hero {\n  background: var(--bg);\n  color: var(--bg);\n}\n');
  const result = await apply([
    { type: 'rewrite', file, line: null, before: '--bg', after: '--background', reason: 'test', findingId: 'namespace' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 1);
  assert.equal(result.failed.length, 0);
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('--background: #ffffff;'), 'declaration should be renamed');
  assert.ok(content.includes('var(--background)'), 'all references should be renamed');
  assert.ok(!content.includes('--bg'), 'no --bg should remain');
  cleanup();
});

test('apply rewrite is word-boundary safe and does not touch longer token names', async () => {
  const file = makeTempCss(':root {\n  --bg: #ffffff;\n  --bg-hover: #eeeeee;\n}\n.btn {\n  background: var(--bg);\n}\n');
  const result = await apply([
    { type: 'rewrite', file, line: null, before: '--bg', after: '--background', reason: 'test', findingId: 'namespace' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 1);
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('--background: #ffffff;'), '--bg declaration renamed');
  assert.ok(content.includes('--bg-hover: #eeeeee;'), '--bg-hover must NOT be touched');
  assert.ok(content.includes('var(--background)'), 'reference renamed');
  assert.ok(!content.match(/--bg(?![\w-])/), 'no standalone --bg remains');
  cleanup();
});

test('apply rewrite does not corrupt a token that is a substring of the target', async () => {
  const file = makeTempCss(':root {\n  --bg: #ffffff;\n  --background: #000000;\n}\n');
  const result = await apply([
    { type: 'rewrite', file, line: null, before: '--bg', after: '--background', reason: 'test', findingId: 'namespace' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 1);
  const content = fs.readFileSync(file, 'utf8');
  // --bg renamed to --background, and the pre-existing --background left alone
  const backgroundCount = (content.match(/--background/g) || []).length;
  assert.equal(backgroundCount, 2, 'should have two --background (renamed + pre-existing)');
  assert.ok(!content.match(/--bg(?![\w-])/), 'no standalone --bg remains');
  cleanup();
});

test('apply rewrite creates a backup of the original file', async () => {
  const file = makeTempCss(':root {\n  --bg: #ffffff;\n}\n');
  await apply([
    { type: 'rewrite', file, line: null, before: '--bg', after: '--background', reason: 'test', findingId: 'namespace' }
  ], TMP_DIR);
  assert.ok(fs.existsSync(file + '.backup'), 'backup should exist');
  const backup = fs.readFileSync(file + '.backup', 'utf8');
  assert.ok(backup.includes('--bg'), 'backup should contain original --bg');
  cleanup();
});

test('apply records failed rewrite when file does not exist', async () => {
  const missingFile = path.join(TMP_DIR, 'nonexistent.css');
  const result = await apply([
    { type: 'rewrite', file: missingFile, line: null, before: '--bg', after: '--background', reason: 'test', findingId: 'namespace' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 0);
  assert.equal(result.failed.length, 1);
  cleanup();
});

test('delete patch with before verifies the original line content', async () => {
  const file = makeTempCss(':root {\n  --unused: #ffffff;\n  --primary: #4f46e5;\n}\n');
  const result = await apply([
    { type: 'delete', file, line: 2, before: '  --unused: #ffffff;', reason: 'delete orphan', findingId: 'orphan' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 1, 'matching delete should apply');
  assert.equal(result.failed.length, 0);
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(!content.includes('--unused'), 'line should be deleted');
  assert.ok(content.includes('--primary'), 'other lines should remain');
  cleanup();
});

test('delete patch rejects when the line content has changed (stale)', async () => {
  const file = makeTempCss(':root {\n  --unused: #ffffff;\n  --primary: #4f46e5;\n}\n');
  // Simulate a stale patch: the patch was generated from an older audit, and
  // the line now holds a different declaration.
  const result = await apply([
    { type: 'delete', file, line: 2, before: '  --unused: #000000;', reason: 'delete orphan', findingId: 'orphan' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 0, 'stale delete must not apply');
  assert.equal(result.failed.length, 1, 'stale delete should be recorded as failed');
  assert.ok(result.failed[0].error.includes('stale'), 'failure should explain the stale content');
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('--unused'), 'file must be unchanged on stale delete');
  cleanup();
});

test('delete patch without before is rejected (blind delete never applies)', async () => {
  const file = makeTempCss(':root {\n  --unused: #ffffff;\n  --primary: #4f46e5;\n}\n');
  const result = await apply([
    { type: 'delete', file, line: 2, reason: 'delete orphan', findingId: 'orphan' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 0, 'delete without before must not apply');
  assert.equal(result.failed.length, 1, 'delete without before should be recorded as failed');
  assert.ok(result.failed[0].error.includes('before'), 'failure should explain the missing before text');
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('--unused'), 'file must be unchanged');
  cleanup();
});

test('apply writes atomically and leaves no temp files', async () => {
  const file = makeTempCss(':root {\n  --bg: #1a1a2e;\n  --background: #1a1a2e;\n}\n');
  const result = await apply([
    { type: 'replace', file, line: 3, before: '#1a1a2e', after: 'var(--bg)', reason: 'test', findingId: 'duplicate-value' }
  ], TMP_DIR);
  assert.equal(result.applied.length, 1);
  const entries = fs.readdirSync(TMP_DIR);
  const leftovers = entries.filter(e => e !== 'tokens.css' && e !== 'tokens.css.backup');
  assert.deepEqual(leftovers, [], `no temp files should remain: ${JSON.stringify(leftovers)}`);
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('--background: var(--bg);'));
  cleanup();
});

test('apply returns status applied on a clean run', async () => {
  const file = makeTempCss(':root {\n  --bg: #1a1a2e;\n}\n');
  const result = await apply([
    { type: 'replace', file, line: 2, before: '#1a1a2e', after: 'var(--bg)', reason: 'test', findingId: 'duplicate-value' }
  ], TMP_DIR);
  assert.equal(result.status, 'applied');
  cleanup();
});

test('apply aborts the entire run when any patch fails pre-validation', async () => {
  // a.css holds a valid patch; b.css holds a stale delete. Pre-validation
  // must reject the stale delete BEFORE any write happens, so a.css keeps
  // its original content and no backups are created.
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const aFile = path.join(TMP_DIR, 'a.css');
  const bFile = path.join(TMP_DIR, 'b.css');
  fs.writeFileSync(aFile, ':root {\n  --a: #111;\n}\n', 'utf8');
  fs.writeFileSync(bFile, ':root {\n  --b: #222;\n}\n', 'utf8');

  const result = await apply([
    { type: 'replace', file: aFile, line: 2, before: '#111', after: 'var(--a)', reason: 't1', findingId: 'duplicate-value' },
    { type: 'delete', file: bFile, line: 2, before: '  --b: #999;', reason: 't2', findingId: 'orphan' }
  ], TMP_DIR);

  assert.equal(result.status, 'aborted');
  assert.equal(result.applied.length, 0, 'no patch may apply when any patch fails pre-validation');
  assert.equal(result.failed.length, 1);
  assert.equal(result.backups.length, 0, 'no backups for an aborted run');
  assert.deepEqual(result.rolledBack, []);

  const a = fs.readFileSync(aFile, 'utf8');
  assert.ok(a.includes('--a: #111;'), 'a.css must be unchanged');
  assert.ok(!fs.existsSync(aFile + '.backup'), 'no backup created for a.css');
  assert.ok(!fs.existsSync(bFile + '.backup'), 'no backup created for b.css');
  cleanup();
});

test('apply manifest entries carry a runId and a run-scoped backup on a second run', async () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const file = path.join(TMP_DIR, 'a.css');
  fs.writeFileSync(file, ':root {\n  --a: #111;\n}\n', 'utf8');

  const first = await apply([
    { type: 'replace', file, line: 2, before: '#111', after: '#222', reason: 't1', findingId: 'conflict' }
  ], TMP_DIR);
  assert.equal(first.status, 'applied');
  assert.ok(first.backups[0].runId, 'manifest entry should carry a runId');
  assert.ok(fs.existsSync(file + '.backup'), 'first run creates the original .backup');

  // Second run against the already-modified file: the pre-this-run content
  // must be snapshotted to a run-scoped backup, and the manifest must point
  // at it (never overwriting the original .backup).
  const second = await apply([
    { type: 'replace', file, line: 2, before: '#222', after: '#333', reason: 't2', findingId: 'conflict' }
  ], TMP_DIR);
  assert.equal(second.status, 'applied');
  assert.ok(second.backups[0].runId, 'second run manifest carries its own runId');
  assert.notEqual(second.backups[0].runId, first.backups[0].runId, 'each run gets its own runId');
  assert.equal(second.backups[0].backup, file + '.backup.' + second.backups[0].runId);
  assert.ok(fs.existsSync(second.backups[0].backup), 'run-scoped backup should exist');
  assert.ok(fs.existsSync(file + '.backup'), 'original .backup must not be overwritten');

  const beforeSecondRun = fs.readFileSync(second.backups[0].backup, 'utf8');
  assert.ok(beforeSecondRun.includes('#222'), 'run-scoped backup holds the pre-second-run content');

  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('#333'), 'second run applied');
  cleanup();
});

test('apply returns status rolledBack when an execution failure rolls back the run', async () => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const aFile = path.join(TMP_DIR, 'a.css');
  const bFile = path.join(TMP_DIR, 'b.css');
  fs.writeFileSync(aFile, ':root {\n  --a: #111;\n}\n', 'utf8');
  fs.writeFileSync(bFile, ':root {\n  --b: #333;\n}\n', 'utf8');

  const result = await apply([
    { type: 'replace', file: aFile, line: 2, before: '#111', after: '#222', reason: 't1', findingId: 'conflict' },
    { type: 'delete', file: bFile, line: 2, before: '  --b: #333;', reason: 't2', findingId: 'orphan' },
    { type: 'delete', file: bFile, line: 2, before: '  --b: #333;', reason: 't3', findingId: 'orphan' }
  ], TMP_DIR);

  assert.equal(result.status, 'rolledBack');
  assert.ok(result.rolledBack.some(r => r.file.endsWith('a.css')), 'a.css should have been rolled back');
  const a = fs.readFileSync(aFile, 'utf8');
  assert.ok(a.includes('#111'), 'a.css must be restored to its original content');
  cleanup();
});
