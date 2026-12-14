/**
 * #880 — an elevated background component starts "run as admin" terminals on request, so its endpoint admits only what
 * runs elevated. Made for the user alone, it let a normal-rights process of the same account in, and that process could
 * start an administrator terminal with no UAC prompt. The Windows access list each option makes is the platform's contract
 * test (`endpoint-security.test.ts`); this pins which option the component asks for.
 *
 * Layer: unit — the server resolved through the container with the component's own tokens, over a security seam that
 * records what it was asked for and refuses, so nothing listens.
 */
import 'reflect-metadata';
import { Container } from 'inversify';
import { describe, expect, it } from 'vitest';
import type { EndpointOptions, IElevationState, IEndpointSecurity } from '@throng/core';
import { IpcServer } from '../../src/ipc-server.js';
import { RpcRouter } from '../../src/rpc-router.js';
import { TerminalEvents } from '../../src/terminal-events.js';
import { DAEMON_TYPES } from '../../src/tokens.js';

/** What the server asked the security seam for, once it tried to listen. */
async function askedFor(elevated: boolean | undefined): Promise<EndpointOptions | undefined> {
  const asked: (EndpointOptions | undefined)[] = [];
  const security: IEndpointSecurity = {
    createOwnerOnly: (_address, options) => {
      asked.push(options);
      return {
        begin: () => {
          throw new Error('recorded; not listening');
        },
        end: () => undefined,
      };
    },
    confirmPeerIsCurrentUser: () => Promise.resolve(true),
  };
  const container = new Container();
  // A path no socket is at: the stale-socket sweep finds nothing, and the refusal above stops the listen.
  container.bind(DAEMON_TYPES.DaemonSettings).toConstantValue({ pipeName: '/nonexistent-throng-880/daemon.sock' });
  container.bind(DAEMON_TYPES.RpcRouter).toConstantValue(new RpcRouter());
  container.bind(DAEMON_TYPES.TerminalEvents).toConstantValue(new TerminalEvents());
  container.bind(DAEMON_TYPES.EndpointSecurity).toConstantValue(security);
  if (elevated !== undefined) container.bind<IElevationState>(DAEMON_TYPES.Elevation).toConstantValue({ isElevated: () => elevated });
  container.bind(DAEMON_TYPES.IpcServer).to(IpcServer);
  await expect(container.get<IpcServer>(DAEMON_TYPES.IpcServer).start()).rejects.toThrow('recorded; not listening');
  expect(asked).toHaveLength(1);
  return asked[0];
}

describe('the background component endpoint', () => {
  it('admits elevated clients only when the component runs elevated', async () => {
    expect((await askedFor(true))?.elevatedClientsOnly).toBe(true);
  });

  it('admits the current account when the component runs at normal rights', async () => {
    expect((await askedFor(false))?.elevatedClientsOnly).toBe(false);
  });

  it('admits the current account when no elevation is known', async () => {
    expect((await askedFor(undefined))?.elevatedClientsOnly).toBe(false);
  });
});
