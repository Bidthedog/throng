/**
 * 082 FR-036 — a terminal reported as failed to start never starts later: nothing queued for it, whether its launch, its
 * input or its resize, reaches any terminal host that connects after the failure.
 *
 * Layer: integration — the host, a real local socket and the retry-after-lapse path; the queue is only observable by what
 * a host that connects later receives.
 */
import { createServer, type Server, type Socket } from 'node:net';
import process from 'node:process';
import { resolveIpcAddress } from '@throng/core';
import { afterEach, describe, expect, it } from 'vitest';
import { PtyAgentHost } from '../../src/pty-agent-host.js';
import type { AgentCommand } from '../../src/pty-agent-protocol.js';

let seq = 0;
const uniquePipe = (): string => `\\\\.\\pipe\\throng-test-lapse-${process.pid}-${Date.now()}-${(seq += 1)}`;
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const opts = { file: 'cmd.exe', args: [] as string[], cwd: 'C:\\', cols: 80, rows: 24 };
const SHORT_CONNECT_MS = 100;

async function until(condition: () => boolean, ms: number): Promise<void> {
  const start = Date.now();
  while (!condition() && Date.now() - start < ms) await delay(20);
}

const servers: Server[] = [];
const hosts: PtyAgentHost[] = [];
afterEach(async () => {
  for (const h of hosts.splice(0)) await h.dispose();
  for (const s of servers.splice(0)) s.close();
});

describe('after a connect lapse', () => {
  it('sends nothing for a terminal that was reported failed, whichever host connects later', async () => {
    const pipe = uniquePipe();
    const host = new PtyAgentHost(pipe, () => undefined, { connectMs: SHORT_CONNECT_MS, readyMs: 5_000 });
    hosts.push(host);

    const failed = host.start(opts);
    const exits: unknown[] = [];
    host.onExit(failed, (e) => exits.push(e));
    await until(() => exits.length > 0, 2_000);
    expect(exits).toHaveLength(1); // reported as failed
    // Input and resize raised after the failure are not queued either.
    host.write(failed, 'echo late\r');
    host.resize(failed, 100, 30);

    const received: AgentCommand[] = [];
    const server = createServer((sock: Socket) => {
      sock.setEncoding('utf8');
      sock.on('error', () => undefined);
      let buffer = '';
      sock.on('data', (chunk: string) => {
        buffer += chunk;
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          if (line) received.push(JSON.parse(line) as AgentCommand);
        }
      });
    });
    servers.push(server);
    await new Promise<void>((resolve, reject) => {
      server.on('error', reject);
      server.listen(resolveIpcAddress(pipe), resolve);
    });

    // A later terminal is the deliberate retry; it connects, and what was queued is delivered.
    const next = host.start(opts);
    await until(() => received.some((c) => c.op === 'start'), 3_000);
    await delay(200);

    const keyed = received.filter((c): c is Extract<AgentCommand, { key: number }> => 'key' in c);
    expect(keyed.some((c) => c.key === next.pid && c.op === 'start')).toBe(true);
    expect(keyed.filter((c) => c.key === failed.pid)).toEqual([]);
  });
});
