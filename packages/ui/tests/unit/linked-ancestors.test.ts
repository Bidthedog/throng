import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { IVolumeRoots } from '@throng/core';
import { linkedAncestorParents } from '../../src/main/linked-ancestors.js';

/**
 * Finding the links above an opened path never waits on a share that does not answer (082 FR-099, FR-100; Principle XII).
 *
 * Layer: unit — the question asked of each folder is injected; the sources are read as text.
 */
const volumes: IVolumeRoots = {
  rootOf: (path) => (path.startsWith('//server/') ? '//server/share' : '/'),
  isNetwork: (root) => root === '//server/share',
};

describe('the links above an opened path', () => {
  it('names the parent of each linked folder, nearest first', async () => {
    const links = new Set(['/p/linkdir', '/p/linkdir/inner']);
    const found = await linkedAncestorParents('/p/linkdir/inner/sub/doc.txt', { volumes, isLink: (path) => Promise.resolve(links.has(path)) });
    expect(found).toEqual(['/p/linkdir', '/p']);
  });

  it('leaves out a link at the top of the volume, whose parent is the whole volume', async () => {
    const links = new Set(['/var', '/var/folders/x/linkdir']);
    const found = await linkedAncestorParents('/var/folders/x/linkdir/doc.txt', { volumes, isLink: (path) => Promise.resolve(links.has(path)) });
    expect(found).toEqual(['/var/folders/x']);
  });

  it('asks nothing of a path on a network volume', async () => {
    const asked: string[] = [];
    const found = await linkedAncestorParents('//server/share/a/b/doc.txt', { volumes, isLink: (path) => (asked.push(path), Promise.resolve(true)) });
    expect(found).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('never calls a synchronous file-system function', () => {
    for (const file of ['../../src/main/linked-ancestors.ts']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source).not.toMatch(/Sync\(/);
      expect(source).not.toMatch(/from 'node:fs'/);
    }
    const coordinator = readFileSync(new URL('../../src/main/editor-coordinator.ts', import.meta.url), 'utf8');
    expect(coordinator).not.toMatch(/lstatSync|realpathSync/);
  });
});
