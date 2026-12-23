/**
 * #860 — a daemon call made while a process is briefly stalled.
 *
 * Expanding a collapsed category a minute after launch failed with `RPC
 * "projects.categories.setMinimised" timed out`, and the same click a moment later worked. Two
 * things in UI main turned one brief stall into that error, and both are measured here against a
 * real socket:
 *
 *   - the renderer's daemon call (`throng:rpc`) gave up after ONE attempt, so a daemon that was busy
 *     for a moment failed the user's click outright;
 *   - a reply the daemon had already sent was discarded when UI main itself had been busy past the
 *     budget, because Node runs an expired timer before it reads the socket.
 *
 * Layer: contract — the claim is about a real `connect()` and Node's event-loop ordering against a
 * real pipe server; no window, Electron or daemon process is involved.
 */
import { createServer, type Server } from 'node:net';
import { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveIpcAddress } from '@throng/core';
import { DaemonClient } from '../../src/main/daemon-client.js';
import { DaemonLinkMonitor } from '../../src/main/daemon-link-monitor.js';
import { invokeDaemon } from '../../src/main/daemon-invoke.js';

const BUDGET_MS = 150;

function clientFor(pipeName: string): DaemonClient {
  return new DaemonClient({
    pipeName,
    window: { width: 1, height: 1 },
    pingTimeoutMs: BUDGET_MS,
    attachTimeoutMs: BUDGET_MS,
  } as never);
}

const servers: Server[] = [];
const workers: Worker[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  for (const worker of workers.splice(0)) await worker.terminate();
});

