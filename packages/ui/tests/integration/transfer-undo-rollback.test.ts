import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FileOpUndoEntry, IFileSystem } from '@throng/core';
import { FsDecorator, disposeHarness, makeHarness, put, snapshotTree, type Harness } from './helpers/transfer-harness.js';

/**
 * A step of an undo that fails after validation passed puts back every step already taken, and names any
 * item it could not put back (082 FR-084).
 *
 * Layer: integration — the guarantee is the state of a real temp tree after a step fails part-way.
 */

let h: Harness;
let failRestore: (path: string, call: number) => boolean = () => false;
const restoreCalls = new Map<string, number>();

let failCopy = false;

class FlakyBin extends FsDecorator {
  override copyFileCancellable(s: string, d: string, signal: AbortSignal, onBytes?: (copied: number) => void): Promise<void> {
    return failCopy && d.endsWith('inner.txt') ? Promise.reject(new Error('The disk refused.')) : super.copyFileCancellable(s, d, signal, onBytes);
  }

  override restoreFromTrash(p: string, at: number): Promise<void> {
    const call = (restoreCalls.get(p) ?? 0) + 1;
    restoreCalls.set(p, call);
    return failRestore(p, call) ? Promise.reject(new Error('The bin refused.')) : super.restoreFromTrash(p, at);
  }
}

beforeEach(async () => {
  failRestore = () => false;
  failCopy = false;
  restoreCalls.clear();
  h = await makeHarness({
    answer: () => ({ choice: 'replace', applyToAll: true }),
    wrapFs: (inner: IFileSystem) => new FlakyBin(inner),
  });
  await put(join(h.rootA, 'x.txt'), 'incoming-x');
  await put(join(h.rootA, 'folder', 'inner.txt'), 'inner');
  await put(join(h.rootB, 'dest', 'x.txt'), 'existing-x');
});
afterEach(async () => {
  await disposeHarness(h);
});

const item = (name: string) => ({ absPath: join(h.rootA, name), projectId: 'A', projectRoot: h.rootA });

async function pasteBoth(): Promise<Extract<FileOpUndoEntry, { kind: 'paste' }>> {
  const r = await h.svc.paste(1, join(h.rootB, 'dest'), { mode: 'copy', items: [item('x.txt'), item('folder')] }).result;
  if (r.undo?.kind !== 'paste') throw new Error('expected a paste entry');
  return r.undo;
}

describe('an undo whose step fails after validation', () => {
  it('leaves the state before the undo', async () => {
    const entry = await pasteBoth();
    const before = await snapshotTree(h.rootB);
    failRestore = (p, call) => p === join(h.rootB, 'dest', 'x.txt') && call === 1;
    const res = await h.svc.applyUndo(entry, 'undo');
    expect(res).toHaveProperty('error');
    expect(res).not.toHaveProperty('ok');
    expect(await snapshotTree(h.rootB)).toEqual(before);
  });

  it('names the item it could not put back', async () => {
    const entry = await pasteBoth();
    failRestore = (p) => p === join(h.rootB, 'dest', 'x.txt') || p === join(h.rootB, 'dest', 'folder');
    const res = await h.svc.applyUndo(entry, 'undo');
    expect(res).toMatchObject({ error: expect.stringContaining('"folder"') });
    expect(res).toMatchObject({ error: expect.stringContaining('"x.txt"') });
  });

  it('puts back the replaced items when a redo fails part-way', async () => {
    const entry = await pasteBoth();
    const undone = await h.svc.applyUndo(entry, 'undo');
    const refreshed = 'entry' in undone && undone.entry ? undone.entry : entry;
    const before = await snapshotTree(h.rootB);
    failCopy = true;
    const blocked = await h.svc.applyUndo(refreshed, 'redo');
    expect(blocked).toHaveProperty('error');
    expect(await snapshotTree(h.rootB)).toEqual(before);
  });
});
