import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { LATEST_VERSION, isStoreBusy, openDatabase, reconcileSchema, runMigrations } from '@throng/persistence';
import type { ThrongDatabase } from '@throng/persistence';

/**
 * A stop at any moment of a migration leaves the store at the version before the step or the version after it;
 * every migration replays as a no-op; the repair restores every column added after a table's creation; and the
 * background component that loses a start-up race on the store is told so (082 FR-033 to FR-035, SC-016).
 *
 * Layer: integration — the guarantees are about a real SQLite file, its journal and its locks.
 */
const dirs: string[] = [];
const open: ThrongDatabase[] = [];
function freshDb(): { db: ThrongDatabase; path: string } {
  const dir = mkdtempSync(join(tmpdir(), 'throng-durable-'));
  dirs.push(dir);
  const path = join(dir, 'throng.db');
  const db = openDatabase({ databasePath: path });
  open.push(db);
  return { db, path };
}
afterEach(() => {
  for (const db of open.splice(0)) if (db.open) db.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const version = (db: ThrongDatabase): number => Number(db.pragma('user_version', { simple: true }));
const schemaOf = (db: ThrongDatabase): string =>
  JSON.stringify(
    db
      .prepare(`SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name`)
      .all(),
  );
const columnsOf = (db: ThrongDatabase, table: string): string[] =>
  db.prepare(`PRAGMA table_info(${table})`).all().map((r) => (r as { name: string }).name);

describe('a stop between a step and its stamp', () => {
  it.each(Array.from({ length: LATEST_VERSION - 1 }, (_, i) => i + 2))(
    'leaves the store before step v%i or after it, never between',
    (step) => {
      const { db } = freshDb();
      // A connection that cannot write the stamp for `step`, as a process that stops there.
      const stopped = new Proxy(db, {
        get(target, prop) {
          if (prop === 'pragma') {
            return (sql: string, opts?: unknown) => {
              if (sql === `user_version = ${step}`) throw new Error('stopped before the stamp');
              return target.pragma(sql, opts as never);
            };
          }
          const value = Reflect.get(target, prop, target) as unknown;
          return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
        },
      });
      expect(() => runMigrations(stopped)).toThrow();
      expect(version(db)).toBe(step - 1);
      // The step left nothing behind: running again reaches the latest and the schema is the same as a clean run.
      runMigrations(db);
      const clean = freshDb().db;
      runMigrations(clean);
      expect(version(db)).toBe(LATEST_VERSION);
      expect(schemaOf(db)).toBe(schemaOf(clean));
    },
  );
});

describe('replaying a migration', () => {
  it.each(Array.from({ length: LATEST_VERSION - 1 }, (_, i) => i + 2))('v%i changes nothing in a store that holds its changes', (step) => {
    const { db } = freshDb();
    runMigrations(db);
    const before = schemaOf(db);
    db.pragma(`user_version = ${step - 1}`);
    expect(() => runMigrations(db)).not.toThrow();
    expect(version(db)).toBe(LATEST_VERSION);
    expect(schemaOf(db)).toBe(before);
  });
});

describe('replaying the sub-workspace order step over stored rows', () => {
  it('keeps the order the user set (082 FR-034)', () => {
    const { db } = freshDb();
    runMigrations(db);
    const insert = db.prepare(
      `INSERT INTO sub_workspaces (id, owner_user, bounds_json, content_json, updated_at, position) VALUES (?, 'u', '{}', '{}', ?, ?)`,
    );
    // Dragged into an order that differs from the last-updated order the backfill would give.
    insert.run('a', '2026-01-01', 2);
    insert.run('b', '2026-01-02', 0);
    insert.run('c', '2026-01-03', 1);
    db.pragma('user_version = 4');
    runMigrations(db);
    const rows = db.prepare('SELECT id, position FROM sub_workspaces ORDER BY id').all();
    expect(rows).toEqual([
      { id: 'a', position: 2 },
      { id: 'b', position: 0 },
      { id: 'c', position: 1 },
    ]);
  });
});

describe('the start-up repair', () => {
  const later: [string, string][] = [
    ['projects', 'position'],
    ['projects', 'hidden_paths'],
    ['projects', 'category_id'],
    ['projects', 'search_exclude_globs'],
    ['projects', 'html_safe_sources'],
    ['sub_workspaces', 'name'],
    ['sub_workspaces', 'colour'],
    ['sub_workspaces', 'position'],
    ['project_categories', 'position'],
    ['document_state', 'grid_column_widths'],
  ];

  it.each(later)('restores %s.%s on a store that lacks it', (table, column) => {
    const { db } = freshDb();
    runMigrations(db);
    for (const row of db.prepare(`PRAGMA index_list(${table})`).all() as { name: string; origin: string }[]) {
      if (row.origin !== 'c') continue;
      const cols = (db.prepare(`PRAGMA index_info(${row.name})`).all() as { name: string }[]).map((c) => c.name);
      if (cols.includes(column)) db.exec(`DROP INDEX ${row.name}`);
    }
    db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
    expect(columnsOf(db, table)).not.toContain(column);
    reconcileSchema(db);
    expect(columnsOf(db, table)).toContain(column);
  });
});

describe('two components starting on one store', () => {
  it('reports a busy store, so the loser can exit as the loser of the race', () => {
    const { db, path } = freshDb();
    runMigrations(db);
    db.pragma(`user_version = ${LATEST_VERSION - 1}`);
    // The winner holds the write lock while the loser runs its own migration.
    const winner = new Database(path);
    open.push(winner);
    winner.exec('BEGIN EXCLUSIVE');
    const loser = new Database(path, { timeout: 50 });
    open.push(loser);
    let thrown: unknown;
    try {
      runMigrations(loser);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(isStoreBusy(thrown)).toBe(true);
    expect(isStoreBusy(new Error('a real migration failure'))).toBe(false);
  });
});
