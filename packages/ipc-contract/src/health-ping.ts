// Shared JSON-RPC 2.0 message shapes for the UI<->daemon channel. The only
// method in the bootstrap iteration is `health.ping` (see
// specs/001-app-bootstrap/contracts/ipc-health-ping.md).

export const HEALTH_PING_METHOD = 'health.ping';

/**
 * The longest request line the daemon accepts, in UTF-16 units — a guard against a client that never
 * sends a newline. A request that could exceed it (a terminal paste) is split by the sender.
 */
export const RPC_MAX_LINE_CHARS = 1_000_000;

/** JSON-RPC standard error code for an unknown method. */
export const JSON_RPC_METHOD_NOT_FOUND = -32601;

export interface JsonRpcRequest<TParams = unknown> {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: TParams;
}

export interface JsonRpcSuccess<TResult = unknown> {
  jsonrpc: '2.0';
  id: number;
  result: TResult;
}

export interface JsonRpcErrorResponse {
  jsonrpc: '2.0';
  id: number | null;
  error: { code: number; message: string; data?: unknown };
}

export type JsonRpcResponse<TResult = unknown> =
  | JsonRpcSuccess<TResult>
  | JsonRpcErrorResponse;

/** `health.ping` request params (empty in this iteration). */
export type HealthPingParams = Record<string, never>;

export type HealthPingRequest = JsonRpcRequest<HealthPingParams> & {
  method: typeof HEALTH_PING_METHOD;
};

/** Successful `health.ping` result payload. */
export interface HealthPongResult {
  status: 'ok';
  /** ISO-8601 UTC timestamp captured when the daemon started. */
  daemonStartedAt: string;
  /** The daemon process id. */
  pid: number;
  /** Build id of the daemon's code (from dist/BUILD_ID) — the UI restarts a
   *  daemon whose build id no longer matches the current build. */
  buildId?: string;
  /** Whether the daemon process runs elevated (FR-025b). An elevated app retires a
   *  non-elevated daemon and respawns it elevated so terminals can run "as admin". */
  elevated?: boolean;
  /**
   * The daemon entry script this daemon is running (#192).
   *
   * Identity, not diagnostics. Two throng instances on one machine — a packaged install and a dev
   * build, or a dev build and an E2E run — are the NORMAL way throng is developed, and `ensureDaemon`
   * retires any daemon on its pipe whose build id does not match its own. Without knowing whose
   * daemon it is, "outdated" and "somebody else's" are indistinguishable, and the second one gets
   * killed along with every terminal it owns.
   */
  daemonEntry?: string;
  /**
   * Whether `daemonEntry` lies inside a packaged copy (058 research D7) — diagnostics. Another copy
   * replaces a packaged daemon of a different build (FR-021a) and leaves a source-tree one alone
   * (#192, FR-018a), but `ensureDaemon` decides that from `daemonEntry` itself, because a daemon
   * from before 058 sends no `packaged` at all, dev or release alike (058 review A2).
   */
  packaged?: boolean;
}

/** Client-side outcome: the daemon answered the ping. */
export interface DaemonAvailable extends HealthPongResult {
  available: true;
}

/** Client-side outcome: the daemon could not be reached (FR-010). */
export interface DaemonUnavailable {
  available: false;
  /** `'unconfirmed'`: throng could not confirm the account serving the endpoint, and sent nothing (082 FR-027). */
  reason: 'unconfirmed' | 'timeout' | 'invalid-response' | 'daemon-unreachable' | (string & Record<never, never>);
}

export type DaemonStatus = DaemonAvailable | DaemonUnavailable;
