import { lstat, mkdir, realpath, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ClashAnswer } from '@throng/core';
import { disposeHarness, exists, makeHarness, put, snapshotTree, type Harness } from './helpers/transfer-harness.js';

/**
 * A paste, drop or merge never touches anything outside the project through a link inside it, and a link that
 * clashes with an incoming item is one item that Replace disposes of (082 FR-094, FR-095).
 *
 * Layer: integration — the links and what they point at are real entries in a real temp tree.
 */
const posix = process.platform !== 'win32';

let h: Harness;
let answers: ClashAnswer[];
let outside: string;

beforeEach(async () => {
  answers = [{ choice: 'replace', applyToAll: false }];
  h = await makeHarness({ answer: () => answers.shift() ?? { choice: 'cancel' } });
  outside = join(h.outside, 'elsewhere');
  await put(join(outside, 'a.txt'), 'outside-old');
  if (posix) await symlink(outside, join(h.rootB, 'shared'), 'dir');
  await put(join(h.rootA, 'shared', 'a.txt'), 'incoming');
  await put(join(h.rootA, 'shared', 'b.txt'), 'incoming-b');
});
afterEach(async () => {
  await disposeHarness(h);
});

const item = () => ({ absPath: join(h.rootA, 'shared'), projectId: 'A', projectRoot: h.rootA });

describe('a paste is confined to the project it was pasted into', () => {
  it('stays confined to that project when the user switches project while it runs (082 FR-094)', async () => {
    await disposeHarness(h);
    let switched: () => void = () => undefined;
    h = await makeHarness({
      answer: () => {
        switched();
        return { choice: 'replace', applyToAll: false };
      },
    });
    switched = () => h.files.setRoot(h.rootA);
    await put(join(h.rootB, 'taken.txt'), 'old');
    await put(join(h.rootA, 'taken.txt'), 'new');
    await put(join(h.rootA, 'later.txt'), 'later');
    const items = ['taken.txt', 'later.txt'].map((n) => ({ absPath: join(h.rootA, n), projectId: 'A', projectRoot: h.rootA }));
    const r = await h.svc.paste(1, h.rootB, { mode: 'copy', items }).result;
    expect(r.failures).toEqual([]);
    expect(await snapshotTree(h.rootB)).toMatchObject({ 'taken.txt': 'new', 'later.txt': 'later' });
  });
});

describe.skipIf(!posix)('an incoming link that meets a folder of its name (082 FR-094)', () => {
  it('is one item: a cut asks about it and never merges what it points at into the folder', async () => {
    const target = join(h.rootA, 'pointed-at');
    await put(join(target, 'f.txt'), 'f');
    await symlink(target, join(h.rootA, 'lnk'), 'dir');
    await put(join(h.rootB, 'lnk', 'g.txt'), 'g');
    answers = [{ choice: 'skip', applyToAll: false }];
    const r = await h.svc.paste(1, h.rootB, { mode: 'cut', items: [{ absPath: join(h.rootA, 'lnk'), projectId: 'A', projectRoot: h.rootA }] }).result;
    expect(r.failures).toEqual([]);
    expect(h.questions).toHaveLength(1);
    expect(await snapshotTree(target)).toEqual({ 'f.txt': 'f' });
    expect(await snapshotTree(join(h.rootB, 'lnk'))).toEqual({ 'g.txt': 'g' });
  });
});

describe.skipIf(!posix)('an existing link in the project that clashes with an incoming folder', () => {
  it('is one item in the prompt, and Replace disposes of the link, never of what it points at', async () => {
    const r = await h.svc.paste(1, h.rootB, { mode: 'copy', items: [item()] }).result;
    expect(r.failures).toEqual([]);
    expect(h.questions).toHaveLength(1);
    expect(h.questions[0]!.existing).toMatchObject({ itemCount: 1 });
    expect(await snapshotTree(outside)).toEqual({ 'a.txt': 'outside-old' });
    expect(await snapshotTree(join(h.rootB, 'shared'))).toEqual({ 'a.txt': 'incoming', 'b.txt': 'incoming-b' });
    expect(h.bin.trashed.map((t) => t.path)).toEqual([join(h.rootB, 'shared')]);
  });

  it('leaves the link and its target as they were when the answer is Skip', async () => {
    answers = [{ choice: 'skip', applyToAll: false }];
    await h.svc.paste(1, h.rootB, { mode: 'copy', items: [item()] }).result;
    expect(await snapshotTree(outside)).toEqual({ 'a.txt': 'outside-old' });
    expect((await lstat(join(h.rootB, 'shared'))).isSymbolicLink()).toBe(true);
  });

  it('moves nothing out of the source into the link target on a cut', async () => {
    const r = await h.svc.paste(1, h.rootB, { mode: 'cut', items: [item()] }).result;
    expect(r.failures).toEqual([]);
    expect(await snapshotTree(outside)).toEqual({ 'a.txt': 'outside-old' });
    expect(await snapshotTree(join(h.rootB, 'shared'))).toEqual({ 'a.txt': 'incoming', 'b.txt': 'incoming-b' });
  });

  it('refuses a paste into a link that resolves outside the project, naming the folder and the reason', async () => {
    await put(join(h.rootA, 'deep', 'x.txt'), 'x');
    const r = await h.svc.paste(1, join(h.rootB, 'shared'), { mode: 'copy', items: [{ absPath: join(h.rootA, 'deep'), projectId: 'A', projectRoot: h.rootA }] }).result;
    expect(r.failures).toHaveLength(1);
    expect(r.failures[0]).toMatchObject({ name: 'shared', message: 'Target is outside the project root.' });
    expect(await snapshotTree(outside)).toEqual({ 'a.txt': 'outside-old' });
  });
});

describe.skipIf(!posix)('a link in the project that points outside it, pasted elsewhere in the project (#889)', () => {
  const linkItem = () => ({ absPath: join(h.rootB, 'shared'), projectId: 'B', projectRoot: h.rootB });

  it('copies the link itself, still pointing where it did, and leaves the folder it points at untouched', async () => {
    await mkdir(join(h.rootB, 'sub'));
    const r = await h.svc.paste(1, join(h.rootB, 'sub'), { mode: 'copy', items: [linkItem()] }).result;
    expect(r.failures).toEqual([]);
    expect((await lstat(join(h.rootB, 'sub', 'shared'))).isSymbolicLink()).toBe(true);
    expect(await realpath(join(h.rootB, 'sub', 'shared'))).toBe(await realpath(outside));
    expect((await lstat(join(h.rootB, 'shared'))).isSymbolicLink()).toBe(true);
    expect(await snapshotTree(outside)).toEqual({ 'a.txt': 'outside-old' });
  });

  it('moves the link itself on a cut, and leaves the folder it points at untouched', async () => {
    await mkdir(join(h.rootB, 'sub'));
    const r = await h.svc.paste(1, join(h.rootB, 'sub'), { mode: 'cut', items: [linkItem()] }).result;
    expect(r.failures).toEqual([]);
    expect((await lstat(join(h.rootB, 'sub', 'shared'))).isSymbolicLink()).toBe(true);
    expect(await exists(join(h.rootB, 'shared'))).toBe(false);
    expect(await snapshotTree(outside)).toEqual({ 'a.txt': 'outside-old' });
  });
});
