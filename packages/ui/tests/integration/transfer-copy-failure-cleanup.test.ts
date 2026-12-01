import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IFileSystem } from '@throng/core';
import { FsDecorator, disposeHarness, makeHarness, put, snapshotTree, type Harness } from './helpers/transfer-harness.js';

/**
 * A copy that fails removes only what it created (082 FR-085).
 *
 * Layer: integration — the guarantee is which entries a real temp tree still holds after a failed copy.
 */

let h: Harness;
/** Runs when the copy reaches `second.txt`, as another program working in the destination would. */
let onSecond: (dest: string) => Promise<void> = async () => undefined;

class Interrupted extends FsDecorator {
  override async copyFileCancellable(s: string, d: string, signal: AbortSignal, onBytes?: (copied: number) => void): Promise<void> {
    if (d.endsWith('second.txt')) {
      await onSecond(d);
      throw new Error('The disk refused.');
    }
    return super.copyFileCancellable(s, d, signal, onBytes);
  }
}

beforeEach(async () => {
  onSecond = async () => undefined;
  h = await makeHarness({ wrapFs: (inner: IFileSystem) => new Interrupted(inner) });
  await put(join(h.rootA, 'tree', 'first.txt'), 'one');
  await put(join(h.rootA, 'tree', 'second.txt'), 'two');
  await put(join(h.rootB, 'dest', 'keep.txt'), 'kept');
});
afterEach(async () => {
  await disposeHarness(h);
});

const tree = () => ({ absPath: join(h.rootA, 'tree'), projectId: 'A', projectRoot: h.rootA });

describe('a copy that fails part-way', () => {
  it('removes the folder it made and nothing else', async () => {
    const r = await h.svc.paste(1, join(h.rootB, 'dest'), { mode: 'copy', items: [tree()] }).result;
    expect(r.failures.length).toBeGreaterThan(0);
    expect(await snapshotTree(join(h.rootB, 'dest'))).toEqual({ 'keep.txt': 'kept' });
  });

  it('leaves an entry another program created in the destination while the copy ran', async () => {
    onSecond = (dest) => put(join(dest, '..', 'theirs.txt'), 'their work');
    await h.svc.paste(1, join(h.rootB, 'dest'), { mode: 'copy', items: [tree()] }).result;
    expect(await snapshotTree(join(h.rootB, 'dest'))).toEqual({ 'keep.txt': 'kept', 'tree/': '', 'tree/theirs.txt': 'their work' });
  });
});
