import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createProject } from '@throng/core';
import { LATEST_VERSION, ProjectRepository, openDatabase, runMigrations, type ThrongDatabase } from '@throng/persistence';
import { applyMigrationV16 } from '../../src/migrations/v16-hidden-paths-as-globs.js';

/**
 * Migration v16 — a project's hidden paths become globs, like its search exclusions (#827). A stored
 * literal path keeps hiding exactly the file it hid, and a re-run changes nothing.
 *
 * Layer: integration — the rewrite of stored rows runs against a real SQLite store and the real runner.
 */
const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A store at v15 holding one project whose hidden list was written as literal paths. */
function v15StoreWith(hiddenPaths: string[]): ThrongDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'throng-v16-'));
  tempDirs.push(dir);
  const db = openDatabase({ databasePath: join(dir, 'throng.db') });
  runMigrations(db);
  new ProjectRepository(db).insert(
    createProject(
      { name: 'p', colour: '#336699', rootFolder: 'D:/p' },
      { id: 'p', ownerUser: 'alice', now: '2026-12-08T00:00:00.000Z' },
    ),
  );
  db.prepare('UPDATE projects SET hidden_paths = ? WHERE id = ?').run(JSON.stringify(hiddenPaths), 'p');
  db.pragma('user_version = 15');
  return db;
}

const stored = (db: ThrongDatabase): unknown =>
  JSON.parse((db.prepare('SELECT hidden_paths FROM projects WHERE id = ?').get('p') as { hidden_paths: string }).hidden_paths);

describe('migration v16', () => {
  it('escapes glob metacharacters in a stored literal path and leaves plain paths alone', () => {
    const db = v15StoreWith(['build/out', 'src/a[1].ts', 'docs/(old)', 'notes/*.md']);
    try {
      const result = runMigrations(db);
      expect(result.from).toBe(15);
      expect(result.to).toBe(LATEST_VERSION);
      expect(stored(db)).toEqual(['build/out', 'src/a\\[1\\].ts', 'docs/\\(old\\)', 'notes/\\*.md']);
    } finally {
      db.close();
    }
  });

  it('is a no-op when re-run against a migrated store', () => {
    const db = v15StoreWith(['src/a[1].ts']);
    try {
      runMigrations(db);
      const once = stored(db);
      applyMigrationV16(db);
      expect(stored(db)).toEqual(once);
    } finally {
      db.close();
    }
  });
});
