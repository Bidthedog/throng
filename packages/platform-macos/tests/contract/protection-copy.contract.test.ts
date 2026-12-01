import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import { runProtectionCopyContract, skipUnlessMacos } from '@throng/core/testing';
import { NodeProtectionCopy } from '@throng/platform-node';

/**
 * The shared protection-copy contract, run on macOS (082 FR-090, FR-090a; contracts/platform-seams.md).
 *
 * Layer: contract — the permission bits are those of real files in a real temp folder.
 */
describe.skipIf(skipUnlessMacos('the macOS protection copy reads and sets real file protection'))('IProtectionCopy on macOS', () => {
  const dir = mkdtempSync(join(tmpdir(), 'throng-protection-contract-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name: string, mode?: number): string => {
    const path = join(dir, name);
    writeFileSync(path, 'x');
    if (mode !== undefined) chmodSync(path, mode);
    return path;
  };

  it('meets the shared contract', async () => {
    await runProtectionCopyContract({
      make: () => new NodeProtectionCopy({ resolve: (id: string) => ({ kind: 'ok' as const, path: id }), searchSkips: () => ({ launchDir: '', projectRoots: [] }) }),
      existing: () => file('existing', 0o640),
      replacement: () => file('replacement', 0o600),
      missing: () => join(dir, 'missing'),
      modeOf: (path) => statSync(path).mode & 0o7777,
    });
  });
});
