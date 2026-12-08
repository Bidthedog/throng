import { logCaught } from '@throng/core';
import type { ThrongDatabase } from '../database.js';

/**
 * Migration v16: a project's `hidden_paths` become glob patterns, like its `search_exclude_globs` (#827).
 *
 * Until now each entry was a literal project-relative path, matched as itself. From v16 both project
 * lists share one syntax, so a stored path that carries a glob metacharacter (`a[1].ts`, `(old)`) is
 * escaped here to keep hiding exactly the file it hid before. An entry with no metacharacter reads the
 * same either way and is left alone.
 *
 * Safe to re-run: a literal entry never held a backslash (every writer stored forward slashes), so an
 * entry that holds one has already been escaped and is skipped.
 */
export const MIGRATION_V16_VERSION = 16;

const GLOB_METACHARACTERS = /[\\*?[\]{}()!+@|^$]/g;

/** One stored literal path as the glob that matches exactly it, or the entry unchanged once escaped. */
export function literalPathAsGlob(entry: string): string {
  if (entry.includes('\\')) return entry;
  return entry.replace(GLOB_METACHARACTERS, (c) => `\\${c}`);
}

export function applyMigrationV16(db: ThrongDatabase): void {
  const rows = db.prepare('SELECT id, hidden_paths FROM projects').all() as { id: string; hidden_paths: string | null }[];
  const update = db.prepare('UPDATE projects SET hidden_paths = ? WHERE id = ?');
  for (const row of rows) {
    if (row.hidden_paths === null || row.hidden_paths === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.hidden_paths);
    } catch (error) {
      // The repository already reads an unparseable list as empty, so there is nothing to convert.
      logCaught(`migration v16: parse hidden paths of project ${row.id}`, error);
      continue;
    }
    if (!Array.isArray(parsed)) continue;
    const next = parsed.map((p) => (typeof p === 'string' ? literalPathAsGlob(p) : p));
    const json = JSON.stringify(next);
    if (json !== row.hidden_paths) update.run(json, row.id);
  }
}
