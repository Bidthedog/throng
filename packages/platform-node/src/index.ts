/**
 * Node code every platform implementation shares (062 R4). A leaf: it knows core and nothing else, so
 * `platform-windows`, `platform-linux` and `platform-macos` can all use it without ever seeing each other.
 */
export { NodeUserContext } from './node-user-context.js';
// Durable diagnostics (#123): the file sink both boundaries log through, and crash reports.
export {
  CRASH_DIR_NAME,
  OUTPUT_CHUNK_CAP_BYTES,
  createFileLog,
  guardOutputStream,
  reportOwnFailure,
  writeCrashReport,
} from './node-file-log.js';
export type { DiagnosticLog, FileLogOptions, OutputGuardOptions } from './node-file-log.js';
// Anonymised diagnostic log (068, #623): the keyed hash, the per-install salt and the machine identity.
export {
  ANON_SALT_FILE,
  LEGACY_ANON_SALT_FILE,
  createProcessAnonymiser,
  hmacHash,
  readOrCreateSalt,
  registerMachineIdentity,
  type MachineIdentityOptions,
  type ProcessAnonymiserOptions,
} from './machine-identity.js';
export { execFileOffLoop, type OffLoopExecOptions } from './off-loop-exec.js';
// 081 US8 — which explorer entries git ignores, asked of git itself.
export { GitIgnoreOracle, type ExecLike, type GitIgnoreOracleOptions } from './git-ignore-oracle.js';
export { STDERR_TAIL_CHARS, logChildFailure, watchChild, type WatchChildOptions } from './watch-child.js';
export { clearStaleSocket } from './stale-socket.js';
export { watchEventLoopStalls, EVENT_LOOP_STALL_THRESHOLD_MS, type EventLoopStallOptions } from './event-loop-stall.js';
// 070 R1 — the POSIX code Linux and macOS share.
export * from './posix/index.js';
export { NodeExecutableProbe } from './node-executable-probe.js';
export { NodeHostLocality, networkMountPoints, type NodeHostLocalityOptions } from './node-host-locality.js';
export { NodeProgramDetection, type NodeProgramDetectionOptions } from './program-detection.js';
export { NodeProtectionCopy, type PosixProtection } from './node-protection-copy.js';
