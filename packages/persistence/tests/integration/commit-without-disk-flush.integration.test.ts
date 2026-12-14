import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, runMigrations } from '@throng/persistence';
import type { ThrongDatabase } from '@throng/persistence';

/**
 * #860 — a write must not hold the daemon until the disk has flushed it.
 *
 * better-sqlite3 runs every statement on the daemon's only thread. In SQLite's default rollback-journal mode with
 * `synchronous = FULL`, each commit flushes the database, its journal and their folder to disk before it returns:
 * measured with `strace -c` on Linux, 20 one-row UPDATEs made 84 `fsync` calls. While the disk is busy (a large
 * download right after login, in the case reported), each flush can take seconds, and every other call to the daemon
 * waits behind it. Expanding a category is such a write, and it and an unrelated `resources.roster` both timed out.
 *
 * In write-ahead-log mode with `synchronous = NORMAL` a commit appends to the log and returns; the flush happens at a
 * checkpoint. A crash of throng loses nothing committed; a power cut can lose the last few commits, never corrupt
 * the store.
 *
 * Layer: integration — the journal mode and flush level are properties of a real SQLite file opened as the daemon
 * opens it.
 */
const dirs: string[] = [];
const open: ThrongDatabase[] = [];
afterEach(() => {
  for (const db of open.splice(0)) if (db.open) db.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The store as the daemon prepares it at start-up: opened, then migrated. */
function daemonStore(): ThrongDatabase {
  const dir = mkdtempSync(join(tmpdir(), 'throng-flush-'));
  dirs.push(dir);
  const db = openDatabase({ databasePath: join(dir, 'throng.db') });
  open.push(db);
  runMigrations(db);
  return db;
}

describe('a commit to the daemon store (#860)', () => {
  it('appends to a write-ahead log instead of rewriting the database through a journal', () => {
    expect(daemonStore().pragma('journal_mode', { simple: true })).toBe('wal');
  });

  it('does not flush to disk on every commit', () => {
    // 1 is NORMAL: in WAL mode, only a checkpoint waits for the disk.
    expect(daemonStore().pragma('synchronous', { simple: true })).toBe(1);
  });

  it('reports the journal mode, and flushes every commit again when the store could not switch', () => {
    // SQLite gives no error when it cannot switch; it keeps the mode it had. An in-memory store is one it never
    // switches, standing in for a file on a share without shared memory. NORMAL with a rollback journal can corrupt
    // the store on a power cut, so the store must be back on FULL (2).
    const db = openDatabase({ databasePath: ':memory:' });
    open.push(db);
    const result = runMigrations(db);

    expect(result.journalMode).toBe('memory');
    expect(db.pragma('synchronous', { simple: true })).toBe(2);
  });
});
