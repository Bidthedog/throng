import { logCaught, resolveIpcAddress, sensitive } from '@throng/core';
import 'reflect-metadata';
import { connect, type Socket } from 'node:net';
import { injectable, inject, optional } from 'inversify';
import {
  HEALTH_PING_METHOD,
  type DaemonStatus,
  type HealthPongResult,
  type JsonRpcResponse,
} from '@throng/ipc-contract';
import type { IUiSettings } from '@throng/core';
import { PeerNotConfirmedError, type DaemonPeerGate } from './daemon-peer-gate.js';
import { UI_TYPES } from './tokens.js';

/**
 * Named-pipe JSON-RPC client for the daemon `health.ping`. Always resolves —
 * never throws or hangs: connection failure, a malformed reply, or exceeding
 * the injected ping timeout all resolve to a daemon-unavailable outcome
 * (FR-010).
 */
/** A JSON-RPC error surfaced by the daemon, carrying its numeric code. */
export class DaemonRpcError extends Error {
  constructor(
    message: string,
    readonly code: number,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = 'DaemonRpcError';
  }
}

/**
 * The call exceeded its own timeout budget. Distinct from a transport failure so the
 * terminal attach path can treat an exceeded `attachTimeoutMs` as a non-fatal
 * "still starting" state — the daemon may well still be launching the shell — rather
 * than a hard error (008 FR-005). The underlying session, if any, keeps running.
 */
export class RpcTimeoutError extends Error {
  readonly timedOut = true;
  constructor(readonly method: string) {
    super(`RPC "${method}" timed out`);
    this.name = 'RpcTimeoutError';
  }
}

@injectable()
export class DaemonClient {
  private nextId = 1;

  constructor(
    @inject(UI_TYPES.UiSettings) private readonly settings: IUiSettings,
    /** 082 FR-027: nothing is sent to the component until its account is confirmed. Absent only in tests. */
    @inject(UI_TYPES.DaemonPeerGate) @optional() private readonly gate?: DaemonPeerGate,
  ) {}

  /**
   * Generic typed JSON-RPC call over the named pipe (002 / research D10). Used by
   * the `projects.*` and `workspace.*` bridges. Opens a short-lived connection
   * per call (matching the established 001 pattern), resolves with the `result`
   * payload, or rejects with a {@link DaemonRpcError} on a JSON-RPC error / a
   * plain Error on transport failure or timeout.
   */
  /**
   * @param timeoutMs Per-call timeout override. Defaults to the health-check
   *   `pingTimeoutMs`; the terminal attach path passes the much larger `attachTimeoutMs`
   *   so a slow-starting shell is not cut off by the ping budget (008 FR-004).
   */
  async call<TResult>(method: string, params: unknown = {}, timeoutMs?: number): Promise<TResult> {
    const peer = await this.gate?.check();
    if (peer === 'refused' || peer === 'unconfirmed') throw new PeerNotConfirmedError();
    return this.callUnchecked<TResult>(method, params, timeoutMs);
  }

  private callUnchecked<TResult>(method: string, params: unknown, timeoutMs?: number): Promise<TResult> {
    return new Promise<TResult>((resolve, reject) => {
      let settled = false;
      let buffer = '';
      const id = this.nextId++;
      const socket: Socket = connect(resolveIpcAddress(this.settings.pipeName));

      const finish = (run: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.removeAllListeners();
        socket.destroy();
        run();
      };

      // #860: when this process has itself been busy past the budget, Node runs the expired timer BEFORE it reads the
      // socket, so a reply the daemon already sent would be thrown away as a timeout. Waiting one turn of the loop
      // (`setImmediate` runs after the poll phase) lets a reply that is already here win.
      const timer = setTimeout(
        () => setImmediate(() => finish(() => reject(new RpcTimeoutError(method)))),
        timeoutMs ?? this.settings.pingTimeoutMs,
      );

      socket.setEncoding('utf8');
      socket.on('connect', () => {
        socket.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
      socket.on('data', (chunk: string) => {
        buffer += chunk;
        const newline = buffer.indexOf('\n');
        if (newline < 0) return;
        const line = buffer.slice(0, newline).trim();
        try {
          const response = JSON.parse(line) as JsonRpcResponse<TResult>;
          if ('result' in response) {
            finish(() => resolve(response.result));
          } else if ('error' in response) {
            const { code, message, data } = response.error;
            finish(() => reject(new DaemonRpcError(message, code, data)));
          } else {
            logCaught(`daemon-client: ${method} reply`, new Error(`invalid-response: ${sensitive('line', line.slice(0, 200))}`));
            finish(() => reject(new Error('invalid-response')));
          }
        } catch (error) {
          logCaught(`daemon-client: parse ${method} reply`, error);
          finish(() => reject(new Error('invalid-response')));
        }
      });
      socket.on('error', (error: NodeJS.ErrnoException) => {
        finish(() => reject(new Error(error.code ?? 'daemon-unreachable')));
      });
    });
  }

  async getStatus(): Promise<DaemonStatus> {
    const peer = await this.gate?.check();
    if (peer === 'refused' || peer === 'unconfirmed') return { available: false, reason: 'unconfirmed' };
    return new Promise<DaemonStatus>((resolve) => {
      let settled = false;
      let buffer = '';
      const socket: Socket = connect(resolveIpcAddress(this.settings.pipeName));

      const finish = (status: DaemonStatus): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.removeAllListeners();
        socket.destroy();
        resolve(status);
      };

      // A reply already here wins over the timer, as in `callUnchecked` (#860).
      const timer = setTimeout(
        () => setImmediate(() => finish({ available: false, reason: 'timeout' })),
        this.settings.pingTimeoutMs,
      );

      socket.setEncoding('utf8');

      socket.on('connect', () => {
        socket.write(
          `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: HEALTH_PING_METHOD, params: {} })}\n`,
        );
      });

      socket.on('data', (chunk: string) => {
        buffer += chunk;
        const newline = buffer.indexOf('\n');
        if (newline < 0) return;
        const line = buffer.slice(0, newline).trim();
        try {
          const response = JSON.parse(line) as JsonRpcResponse<HealthPongResult>;
          if ('result' in response && response.result?.status === 'ok') {
            finish({ available: true, ...response.result });
          } else if ('error' in response) {
            finish({ available: false, reason: response.error.message });
          } else {
            logCaught('daemon-client: health ping reply', new Error(`invalid-response: ${sensitive('line', line.slice(0, 200))}`));
            finish({ available: false, reason: 'invalid-response' });
          }
        } catch (error) {
          logCaught('daemon-client: parse health ping reply', error);
          finish({ available: false, reason: 'invalid-response' });
        }
      });

      socket.on('error', (error: NodeJS.ErrnoException) => {
        finish({ available: false, reason: error.code ?? 'daemon-unreachable' });
      });
    });
  }
}
