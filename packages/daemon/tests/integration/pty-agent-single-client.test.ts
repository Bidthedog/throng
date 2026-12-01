/**
 * 082 FR-030, SC-013 — the elevated terminal host serves only the component that started it: a second connection is
 * closed unserved, a connection that does not open with the starting component's hello is closed, and nothing is sent to
 * either.
 *
 * Layer: integration — real sockets between a server using the host's gate and real clients, which is the behaviour the
 * guarantee is about; no unit double can show what a peer actually receives.
 */
import { createServer, connect, type Server, type Socket } from 'node:net';
import { rmSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { socketDir, socketIn } from '../../../platform-node/tests/support/test-sockets.js';
import { AgentClientGate, daemonPidOfAgentPipe } from '../../src/pty-agent-connection.js';

let dir: string;
let server: Server;
let address: string;
let sent: string[];
const clients: Socket[] = [];

/** A host that does what the agent does with the gate: send `ready` once a client has said hello. */
async function startHost(daemonPid: number | null, helloWindowMs = 5000): Promise<void> {
  const gate = new AgentClientGate(daemonPid, (m) => sent.push(`log:${m}`), helloWindowMs);
  server = createServer((connection) => {
    if (!gate.admit(connection)) return;
    connection.setEncoding('utf8');
    let buffer = '';
    connection.on('data', (chunk: string) => {
      buffer += chunk;
      const nl = buffer.indexOf('\n');
      if (nl < 0 || gate.isProved(connection)) return;
      const first = JSON.parse(buffer.slice(0, nl)) as unknown;
      if (gate.verifyHello(connection, first)) connection.write('{"ev":"ready"}\n');
    });
    connection.on('error', () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(address, resolve));
}

function open(): { socket: Socket; received: () => string; closed: Promise<void> } {
  const socket = connect(address);
  clients.push(socket);
  let text = '';
  socket.setEncoding('utf8');
  socket.on('data', (c: string) => (text += c));
  socket.on('error', () => undefined);
  const closed = new Promise<void>((resolve) => socket.on('close', () => resolve()));
  return { socket, received: () => text, closed };
}

const connected = (s: Socket): Promise<void> => new Promise((resolve) => (s.connecting ? s.once('connect', resolve) : resolve()));
const settle = (ms = 80): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  dir = socketDir('throng-agent-');
  address = socketIn(dir, 'agent.sock');
  sent = [];
});
afterEach(async () => {
  for (const c of clients.splice(0)) c.destroy();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(dir, { recursive: true, force: true });
});

describe('the terminal host’s one client', () => {
  it('serves the component that started it, once it has said hello', async () => {
    await startHost(4242);
    const daemon = open();
    await connected(daemon.socket);
    daemon.socket.write('{"op":"hello","daemonPid":4242}\n');
    await settle();
    expect(daemon.received()).toBe('{"ev":"ready"}\n');
  });

  it('sends nothing to a connection until it has said hello', async () => {
    await startHost(4242);
    const quiet = open();
    await connected(quiet.socket);
    await settle();
    expect(quiet.received()).toBe('');
  });

  it('closes a connection whose hello names another component, sending it nothing', async () => {
    await startHost(4242);
    const other = open();
    await connected(other.socket);
    other.socket.write('{"op":"hello","daemonPid":1}\n');
    await other.closed;
    expect(other.received()).toBe('');
  });

  it('closes a connection that opens with any other command', async () => {
    await startHost(4242);
    const other = open();
    await connected(other.socket);
    other.socket.write('{"op":"start","key":"k"}\n');
    await other.closed;
    expect(other.received()).toBe('');
  });

  it('refuses a second connection while the first is held, and keeps serving the first', async () => {
    await startHost(4242);
    const daemon = open();
    await connected(daemon.socket);
    daemon.socket.write('{"op":"hello","daemonPid":4242}\n');
    await settle();
    const intruder = open();
    await connected(intruder.socket);
    intruder.socket.write('{"op":"hello","daemonPid":4242}\n');
    await intruder.closed;
    expect(intruder.received()).toBe('');
    expect(daemon.socket.destroyed).toBe(false);
  });

  it('closes a connection that never says hello, so it cannot hold the place', async () => {
    await startHost(4242, 40);
    const idle = open();
    await idle.closed;
    expect(idle.received()).toBe('');
  });

  it('reads the starting component from the pipe name', () => {
    expect(daemonPidOfAgentPipe('\\\\.\\pipe\\throng.ptyagent.4242.ab12cd34')).toBe(4242);
    expect(daemonPidOfAgentPipe('somewhere-else')).toBeNull();
  });
});
