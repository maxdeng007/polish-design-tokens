/**
 * safe-write.js — backup + atomic write primitives shared by apply and init.
 *
 * Extracted from apply.js so every writer in polish follows the same safety
 * path: back up before writing, never overwrite the original `.backup`,
 * and stage content in a temp file + rename so a crash mid-write can never
 * leave a half-written file behind.
 */

import fs from 'fs/promises';

/**
 * Back up a file before a run modifies it.
 *
 * The first run to touch a file creates `<file>.backup` (the original
 * content); later runs snapshot their pre-run content to
 * `<file>.backup.<runId>`. The original `.backup` is never overwritten, and
 * every run stays independently rollback-able via its own manifest entry.
 *
 * @param {string} absFile - absolute path of the file being written
 * @param {string} runId - unique id of the current run
 * @param {Set<string>} backedUp - files already backed up in this run
 * @returns {Promise<string|null>} the backup path, or null when the file
 *   was already backed up by this run
 */
export async function backupFile(absFile, runId, backedUp) {
  if (backedUp.has(absFile)) return null;
  let backupPath = absFile + '.backup';
  try {
    await fs.access(backupPath);
    backupPath = `${absFile}.backup.${runId}`;
  } catch {}
  await fs.copyFile(absFile, backupPath);
  backedUp.add(absFile);
  return backupPath;
}

/**
 * Write content atomically: stage it in a temp file next to the target and
 * rename it into place.
 */
export async function atomicWriteFile(absFile, content) {
  const tmpFile = `${absFile}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    await fs.writeFile(tmpFile, content, 'utf8');
    await fs.rename(tmpFile, absFile);
  } catch (e) {
    await fs.rm(tmpFile, { force: true }).catch(() => {});
    throw e;
  }
}
