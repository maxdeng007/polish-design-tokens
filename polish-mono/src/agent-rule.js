/**
 * agent-rule.js — generate platform agent rule files for polish.
 *
 * The contract body comes from a single source: `instructions()` output.
 * The three platforms differ in format (frontmatter, scope, reference
 * syntax), so their files are semantically identical thin wrappers around
 * that one contract text — never independently maintained copies.
 *
 * - Claude Code:  .claude/skills/polish/SKILL.md   (frontmatter + contract)
 * - Cursor:       .cursor/rules/polish.mdc         (frontmatter + globs)
 * - Windsurf:     .windsurfrules                   (managed section)
 *
 * Safety: writes go through the shared backup + atomic-write path from
 * lib/safe-write.js. Windsurf is a managed-section file (always updatable,
 * like AGENTS.md); the other two are refused without --force.
 */

import fs from 'fs';
import path from 'path';

import { instructions } from './instructions.js';
import { upsertManagedSection } from './lib/managed.js';
import { backupFile, atomicWriteFile } from './lib/safe-write.js';

export const AGENT_PLATFORMS = ['claude', 'cursor', 'windsurf'];

const DESCRIPTION = 'Make AI-generated pages maintainable — follow the design token contract below.';

const RULE_PATHS = {
  claude: path.join('.claude', 'skills', 'polish', 'SKILL.md'),
  cursor: path.join('.cursor', 'rules', 'polish.mdc'),
  windsurf: '.windsurfrules'
};

/** Relative output paths for a set of platforms. */
export function agentRulePaths(platforms, target = process.cwd()) {
  const resolved = path.resolve(target);
  return platforms.map(p => ({
    platform: p,
    rel: RULE_PATHS[p],
    abs: path.join(resolved, RULE_PATHS[p])
  }));
}

/**
 * Render a rule file for a platform from the single-source contract text.
 * @param {string} platform - 'claude' | 'cursor' | 'windsurf'
 * @param {string} contract - instructions() output
 * @param {string} [existing] - current file content (windsurf only: the
 *   managed section is upserted into it)
 * @returns {string} full file content
 */
export function renderAgentRule(platform, contract, existing = '') {
  if (platform === 'claude') {
    return `---\nname: polish\ndescription: ${DESCRIPTION}\n---\n\n${contract}\n`;
  }
  if (platform === 'cursor') {
    return `---\ndescription: ${DESCRIPTION}\nglobs: ["**/*.{css,scss,less,html,js,jsx,ts,tsx,vue,svelte}"]\n---\n\n${contract}\n`;
  }
  if (platform === 'windsurf') {
    return upsertManagedSection(existing, contract);
  }
  throw new Error(`Unknown agent platform "${platform}". Valid: ${AGENT_PLATFORMS.join(', ')}`);
}

/**
 * Write agent rule files for the given platforms.
 *
 * @param {string} target - directory to write into
 * @param {object} [opts] { platforms?: string[], force?: boolean }
 * @returns {Promise<object>} AgentInitResult
 */
export async function agentInit(target, opts = {}) {
  const resolved = path.resolve(target);
  const platforms = opts.platforms && opts.platforms.length ? opts.platforms : AGENT_PLATFORMS;
  for (const p of platforms) {
    if (!AGENT_PLATFORMS.includes(p)) {
      throw new Error(`Unknown agent platform "${p}". Valid: ${AGENT_PLATFORMS.join(', ')}`);
    }
  }
  const force = !!opts.force;
  const id = 'init-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);

  const planned = agentRulePaths(platforms, resolved);
  const conflicts = planned
    .filter(p => p.platform !== 'windsurf')
    .map(p => p.abs)
    .filter(p => fs.existsSync(p));
  if (conflicts.length && !force) {
    const err = new Error(
      `Refusing to overwrite existing rule file(s):\n  ${conflicts.join('\n  ')}\n` +
      'Re-run with --force to overwrite.'
    );
    err.code = 'INIT_EXISTS';
    err.conflicting = conflicts;
    throw err;
  }

  const contract = instructions({ target: resolved });
  const backedUp = new Set();
  const backups = [];
  const written = [];

  for (const p of planned) {
    fs.mkdirSync(path.dirname(p.abs), { recursive: true });
    const existing = fs.existsSync(p.abs) ? fs.readFileSync(p.abs, 'utf8') : '';
    const content = renderAgentRule(p.platform, contract, existing);
    let backup = null;
    if (fs.existsSync(p.abs)) {
      backup = await backupFile(p.abs, id, backedUp);
      if (backup) backups.push({ runId: id, file: p.rel, backup });
    }
    await atomicWriteFile(p.abs, content);
    written.push({ file: p.abs, rel: p.rel, platform: p.platform, backup });
  }

  return {
    target: String(target),
    platforms,
    written,
    backups,
    next: [
      `polish preflight <file> --vocab=${resolved}   # check generated code against the contract`,
      `polish check ${resolved} --summary`
    ]
  };
}