/** A pipe server whose `nth` request (1-based) is answered after `delayFor(nth)` ms. */
async function servingWithDelays(pipeName: string, delayFor: (nth: number) => number): Promise<{ requests: () => number }> {
  let count = 0;
  const server = createServer((socket) => {
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      const nth = ++count;
      const { id } = JSON.parse(chunk.trim()) as { id: number };
      const reply = `${JSON.stringify({ jsonrpc: '2.0', id, result: { category: { id: 'c1', minimised: false } } })}\n`;
      setTimeout(() => {
        if (!socket.destroyed) socket.write(reply);
      }, delayFor(nth));
    });
    socket.on('error', () => {
      /* the client destroys its socket once it has given up; that is not a server fault */
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(resolveIpcAddress(pipeName), resolve));
  return { requests: () => count };
}

describe('a category change while the daemon is briefly busy', () => {
  const PIPE = `\\\\.\\pipe\\throng-contract-busy-${process.pid}`;

  it('succeeds when the daemon answers the second attempt in time', async () => {
    // The first answer comes well past the budget (the stall); the second is prompt.
    const server = await servingWithDelays(PIPE, (nth) => (nth === 1 ? BUDGET_MS * 4 : 0));

    const envelope = await invokeDaemon(clientFor(PIPE), 'projects.categories.setMinimised', { id: 'c1', minimised: false });

    expect(envelope).toEqual({ ok: true, result: { category: { id: 'c1', minimised: false } } });
    expect(server.requests()).toBe(2);
  });

  it('fails after the second attempt also times out, having tried exactly twice', async () => {
    const server = await servingWithDelays(PIPE, () => BUDGET_MS * 4);

    const envelope = await invokeDaemon(clientFor(PIPE), 'projects.categories.setMinimised', { id: 'c1', minimised: true });

    expect(envelope.ok).toBe(false);
    expect(server.requests()).toBe(2);
  });

  /** A client watched as the app watches it, and every link the windows were told. */
  function watched(): { client: DaemonClient; told: string[] } {
    const told: string[] = [];
    const client = clientFor(PIPE);
    client.observe(new DaemonLinkMonitor({ status: () => 'running', broadcast: (s) => told.push(s.link), heartbeat: async () => ({}) }));
    return { client, told };
  }

  it('is still sent a second time with the daemon’s link watched, which never turns red for the one stall', async () => {
    await servingWithDelays(PIPE, (nth) => (nth === 1 ? BUDGET_MS * 4 : 0));
    const { client, told } = watched();

    const envelope = await invokeDaemon(client, 'projects.categories.setMinimised', { id: 'c1', minimised: false });

    expect(envelope.ok).toBe(true);
    expect(told).not.toContain('unreachable');
  });

  it('is sent a second time though another call in the same stall turned the link red', async () => {
    const server = await servingWithDelays(PIPE, (nth) => (nth <= 2 ? BUDGET_MS * 4 : 0));
    const { client, told } = watched();
    const other = client.call('projects.reorder', {}).catch(() => 'timed out');

    const envelope = await invokeDaemon(client, 'projects.categories.setMinimised', { id: 'c1', minimised: false });

    expect(await other).toBe('timed out');
    expect(told).toContain('unreachable');
    expect(envelope.ok).toBe(true);
    expect(server.requests()).toBe(3);
  });

  it('refuses an ordinary call while the link is red, and still sends one that ends something', async () => {
    const server = await servingWithDelays(PIPE, (nth) => (nth === 1 ? BUDGET_MS * 4 : 0));
    const { client } = watched();
    await client.call('projects.reorder', {}).catch(() => undefined);

    await expect(client.call('projects.list')).rejects.toThrow('daemon-unreachable');
    expect(server.requests()).toBe(1);
    await expect(client.call('terminal.detach', { panelId: 'p' }, undefined, { evenWhenDown: true })).resolves.toBeDefined();
    expect(server.requests()).toBe(2);
  });

  it('never repeats a call that is not safe to send twice', async () => {
    // Creating a category twice would make two categories; one timed-out attempt is reported as it is.
    const server = await servingWithDelays(PIPE, () => BUDGET_MS * 4);

    const envelope = await invokeDaemon(clientFor(PIPE), 'projects.categories.create', { name: 'Work' });

    expect(envelope.ok).toBe(false);
    expect(server.requests()).toBe(1);
  });

  it.each(['projects.reorder', 'projects.categories.reorder', 'subworkspace.reorder'])(
    'never repeats %s, so an older order cannot land after the next drag',
    async (method) => {
      const server = await servingWithDelays(PIPE, () => BUDGET_MS * 4);

      const envelope = await invokeDaemon(clientFor(PIPE), method, { orderedIds: ['a', 'b'] });

      expect(envelope.ok).toBe(false);
      expect(server.requests()).toBe(1);
    },
  );
});

/*
 * The server runs on its own thread, so it can answer while the test's own thread — standing in for
 * UI main — is blocked. `signal[0]` is set to 1 once the reply has been written.
 */
const WORKER_SOURCE = `
const { createServer } = require('node:net');
const { parentPort, workerData } = require('node:worker_threads');
const signal = new Int32Array(workerData.signal);
let socket;
let pending;
createServer((s) => {
  socket = s;
  s.setEncoding('utf8');
  s.on('data', (chunk) => {
    pending = JSON.parse(chunk.trim()).id;
    parentPort.postMessage('received');
  });
  s.on('error', () => {});
}).listen(workerData.address, () => parentPort.postMessage('listening'));
parentPort.on('message', () => {
  socket.write(JSON.stringify({ jsonrpc: '2.0', id: pending, result: { ok: true } }) + '\\n', () => {
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0);
  });
});
`;

describe('a reply that arrived while UI main was busy', () => {
  const PIPE = `\\\\.\\pipe\\throng-contract-main-busy-${process.pid}`;

  it('is taken, not reported as a timeout', async () => {
    const signal = new Int32Array(new SharedArrayBuffer(4));
    const worker = new Worker(WORKER_SOURCE, { eval: true, workerData: { address: resolveIpcAddress(PIPE), signal: signal.buffer } });
    workers.push(worker);
    const next = (): Promise<string> => new Promise((resolve) => worker.once('message', (m: string) => resolve(m)));
    await next(); // listening

    const started = performance.now();
    const received = next();
    const call = clientFor(PIPE).call<{ ok: boolean }>('health.ping');
    await received; // the server has the request

    // UI main is busy for longer than the budget, and the daemon's reply arrives in the middle of it.
    setImmediate(() => {
      worker.postMessage('reply');
      Atomics.wait(signal, 0, 0, 5_000);
      while (performance.now() - started < BUDGET_MS * 2) {
        /* blocked */
      }
    });

    await expect(call).resolves.toEqual({ ok: true });
  });
});
