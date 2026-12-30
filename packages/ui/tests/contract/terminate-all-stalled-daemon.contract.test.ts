/**
 * Terminate all while the daemon is not answering: every end still reaches it, so a daemon that was only stalled ends
 * the terminals once it goes on.
 *
 * Layer: contract — the claim is what the real client puts on a real socket while its observer calls the daemon
 * unreachable; no daemon process is involved.
 */
import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveIpcAddress } from '@throng/core';
import { DaemonClient } from '../../src/main/daemon-client.js';
import { endTerminalsThrough, terminateSteps } from '../../src/main/terminate-steps.js';

const PIPE = `\\\\.\\pipe\\throng-contract-terminate-${process.pid}`;
let server: Server | undefined;
afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())));

describe('Terminate all while the daemon cannot be reached', () => {
  it('sends the end of each project, and of the rest', async () => {
    const received: unknown[] = [];
    server = createServer((socket) => {
      socket.setEncoding('utf8');
      socket.on('data', (chunk: string) => {
        const { id, method, params } = JSON.parse(chunk.trim()) as { id: number; method: string; params: unknown };
        received.push([method, params]);
        socket.write(`${JSON.stringify({ jsonrpc: '2.0', id, result: {} })}\n`);
      });
    });
    await new Promise<void>((done) => server?.listen(resolveIpcAddress(PIPE), done));
    const daemon = new DaemonClient({ pipeName: PIPE, window: { width: 1, height: 1 }, pingTimeoutMs: 1000, attachTimeoutMs: 1000 } as never);
    daemon.observe({ sent: () => 0, settled: () => {}, refuses: () => true });

    const outcomes: unknown[] = [];
    for (const step of terminateSteps([{ projectId: 'a' }, { projectId: 'b' }], endTerminalsThrough(daemon))) {
      outcomes.push(await step.run(new AbortController().signal).then(() => 'sent', (error: Error) => error.message));
    }

    expect(outcomes).toEqual(['sent', 'sent', 'sent']);
    expect(received).toEqual([
      ['terminal.killAll', { projectId: 'a', escalate: true }],
      ['terminal.killAll', { projectId: 'b', escalate: true }],
      ['terminal.killAll', { escalate: true }],
    ]);
  });
});
