import { chmodSync, lstatSync, mkdirSync } from 'node:fs';
import process from 'node:process';
import { logExpected } from '@throng/core';

/**
 * A folder only its owner may use. Refuses one that is someone else's, or a symlink (062 FR-011, FR-013). Shared by
 * every POSIX platform: Linux's runtime folder and macOS's `$TMPDIR/throng` take the same check (070 R1, R4).
 */
export function ensureOwnerOnlyDir(dir: string, uid: number | undefined = process.getuid?.()): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const info = lstatSync(dir);
  if (!info.isDirectory()) throw new Error(`"${dir}" is not a folder, so throng cannot keep its data there.`);
  if (uid !== undefined && info.uid !== uid) {
    throw new Error(`"${dir}" belongs to another user, so throng cannot use it.`);
  }
  if ((info.mode & 0o077) !== 0) chmodSync(dir, 0o700);
}

/**
 * The first of `candidates` the user can have as their own private folder (082 FR-031). A folder that is missing, is
 * another user's, is a link or cannot be made is skipped for the next, so throng starts with its channel in a place only
 * the user can reach. When none works the message states the fact and asks for nothing: the user's account is the one
 * thing that cannot be assumed able to fix the first folder.
 */
export function resolveIpcDirectory(candidates: readonly string[], uid: number | undefined = process.getuid?.()): string {
  const refused: string[] = [];
  for (const dir of candidates) {
    try {
      ensureOwnerOnlyDir(dir, uid);
      return dir;
    } catch (error) {
      logExpected('owner-only-dir: candidate refused', 'a candidate folder that is not private is skipped; every refusal is named if none is usable', error);
      refused.push(`${dir}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`throng found no private folder for its channel. Tried ${refused.join('; ')}`);
}
