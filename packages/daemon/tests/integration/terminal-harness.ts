/**
 * Shared helpers for the terminal daemon integration tests (005 Phase C). NOT a
 * test file (no `.test.ts`). Spins up a real IpcServer wired to the real
 * TerminalService (node-pty) + events publisher over a unique named pipe, and
 * provides RPC + events-socket clients.
 */
import { connect, type Socket } from 'node:net';
import process from 'node:process';
import { resolveIpcAddress, type IExternalProgramResolver } from '@throng/core';
import { detectedPrograms } from '@throng/core/testing';
import { selectPlatform, type PlatformServices } from '@throng/platform';
import { IpcServer } from '../../src/ipc-server.js';
import { RpcRouter } from '../../src/rpc-router.js';
import { TerminalEvents } from '../../src/terminal-events.js';
import { TerminalLockManager } from '../../src/terminal-lock-manager.js';
import { TerminalService } from '../../src/terminal-service.js';

/** The shell these tests drive: `cmd` on Windows, as they have always used, and `bash` on Linux (062 FR-045). */
export const CMD = process.platform === 'win32' ? (process.env.ComSpec ?? 'cmd.exe') : '/bin/bash';

/**
 * A command that keeps the terminal busy for about `seconds`, whose typed line contains `127.0.0.1`.
 * The comment keeps that true on Linux, where `ping` needs a capability a sandbox may not grant.
 */
export const busyCommand = (seconds: number): string =>
  process.platform === 'win32' ? `ping -n ${seconds} 127.0.0.1` : `sleep ${seconds} # 127.0.0.1`;

export interface TerminalDaemon {
  pipeName: string;
  events: TerminalEvents;
  service: TerminalService;
  lockManager: TerminalLockManager;
  router: RpcRouter;
  server: IpcServer;
  stop(): Promise<void>;
}

/**
 * The programs this machine has, confirmed as a user's settings confirm them (082 FR-014). Without them the pty host
 * starts no `taskkill` or `powershell`, so no terminal could be ended or its process tree read.
 */
export const PROGRAMS: IExternalProgramResolver = detectedPrograms(selectPlatform(process.platform).programDetection());

/** This platform's services, built with {@link PROGRAMS}. */
export const testPlatform = (): PlatformServices => selectPlatform(process.platform, PROGRAMS);

let counter = 0;

export async function startTerminalDaemon(opts: { elevated?: boolean } = {}): Promise<TerminalDaemon> {
  counter += 1;
  const pipeName = `\\\\.\\pipe\\throng-term-${process.pid}-${counter}`;
  const platform = testPlatform();
  const events = new TerminalEvents();
  const lockManager = new TerminalLockManager(platform.directoryLock());
  const elevation = { isElevated: () => opts.elevated === true };
  const service = new TerminalService(platform.ptyHost(), events, lockManager, elevation);
  const router = new RpcRouter();
  service.register(router);
  const server = new IpcServer({ pipeName }, router, events);
  await server.start();
  // Stops as the daemon does (`main.ts`): every terminal ended, and its end awaited (051 FR-015),
  // before the server goes — so a test's directory is free to remove the moment `stop` resolves.
  const stop = async (): Promise<void> => {
    await service.shutdown();
    await server.stop();
  };
  return { pipeName, events, service, lockManager, router, server, stop };
}

let rpcId = 0;

/** One request/response RPC over a short-lived socket. */
export function rpcCall(pipeName: string, method: string, params: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    const socket = connect(resolveIpcAddress(pipeName));
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('connect', () => {
      rpcId += 1;
      socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: rpcId, method, params })}\n`);
    });
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      const nl = buffer.indexOf('\n');
      if (nl < 0) return;
      try {
        resolve(JSON.parse(buffer.slice(0, nl)));
      } catch (error) {
        reject(error);
      } finally {
        socket.end();
      }
    });
    socket.on('error', reject);
  });
}

export interface EventsSocket {
  /** Each frame with the time it arrived (051 FR-021 measures the gaps between them). */
  notifications: Array<{ method: string; params: any; at: number }>;
  close(): void;
}

/** A long-lived events socket: subscribes, then accumulates notification frames. */
export function openEventsSocket(pipeName: string, params: object = {}): Promise<EventsSocket> {
  return new Promise((resolve, reject) => {
    const socket: Socket = connect(resolveIpcAddress(pipeName));
    const notifications: Array<{ method: string; params: any; at: number }> = [];
    let buffer = '';
    let resolved = false;
    socket.setEncoding('utf8');
    socket.on('connect', () =>
      socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'terminal.subscribe', params })}\n`),
    );
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      let nl = buffer.indexOf('\n');
      while (nl >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (line) {
          try {
            const msg = JSON.parse(line) as { id?: number; result?: unknown; method?: string; params?: unknown };
            if (msg.method) {
              notifications.push({ method: msg.method, params: msg.params, at: Date.now() });
            } else if (!resolved && msg.result) {
              resolved = true;
              resolve({ notifications, close: () => socket.end() });
            }
          } catch {
            /* ignore non-JSON */
          }
        }
        nl = buffer.indexOf('\n');
      }
    });
    socket.on('error', reject);
  });
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Wait for a condition, and FAIL LOUDLY if it never arrives.
 *
 * ══ WHY THIS THROWS RATHER THAN RETURNING FALSE ══
 *
 * It used to return `false` on expiry, and most call sites discarded the result — so a wait that
 * gave up was indistinguishable from one that succeeded, and the test carried on with a precondition
 * that had never held. The failure then surfaced somewhere further down, as an assertion about
 * behaviour that was actually correct.
 *
 * Measured: `terminal-reattach.integration.test.ts` waited for the daemon to classify a session as
 * busy, gave up silently, and then failed with
 *
 *     AssertionError: expected [ 'idle1', 'busy1' ] to not include 'busy1'
 *
 * which reads as "closeIdle closed a busy session" — a serious-sounding daemon defect. The daemon
 * was right: nothing had made that session busy yet. An hour could be spent in the wrong file.
 *
 * No caller wants `false`: every site that binds the result asserts `.toBe(true)`. So expiry is
 * always a failure, and it now says so at the moment it happens, naming what it was waiting for.
 */
export async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 8000,
  what = 'a condition',
): Promise<true> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return true;
    await sleep(25);
  }
  throw new Error(`timed out after ${timeoutMs}ms waiting for ${what}`);
}
