/**
 * polish — Make AI-generated pages maintainable: extract · critique · apply
 *
 * Public API type declarations. Import from 'polish-design-tokens' in your project.
 */

import type {
  DeclarationGraph,
  AuditReport,
  RuntimeObservation,
  Finding,
  PlanAction,
  Patch,
  ApplyResult,
  RollbackResult,
  PipelineResult,
  WizardResult,
  WizardOptions,
} from './types.js';

import type { CrossOptions } from './cross.js';

// Re-export shared types for consumers.
export type {
  TokenKind,
  DeclarationOrigin,
  DeclarationScope,
  Declaration,
  Reference,
  ConflictVariant,
  Conflict,
  DanglingRef,
  Orphan,
  ScanSummary,
  DeclarationGraph,
  FindingId,
  Severity,
  FindingEvidence,
  Finding,
  AuditReport,
  RuntimeDocument,
  RuntimeObservation,
  PlanAction,
  Patch,
  ApplyResult,
  RollbackResult,
  PipelineResult,
  WizardResult,
  WizardOptions,
} from './types.js';

// Re-export from sub-modules.
export { scan } from './scan.js';
export type { ScanOptions } from './scan.js';
export { cross, familyOf, isStateVariant, selectorClasses } from './cross.js';
export { measure } from './measure.js';
export { plan, PRIORITY_ORDER, MECHANICAL_IDS, JUDGMENTAL_IDS } from './plan.js';
export { generateDiffs } from './diff.js';
export { confirm } from './confirm.js';
export { apply } from './apply.js';
export { rollback } from './rollback.js';
export { runWizard } from './wizard.js';

/**
 * A literal cluster detected by scan() + cross().
 */
export interface LiteralCluster {
  value: string;
  normalized: string;
  kind: string;
  count: number;
  files: Array<{ file: string; lines: number[] }>;
  suggestedName: string;
  /** Confidence of suggestedName: 'high' | 'medium' | 'low' (P2). */
  namingConfidence?: 'high' | 'medium' | 'low';
  /** Human-readable derivation basis (P2). */
  suggestionBasis?: string;
}

/**
 * Result of seed(): a draft token system generated from literal clusters.
 */
export interface SeedResult {
  /** Directory that was scanned (the raw target argument, as a string). */
  target: string;
  /** Resolved output directory the generated files were written to. */
  output: string;
  /** Absolute path of the derived tokens.css draft. */
  tokensCss: string;
  /** Absolute path of the authoritative tokens.seed.json. */
  seedFile: string;
  /** Both generated file paths. */
  outputFiles: string[];
  /** Number of tokens (one per literal cluster). */
  tokenCount: number;
  /** Number of detected literal clusters. */
  clusterCount: number;
  /** Number of literal clusters mapped to an existing root token. */
  existingCount: number;
  /** Number of new tokens in the draft (tokenCount - existingCount). */
  newTokenCount: number;
  /** Confidence distribution of the suggested names (P2). */
  naming: { high: number; medium: number; low: number };
  /** Decisions derived from chosenName, ready for polish confirm. */
  decisions: Array<{ action: 'tokenize'; value: string; to: string }>;
}

/**
 * Generate a draft token system (tokens.css + tokens.seed.json) from
 * detected literal clusters.
 * @param target - directory path to scan for literal clusters
 * @param opts - { output?: string (redirect output directory), force?: boolean (overwrite existing files) }
 * @throws Error with code 'SEED_EXISTS' and `conflicting` (paths) when
 *   tokens.css/tokens.seed.json already exist and force is false.
 */
declare function seed(
  target: string,
  opts?: { output?: string; force?: boolean; ignore?: string[] },
): SeedResult;

/**
 * Extract tokens from a directory (alias for scan).
 */
declare function extract(target: string, ignore?: string[]): DeclarationGraph;

/**
 * Full critique: scan + cross. Returns findings.
 */
declare function audit(
  target: string,
  ignore?: string[],
  observation?: RuntimeObservation | null,
  options?: CrossOptions,
): AuditReport;

/**
 * Full pipeline: extract → audit → plan → diff.
 * Does NOT apply patches — that requires explicit consent.
 */
declare function runPipeline(
  target: string,
  ignore?: string[],
  observation?: RuntimeObservation | null,
  options?: CrossOptions,
): PipelineResult;

// Generation-side integration (v1.11.0): vocab / instructions / preflight.

/** A single root token in a vocabulary. */
export interface VocabToken {
  name: string;
  kind: string;
  value: string;
}

/** Vocab report from vocab() / starterVocab(). */
export interface Vocab {
  target: string | null;
  starter: { brand: string; source: string } | null;
  tokens: VocabToken[];
  byKind: Record<string, VocabToken[]>;
  other: VocabToken[];
  gaps: string[];
  summary: {
    tokenCount: number;
    kindCounts: Record<string, number>;
    gapCount: number;
  };
}

/** Read root tokens from a directory or .css file as a structured vocab. */
declare function vocab(target: string): Vocab;

/** Build a starter vocab from a bundled brand reference set. */
declare function starterVocab(brand: string): Vocab;

/** Generate the design token contract text. */
declare function instructions(opts?: { target?: string }): string;

/** A literal detected by preflight, matched or unmatched. */
export interface PreflightLiteral {
  value: string;
  normalized: string;
  kind: string;
  property: string;
  line: number;
  status: 'matched' | 'unmatched';
  token?: string;
  suggestion?: string;
}

/** A literal exempted by a same-line candidate marker. */
export interface PreflightCandidate {
  line: number;
  marker: string;
  value: string;
  kind: string;
}

