/**
 * #886 — copying a folder keeps each symbolic link's stored target text, so a relative link stays relative and resolves
 * inside the copy (and a cross-volume move, which copies then removes, does not leave it dangling).
 * Layer: integration — a real temp tree with a real link, copied through the shipping `NodeFileSystem`; only a real
 * filesystem shows what `fs.cp` writes for the link.
 */
import { mkdir, mkdtemp, readFile, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeFileSystem } from '../../src/main/node-file-system.js';

let root: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'throng-copy-link-')));
  await mkdir(join(root, 'a'));
  await writeFile(join(root, 'a', 'target.txt'), 'original\n');
  await symlink('target.txt', join(root, 'a', 'link'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('a copied link keeps its stored target (#886)', () => {
  it('leaves a relative link relative, resolving inside the copy', async () => {
    await new NodeFileSystem().copy(join(root, 'a'), root, 'b');
    expect(await readlink(join(root, 'b', 'link'))).toBe('target.txt');
    await writeFile(join(root, 'b', 'target.txt'), 'copy\n');
    expect(await readFile(join(root, 'b', 'link'), 'utf8')).toBe('copy\n');
    expect(await readFile(join(root, 'a', 'target.txt'), 'utf8')).toBe('original\n');
  });

  it('copies a link given directly as the source with its stored target', async () => {
    await new NodeFileSystem().copy(join(root, 'a', 'link'), root, 'solo');
    expect(await readlink(join(root, 'solo'))).toBe('target.txt');
  });
});
