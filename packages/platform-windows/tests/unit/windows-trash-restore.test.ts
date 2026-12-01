import { describe, expect, it } from 'vitest';
import { WindowsTrashRestore, type OpenRecycleBin, type RecycleBinSession } from '@throng/platform-windows';

/**
 * #708 — the seam's contract (`ITrashRestore.restore`) says `deletedAt` picks among several deletions of one path. The
 * Windows class is the seam's shape around the Recycle Bin script, so the one thing it can get wrong is dropping the
 * timestamp on the way through — after which the script cannot honour it, whatever it does.
 */
describe('WindowsTrashRestore', () => {
  it('chooses the copy deleted at the given time, not only by the path', async () => {
    const restored: number[] = [];
    const opened: string[] = [];
    const open: OpenRecycleBin = (path) => {
      opened.push(path);
      const session: RecycleBinSession = {
        listing: {
          scanned: 2,
          sample: [],
          candidates: [
            { index: 0, exact: true, extMatches: true, deletedAtMs: 1_000 },
            { index: 1, exact: true, extMatches: true, deletedAtMs: 5_000 },
          ],
        },
        restore: (index) => {
          restored.push(index);
          return Promise.resolve();
        },
        cancel: () => undefined,
      };
      return Promise.resolve(session);
    };

    await new WindowsTrashRestore(open).restore('C:\\p\\a.txt', 2_000);

    expect(opened).toEqual(['C:\\p\\a.txt']);
    expect(restored).toEqual([0]);
  });
});
