/**
 * Three seams 062 adds (FR-049). Written in terms of behaviour, so each of Windows, Linux and macOS can supply its own
 * without changing a caller. Contract suites are in `@throng/core/testing`.
 */

/** Where this user's settings and data live on this platform. `dev` keeps a source run apart from an installed one. */
export interface IUserDirectories {
  configRoot(devMode: boolean): string;
  dataDir(devMode: boolean): string;
  /** Make a folder ready to hold user data, private to its owner where the platform can say so. */
  prepare(dir: string): void;
  /**
   * Where logs go, when the platform has its own place for them (070 R5: `~/Library/Logs` on macOS, so Console.app
   * shows them). Absent means `<dataDir>/logs`, which is where Windows and Linux keep them, so nothing moves there.
   */
  logDir?(devMode: boolean): string;
}

/** Puts a deleted item back. Rejects with a plain reason when it cannot, and never replaces what is there now. */
export interface ITrashRestore {
  /** `deletedAt` (epoch ms) picks among several deletions of one path: the closest at or before it. */
  restore(originalPath: string, deletedAt: number): Promise<void>;
  /** Whether `restore` would find the item, asked without restoring it (082 FR-083). Absent means unknown. */
  canRestore?(originalPath: string, deletedAt: number): Promise<boolean>;
  /**
   * Move an item to the trash, where this platform must do it itself to be able to restore it (070 R6: macOS's
   * `trashItemAtURL` names where the item went, which Electron's `shell.trashItem` discards). Absent means the
   * caller's own trash function (Electron's) is the one to use, as on Windows and Linux.
   */
  trash?(path: string): Promise<void>;
}

/**
 * The access protection a file carries, taken before a save and put on its replacement before any new content is
 * written (082 FR-090, FR-090a): permission bits, group, POSIX ACL, or Windows explicit ACL. The captured value is
 * the platform's own and opaque to callers.
 */
export interface IProtectionCopy {
  /** The protection of `path`, or null when there is no file to take it from (a first write). */
  capture(path: string): Promise<unknown>;
  /**
   * Put `captured` on the empty replacement at `tmpPath`. False when the platform cannot reproduce it (a foreign
   * owner, an ACL it cannot set), in which case the caller writes into the existing file under its own protection.
   */
  applyTo(tmpPath: string, captured: unknown): Promise<boolean>;
}

/** Which volume a path is on, for gating checks that may hang (045 FR-121). */
export interface IVolumeRoots {
  rootOf(path: string): string;
  /** Whether a root is on someone else's machine, so that a full stuck map may gate it. */
  isNetwork(root: string): boolean;
}

/** One process, as the orphan sweep needs it. `ppid` is -1 when the platform says it has no living parent. */
export interface OrphanCandidate {
  readonly pid: number;
  readonly ppid: number;
  readonly name: string;
  readonly createdMs: number;
  readonly commandLine: string;
  /** Whether the process is the running account's own; `false` for another's or when that cannot be told (082 FR-019). */
  readonly sameAccount?: boolean;
}

/**
 * The creation of an endpoint (a named pipe or a socket) that only the running account can reach, and the check that
 * whoever serves an endpoint is that account (082 FR-026 to FR-029). Every endpoint throng serves or connects to goes
 * through it: the background component's, the single-instance endpoint and the elevated terminal host's.
 */
export interface IEndpointSecurity {
  /**
   * Prepares to create the endpoint at `address`, owner-only. `begin` runs just before the server listens and throws
   * when the endpoint cannot be made private; `end` runs once it is listening, or has failed to, and is safe to call twice.
   * `listenCalled`, when given, runs right after the synchronous `listen` call returns, before the event loop turns, and
   * is told whether the server is listening. It throws when the endpoint it finds cannot be made private, and the server
   * is then closed rather than served.
   */
  createOwnerOnly(address: string, options?: EndpointOptions): { begin(): void; end(): void; listenCalled?(listening: boolean): void };
  /**
   * Whether the process serving `address` runs as the current account. `false` when it is another account's or when it
   * cannot be told, so a caller that gets `false` sends nothing and ends no process. Rejects with
   * {@link EndpointAbsentError} when the system reports that nothing serves `address`. On Windows that is the only safe way
   * to learn it: probing a named pipe for existence opens a connection to it, and reads a busy pipe as missing.
   */
  confirmPeerIsCurrentUser(address: string): Promise<boolean>;
}

/** Nothing serves the endpoint. Not a refusal: the caller connects and fails as it would with no endpoint at all. */
export class EndpointAbsentError extends Error {
  constructor() {
    super('nothing serves the endpoint');
    this.name = 'EndpointAbsentError';
  }
}

/** How an endpoint is restricted beyond the current account. */
export interface EndpointOptions {
  /**
   * Reachable only by what runs with administrator rights as the current account (082 FR-030): the terminal host an
   * elevated component starts at normal rights is not reachable by a normal-rights process of the same account. Ignored where
   * there is no such boundary.
   */
  readonly elevatedClientsOnly?: boolean;
}

/** The part of a `net.Server` that `listenOwnerOnly` drives. */
export interface ListeningServer {
  listen(address: string, onListening: () => void): unknown;
  once(event: 'error', listener: (error: Error) => void): unknown;
  /** As `net.Server` reports it. A server that does not say is taken to be listening once `listen` returns. */
  readonly listening?: boolean;
  close?(): unknown;
}

/**
 * Makes `server` listen at `address` with the endpoint private to the current account. Throws before listening when it
 * cannot be made private. The server's own `error` handling is the caller's, as for `listen`.
 */
export function listenOwnerOnly(
  security: IEndpointSecurity,
  server: ListeningServer,
  address: string,
  onListening: () => void,
  options?: EndpointOptions,
): void {
  const scope = security.createOwnerOnly(address, options);
  scope.begin();
  server.once('error', () => scope.end());
  try {
    server.listen(address, () => {
      scope.end();
      onListening();
    });
  } catch (error) {
    scope.end();
    throw error;
  }
  try {
    scope.listenCalled?.(server.listening !== false);
  } catch (error) {
    // The endpoint exists but could not be made private: take it down rather than serve it. A closed server never
    // reports listening, so `onListening` does not run.
    server.close?.();
    scope.end();
    throw error;
  }
}

/**
 * Where this account's local endpoints live (082 FR-031, contracts/platform-seams.md `RuntimeDir`): a location only the
 * current user can reach, also when the preferred one is unusable. Throws only when no place can be made private.
 */
export interface IRuntimeDir {
  ipcDirectory(): string;
}

/** The process table and the means to end one process, for the daemon's startup sweep. */
export interface IOrphanProcesses {
  snapshot(): Promise<OrphanCandidate[]>;
  /** Ends `pid` and reports whether that could be attempted. */
  kill(pid: number): boolean | Promise<boolean>;
}
