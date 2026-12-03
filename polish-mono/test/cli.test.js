import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(__dirname, '.cli-tmp');
const BIN = path.resolve(__dirname, '../bin/polish.mjs');
const NODE = process.execPath;

function makeProject(cssContent) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const file = path.join(TMP_DIR, 'tokens.css');
  fs.writeFileSync(file, cssContent, 'utf8');
  return TMP_DIR;
}

function runCli(args) {
  const res = spawnSync(NODE, [BIN, ...args], { encoding: 'utf8' });
  return { stdout: res.stdout, stderr: res.stderr, code: res.status };
}

function cleanup() {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
}

test('polish vocab --starter=vercel prints starter tokens', () => {
  const { stdout, code } = runCli(['vocab', '--starter=vercel']);
  assert.equal(code, 0);
  const report = JSON.parse(stdout);
  assert.equal(report.starter.brand, 'vercel');
  assert.ok(report.tokens.length > 0);
  assert.deepEqual(report.gaps, ['radius']);
});

test('polish vocab <dir> reads root tokens', () => {
  const dir = makeProject(':root {\n  --color-bg: #fff;\n  --space-1: 8px;\n}\n');
  const { stdout, code } = runCli(['vocab', dir]);
  assert.equal(code, 0);
  const report = JSON.parse(stdout);
  assert.equal(report.summary.tokenCount, 2);
  cleanup();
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
  cleanup();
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
  cleanup();
});

test('polish preflight with clean code exits 0', () => {
  const dir = makeProject(':root {\n  --color-bg: #fff;\n}\n');
  const file = path.join(dir, 'comp.css');
  fs.writeFileSync(file, 'a { color: var(--color-bg); }\n', 'utf8');
  const { stdout, code } = runCli(['preflight', file, '--vocab', dir]);
  assert.equal(code, 0);
  const report = JSON.parse(stdout);
  assert.equal(report.clean, true);
  cleanup();
});
test('polish audit with a missing target exits cleanly without a stack trace', () => {
  const missing = path.join(TMP_DIR, 'does-not-exist');
  const { stdout, stderr, code } = runCli(['audit', missing, '--summary']);
  assert.equal(code, 1);
  assert.match(stderr, /cannot scan/);
  assert.ok(!stderr.includes('node:fs'), 'should not print a Node stack trace');
  assert.equal(stdout, '');
});

test('polish report accepts --ignore and --output as separate arguments', () => {
  const dir = makeProject(':root {\n  --text: #111827;\n}\n');
  const outFile = path.join(TMP_DIR, 'separate-flags.html');
  const result = runCli(['report', dir, '--ignore', 'nothing', '--output', outFile]);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(fs.existsSync(outFile));
  cleanup();
});