import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { FilesService } from '../../src/main/files-service.js';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';

/**
 * A delete in which some items fail reports which items reached the bin, so the window records one undo
 * entry for exactly those (082 FR-086, SC-036).
 *
 * Layer: integration — a real temp folder and a real service decide which items count as removed.
 */

const shell = {
  revealInFileManager: async () => {},
  openFolder: async () => {},
  openExternal: async () => {},
} as unknown as ConstructorParameters<typeof FilesService>[1];

let root: string;
let svc: FilesService;
let binned: string[];
let held: Set<string>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'throng-delpartial-'));
  for (const name of ['a.txt', 'b.txt', 'c.txt']) await writeFile(join(root, name), name);
  binned = [];
  held = new Set();
  svc = new FilesService(
    new NodeFileSystem(async (p) => {
      if (held.has(basename(p))) throw new Error('EBUSY: resource busy or locked');
      binned.push(basename(p));
    }, undefined, undefined, undefined, NOTHING_TO_PROTECT),
    shell,
  );
  svc.setRoot(root);
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('a delete in which some items fail', () => {
  it('names the items that reached the bin and the items that failed', async () => {
    held.add('b.txt');
    const res = await svc.delete(['a.txt', 'b.txt', 'c.txt'], 'recycle');
    expect(res).toMatchObject({ error: expect.stringContaining('b.txt'), removed: ['a.txt', 'c.txt'], failed: ['b.txt'] });
    expect(binned).toEqual(['a.txt', 'c.txt']);
  });

  it('reports nothing removed when every item fails', async () => {
    for (const n of ['a.txt', 'b.txt', 'c.txt']) held.add(n);
    const res = await svc.delete(['a.txt', 'b.txt', 'c.txt'], 'recycle');
    expect(res).toMatchObject({ error: expect.any(String), removed: [], failed: ['a.txt', 'b.txt', 'c.txt'] });
  });

  it('answers a plain success when nothing failed', async () => {
    expect(await svc.delete(['a.txt', 'b.txt'], 'recycle')).toEqual({ ok: true });
  });
});
