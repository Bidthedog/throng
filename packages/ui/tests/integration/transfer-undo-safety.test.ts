import { appendFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FileOpUndoEntry, IFileSystem } from '@throng/core';
import { FsDecorator, disposeHarness, exists, makeHarness, put, snapshotTree, type Harness } from './helpers/transfer-harness.js';

/**
 * Undoing a paste moves its copies to the Recycle Bin, and only when they are still what the paste placed
 * (082 FR-080 to FR-083a, SC-035).
 *
 * Layer: integration — the guarantee is about what a real temp tree and a bin double hold after the undo.
 */

let h: Harness;
let trashBroken = false;

class BrokenTrash extends FsDecorator {
  override trash(p: string): Promise<void> {
    return trashBroken ? Promise.reject(new Error('The Recycle Bin is not available.')) : super.trash(p);
  }
}

beforeEach(async () => {
  trashBroken = false;
  h = await makeHarness({
    answer: () => ({ choice: 'replace', applyToAll: true }),
    wrapFs: (inner: IFileSystem) => new BrokenTrash(inner),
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

describe('undoing a paste', () => {
  it('moves the copies to the bin and brings back the replaced item when nothing changed', async () => {
    const entry = await pasteBoth();
    expect(await h.svc.applyUndo(entry, 'undo')).toMatchObject({ ok: true });
    expect(await snapshotTree(join(h.rootB, 'dest'))).toEqual({ 'x.txt': 'existing-x' });
    expect(h.bin.trashed.some((t) => t.path === join(h.rootB, 'dest', 'folder'))).toBe(true);
  });

  it('refuses a file edited since the paste, changing nothing, and drops the entry', async () => {
    const entry = await pasteBoth();
    await appendFile(join(h.rootB, 'dest', 'x.txt'), ' plus my work');
    const before = await snapshotTree(h.rootB);
    const res = await h.svc.applyUndo(entry, 'undo');
    expect(res).toMatchObject({ error: expect.stringContaining('x.txt'), refusal: { reason: 'changed', dropped: true } });
    expect(await snapshotTree(h.rootB)).toEqual(before);
  });

  it('refuses when a pasted folder holds an item the paste did not place', async () => {
    const entry = await pasteBoth();
    await put(join(h.rootB, 'dest', 'folder', 'mine.txt'), 'mine');
    const before = await snapshotTree(h.rootB);
    const res = await h.svc.applyUndo(entry, 'undo');
    expect(res).toMatchObject({ refusal: { reason: 'changed', dropped: true } });
    expect(await snapshotTree(h.rootB)).toEqual(before);
  });

  it('names the pasted folder, and says it gained an item, when something was added inside it (082 FR-081)', async () => {
    const entry = await pasteBoth();
    await put(join(h.rootB, 'dest', 'folder', 'mine.txt'), 'mine');
    const res = await h.svc.applyUndo(entry, 'undo');
    expect(res).toMatchObject({
      refusal: { reason: 'changed', item: 'folder' },
      error: expect.stringMatching(/"folder".*(gained|added)/),
    });
  });

  it('refuses a file that changed inside a pasted folder', async () => {
    const entry = await pasteBoth();
    await writeFile(join(h.rootB, 'dest', 'folder', 'inner.txt'), 'edited');
    const res = await h.svc.applyUndo(entry, 'undo');
    expect(res).toMatchObject({ refusal: { reason: 'changed', item: expect.stringContaining('inner.txt') } });
    expect(await exists(join(h.rootB, 'dest', 'folder', 'inner.txt'))).toBe(true);
  });

  it('reports a copy the user already removed as gone, not as changed', async () => {
    const entry = await pasteBoth();
    await rm(join(h.rootB, 'dest', 'folder'), { recursive: true });
    const res = await h.svc.applyUndo(entry, 'undo');
    expect(res).toMatchObject({ error: expect.stringContaining('no longer there') });
    expect(res).not.toHaveProperty('refusal');
  });

  it('refuses an entry recorded without the placed record', async () => {
    const entry = await pasteBoth();
    const { placed: _placed, ...legacy } = entry;
    const res = await h.svc.applyUndo(legacy, 'undo');
    expect(res).toMatchObject({ refusal: { reason: 'changed', dropped: true } });
    expect(await exists(join(h.rootB, 'dest', 'folder', 'inner.txt'))).toBe(true);
  });

  it('refuses, naming the item, when a replaced item left the bin', async () => {
    const entry = await pasteBoth();
    h.bin.trashed.length = 0;
    const before = await snapshotTree(h.rootB);
    const res = await h.svc.applyUndo(entry, 'undo');
    expect(res).toMatchObject({ error: expect.stringContaining('x.txt'), refusal: { reason: 'unrecoverable', dropped: true } });
    expect(await snapshotTree(h.rootB)).toEqual(before);
  });

  it('keeps the entry and changes nothing when the bin cannot take a copy', async () => {
    const entry = await pasteBoth();
    trashBroken = true;
    const before = await snapshotTree(h.rootB);
    const res = await h.svc.applyUndo(entry, 'undo');
    expect(res).toMatchObject({ refusal: { reason: 'trashUnavailable', dropped: false } });
    expect(await snapshotTree(h.rootB)).toEqual(before);
    trashBroken = false;
    await mkdir(join(h.rootB, 'dest'), { recursive: true });
    expect(await h.svc.applyUndo(entry, 'undo')).toMatchObject({ ok: true });
  });
});
