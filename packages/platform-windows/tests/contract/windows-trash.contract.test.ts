import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { runTrashRestoreContract, skipUnlessWindows } from '@throng/core/testing';
import { WindowsTrashRestore, openPowerShellRecycleBin } from '../../src/index.js';

/**
 * The shared trash-restore contract, run against the real Recycle Bin (082 FR-083, FR-088; contracts/platform-seams.md).
 *
 * Layer: contract — only the real bin shows an item coming back to its original path. The items are moved there with
 * the shell's own delete verb, which is what throng does.
 */
describe.skipIf(skipUnlessWindows('drives the real Recycle Bin through PowerShell'))('WindowsTrashRestore meets the shared contract', () => {
  const programs = { resolve: (id: string) => ({ kind: 'ok' as const, path: id }) };
  const trash = new WindowsTrashRestore(openPowerShellRecycleBin(programs));
  let dir = '';
  let trashedPath = '';
  let occupiedPath = '';

  const recycle = async (path: string): Promise<void> => {
    const { execFile } = await import('node:child_process');
    await new Promise<void>((resolve, reject) => {
      execFile(
        'powershell',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:THRONG_P, "OnlyErrorDialogs", "SendToRecycleBin")',
        ],
        { env: { ...process.env, THRONG_P: path }, windowsHide: true },
        (error) => (error ? reject(error) : resolve()),
      );
    });
  };

  beforeAll(async () => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'throng-bin-')));
    trashedPath = join(dir, 'gone.txt');
    occupiedPath = join(dir, 'taken.txt');
    writeFileSync(trashedPath, 'restore me');
    writeFileSync(occupiedPath, 'old');
    await recycle(trashedPath);
    await recycle(occupiedPath);
    writeFileSync(occupiedPath, 'new');
  }, 60_000);

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('restores an item to its original path, refuses one never trashed, and never replaces what is there', { timeout: 60_000 }, async () => {
    await runTrashRestoreContract({
      make: () => trash,
      trashed: () => trashedPath,
      neverTrashed: () => join(dir, 'never.txt'),
      occupied: () => occupiedPath,
      exists: existsSync,
    });
  });
});
