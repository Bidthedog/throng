/**
 * 082 FR-030, US4-AC4 — the terminal host admits only a hello carrying the secret handed to it at launch, which only the
 * starting component holds. A process that merely knows the daemon's pid does not.
 *
 * Layer: unit — the gate over fake connections.
 */
import { EventEmitter } from 'node:events';
import type { Socket } from 'node:net';
import { describe, expect, it } from 'vitest';
import { PassThrough } from 'node:stream';
import { readFileSync } from 'node:fs';
import { AgentClientGate, readLaunchSecret } from '../../src/pty-agent-connection.js';

function fakeSocket(): Socket & { destroyedNow: boolean } {
  const s = new EventEmitter() as unknown as Socket & { destroyedNow: boolean };
  s.destroyedNow = false;
  (s as unknown as { destroy: () => void }).destroy = () => {
    s.destroyedNow = true;
    (s as unknown as { destroyed: boolean }).destroyed = true;
  };
  return s;
}

describe('the hello secret', () => {
  it('admits a hello with the right pid and secret', () => {
    const gate = new AgentClientGate(10, () => undefined, 5000, 'sekrit');
    const c = fakeSocket();
    expect(gate.verifyHello(c, { op: 'hello', daemonPid: 10, secret: 'sekrit' })).toBe(true);
    expect(c.destroyedNow).toBe(false);
  });

  it('closes a hello that knows the pid but not the secret', () => {
    const gate = new AgentClientGate(10, () => undefined, 5000, 'sekrit');
    for (const hello of [{ op: 'hello', daemonPid: 10 }, { op: 'hello', daemonPid: 10, secret: 'guess' }]) {
      const c = fakeSocket();
      expect(gate.verifyHello(c, hello)).toBe(false);
      expect(c.destroyedNow).toBe(true);
    }
  });

  it('is set after the gate is made, before the host listens', () => {
    const gate = new AgentClientGate(10, () => undefined);
    gate.setSecret('late');
    const c = fakeSocket();
    expect(gate.verifyHello(c, { op: 'hello', daemonPid: 10 })).toBe(false);
  });
});

describe('the launch secret travels on stdin only (082 FR-030)', () => {
  it('is the first line the starting component writes, then the stream closes', async () => {
    const stdin = new PassThrough();
    const got = readLaunchSecret(stdin, 1000);
    stdin.end('abc123\n');
    expect(await got).toBe('abc123');
  });

  it('is null when nothing arrives', async () => {
    expect(await readLaunchSecret(new PassThrough(), 30)).toBeNull();
    const closed = new PassThrough();
    closed.end();
    expect(await readLaunchSecret(closed, 1000)).toBeNull();
  });

  it('is in neither the host\u2019s argv nor its environment: the launch hands it to stdin and nothing else', () => {
    const root = readFileSync(new URL('../../src/composition-root.ts', import.meta.url), 'utf8');
    const spawnCall = /spawn\(process\.execPath, agentArgs, \{[\s\S]*?\}\);/.exec(root)?.[0] ?? '';
    expect(spawnCall).not.toBe('');
    expect(spawnCall).toMatch(/stdio: \['pipe'/);
    expect(spawnCall).not.toMatch(/\benv\b/);
    const agentArgs = /const agentArgs = (\[[^\]]*\]);/.exec(root)?.[1] ?? '';
    expect(agentArgs).not.toMatch(/secret/i);
    expect(root).toMatch(/child\.stdin\?\.end\(`\$\{secret\}/);
    expect(root).not.toMatch(/THRONG_[A-Z_]*SECRET/);
  });
});
