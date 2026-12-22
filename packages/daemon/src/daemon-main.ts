// The output guard is already on: `main.ts` installed it before this module was loaded (082 FR-154).
import { earlyOutputGuard, endEarlyFatalHandlers } from './early-output-guard.js';
import 'reflect-metadata';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shouldExitForRemovedInstall } from './removed-install-watch.js';
import { type Anonymiser, isPackagedEntry, logCaught, logExpected, logFatal, parseLogLevel, retentionFromEnv } from '@throng/core';
import {
  createFileLog,
  createProcessAnonymiser,
  startPlatform,
  writeCrashReport,
  type DiagnosticLog,
} from '@throng/platform';
import type { IDaemonSettings, IPersistenceSettings, IPlatformInfo } from '@throng/core';
import { isStoreBusy, runMigrations, type ThrongDatabase } from '@throng/persistence';
import { createDaemonContainer, DAEMON_TYPES } from './composition-root.js';
import { IpcServer } from './ipc-server.js';
import { watchEventLoopStalls } from '@throng/platform-node';
import { TerminalService } from './terminal-service.js';
import { reapOrphans } from './reap-orphans.js';
import { daemonPidRecordPath, removeDaemonPidRecord, writeDaemonPidRecord } from './pid-record.js';
import type { ExternalProgramResolver } from './external-program-resolver.js';
import type { OwnedShellLedger } from './owned-shell-ledger.js';

/**
 * Daemon entrypoint: compose the container, open + migrate the persistence
 * store on startup (T034 / FR-011), start the named-pipe IPC server, and
 * install a graceful shutdown handler that releases the pipe (FR-005; also
 * mitigates the pipe-name-in-use edge case).
 */
/**
 * Durable diagnostics for the daemon (#123).
 *
 * The daemon is spawned DETACHED by an app launched from a shortcut: it has no console, and until
 * now its `stdio` was `'ignore'` outright — every `console.log` below went to a stream that did not
 * exist. It is also the process most worth hearing from, because it is the one that outlives the
 * UI and owns the terminals.
 *
 * The log directory is INJECTED (`THRONG_LOG_DIR`, set by the UI that spawns it) rather than
 * derived here, so the daemon writes beside the UI whose instance it belongs to — dev beside dev,
 * installed beside installed — and a daemon started by hand simply logs nowhere rather than
 * guessing at somebody's data directory.
 */
function startDaemonDiagnostics(anonymiser: Anonymiser | undefined): DiagnosticLog | null {
  const dir = process.env.THRONG_LOG_DIR;
  if (!dir) return null;
  const log = createFileLog({
    dir,
    fileName: 'daemon.log',
    component: 'daemon',
    anonymiser,
    level: parseLogLevel(process.env.THRONG_LOG_LEVEL),
    // Roll-over and retention arrive with the level, from the same settings the UI is using — one
    // "Logging" section governs both halves of one application (Principle X, 066 FR-019).
    // 077 FR-001 — in bytes; the KB/MB names v1.0.0-beta1 shipped are still read where these are unset.
    retention: retentionFromEnv(process.env),
  });
  // Everything the daemon already prints becomes durable, without rewriting a single call site —
  // which is what the issue asks for: make existing diagnostics reachable, do not redesign them.
  log.attachConsole();
  return log;
}

/**
 * 068 FR-034a — the daemon's anonymiser: the salt UI main passed (`THRONG_LOG_SALT`, else one of its
 * own — the salt file lives in the user data folder, which only UI main reads), this machine's identity, and the config and data folders it was told about.
 * The composition root teaches it each project's root as `ProjectService` reads them.
 */
function startDaemonAnonymiser(): { anonymiser: Anonymiser; salt: string } | null {
  const dir = process.env.THRONG_LOG_DIR;
  if (!dir) return null;
  const databasePath = process.env.THRONG_DATABASE_PATH;
  return createProcessAnonymiser({
    logDir: dir,
    salt: process.env.THRONG_LOG_SALT,
    extraDirs: [process.env.THRONG_CONFIG_ROOT, databasePath ? dirname(databasePath) : undefined].filter(
      (d): d is string => Boolean(d),
    ),
  });
}

