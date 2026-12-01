import { logCaught, logExpected, resolveIpcAddress } from '@throng/core';
import type { DaemonPeerGate } from './daemon-peer-gate.js';
import { connect, type Socket } from 'node:net';
import { BrowserWindow } from 'electron';
import type { AttentionSignal } from '@throng/core';
import { broadcastToWindows } from './broadcast.js';
import type { TerminalOutputRoutes } from './terminal-output-routes.js';
import {
  TERMINAL_SUBSCRIBE_METHOD,
  TERMINAL_OUTPUT_NOTIFICATION,
  TERMINAL_EXIT_NOTIFICATION,
  TERMINAL_GRID_NOTIFICATION,
  TERMINAL_CWD_NOTIFICATION,
  TERMINAL_COMMAND_NOTIFICATION,
  TERMINAL_ATTENTION_NOTIFICATION,
  EXTERNAL_PROGRAMS_PROBLEM_NOTIFICATION,
  type ExternalProgramsProblemParams,
  type TerminalOutputNotification,
} from '@throng/ipc-contract';

/**
 * Long-lived daemon→UI events channel (005 Phase C). Holds one subscribed socket
 * to the daemon. `terminal.output` goes only to the windows showing that terminal (061 FR-001);
 * `terminal.exit`/`terminal.grid`/`terminal.cwd`/`terminal.command` go to every renderer window via
 * `webContents.send`. Every channel named here has a preload listener, and
 * `ipc-bridge-parity.test.ts` is what keeps that true (#279). Reconnects if the socket drops (e.g. a daemon
 * restart) so streaming resumes.
 */
export class DaemonEvents {
  private socket: Socket | null = null;
  private stopped = false;

  /**
   * 029 / #182 — the supervisor watching this socket.
   *
   * Optional so every existing construction site keeps working untouched: without one, this class
   * behaves exactly as it did, silently reconnecting forever.
   */
  /**
   * 057 — where attention goes. A `terminal.attention` notification is NOT broadcast to windows: the
   * renderer never sees the daemon, and main's AttentionService turns it into marks. `onConnected`
   * fires on every (re)connect so the producer config is pushed again to a restarted daemon.
   */
  constructor(
    private readonly pipeName: string,
    private readonly supervisor?: { onConnected(): void; onDisconnected(): void },
    private readonly attention?: { onSignal(signal: AttentionSignal): void; onConnected(): void },
    private readonly outputRoutes?: Pick<TerminalOutputRoutes, 'send' | 'viewsForSubscribe'>,
    /** 082 FR-027: the events socket is opened only once the component's account is confirmed. */
    private readonly gate?: Pick<DaemonPeerGate, 'check'>,
    /** 082 FR-014d: where a program the background component could not start is reported. */
    private readonly programs?: { reportRemote(problem: ExternalProgramsProblemParams): void },
  ) {}

  start(): void {
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    this.socket?.destroy();
    this.socket = null;
  }

  private open(): void {
    if (this.gate === undefined) return this.connectNow();
    void this.gate.check().then((state) => {
      if (this.stopped) return;
      // A refused peer is sent nothing; the supervisor sees a disconnect and retries, so a later confirmation recovers.
      if (state === 'refused' || state === 'unconfirmed') {
        this.supervisor?.onDisconnected();
        setTimeout(() => this.open(), 500);
        return;
      }
      this.connectNow();
    });
  }

  private connectNow(): void {
    const socket = connect(resolveIpcAddress(this.pipeName));
    this.socket = socket;
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('connect', () => {
      socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: TERMINAL_SUBSCRIBE_METHOD, params: { views: this.outputRoutes?.viewsForSubscribe() ?? [] } })}\n`);
      // 029 — a connected, subscribed events socket is the definition of "the daemon is usable".
      // It is also what cancels a grace still running from a previous close, so a blip the user
      // never noticed never becomes a notice.
      this.supervisor?.onConnected();
      this.attention?.onConnected();
    });
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      let nl = buffer.indexOf('\n');
      while (nl >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) this.dispatch(line);
        nl = buffer.indexOf('\n');
      }
    });
    socket.on('close', () => {
      this.socket = null;
      /*
       * 029 — this used to be the WHOLE story: retry in 500ms, forever, in silence. That silence is
       * exactly why a dead daemon left the app looking alive. The `stopped` guard keeps a
       * deliberate shutdown quiet, because closing throng is not a failure to report.
       */
      if (!this.stopped) {
        this.supervisor?.onDisconnected();
        setTimeout(() => this.open(), 500);
      }
    });
    socket.on('error', (error) => {
      // The socket closes next, and the supervisor logs that state change once (066); every retry
      // against a stopped daemon errors the same way, so this line is the detail, not the report.
      logExpected('daemon-events: events socket', 'the daemon is stopped or restarting; the supervisor reports the disconnect', error);
      socket.destroy();
    });
  }

  private dispatch(line: string): void {
    let msg: { method?: string; params?: unknown };
    try {
      msg = JSON.parse(line) as { method?: string; params?: unknown };
    } catch (error) {
      logCaught('daemon-events: parse notification', error);
      return;
    }
    if (msg.method === TERMINAL_ATTENTION_NOTIFICATION) {
      if (msg.params && typeof msg.params === 'object') this.attention?.onSignal(msg.params as AttentionSignal);
      return;
    }
    if (msg.method === EXTERNAL_PROGRAMS_PROBLEM_NOTIFICATION) {
      if (msg.params && typeof msg.params === 'object') this.programs?.reportRemote(msg.params as ExternalProgramsProblemParams);
      return;
    }
    if (msg.method === TERMINAL_OUTPUT_NOTIFICATION) {
      this.outputRoutes?.send(msg.params as TerminalOutputNotification);
      return;
    }
    const channel =
      msg.method === TERMINAL_EXIT_NOTIFICATION
        ? 'throng:terminal:exit'
        : msg.method === TERMINAL_GRID_NOTIFICATION
          ? 'throng:terminal:grid'
          : msg.method === TERMINAL_CWD_NOTIFICATION
            ? 'throng:terminal:cwd'
            : msg.method === TERMINAL_COMMAND_NOTIFICATION
              ? 'throng:terminal:command'
              : null;
    if (!channel) {
      // A message with no method is the reply to the subscribe call; a method this build does not
      // forward is a daemon newer than the UI, which is worth a line, not a notice.
      if (typeof msg.method === 'string') logCaught('daemon-events: dispatch notification', new Error(`unknown method ${msg.method}`));
      return;
    }
    broadcastToWindows(BrowserWindow.getAllWindows(), channel, msg.params);
  }
}
