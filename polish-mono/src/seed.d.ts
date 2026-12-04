/**
 * polish — seed module type declarations.
 */

/** One literal cluster included in a seed draft. */
export interface SeedValue {
  value: string;
  normalized: string;
  kind: string;
  count: number;
  files: string[];
}

/** A proposed token for one cluster, with naming confidence signals. */
export interface SeedMapEntry {
  value: string;
  normalized: string;
  kind: string;
  chosenName: string;
  provisional: boolean;
  namingConfidence: 'high' | 'medium' | 'low';
  suggestionBasis: string;
  /** True when the literal already matches a root token in the project. */
  existingToken?: boolean;
}

/** Options for seed(). */
export interface SeedOptions {
  /** Directory to write the seed draft into (defaults to the target). */
  output?: string;
  /** Overwrite existing tokens.css / seed.json instead of throwing. */
  force?: boolean;
  /** Path fragments to skip while scanning (e.g. generated output dirs). */
  ignore?: string[];
}

/** Result of a successful seed() run. */
export interface SeedResult {
  target: string;
  output: string;
  tokensCss: string;
  seedFile: string;
  outputFiles: string[];
  tokenCount: number;
  clusterCount: number;
  /** Number of literal clusters mapped to an existing root token. */
  existingCount: number;
  /** Number of new tokens in the draft (tokenCount - existingCount). */
  newTokenCount: number;
  naming: { high: number; medium: number; low: number };
  decisions: { action: string; value: string; kind: string; to: string }[];
}

/**
 * Generate a draft token system for a target directory.
 * @throws {Error} code SEED_EXISTS when outputs exist and force is not set.
 */
declare function seed(target: string, opts?: SeedOptions): SeedResult;

export { seed };
