import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { skipUnlessMacos } from '@throng/core/testing';
import { PosixEndpointSecurity } from '@throng/platform-node';
import { ENDPOINT_SECURITY_CASES, type EndpointSecurityHarness } from '../../../platform/tests/unit/endpoint-security-contract.js';

// Layer: contract — the shared endpoint contract over a real socket in a real temp folder.
describe.skipIf(skipUnlessMacos('sockets and their modes are the macOS ones here'))('macOS EndpointSecurity', () => {
  const uid = process.getuid?.() ?? 0;
  // A short folder: a socket path is limited to about 100 bytes on macOS.
  const dir = mkdtempSync(join(tmpdir(), 'tep-'));
  let count = 0;
  const harness: EndpointSecurityHarness = {
    current: () => new PosixEndpointSecurity(uid),
    other: () => new PosixEndpointSecurity(uid + 1),
    newAddress: () => join(dir, `e${++count}.sock`),
    cleanup: (address) => rmSync(address, { force: true }),
  };
  for (const { name, run } of ENDPOINT_SECURITY_CASES) it(name, () => run(harness));
});
