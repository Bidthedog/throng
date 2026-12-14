import type { ThrongDatabase } from './database.js';
import { reconcileSchema, type ColumnRepair } from './schema-guard.js';
import { applyMigrationV2, MIGRATION_V2_VERSION } from './migrations/v2-projects-workspace.js';
import { applyMigrationV3, MIGRATION_V3_VERSION } from './migrations/v3-project-order.js';
import { applyMigrationV4, MIGRATION_V4_VERSION } from './migrations/v4-subworkspace-identity.js';
import { applyMigrationV5, MIGRATION_V5_VERSION } from './migrations/v5-subworkspace-order.js';
import { applyMigrationV6, MIGRATION_V6_VERSION } from './migrations/v6-project-hidden.js';
import { applyMigrationV7, MIGRATION_V7_VERSION } from './migrations/v7-document-state.js';
import { applyMigrationV8, MIGRATION_V8_VERSION } from './migrations/v8-fileop-undo.js';
import { applyMigrationV9, MIGRATION_V9_VERSION } from './migrations/v9-project-categories.js';
import { applyMigrationV10, MIGRATION_V10_VERSION } from './migrations/v10-category-position.js';
import { applyMigrationV11, MIGRATION_V11_VERSION } from './migrations/v11-attention-flags.js';
import { applyMigrationV12, MIGRATION_V12_VERSION } from './migrations/v12-project-search-excludes.js';
import { applyMigrationV13, MIGRATION_V13_VERSION } from './migrations/v13-grid-column-widths.js';
import { applyMigrationV14, MIGRATION_V14_VERSION } from './migrations/v14-project-html-safe-sources.js';
import { applyMigrationV15, MIGRATION_V15_VERSION } from './migrations/v15-attention-ledger.js';
import { applyMigrationV16, MIGRATION_V16_VERSION } from './migrations/v16-hidden-paths-as-globs.js';

/**
 * Whether `error` says the store is locked by another connection: the sign that a second background component is
 * starting on the same store and this one lost the race (082 FR-035).
 */
export function isStoreBusy(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e instanceof Error && depth < 5; e = (e as { cause?: unknown }).cause, depth += 1) {
    const code = (e as { code?: unknown }).code;
    if (code === 'SQLITE_BUSY' || code === 'SQLITE_LOCKED' || (typeof code === 'string' && /^SQLITE_(BUSY|LOCKED)/.test(code))) return true;
  }
  return false;
}

/** The baseline schema version (no domain tables — only a `_meta` marker). */
export const BASELINE_VERSION = 1;

interface Migration {
  version: number;
  up(db: ThrongDatabase): void;
}

/** Ordered migration chain, applied by ascending version (research D5). */
const MIGRATIONS: readonly Migration[] = [
  {
    version: BASELINE_VERSION,
    up(db) {
      db.exec('CREATE TABLE IF NOT EXISTS _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
      db.prepare('INSERT OR REPLACE INTO _meta(key, value) VALUES (?, ?)').run(
        'baseline_version',
        String(BASELINE_VERSION),
      );
    },
  },
  {
    version: MIGRATION_V2_VERSION,
    up: applyMigrationV2,
  },
  {
    version: MIGRATION_V3_VERSION,
    up: applyMigrationV3,
  },
  {
    version: MIGRATION_V4_VERSION,
    up: applyMigrationV4,
  },
  {
    version: MIGRATION_V5_VERSION,
    up: applyMigrationV5,
  },
  {
    version: MIGRATION_V6_VERSION,
    up: applyMigrationV6,
  },
  {
    version: MIGRATION_V7_VERSION,
    up: applyMigrationV7,
  },
  {
    version: MIGRATION_V8_VERSION,
    up: applyMigrationV8,
  },
  {
    version: MIGRATION_V9_VERSION,
    up: applyMigrationV9,
  },
  {
    version: MIGRATION_V10_VERSION,
    up: applyMigrationV10,
  },
  {
    version: MIGRATION_V11_VERSION,
    up: applyMigrationV11,
  },
  {
    version: MIGRATION_V12_VERSION,
    up: applyMigrationV12,
  },
  {
    version: MIGRATION_V13_VERSION,
    up: applyMigrationV13,
  },
  {
    version: MIGRATION_V14_VERSION,
    up: applyMigrationV14,
  },
  {
    version: MIGRATION_V15_VERSION,
    up: applyMigrationV15,
  },
  {
    version: MIGRATION_V16_VERSION,
    up: applyMigrationV16,
  },
];

/** The schema version this build brings the store up to. */
export const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export interface MigrationResult {
  /** The `user_version` found before running. */
  from: number;
  /** The `user_version` after running. */
  to: number;
  /** Whether any version migration step was applied (false when already current). */
  applied: boolean;
  /**
   * Additive-column drift healed by the schema guard *after* the version loop.
   * Empty on a healthy DB; non-empty means the store's `user_version` was ahead
   * of its actual schema (see `schema-guard.ts`).
   */
  repairs: ColumnRepair[];
  /**
   * The journal mode the store runs in: `wal` normally. Anything else means SQLite could not switch (a filesystem
   * without shared memory, such as a network share), and the store has gone back to flushing every commit.
   */
  journalMode: string;
}

/**
 * Idempotent startup migration runner keyed on SQLite's `user_version` PRAGMA
 * (FR-026/029). Applies every migration whose version exceeds the stored
 * `user_version`, in order, each in its own transaction, stamping the version
 * after each step.
 *
 * The version loop alone trusts `user_version` to reflect the real schema. To
 * survive a DB that an intermediate build left half-migrated (stamped ahead of
 * its columns — the cause of the "cannot create sub-workspaces" defect), the run
 * ALWAYS finishes with {@link reconcileSchema}, which re-asserts every additive
 * column and heals any that are missing — even when no version migration ran.
 */
export function runMigrations(db: ThrongDatabase): MigrationResult {
  // #860: the write-ahead log, so a commit appends and returns instead of flushing the database and a rollback journal
  // to disk while every other daemon call waits. The mode is stored in the file, so this is a no-op on every start but
  // the first. It is set here rather than on open because switching needs the store to itself: a second daemon losing
  // the start-up race fails here as busy, inside the caller's race handling.
  const journalMode = String(db.pragma('journal_mode = WAL', { simple: true })).toLowerCase();
  // SQLite leaves the mode as it was, with no error, when it cannot switch. `synchronous = NORMAL` is only safe
  // with the write-ahead log: in a rollback journal a power cut mid-commit can corrupt the store. So go back to FULL.
  if (journalMode !== 'wal') db.pragma('synchronous = FULL');
  const from = Number(db.pragma('user_version', { simple: true }));

  let applied = false;
  for (const migration of MIGRATIONS) {
    if (migration.version <= from) continue;
    // The step and the stamp of the version it reaches commit together, so a stop at any moment leaves the store at the
    // version before the step or the version after it (082 FR-033). `user_version` is part of the transaction.
    const step = db.transaction(() => {
      migration.up(db);
      // PRAGMA user_version cannot be parameterised; the version is a trusted constant.
      db.pragma(`user_version = ${migration.version}`);
    });
    try {
      step();
    } catch (error) {
      throw new Error(
        `Migration v${migration.version} failed: ${(error as Error).message}`,
        { cause: error },
      );
    }
    applied = true;
  }

  // Safety net: heal additive-column drift regardless of version state.
  const repairs = reconcileSchema(db);

  const to = Number(db.pragma('user_version', { simple: true }));
  return { from, to, applied, repairs, journalMode };
}