/** The build this daemon was stamped with (`dist/BUILD_ID`), for its crash reports. */
function daemonBuildId(): string {
  try {
    return readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'BUILD_ID'), 'utf8').trim() || 'unknown';
  } catch (error) {
    logExpected('main: read BUILD_ID', 'a partial or tsc-only build is not stamped; crash reports name the build unknown', error);
    return 'unknown';
  }
}

async function main(): Promise<void> {
  const anon = startDaemonAnonymiser();
  const diagnostics = startDaemonDiagnostics(anon?.anonymiser);
  if (anon) {
    // The daemon's stdout and stderr are a file in the logs folder, written for as long as it runs and whether or not the
    // window that started it is still open. Each write is anonymised, or cut with a record, before it reaches the file
    // (082 FR-154, FR-156). The guard has been on since the first import, redacting by shape until now.
    const onCut = (bytes: number): void => diagnostics?.warn(`output of ${bytes} bytes was too large to anonymise and was cut`);
    earlyOutputGuard.useAnonymiser((text) => anon.anonymiser.apply(text), { onCut });
  } else {
    // No log folder, so no file to protect and no anonymiser: the output is the developer's own console.
    earlyOutputGuard.passThrough();
  }
  if (diagnostics) {
    diagnostics.info(`daemon starting — pid ${process.pid}, node ${process.version}`);
    const dir = process.env.THRONG_LOG_DIR as string;
    const buildId = daemonBuildId();
    // A daemon that dies takes every terminal it owns with it, and it dies unobserved by
    // definition — nobody is watching a detached background process. Both fatal paths are recorded.
    // The daemon's own handlers, which write the crash report, take over from the entry's.
    endEarlyFatalHandlers();
    process.on('uncaughtException', (error: Error) => {
      writeCrashReport(dir, {
        component: 'daemon',
        at: new Date(),
        reason: 'uncaughtException',
        version: process.env.THRONG_VERSION ?? 'unknown',
        buildId,
        pid: process.pid,
        output: error.stack ?? String(error),
      }, anon?.anonymiser);
      // 066 FR-009a: a crash is fatal, written whatever the threshold (`[FATAL]` → the fatal level).
      logFatal('daemon', error);
      diagnostics.close();
      process.exit(1);
    });
    // Any exit — asked for or not — writes a pending repeat count rather than dropping it (066 FR-015).
    process.on('exit', () => diagnostics.close());
    process.on('unhandledRejection', (reason: unknown) => {
      diagnostics.error(
        `unhandledRejection: ${reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)}`,
      );
    });
    // #860: every call to the daemon waits while its loop is blocked, so a stall is recorded where it happened.
    watchEventLoopStalls({ warn: (message) => diagnostics.warn(message) });
  }

  // The agent host records its failures here, not only on the panel it fails (066 FR-005).
  const container = createDaemonContainer(
    process.env,
    diagnostics ? (level, message) => diagnostics.log(level, message) : undefined,
    anon ? { anonymiser: anon.anonymiser, salt: anon.salt } : undefined,
  );

  const platform = container.get<IPlatformInfo>(DAEMON_TYPES.PlatformInfo);
  console.log(`[throng-daemon] platform: ${platform.osName()}`);

  // A fresh daemon means the previous one is gone (single-instance per pipe). Reap
  // any de-elevation agents, --headless conhosts or directory-lock holders it left
  // orphaned — the self-termination heartbeat is fooled by PID reuse, and a hard
  // kill skips cleanup (Constitution VII). Only touches processes whose parent is
  // already dead, so it never harms a concurrent live daemon.
  // 082 FR-014: the sweep reads the process table through the platform's helper programs, so it waits for the
  // confirmed map the UI sends right after it connects. Not awaited here: the daemon serves meanwhile.
  void container
    .get<ExternalProgramResolver>(DAEMON_TYPES.ExternalPrograms)
    .whenConfigured()
    .then(() =>
      reapOrphans(
        startPlatform(process.platform, container.get<ExternalProgramResolver>(DAEMON_TYPES.ExternalPrograms)).orphanProcesses(),
        container.get<OwnedShellLedger>(DAEMON_TYPES.OwnedShells).entries(),
      ),
    )
    .then((reaped) => {
      if (reaped.length > 0) {
        console.log(`[throng-daemon] reaped ${reaped.length} orphaned process(es): ${reaped.join(', ')}`);
      }
    })
    .catch((error: unknown) => logCaught('main: reap orphans', error));

  const persistenceSettings = container.get<IPersistenceSettings>(
    DAEMON_TYPES.PersistenceSettings,
  );
  const database = container.get<ThrongDatabase>(DAEMON_TYPES.Database);
  let migration;
  try {
    migration = runMigrations(database);
  } catch (error) {
    // A store another daemon holds is the sign of the start-up race: this one lost it. It exits as the loser does when
    // the pipe is taken, which the UI reads as expected, never as a migration failure (082 FR-035, 058 FR-021).
    if (isStoreBusy(error)) {
      const { pipeName } = container.get<IDaemonSettings>(DAEMON_TYPES.DaemonSettings);
      throw new Error(`throng daemon pipe "${pipeName}" is already in use.`, { cause: error });
    }
    throw error;
  }
  console.log(
    `[throng-daemon] store ready at ${persistenceSettings.databasePath} (user_version ${migration.to})`,
  );
  if (migration.journalMode !== 'wal') {
    // Every commit waits for the disk again, so a busy disk can stall the daemon as it did before the write-ahead log.
    console.warn(
      `[throng-daemon] the store could not switch to the write-ahead log (journal_mode ${migration.journalMode}); every commit waits for the disk`,
    );
  }
  if (migration.repairs.length > 0) {
    // Schema drift was healed (the store's user_version was ahead of its actual
    // columns — see schema-guard.ts). Surface it loudly: it indicates a DB left
    // half-migrated by an intermediate build.
    const summary = migration.repairs.map((r) => `${r.table}.${r.column}`).join(', ');
    console.warn(`[throng-daemon] schema-guard healed ${migration.repairs.length} drifted column(s): ${summary}`);
  }

  const daemonSettings = container.get<IDaemonSettings>(DAEMON_TYPES.DaemonSettings);
  const server = container.get<IpcServer>(DAEMON_TYPES.IpcServer);
  await server.start();
  console.log(
    `[throng-daemon] listening on ${daemonSettings.pipeName}; pid ${process.pid}`,
  );
  // #860 hand test — how a restart finds this process once it has stopped answering (`pid-record.ts`).
  const pidRecord = daemonPidRecordPath(persistenceSettings.databasePath);
  writeDaemonPidRecord(pidRecord, { pid: process.pid, pipe: daemonSettings.pipeName, entry: process.argv[1] ?? '' });

  // EXTENSION POINT (FR-007): the daemon will own the terminal layer (detached
  // PTYs, tagging, persistence, reattachment) and the project/change-review
  // services above it — composed in this container. None exist in the bootstrap.

  const terminals = container.get<TerminalService>(DAEMON_TYPES.TerminalService);

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[throng-daemon] ${signal} received — shutting down`);
    // End live terminals FIRST so exiting the daemon never orphans their conhost.exe hosts (or a
    // de-elevated agent) — and WAIT for those ends, escalating any that fail (051 FR-015, FR-015a).
    try {
      await terminals.shutdown();
    } catch (error) {
      console.warn('[throng-daemon] terminal shutdown error:', error);
    }
    await server.stop();
    removeDaemonPidRecord(pidRecord, process.pid, daemonSettings.pipeName);
    database.close();
    // The counterpart of the startup line: a log that simply STOPS cannot be told from a daemon
    // that was killed, and those two need very different investigations.
    diagnostics?.info(`daemon stopped cleanly after ${signal}`);
    process.exit(0);
  };

  // 063 FR-013 — a package removed under this daemon leaves it nothing to come back for. Polled, because a removal
  // sends no event and the check costs one stat. Unref'd, so it never holds the process up.
  const entry = process.argv[1];
  if (entry && startPlatform().exitWhenEntryRemoved && isPackagedEntry(entry)) {
    setInterval(() => {
      const end = shouldExitForRemovedInstall({
        entryExists: existsSync(entry),
        clients: server.clientCount(),
        liveSessions: terminals.liveSessionCount(),
      });
      if (end) void shutdown('package removed');
    }, 30_000).unref();
  }

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  // A daemon that cannot start is a crash (066 FR-009a): fatal, into `daemon.log` when it is open, else
  // `daemon-startup.log` (its redirected stderr), which the UI reads back.
  logFatal('daemon', error);
  process.exit(1);
});
