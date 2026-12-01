import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { skipUnlessLinux } from '@throng/core/testing';
import { PosixEndpointSecurity } from '@throng/platform-node';
import { ENDPOINT_SECURITY_CASES, type EndpointSecurityHarness } from '../../../platform/tests/unit/endpoint-security-contract.js';

// Layer: contract — the shared endpoint contract over a real socket in a real temp folder.
describe.skipIf(skipUnlessLinux('sockets and their modes are the Linux ones here'))('Linux EndpointSecurity', () => {
  const uid = process.getuid?.() ?? 0;
  const dir = mkdtempSync(join(tmpdir(), 'throng-ep-'));
  let count = 0;
  const harness: EndpointSecurityHarness = {
    current: () => new PosixEndpointSecurity(uid),
    other: () => new PosixEndpointSecurity(uid + 1),
    newAddress: () => join(dir, `e${++count}.sock`),
    cleanup: (address) => rmSync(address, { force: true }),
  };
  for (const { name, run } of ENDPOINT_SECURITY_CASES) it(name, () => run(harness));

  it('confirms its own socket even when a previous release left it open to the group, and not another account\u2019s', async () => {
    const { createServer } = await import('node:net');
    const { chmodSync } = await import('node:fs');
    const address = harness.newAddress();
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(address, resolve));
    try {
      chmodSync(address, 0o666);
      expect(await harness.current().confirmPeerIsCurrentUser(address)).toBe(true);
      expect(await harness.other().confirmPeerIsCurrentUser(address)).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      harness.cleanup(address);
    }
  });

  it('gives the process back its umask as soon as the listen call returns', async () => {
    const { createServer } = await import('node:net');
    const { listenOwnerOnly } = await import('@throng/core');
    const before = process.umask(0o022);
    const address = harness.newAddress();
    const server = createServer();
    try {
      listenOwnerOnly(harness.current(), server, address, () => undefined);
      expect(process.umask(0o022)).toBe(0o022); // already restored, before the event loop turned
    } finally {
      process.umask(before);
      await new Promise<void>((resolve) => server.close(() => resolve()));
      harness.cleanup(address);
    }
  });

  it('leaves the socket reachable by its owner alone', async () => {
    const { createServer } = await import('node:net');
    const { listenOwnerOnly } = await import('@throng/core');
    const address = harness.newAddress();
    const server = createServer();
    await new Promise<void>((resolve) => listenOwnerOnly(harness.current(), server, address, resolve));
    try {
      expect(statSync(address).mode & 0o077).toBe(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      harness.cleanup(address);
    }
  });
});
