import { describe, expect, it } from 'vitest';
import {
  RESTORE_SCRIPT,
  canRestoreFromRecycleBin,
  type RecycleBinSession,
} from '../../src/recycle-bin-restore.js';

/**
 * The Recycle Bin restore does not depend on the display language Windows uses (082 FR-088, R-26).
 *
 * Layer: unit — the script only runs on Windows, but what it asks the shell to do is text this test reads, and
 * the question of whether an item is in the bin is answered from an injected listing.
 */
describe('the Recycle Bin restore script', () => {
  it('restores by the shell verb name that does not change with the display language', () => {
    expect(RESTORE_SCRIPT).toContain("InvokeVerb('undelete')");
  });

  it('never picks the restore verb by its displayed label', () => {
    expect(RESTORE_SCRIPT).not.toMatch(/\.Name[^\n]*-ieq 'Restore'/);
  });

  it('refuses before the verb when something stands at the original path, so no replace dialog can hang it', () => {
    const guard = RESTORE_SCRIPT.indexOf('if (Test-Path -LiteralPath $target) { throw');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(RESTORE_SCRIPT.indexOf("InvokeVerb('undelete')"));
  });
});

describe('canRestoreFromRecycleBin', () => {
  const open = (candidates: number): (() => Promise<RecycleBinSession>) => {
    const session: RecycleBinSession = {
      listing: {
        scanned: candidates,
        sample: [],
        candidates: Array.from({ length: candidates }, (_, index) => ({ index, exact: true, extMatches: true, deletedAtMs: 1_000 })),
      },
      restore: () => Promise.reject(new Error('a check restores nothing')),
      cancel: () => undefined,
    };
    return () => Promise.resolve(session);
  };

  it('is true when the bin holds the item, without restoring it', async () => {
    expect(await canRestoreFromRecycleBin('C:\\p\\a.txt', 2_000, open(1))).toBe(true);
  });

  it('is false when the bin does not hold it', async () => {
    expect(await canRestoreFromRecycleBin('C:\\p\\a.txt', 2_000, open(0))).toBe(false);
  });
});
