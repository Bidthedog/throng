/**
 * 082 FR-038 — when throng relaunches the terminal host, it reads the new host's first message on a fresh buffer: a half
 * message the previous host left unfinished does not spoil it, so the new host is identified and listed.
 *
 * Layer: unit — the host over a local socket the test serves; no shell and no elevation are involved.
 */
import { createServer, type Server, type Socket } from 'node:net';
import process from 'node:process';
import { resolveIpcAddress } from '@throng/core';
import { afterEach, describe, expect, it } from 'vitest';
import { PtyAgentHost } from '../../src/pty-agent-host.js';

let seq = 0;
const uniquePipe = (): string => `\\\\.\\pipe\\throng-test-reconnect-${process.pid}-${Date.now()}-${(seq += 1)}`;
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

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

describe('a relaunched terminal host', () => {
  it('is identified from its first message even when the last host left a half message', async () => {
    const pipe = uniquePipe();
    const sockets: Socket[] = [];
    const server = createServer((sock) => {
      sockets.push(sock);
      sock.setEncoding('utf8');
      sock.on('error', () => undefined);
      // The first host dies in the middle of a message; the second says who it is, whole.
      if (sockets.length === 1) sock.write('{"ev":"ready","pi');
      else sock.write('{"ev":"ready","pid":4242}\n');
    });
    servers.push(server);
    await new Promise<void>((resolve, reject) => {
      server.on('error', reject);
      server.listen(resolveIpcAddress(pipe), resolve);
    });

    const host = new PtyAgentHost(pipe, () => undefined, { connectMs: 3_000, readyMs: 3_000 });
    hosts.push(host);
    await until(() => sockets.length === 1, 2_000);
    await delay(100); // the half message has arrived
    sockets[0]!.destroy(); // the previous host goes away

    await until(() => host.agentPid() === 4242, 4_000);
    expect(host.agentPid()).toBe(4242);
  });
});
