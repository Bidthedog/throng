import { createServer, connect, type Server } from 'node:net';
import { EndpointAbsentError, listenOwnerOnly, type IEndpointSecurity } from '@throng/core';

/**
 * 082 FR-026, FR-027 — the contract every platform's `EndpointSecurity` answers: an endpoint made through it can be
 * served and reached by the current account, whoever serves an endpoint can be confirmed as that account, and a peer of
 * another identity, or an endpoint that is not there, is never confirmed. Each platform's `tests/contract/endpoint-security.test.ts`
 * registers these cases under its own `describe`.
 *
 * Layer: contract — a real endpoint on this machine; the other identity is simulated through the subject's own seam.
 */
export interface EndpointSecurityHarness {
  /** A subject that acts as the current account. */
  readonly current: () => IEndpointSecurity;
  /** A subject that sees every peer as another account's. */
  readonly other: () => IEndpointSecurity;
  /** An address nothing serves yet. */
  readonly newAddress: () => string;
  /** Called after each case, to remove what it made. */
  readonly cleanup: (address: string) => void;
}

export interface EndpointCase {
  readonly name: string;
  readonly run: (harness: EndpointSecurityHarness) => Promise<void>;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`IEndpointSecurity contract violation: ${message}`);
}

async function serve(security: IEndpointSecurity, address: string): Promise<Server> {
  const server = createServer((socket) => socket.end('hello\n'));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    listenOwnerOnly(security, server, address, resolve);
  });
  return server;
}

const close = (server: Server): Promise<void> => new Promise((resolve) => server.close(() => resolve()));

function reach(address: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(address);
    let text = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => (text += chunk));
    socket.on('end', () => resolve(text));
    socket.on('error', reject);
  });
}

export const ENDPOINT_SECURITY_CASES: readonly EndpointCase[] = [
  {
    name: 'an endpoint made owner-only is served, and reached by the same account',
    run: async (h) => {
      const address = h.newAddress();
      const server = await serve(h.current(), address);
      try {
        assert((await reach(address)) === 'hello\n', 'the owner reaches its own endpoint');
      } finally {
        await close(server);
        h.cleanup(address);
      }
    },
  },
  {
    name: 'the account serving an endpoint is confirmed as the current one',
    run: async (h) => {
      const address = h.newAddress();
      const server = await serve(h.current(), address);
      try {
        assert((await h.current().confirmPeerIsCurrentUser(address)) === true, 'its own endpoint is confirmed');
      } finally {
        await close(server);
        h.cleanup(address);
      }
    },
  },
  {
    name: 'a peer of another identity is not confirmed',
    run: async (h) => {
      const address = h.newAddress();
      const server = await serve(h.current(), address);
      try {
        assert((await h.other().confirmPeerIsCurrentUser(address)) === false, 'another identity is refused');
      } finally {
        await close(server);
        h.cleanup(address);
      }
    },
  },
  {
    name: 'an endpoint nothing serves is not confirmed',
    run: async (h) => {
      const address = h.newAddress();
      // `false`, or a rejection that says nothing is there (Windows learns absence only this way); never `true`.
      const answer = await h.current().confirmPeerIsCurrentUser(address).catch((error: unknown) => {
        assert(error instanceof EndpointAbsentError, `only an absent endpoint may reject, not ${String(error)}`);
        return 'absent' as const;
      });
      assert(answer === false || answer === 'absent', 'nothing there cannot be confirmed');
      h.cleanup(address);
    },
  },
];