/** Result of preflight(). */
export interface PreflightResult {
  target: string | null;
  lang: string;
  vocab: { tokenCount: number; source: string | null };
  literals: PreflightLiteral[];
  candidates: PreflightCandidate[];
  clean: boolean;
  summary: {
    literalCount: number;
    matchedCount: number;
    unmatchedCount: number;
    candidateCount: number;
  };
}

/** Run a read-only generation-time literal check on code text. */
declare function preflight(opts: {
  code: string;
  lang: string;
  vocab?: string | null;
}): PreflightResult;

/** Result of createDemo(): the sample project and its literal-cluster count. */
export interface DemoResult {
  /** Resolved directory the sample project was written to. */
  target: string;
  /** Relative file paths written, in order. */
  files: string[];
  /** Number of repeated literal-value clusters detected in the sample. */
  clusterCount: number;
}

/**
 * Write the reproducible sample AI-generated project (the canonical
 * acceptance-chain fixture) into a directory. Defaults to a fresh temp dir.
 */
declare function createDemo(opts?: { target?: string }): DemoResult;

// Onboarding: polish init + polish agent init (v1.12.0).

/** Valid init modes. */
export const INIT_MODES: readonly string[];

/** Valid agent platforms for agent rule files. */
export const AGENT_PLATFORMS: readonly string[];

/** A file written by init()/agentInit(), with its backup when the file existed. */
export interface InitWrite {
  file: string;
  rel: string;
  backup: string | null;
  platform?: string;
}

/** A backup manifest entry, matching apply()'s manifest shape. */
export interface InitBackup {
  runId: string;
  file: string;
  backup: string;
}

/** Result of init(). */
export interface InitResult {
  /** The raw target argument, as a string. */
  target: string;
  /** Mode used: 'generate' | 'migrate' | 'greenfield'. */
  mode: 'generate' | 'migrate' | 'greenfield';
  /** Agent rule target used, or 'none'. */
  agent: 'none' | string;
  literalCount: number;
  rootTokenCount: number;
  clusterCount: number;
  /** Confidence distribution of seeded names in migrate mode, else null. */
  naming: { high: number; medium: number; low: number } | null;
  /** Bundled starter brand (or 'polish-default') used for greenfield
   *  tokens.css, or null. */
  starter: string | null;
  writes: InitWrite[];
  backups: InitBackup[];
  /** Next-step commands, always printed after the run. */
  next: string[];
}

/** Result of agentInit(). */
export interface AgentInitResult {
  target: string;
  platforms: string[];
  writes: InitWrite[];
  backups: InitBackup[];
  next: string[];
}

/**
 * One-command onboarding: detect the mode from the target and write the
 * token contract (AGENTS.md managed section) — plus a seed draft for
 * migrate mode, or a tokens.css scaffold for greenfield mode.
 */
declare function init(
  target: string,
  opts?: {
    mode?: 'auto' | 'generate' | 'migrate' | 'greenfield';
    starter?: string;
    agent?: 'none' | 'claude' | 'cursor' | 'windsurf';
    force?: boolean;
  },
): Promise<InitResult>;

/** Relative output paths for agent rule files on a set of platforms. */
declare function agentRulePaths(
  platforms: string[],
  target?: string,
): Array<{ platform: string; rel: string; abs: string }>;

/** Render an agent rule file for a platform from the contract text. */
declare function renderAgentRule(platform: string, contract: string, existing?: string): string;

/** Write agent rule files for Claude Code / Cursor / Windsurf. */
declare function agentInit(
  target: string,
  opts?: { platforms?: string[]; force?: boolean },
): Promise<AgentInitResult>;

// Default token system + semantic naming (v1.13.0).

/** Semantic roles a colour name may carry. */
export type NamingRole = 'surface' | 'text' | 'border';

/** Confidence tier of an auto-derived token name. */
export type NamingConfidence = 'high' | 'medium' | 'low';

/** The polish-default system: roles, component words, property roles, scales. */
export interface DefaultSystem {
  roles: NamingRole[];
  componentWords: string[];
  propertyRole: Record<string, NamingRole>;
  scales: Record<'space' | 'radius' | 'font-size', number[]>;
}

/** A name suggestion for one literal cluster. */
export interface NameSuggestion {
  /** Suggested token name; null for the ordinal fallback (filled by clusterLiterals). */
  name: string | null;
  confidence: NamingConfidence;
  /** Human-readable derivation basis. */
  basis: string;
}

/** The built-in default system (naming vocabulary + numeric scales). */
export const DEFAULT_SYSTEM: DefaultSystem;

/** Render the polish-default tokens.css draft. */
declare function renderDefaultCss(): string;

/** Map a px value onto its nearest default-scale step (1-based), or null. */
declare function scaleStepOf(kind: string, value: string): number | null;

/** Role a colour property implies, or null when the property is not colour. */
declare function roleOfProperty(property: string): NamingRole | null;

/**
 * Suggest a semantic name for one literal cluster. High requires both a
 * property signal and a selector signal; a single signal yields a
 * provisional name; no signal (or a triggered guard) falls back to the
 * ordinal, returned as name: null.
 */
declare function suggestName(
  cluster: { value: string; normalized: string; kind: string; occurrences: Array<{ property: string; selector: string | null; value: string }> },
  opts?: { existingNames?: Set<string> },
): NameSuggestion;

export { extract, audit, runPipeline, seed, vocab, starterVocab, instructions, preflight, createDemo, init, agentInit, agentRulePaths, renderAgentRule, renderDefaultCss, scaleStepOf, roleOfProperty, suggestName };
