import { logAt, logCaught, logExpected, resolveIpcAddress, type LogLevel } from '@throng/core';
import { STDERR_TAIL_CHARS, watchChild, type WatchChildOptions } from '@throng/platform-node';
import { spawn, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { DaemonPeerGate, PeerNotConfirmedError } from './daemon-peer-gate.js';
import {
  EXTERNAL_PROGRAMS_CONFIGURE_METHOD,
  HEALTH_PING_METHOD,
  type ExternalProgramsConfigureResult,
  type HealthPongResult,
  type JsonRpcResponse,
} from '@throng/ipc-contract';
import { hostTraits, isPackagedEntry, shouldRespawnDaemonElevated } from '@throng/core';

/**
 * Resolve the executable that runs the daemon (020 FR-009). The daemon MUST run on host Node,
 * never Electron, because its native modules (better-sqlite3, node-pty, koffi) are built against
 * the host-Node ABI ("no electron-rebuild") and crash under Electron's Node.
 *
 * Order: an explicit `nodePath` (tests) → the **bundled runtime** shipped inside a packaged install
 * (`<resourcesPath>/runtime/node.exe`, or `node` on Linux, staged by scripts/stage-runtime.mjs) → the host Node that
 * launched `npm start` (dev) → `node` on PATH. `process.resourcesPath` is only set in a packaged
 * Electron app, so in dev and in tests this falls through to the existing behaviour. Pure and
 * unit-testable: `resourcesPath` and `fileExists` are injected.
 */
export function resolveDaemonNodeExe(
  explicit: string | undefined,
  resourcesPath: string | undefined,
  fileExists: (path: string) => boolean,
  env: NodeJS.ProcessEnv,
): string | null {
  if (explicit) return explicit;
  if (resourcesPath) {
    const bundled = join(resourcesPath, 'runtime', hostTraits().os === 'windows' ? 'node.exe' : 'node');
    if (fileExists(bundled)) return bundled;
  }
  // 082 FR-014: never a bare `node`, which would be looked up in the folder throng was launched from.
  return env.npm_node_execpath ?? null;
}

/** There is no runtime to start the background component with. The one notice names this. */
export class MissingRuntimeError extends Error {
  constructor() {
    super('throng cannot find its own runtime for the background component, so it cannot start. Reinstall throng.');
    this.name = 'MissingRuntimeError';
  }
}

/**
 * Persistent detached daemon lifecycle for the UI main (005 Phase C / US3,
 * research D8/D9). The daemon outlives the UI (Principle III: terminals keep
 * running), so the UI **connects if it is already up, else spawns it detached**
 * and waits until it answers `health.ping`. Single-instancing is handled by the
 * pipe itself: if two UIs spawn at once, only one daemon binds the pipe — the
 * loser exits on EADDRINUSE — and both UIs then connect to the survivor.
 */
export interface EnsureDaemonOptions {
  /** Named pipe the daemon listens on / the UI connects to. */
  pipeName: string;
  /** The check that the component serving the endpoint runs as this account (082 FR-027). Absent only in tests. */
  peerGate?: DaemonPeerGate;
  /**
   * The endpoint the previous release used, named from the user name (082 FR-026, T244), with a gate that checks its address.
   * Probed once at start: a daemon still on it that is confirmed as this account is retired, so the new name never runs a
   * second daemon beside it.
   */
  legacyEndpoint?: { pipeName: string; gate: DaemonPeerGate };
  /** Absolute path to the daemon's built entry (`daemon/dist/main.js`). */
  daemonEntry: string;
  /**
   * SQLite path for a freshly-spawned daemon (THRONG_DATABASE_PATH). Omit in
   * production so the daemon uses its own default store location; tests pass it
   * to isolate each run.
   */
  databasePath?: string;
  /**
   * Executable that runs the daemon. MUST be host Node, not Electron: the daemon's
   * native modules (better-sqlite3, node-pty) are compiled against the host Node
   * ABI ("no electron-rebuild"), so running it under Electron's Node crashes with a
   * NODE_MODULE_VERSION mismatch. Defaults to `node` (on PATH). NOT `process.execPath`
   * — under Electron that is electron.exe.
   */
  nodePath?: string;
  /** Per-attempt `health.ping` timeout (ms). */
  pingTimeoutMs?: number;
  /** Total time to wait for a spawned daemon to become ready (ms). */
  readyTimeoutMs?: number;
  /** Extra environment for the spawned daemon. */
  env?: Record<string, string>;
  /**
   * 068 FR-034b: anonymises `daemon-startup.log` when it is read back (it is a raw stdout/stderr
   * redirect the logger never sees), and the raw file is overwritten with the anonymised text.
   * Absent in tests that care about neither.
   */
  anonymise?: (text: string) => string;
  /**
   * Whether THIS app process is elevated (FR-025b). When the app is elevated but the
   * running daemon is not, the daemon is retired and respawned — an elevated app
   * spawns an elevated daemon — so terminals can run "as administrator". Default false.
   */
  appElevated?: boolean;
  /**
   * Where the daemon writes its durable diagnostics (#123).
   *
   * The daemon is spawned DETACHED from a shortcut-launched app: it has no console, and its output
   * went to `stdio: 'ignore'` — so a daemon that failed to start, or died, said nothing to anyone.
   * Passed on as `THRONG_LOG_DIR` (the daemon logs through it) and used here to give the spawn a
   * real file for whatever is printed BEFORE the daemon's own logger exists: a module that fails to
   * load, a native crash, an unhandled throw during startup. Omitted → the old behaviour.
   */
  logDir?: string;
  /**
   * #533 — the user asked to replace another DEVELOPMENT checkout's daemon with this build's.
   *
   * Only ever a dev daemon beside a dev build: a packaged copy's daemon is still never retired from a
   * development tree (058 FR-018a), whatever is asked. Replacing ends that daemon's terminals, which is
   * why this is the user's call and never the default.
   */
  replaceForeign?: boolean;
  /**
   * 066 FR-005 / FR-014 — where the record of a spawned daemon's failure goes (UI main's log).
   *
   * A daemon that dies while loading its modules never had a logger; only this parent saw it go.
   * Omitted → the console, with a `[FATAL]` prefix that `attachConsole` maps back to the fatal level.
   */
  log?: (level: LogLevel, message: string) => void;
}

export interface EnsureDaemonResult {
  /** True if this call started the daemon; false if one was already running. */
  spawned: boolean;
  /** True if an outdated daemon was stopped and replaced (build id mismatch). */
  restarted?: boolean;
  /**
   * True when the pipe is held by ANOTHER instance's daemon, which was left alone (#192).
   *
   * Distinct from `spawned: false` meaning "ours was already running and is current" — here nothing
   * of ours is running and nothing was started, because starting one would have meant killing a
   * stranger's. The caller carries on without a daemon rather than taking someone else's terminals
   * down with it.
   */
  foreign?: boolean;
  /** #533 — the entry the foreign daemon is running, so the caller can say whose it is. */
  foreignEntry?: string;
  /** The spawned child (only when `spawned`), so a caller/test can manage it. */
  child?: ChildProcess;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * A file descriptor for the spawned daemon's stdout/stderr, or null to fall back to `ignore`.
 *
 * Never throws: an unwritable log directory must not be the reason the daemon cannot be started.
 */
function openDaemonStdio(logDir: string | undefined): number | null {
  if (!logDir) return null;
  try {
    mkdirSync(logDir, { recursive: true });
    return openSync(join(logDir, 'daemon-startup.log'), 'w');
  } catch (error) {
    logCaught('daemon-lifecycle: open daemon-startup.log', error);
    return null;
  }
}

/** The most of `daemon-startup.log` read back to be anonymised; it is truncated per spawn, so small. */
const STARTUP_SCRUB_MAX_BYTES = 1024 * 1024;

/**
 * 068 FR-034b — overwrite `daemon-startup.log` with its anonymised text. It is a raw fd redirect, so
 * the logger's chokepoint never saw it; this runs when main reads it back, after the daemon has
 * exited or failed to start, so no writer is left holding the old offset. A failure is reported and
 * the file is left as it was (Principle XIII: never drop, never throw).
 */
export function scrubStartupLog(logDir: string, anonymise: (text: string) => string): void {
  const path = join(logDir, 'daemon-startup.log');
  try {
    if (!existsSync(path)) return;
    const raw = readFileSync(path, 'utf8');
    if (raw.length === 0 || raw.length > STARTUP_SCRUB_MAX_BYTES) return;
    const clean = anonymise(raw);
    if (clean !== raw) writeFileSync(path, clean);
  } catch (error) {
    logCaught('daemon-lifecycle: anonymise daemon-startup.log', error);
  }
}

/** The end of `daemon-startup.log` (≤ STDERR_TAIL_CHARS): where a load failure's error is. */
function readStartupTail(logDir: string | undefined, anonymise?: (text: string) => string): string {
  if (!logDir) return '';
  if (anonymise) scrubStartupLog(logDir, anonymise);
  let fd: number | undefined;
  try {
    fd = openSync(join(logDir, 'daemon-startup.log'), 'r');
    const size = fstatSync(fd).size;
    const length = Math.min(size, STDERR_TAIL_CHARS);
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, size - length);
    return buffer.toString('utf8').trim();
  } catch (error) {
    logExpected('daemon-lifecycle: read daemon-startup.log', "no log folder was usable, so the daemon's output went nowhere and there is no file", error);
    return `(daemon-startup.log unreadable: ${error instanceof Error ? error.message : String(error)})`;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Pids of daemons THIS process asked to stop (a stale or wrong-elevation one retired): their exit is expected. */
const stopRequested = new Set<number>();

/** The console route for a daemon failure when no log is injected: `[FATAL]` maps back to fatal. */
const consoleLog = logAt;

/**
 * 066 FR-005 / FR-007 / FR-008 / FR-014 — how the spawn site's `watchChild` watches a daemon for the
 * rest of its life.
 *
 * Its stdout/stderr go to `daemon-startup.log`, not a pipe, so `watchChild` sees no stderr of its own;
 * the startup file's tail is appended to every failure record instead. Two exits are expected and
 * logged at debug: one this process asked for (a retired daemon), and the loser of the pipe race,
 * which exits because a sibling daemon already holds the pipe.
 */
function daemonWatch(
  child: ChildProcess,
  logDir: string | undefined,
  log: (level: LogLevel, message: string) => void,
  anonymise?: (text: string) => string,
): WatchChildOptions {
  return {
    name: 'daemon',
    longLived: true,
    log: (level, message) => {
      if (level === 'debug') {
        log(level, message);
        return;
      }
      const tail = readStartupTail(logDir, anonymise);
      log(level, tail ? `${message} — daemon-startup.log: ${tail}` : message);
    },
    expectedExit: () => {
      if (child.pid !== undefined && stopRequested.delete(child.pid)) return 'throng asked it to stop';
      if (/daemon pipe ".*" is already in use/.test(readStartupTail(logDir, anonymise))) {
        return 'another daemon already holds the pipe (lost the start-up race)';
      }
      return undefined;
    },
  };
}

/**
 * One `health.ping` over the pipe. Resolves the pong (pid/buildId) on a well-formed
 * `ok` reply, else `null` (connection failure, malformed reply, or timeout). Never
 * throws or hangs.
 */
export function daemonInfo(pipeName: string, timeoutMs = 800): Promise<HealthPongResult | null> {
  return new Promise<HealthPongResult | null>((resolve) => {
    let settled = false;
    let buffer = '';
    const socket: Socket = connect(resolveIpcAddress(pipeName));

    const finish = (result: HealthPongResult | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
      resolve(result);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);
    socket.setEncoding('utf8');
    socket.on('connect', () => {
      socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: HEALTH_PING_METHOD, params: {} })}\n`);
    });
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      const nl = buffer.indexOf('\n');
      if (nl < 0) return;
      try {
        const response = JSON.parse(buffer.slice(0, nl).trim()) as JsonRpcResponse<HealthPongResult>;
        finish('result' in response && response.result?.status === 'ok' ? response.result : null);
      } catch (error) {
        logCaught('daemon-lifecycle: parse health ping reply', error);
        finish(null);
      }
    });
    socket.on('error', () => finish(null));
  });
}

/** True if the daemon answers `health.ping`. */
export async function pingDaemon(pipeName: string, timeoutMs = 800): Promise<boolean> {
  return (await daemonInfo(pipeName, timeoutMs)) !== null;
}

/** The current build id on disk (dist/BUILD_ID next to the daemon entry), or null. */
function currentBuildId(daemonEntry: string): string | null {
  try {
    return readFileSync(join(dirname(daemonEntry), 'BUILD_ID'), 'utf8').trim();
  } catch (error) {
    logExpected('daemon-lifecycle: read BUILD_ID', 'a build that was not stamped has no BUILD_ID', error);
    return null; // not stamped — can't tell, so never force a restart on this basis
  }
}

/**
 * Connect to the daemon if it is already listening AND running the current build,
 * otherwise spawn it detached and wait until it answers `health.ping`. A running
 * daemon whose build id no longer matches the on-disk build (the code changed since
 * it started) is stopped and replaced — otherwise the UI would talk to stale daemon
 * code across an app update or rebuild. Throws only if a freshly-spawned daemon does
 * not become ready within `readyTimeoutMs`.
 */
/**
 * Are these two paths the same daemon entry? (#192)
 *
 * Compared case-insensitively with separators normalised, because the two sides arrive from
 * different worlds: one is `process.argv[1]` as the OS spelled it when the daemon was spawned, the
 * other is resolved from the app's own install root. Windows will happily give you `C:/x` and
 * `C:\\X` for one file, and a mismatch here does not fail loudly — it silently decides a daemon is
 * a stranger, or worse, that a stranger is ours.
 */
function sameEntry(a: string, b: string): boolean {
  const key = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return key(a) === key(b);
}

/**
 * #533 — the checkout a daemon entry belongs to: the folder above `packages/daemon/dist/main.js`, in
 * the entry's own spelling. An entry laid out any other way is returned whole.
 */
export function checkoutOfDaemonEntry(entry: string): string {
  const match = /[\\/]packages[\\/]daemon[\\/]dist[\\/]main\.js$/i.exec(entry);
  return match ? entry.slice(0, match.index) : entry;
}

/**
 * Tells the background component which programs to use (082 FR-014, `externalPrograms.configure`). Called once the
 * daemon answers, again after every daemon restart, and whenever a stored path changes. The component starts no shell
 * and no helper until the first map arrives, so a failure here is returned to the caller to report, not swallowed.
 */
export async function pushExternalPrograms(
  call: <T>(method: string, params: unknown) => Promise<T>,
  paths: Readonly<Record<string, string | false>>,
): Promise<void> {
  await call<ExternalProgramsConfigureResult>(EXTERNAL_PROGRAMS_CONFIGURE_METHOD, { paths });
}

/**
 * Sends the confirmed program map to the background component once it can be sent. Only a success is remembered: a push
 * that fails is logged (and handed to `onFailure`, if given) and the next `send` tries again, so one refusal never poisons later attaches.
 * `reset` forgets a success, for a background component that has just (re)connected and holds no map.
 */
export function createProgramsPush(deps: {
  whenConfirmed: () => Promise<void>;
  push: () => Promise<void>;
  onFailure?: (error: unknown) => void;
}): { send: () => Promise<void>; reset: () => void } {
  let current: Promise<void> | null = null;
  const send = (): Promise<void> =>
    (current ??= deps
      .whenConfirmed()
      .then(deps.push)
      .catch((error: unknown) => {
        current = null;
        logCaught('main: send the confirmed programs to the background component', error);
        deps.onFailure?.(error);
      }));
  return { send, reset: () => void (current = null) };
}

/**
 * Retires the previous release's daemon, still listening on the endpoint named from the user name (082 FR-026, T244). Only
 * one the peer gate confirms as this account's is touched; an absent, refused or unconfirmed one is left alone. Retired the
 * way a daemon of another build is: asked to stop by its pid, then waited for until the endpoint is free. Returns whether
 * one was retired.
 */
export async function retireLegacyDaemon(
  legacy: { pipeName: string; gate: Pick<DaemonPeerGate, 'check'> },
  options: { pingTimeoutMs?: number; log?: (level: LogLevel, message: string) => void; kill?: (pid: number) => void; freeWaitMs?: number } = {},
): Promise<boolean> {
  const state = await legacy.gate.check();
  if (state !== 'confirmed') return false;
  const info = await daemonInfo(legacy.pipeName, options.pingTimeoutMs ?? 800);
  if (info === null || typeof info.pid !== 'number') return false;
  const log = options.log ?? consoleLog;
  log('info', `retiring the previous release's daemon ${String(info.pid)} on its old endpoint`);
  stopRequested.add(info.pid);
  try {
    (options.kill ?? ((pid: number) => process.kill(pid)))(info.pid);
  } catch (error) {
    stopRequested.delete(info.pid);
    log('debug', `retiring the previous release's daemon: already gone: ${error instanceof Error ? error.message : String(error)}`);
  }
  const freeBy = Date.now() + (options.freeWaitMs ?? 5000);
  while (Date.now() < freeBy && (await daemonInfo(legacy.pipeName, options.pingTimeoutMs ?? 800)) !== null) await sleep(100);
  return true;
}

const probedLegacy = new WeakSet<object>();

/** {@link retireLegacyDaemon}, once per endpoint object: `main.ts` makes one per process, so a later `ensureDaemon` asks nothing. */
export async function retireLegacyDaemonOnce(
  legacy: { pipeName: string; gate: Pick<DaemonPeerGate, 'check'> },
  options: Parameters<typeof retireLegacyDaemon>[1] = {},
): Promise<boolean> {
  if (probedLegacy.has(legacy)) return false;
  probedLegacy.add(legacy);
  return retireLegacyDaemon(legacy, options);
}

export async function ensureDaemon(opts: EnsureDaemonOptions): Promise<EnsureDaemonResult> {
  const pingTimeout = opts.pingTimeoutMs ?? 800;
  if (opts.legacyEndpoint && opts.legacyEndpoint.pipeName !== opts.pipeName) {
    await retireLegacyDaemonOnce(opts.legacyEndpoint, { pingTimeoutMs: pingTimeout, ...(opts.log ? { log: opts.log } : {}) });
  }
  const readyTimeout = opts.readyTimeoutMs ?? 15_000;

  /**
   * Every question to the endpoint goes through the peer gate first (082 FR-027, FR-028): a component whose account is not
   * confirmed as the current one is sent nothing, and nothing is ended on its word. Without a gate (a test) it is asked directly.
   */
  const ask = async (): Promise<HealthPongResult | null> => {
    if (opts.peerGate) {
      const state = await opts.peerGate.check();
      if (state === 'refused' || state === 'unconfirmed') throw new PeerNotConfirmedError();
      if (state === 'absent') return null;
    }
    return daemonInfo(opts.pipeName, pingTimeout);
  };

  const info = await ask();
  let restarted = false;
  if (info) {
    const onDisk = currentBuildId(opts.daemonEntry);
    // Stale when the running daemon's build id doesn't match the on-disk build.
    // A daemon that reports NO build id at all (`info.buildId === undefined`) is
    // running code OLDER than the build-id handshake itself — it must be retired
    // too, otherwise the mechanism could never replace the very daemon it was
    // added to catch. When the on-disk build is unknown (`onDisk === null`, a
    // partial tsc-only build) we can't compare, so we never force a restart.
    const stale = onDisk !== null && info.buildId !== onDisk;
    // FR-025b: an elevated app must not keep talking to a non-elevated daemon — it
    // can't spawn elevated terminals. Retire it and respawn (an elevated app spawns an
    // elevated daemon). A process's integrity can't be raised in place, so this is the
    // only way; it ends the old daemon's terminals, which the mixed-mode design accepts.
    // The other way round never gets here (#880): a normal-rights app cannot read an elevated daemon's token, so the
    // peer gate above refuses it and raises the could-not-reach notice; nor could it send that daemon a request.
    const elevate = shouldRespawnDaemonElevated(opts.appElevated === true, info.elevated === true);
    /*
     * #429 — a daemon whose own entry is gone from disk is an ORPHAN, whoever started it.
     *
     * The portable build unpacks to a temp folder its launcher deletes on exit, and the daemon it
     * started is detached (Principle III), so it outlives the folder. It still answers the pipe with
     * the current build id, and it cannot start a terminal: node-pty loads `conpty.node` on the first
     * one, and that file went with the folder. Reusing it made every terminal in the adopting app
     * fail with "Cannot find module … conpty.node".
     *
     * Checked BEFORE the #192 guard on purpose. That guard protects another instance's terminals; an
     * install that has been deleted has no terminals left to start and nothing that can come back
     * for it, so it is retired like a stale daemon of ours.
     */
    const orphaned = typeof info.daemonEntry === 'string' && !existsSync(info.daemonEntry);
    if (!stale && !elevate && !orphaned) return { spawned: false }; // up to date — reuse it (Principle III)

    /*
     * Never retire a DEVELOPMENT instance's daemon, and never let a development build retire an
     * installed one (#192, narrowed by 058 FR-021a / research D7).
     *
     * Everything below kills the daemon on this pipe because its build id does not match. That is
     * right when it is OUR daemon running older code — and, since 058, when it is another INSTALLED
     * or extracted copy's: each user has one daemon shared by every copy (FR-021), and starting a
     * copy of a different build replaces it, ending its terminals without a prompt (FR-021a). Left
     * alone, it would squat on the pipe and the new copy could start no daemon at all.
     *
     * It is catastrophic when a development tree is on either side: a dev build beside an installed
     * throng, or beside an E2E run, is how throng is developed, and killing the other one ends every
     * terminal it owns (FR-018a). Instance separation (`instancePipeName`, `THRONG_PIPE_NAME`) keeps
     * those pipes apart and is the first line of defence; this is the second — a stray pipe name, a
     * spec that forgets to set one, a future packaging change.
     *
     * Whether a side is packaged is read from its ENTRY, here (`isPackagedEntry`), not from the
     * `packaged` field the daemon reports: a dev daemon built before 058 reports no such field, and
     * reading its absence as "packaged" would retire a developer's terminals (058 review A2). The
     * field is consulted only when there is no entry to read — and a daemon with no entry predates
     * #192 and never reaches this check: it can only be ours to replace.
     */
    const theirsIsDev = info.daemonEntry ? !isPackagedEntry(info.daemonEntry) : info.packaged === false;
    const oursIsDev = !isPackagedEntry(opts.daemonEntry);
    // #533 — the one exception, and only on the user's say-so: a dev build may replace another dev
    // checkout's daemon. Never an installed one.
    const replaceAsked = opts.replaceForeign === true && theirsIsDev && oursIsDev;
    if (
      !orphaned &&
      !replaceAsked &&
      info.daemonEntry &&
      !sameEntry(info.daemonEntry, opts.daemonEntry) &&
      (theirsIsDev || oursIsDev)
    ) {
      return { spawned: false, foreign: true, foreignEntry: info.daemonEntry };
    }

    // The running daemon is outdated (or must be replaced to gain elevation): stop it,
    // then wait for the pipe to free so the replacement can bind. Killing it ends its
    // terminals; a fresh one starts clean.
    restarted = true;
    try {
      if (typeof info.pid === 'number') {
        stopRequested.add(info.pid);
        process.kill(info.pid);
      }
    } catch (error) {
      if (typeof info.pid === 'number') stopRequested.delete(info.pid);
      // expected: the daemon exited between the ping and the kill (ESRCH) — it is already gone.
      const log = opts.log ?? consoleLog;
      log('debug', `retiring daemon ${String(info.pid)}: already gone — ${error instanceof Error ? error.message : String(error)}`);
    }
    const freeBy = Date.now() + 5000;
    while (Date.now() < freeBy && (await ask())) {
      await sleep(100);
    }
  }

  // Spawn detached + unref'd (host Node — see nodePath) so the daemon outlives this
  // UI process. Strip ELECTRON_RUN_AS_NODE from the inherited env: if the UI itself
  // was launched that way it must NOT leak to the daemon.
  const { ELECTRON_RUN_AS_NODE: _drop, ...inheritedEnv } = process.env;
  const nodeExe = resolveDaemonNodeExe(
    opts.nodePath,
    (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath,
    existsSync,
    inheritedEnv,
  );
  if (nodeExe === null) throw new MissingRuntimeError();
  // Pre-logger output goes to a real file (#123). The descriptor is INHERITED, so it stays valid
  // after this UI process exits and the detached daemon carries on — which is exactly the window in
  // which a daemon dies unobserved. Truncated per spawn (`w`), so it holds the current daemon's
  // startup and nothing else, and cannot grow across restarts; the daemon's own rotating log is
  // where its running narrative goes.
  const stdio = openDaemonStdio(opts.logDir);
  let child: ChildProcess;
  try {
    child = spawn(nodeExe, [opts.daemonEntry], {
      detached: true,
      stdio: stdio === null ? 'ignore' : ['ignore', stdio, stdio],
      env: {
        ...inheritedEnv,
        THRONG_PIPE_NAME: opts.pipeName,
        ...(opts.databasePath ? { THRONG_DATABASE_PATH: opts.databasePath } : {}),
        ...(opts.logDir ? { THRONG_LOG_DIR: opts.logDir } : {}),
        ...opts.env,
      },
    });
  } finally {
    // The daemon holds its own copy from the moment `spawn` returns. Ours would stay open for the life of this process, one
    // per spawn, and on Windows it keeps the log folder from being removed.
    if (stdio !== null) {
      try {
        closeSync(stdio);
      } catch (error) {
        logCaught('daemon-lifecycle: close our copy of daemon-startup.log', error);
      }
    }
  }
  watchChild(child, daemonWatch(child, stdio === null ? undefined : opts.logDir, opts.log ?? consoleLog, opts.anonymise));
  child.unref();

  // Poll until it (or the race winner) is answering, bounded by readyTimeout.
  const deadline = Date.now() + readyTimeout;
  while (Date.now() < deadline) {
    if ((await ask()) !== null) return { spawned: true, restarted, child };
    await sleep(150);
  }
  throw new Error(`Daemon did not become ready on "${opts.pipeName}" within ${readyTimeout}ms`);
}
