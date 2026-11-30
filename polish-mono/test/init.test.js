import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { init, detectMode, INIT_MODES } from '../src/init.js';
import { scan } from '../src/scan.js';
import { createDemo } from '../src/demo.js';

const TMP = path.join(path.dirname(fileURLToPath(import.meta.url)), '.init-tmp');

function rmTmp() {
  fs.rmSync(TMP, { recursive: true, force: true });
}

test('detectMode derives generate from root tokens', () => {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(path.join(TMP, 'tokens.css'), ':root { --color-1: #fff; }\n', 'utf8');
  assert.equal(detectMode(scan(TMP)), 'generate');
  rmTmp();
});

test('detectMode derives migrate from literals without root tokens', () => {
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(path.join(TMP, 'a.css'), 'a { color: #fff; }\nb { color: #fff; }\n', 'utf8');
  assert.equal(detectMode(scan(TMP)), 'migrate');
  rmTmp();
});

test('detectMode derives greenfield from a bare directory', () => {
  fs.mkdirSync(TMP, { recursive: true });
  assert.equal(detectMode(scan(TMP)), 'greenfield');
  rmTmp();
});

test('init migrate writes draft tokens + contract and never touches source files', async () => {
  const demo = createDemo({ target: path.join(TMP, 'demo') });
  const before = {};
  for (const rel of demo.files) {
    before[rel] = fs.readFileSync(path.join(demo.target, rel), 'utf8');
  }

  const result = await init(demo.target);
  assert.equal(result.mode, 'migrate');
  assert.equal(result.clusterCount, demo.clusterCount);
  assert.ok(fs.existsSync(path.join(demo.target, 'tokens.css')));
  assert.ok(fs.existsSync(path.join(demo.target, 'tokens.seed.json')));
  const agents = fs.readFileSync(path.join(demo.target, 'AGENTS.md'), 'utf8');
  assert.match(agents, /<!-- polish:start -->/);
  assert.match(agents, /<!-- polish:end -->/);
  assert.match(agents, /never raw literals/);

  const seedJson = JSON.parse(fs.readFileSync(path.join(demo.target, 'tokens.seed.json'), 'utf8'));
  assert.equal(seedJson.map.length, demo.clusterCount);
  assert.ok(seedJson.decisions.length > 0);

  for (const rel of demo.files) {
    assert.equal(fs.readFileSync(path.join(demo.target, rel), 'utf8'), before[rel], `${rel} must be untouched`);
  }
  rmTmp();
});

test('init generate writes only the contract and leaves tokens alone', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  const tokensCss = ':root {\n  --color-1: #ffffff;\n}\n';
  fs.writeFileSync(path.join(TMP, 'tokens.css'), tokensCss, 'utf8');

  const result = await init(TMP);
  assert.equal(result.mode, 'generate');
  assert.deepEqual(result.writes.map(w => w.rel), ['AGENTS.md']);
  assert.equal(fs.readFileSync(path.join(TMP, 'tokens.css'), 'utf8'), tokensCss);
  rmTmp();
});

test('init greenfield writes a tokens.css scaffold and the contract', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  const result = await init(TMP);
  assert.equal(result.mode, 'greenfield');
  const css = fs.readFileSync(path.join(TMP, 'tokens.css'), 'utf8');
  assert.match(css, /polish init/);
  assert.match(css, /:root \{\s*\}/);
  assert.ok(fs.existsSync(path.join(TMP, 'AGENTS.md')));
  rmTmp();
});

test('init greenfield --starter populates tokens.css from a bundled brand', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  const result = await init(TMP, { starter: 'vercel' });
  assert.equal(result.mode, 'greenfield');
  assert.equal(result.starter, 'vercel');
  const css = fs.readFileSync(path.join(TMP, 'tokens.css'), 'utf8');
  assert.match(css, /--color-/);
  rmTmp();
});

test('init greenfield with unknown starter brand throws', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  await assert.rejects(() => init(TMP, { starter: 'no-such-brand' }), /Unknown starter brand/);
  rmTmp();
});

test('managed section is idempotent and preserves user content', async () => {
  const demo = createDemo({ target: path.join(TMP, 'demo') });
  const agentsPath = path.join(demo.target, 'AGENTS.md');
  const userHeader = '# My Project\n\nSome notes I wrote.\n';

  await init(demo.target);
  const first = fs.readFileSync(agentsPath, 'utf8');

  fs.writeFileSync(agentsPath, userHeader + first, 'utf8');
  await init(demo.target, { mode: 'generate' });
  const second = fs.readFileSync(agentsPath, 'utf8');

  assert.match(second, /# My Project/);
  assert.match(second, /Some notes I wrote\./);
  assert.equal(second.split('<!-- polish:start -->')[1], first.split('<!-- polish:start -->')[1]);
  rmTmp();
});

test('init refuses existing files without --force and lists conflicts', async () => {
  const demo = createDemo({ target: path.join(TMP, 'demo') });
  await init(demo.target);
  await assert.rejects(
    () => init(demo.target, { mode: 'migrate' }),
    (err) => {
      assert.equal(err.code, 'INIT_EXISTS');
      assert.equal(err.conflicting.length, 2);
      assert.match(err.conflicting.join('\n'), /tokens\.css/);
      assert.match(err.conflicting.join('\n'), /tokens\.seed\.json/);
      return true;
    }
  );
  rmTmp();
});

test('init --force overwrites existing files', async () => {
  const demo = createDemo({ target: path.join(TMP, 'demo') });
  await init(demo.target);
  const result = await init(demo.target, { mode: 'migrate', force: true });
  assert.equal(result.mode, 'migrate');
  assert.ok(fs.existsSync(path.join(demo.target, 'tokens.css')));
  rmTmp();
});

test('init backs up files it rewrites and the manifest is rollback-able', async () => {
  const demo = createDemo({ target: path.join(TMP, 'demo') });
  await init(demo.target);
  const agentsPath = path.join(demo.target, 'AGENTS.md');
  const before = fs.readFileSync(agentsPath, 'utf8');

  const result = await init(demo.target, { mode: 'generate' });
  assert.equal(result.backups.length, 1);
  assert.ok(fs.existsSync(result.backups[0].backup));
  assert.equal(fs.readFileSync(result.backups[0].backup, 'utf8'), before);
  rmTmp();
});

test('init --agent=windsurf writes a managed .windsurfrules', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  const result = await init(TMP, { agent: 'windsurf' });
  const rules = fs.readFileSync(path.join(TMP, '.windsurfrules'), 'utf8');
  assert.match(rules, /<!-- polish:start -->/);
  assert.match(rules, /never raw literals/);
  assert.ok(result.writes.some(w => w.rel === '.windsurfrules'));
  rmTmp();
});

test('init rejects unknown mode and unknown agent', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  await assert.rejects(() => init(TMP, { mode: 'bogus' }), /Unknown init mode/);
  await assert.rejects(() => init(TMP, { agent: 'bogus' }), /Unknown --agent/);
  assert.deepEqual(INIT_MODES, ['auto', 'generate', 'migrate', 'greenfield']);
  rmTmp();
});
