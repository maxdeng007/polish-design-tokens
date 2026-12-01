/**
 * polish — vocab module type declarations.
 */

/** Kinds recognised by the token vocabulary system. */
export const VOCAB_KINDS: ['color', 'space', 'radius', 'font-size'];

/** Derive a token's kind from its name; returns 'other' when unmatched. */
declare function kindOfName(name: string): string;

/** A single root-scope token declaration. */
export interface VocabToken {
  name: string;
  kind: string;
  value: string;
}

/** Root tokens read from a directory or a single CSS file. */
export interface ReadVocabResult {
  source: string;
  tokens: VocabToken[];
}

/** Collect root-scope declarations from a directory or a .css file. */
declare function readVocab(source: string): ReadVocabResult;

/** Full vocab for a target, grouped by kind with gap reporting. */
export interface VocabResult {
  target: string;
  starter: null;
  tokens: VocabToken[];
  byKind: Record<string, VocabToken[]>;
  other: VocabToken[];
  gaps: string[];
  summary: { tokenCount: number; kindCounts: Record<string, number>; gapCount: number };
}

/** Build the full vocab object from a target directory or file. */
declare function vocab(target: string): VocabResult;

/**
 * Build a starter vocab from one of the bundled brand reference sets.
 * @throws {Error} for an unknown brand name (lists the available brands).
 */
declare function starterVocab(brand: string): VocabResult;

export { kindOfName, readVocab, vocab, starterVocab };
