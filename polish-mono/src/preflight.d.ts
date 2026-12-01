/**
 * polish — preflight module type declarations.
 */

/** A candidate-marker line found in code text. */
export interface CandidateMarker {
  line: number;
  marker: string;
}

/** One literal occurrence found in the checked code. */
export interface PreflightLiteral {
  value: string;
  normalized: string;
  kind: string;
  property?: string;
  line: number;
  status: 'matched' | 'unmatched';
  token?: string;
  suggestion?: string;
}

/** Options for preflight(). */
export interface PreflightOptions {
  code: string;
  lang: string;
  /** Vocab source (directory or .css file); omit for no-vocab mode. */
  vocab?: string | null;
}

/** Result of a preflight() run. */
export interface PreflightResult {
  target: null;
  lang: string;
  vocab: { tokenCount: number; source: string | null };
  literals: PreflightLiteral[];
  candidates: CandidateMarker[];
  clean: boolean;
  summary: {
    literalCount: number;
    matchedCount: number;
    unmatchedCount: number;
  };
}

/** Find candidate-marker lines for a language. */
declare function detectCandidates(text: string, lang: string): CandidateMarker[];

/**
 * Run a read-only preflight check on code text.
 * @throws {Error} usage error (message starts with "Usage:") for invalid lang.
 */
declare function preflight(opts: PreflightOptions): PreflightResult;

export { detectCandidates, preflight };
