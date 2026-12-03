/**
 * polish — Make AI-generated pages maintainable: extract · critique · apply
 *
 * Public API. Import from '@design-tokens/polish' in your project.
 */

import { scan } from './scan.js';
import { cross } from './cross.js';
import { measure } from './measure.js';
import { plan, PRIORITY_ORDER, MECHANICAL_IDS, JUDGMENTAL_IDS } from './plan.js';
import { generateDiffs } from './diff.js';
import { confirm } from './confirm.js';
import { apply } from './apply.js';
import { rollback } from './rollback.js';
import { runWizard } from './wizard.js';
import { generateReport } from './report.js';
import { seed } from './seed.js';
import { vocab, starterVocab } from './vocab.js';
import { instructions } from './instructions.js';
import { preflight } from './preflight.js';
import { createDemo } from './demo.js';
import { init, INIT_MODES } from './init.js';
import { agentInit, agentRulePaths, renderAgentRule, AGENT_PLATFORMS } from './agent-rule.js';
import { DEFAULT_SYSTEM, renderDefaultCss, scaleStepOf, roleOfProperty } from './defaults.js';
import { suggestName } from './naming.js';

export { plan, PRIORITY_ORDER, MECHANICAL_IDS, JUDGMENTAL_IDS, generateDiffs, confirm, apply, rollback, measure, runWizard, generateReport, seed, vocab, starterVocab, instructions, preflight, createDemo, init, INIT_MODES, agentInit, agentRulePaths, renderAgentRule, AGENT_PLATFORMS, DEFAULT_SYSTEM, renderDefaultCss, scaleStepOf, roleOfProperty, suggestName };

/**
 * Extract tokens from a directory.
 * @param {string} target - directory path to scan
 * @param {string[]} [ignore=[]] - path fragments to skip
 * @returns {object} DeclarationGraph
 */
export function extract(target, ignore = []) {
  return scan(target, { ignore });
}

/**
 * Full critique: scan + cross. Returns findings.
 * @param {string} target - directory path to scan
 * @param {string[]} [ignore=[]] - path fragments to skip
 * @param {object} [observation] - optional RuntimeObservation from measure()
 * @param {object} [options] - { canonical?: Record<string,string> } explicit
 *   secondary→primary token decisions for duplicate-value auto-fixes
 * @returns {object} AuditReport with findings array
 */
export function audit(target, ignore = [], observation = null, options = null) {
  const graph = scan(target, { ignore });
  return cross(graph, observation, options || undefined);
}

/**
 * Full pipeline: extract → audit → plan → diff.
 * Does NOT apply patches — that requires explicit consent.
 * @param {string} target - directory path to scan
 * @param {string[]} [ignore=[]] - path fragments to skip
 * @param {object} [observation] - optional RuntimeObservation from measure()
 * @param {object} [options] - { canonical?: Record<string,string> } explicit
 *   secondary→primary token decisions for duplicate-value auto-fixes
 * @returns {{graph: object, findings: Array, plan: Array, patches: Array}}
 */
export function runPipeline(target, ignore = [], observation = null, options = null) {
  const graph = scan(target, { ignore });
  const report = cross(graph, observation, options || undefined);
  const actions = plan(report.findings || []);
  const patches = generateDiffs(actions);
  return { graph, findings: report.findings, plan: actions, patches };
}
