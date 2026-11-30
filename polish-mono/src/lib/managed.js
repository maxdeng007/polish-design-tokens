/**
 * managed.js — managed-section markers for files polish generates into.
 *
 * A managed section is the safety contract for writing into a user file:
 * re-running replaces only the block between the markers and never swallows
 * content outside it. Used by init for AGENTS.md and agent-rule for
 * .windsurfrules.
 */

export const START_MARKER = '<!-- polish:start -->';
export const END_MARKER = '<!-- polish:end -->';

/**
 * Insert or replace a managed section in existing text.
 *
 * - Section already present: the block between the markers is replaced.
 * - Start marker present without an end marker: everything from the start
 *   marker to EOF is replaced (the file's managed tail was truncated).
 * - Neither marker: the section is appended after existing content.
 *
 * @param {string} existing - current file content ('' for a new file)
 * @param {string} section - section body (without the markers)
 * @returns {string} the next file content
 */
export function upsertManagedSection(existing, section) {
  const block = `${START_MARKER}\n${section}\n${END_MARKER}`;
  const startIdx = existing.indexOf(START_MARKER);
  if (startIdx !== -1) {
    const endIdx = existing.indexOf(END_MARKER, startIdx);
    if (endIdx !== -1) {
      return existing.slice(0, startIdx) + block + existing.slice(endIdx + END_MARKER.length);
    }
    existing = existing.slice(0, startIdx);
  }
  const base = existing.trim().length ? existing.replace(/\s+$/, '') + '\n\n' : '';
  return base + block + '\n';
}
