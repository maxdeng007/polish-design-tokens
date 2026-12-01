/**
 * polish — instructions module type declarations.
 */

/** Options for instructions(). */
export interface InstructionsOptions {
  /**
   * When given, root tokens are read from the target and embedded as an
   * "Allowed tokens" section in the contract.
   */
  target?: string;
}

/**
 * Generate the token-contract markdown for injection into AGENTS.md /
 * CLAUDE.md (and the MCP polish_token_contract prompt).
 */
declare function instructions(opts?: InstructionsOptions): string;

export { instructions };
