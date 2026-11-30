import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { agentInit, agentRulePaths, renderAgentRule, AGENT_PLATFORMS } from '../src/agent-rule.js';
import { instructions } from '../src/instructions.js';

const TMP = path.join(path.dirname(fileURLToPath(import.meta.url)), '.agent-rule-tmp');

function rmTmp() {
  fs.rmSync(TMP, { recursive: true, force: true });
}

test('agentRulePaths maps each platform to its canonical relative path', () => {
  const paths = agentRulePaths(['claude', 'cursor', 'windsurf'], TMP);
  assert.deepEqual(paths.map(p => p.rel), [
    path.join('.claude', 'skills', 'polish', 'SKILL.md'),
    path.join('.cursor', 'rules', 'polish.mdc'),
    '.windsurfrules'
  ]);
  assert.deepEqual(AGENT_PLATFORMS, ['claude', 'cursor', 'windsurf']);
  rmTmp();
});

test('renderAgentRule wraps the single-source contract per platform', () => {
  const contract = instructions();
  const claude = renderAgentRule('claude', contract);
  assert.match(claude, /^---\nname: polish\ndescription: /);
  assert.ok(claude.includes(contract));

  const cursor = renderAgentRule('cursor', contract);
  assert.match(cursor, /^---\ndescription: /);
  assert.match(cursor, /globs: \["\*\*\/\*\.\{css,scss,less,html,js,jsx,ts,tsx,vue,svelte\}"\]/);
  assert.ok(cursor.includes(contract));

  const windsurf = renderAgentRule('windsurf', contract);
  assert.match(windsurf, /<!-- polish:start -->/);
  assert.match(windsurf, /<!-- polish:end -->/);
  assert.ok(windsurf.includes(contract));
  rmTmp();
});

test('agentInit writes all three platforms with semantically identical contract', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  const result = await agentInit(TMP, { platforms: AGENT_PLATFORMS });

  const contract = instructions({ target: TMP });
  const claude = fs.readFileSync(path.join(TMP, '.claude', 'skills', 'polish', 'SKILL.md'), 'utf8');
  const cursor = fs.readFileSync(path.join(TMP, '.cursor', 'rules', 'polish.mdc'), 'utf8');
  const windsurf = fs.readFileSync(path.join(TMP, '.windsurfrules'), 'utf8');

  for (const [name, text] of [['claude', claude], ['cursor', cursor], ['windsurf', windsurf]]) {
    assert.ok(text.includes(contract), `${name} must carry the instructions contract verbatim`);
    assert.match(text, /never raw literals/, `${name} must carry the contract rule`);
    assert.match(text, /polish: candidate/, `${name} must carry the candidate escape hatch`);
    assert.match(text, /polish preflight/, `${name} must carry the verify step`);
  }
  assert.match(claude, /^---\nname: polish\n/);
  assert.match(cursor, /^---\ndescription: /);
  assert.match(windsurf, /<!-- polish:start -->/);
  assert.equal(result.platforms.length, 3);
  rmTmp();
});

test('agentInit refuses claude/cursor without --force but always upserts windsurf', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  await agentInit(TMP, { platforms: AGENT_PLATFORMS });

  await assert.rejects(
    () => agentInit(TMP, { platforms: ['claude'] }),
    (err) => {
      assert.equal(err.code, 'INIT_EXISTS');
      assert.match(err.conflicting.join('\n'), /SKILL\.md/);
      return true;
    }
  );

  const windsurf = await agentInit(TMP, { platforms: ['windsurf'] });
  assert.equal(windsurf.written.length, 1);
  const text = fs.readFileSync(path.join(TMP, '.windsurfrules'), 'utf8');
  assert.equal(text.split('<!-- polish:start -->').length, 2, 'windsurf section must not be duplicated');
  rmTmp();
});

test('agentInit --force overwrites existing rule files and backs them up', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  await agentInit(TMP, { platforms: ['claude'] });
  const before = fs.readFileSync(path.join(TMP, '.claude', 'skills', 'polish', 'SKILL.md'), 'utf8');

  const result = await agentInit(TMP, { platforms: ['claude'], force: true });
  assert.equal(result.backups.length, 1);
  assert.equal(fs.readFileSync(result.backups[0].backup, 'utf8'), before);
  rmTmp();
});

test('agentInit rejects unknown platforms', async () => {
  fs.mkdirSync(TMP, { recursive: true });
  await assert.rejects(() => agentInit(TMP, { platforms: ['bogus'] }), /Unknown agent platform/);
  rmTmp();
});
