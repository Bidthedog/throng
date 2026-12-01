import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { IVolumeRoots } from '@throng/core';
import { makeRealFileKey } from '../../src/main/real-file-key.js';

/**
 * Finding a document's key never waits on a share that does not answer, and never asks the same question twice
 * (082 FR-099; 045 FR-121 for the gating of a network volume).
 *
 * Layer: unit — the resolver is a fake that counts its calls; the claim is about when it is asked.
 */
const volumes: IVolumeRoots = {
  rootOf: (path) => (path.startsWith('//server/') ? '//server/share' : '/'),
  isNetwork: (root) => root === '//server/share',
};

describe('the key of an open document', () => {
  it('is the path itself on a network volume, without asking the volume to resolve it', () => {
    const calls: string[] = [];
    const key = makeRealFileKey({ volumes, realpath: (p) => (calls.push(p), p) });
    expect(key('//server/share/a.txt')).toBe('//server/share/a.txt');
    expect(calls).toEqual([]);
  });

  it('resolves a watched local path once and answers the next ask from memory', () => {
    const calls: string[] = [];
    const key = makeRealFileKey({ volumes, realpath: (p) => (calls.push(p), `/real${p}`) });
    key.pin('/a/b.txt');
    expect(key('/a/b.txt')).toBe('/real/a/b.txt');
    expect(key('/a/b.txt')).toBe('/real/a/b.txt');
    expect(calls).toEqual(['/a/b.txt']);
  });

  it('asks again after the path is forgotten, so a retargeted link is followed (082 FR-099)', () => {
    let target = '/real/one';
    const key = makeRealFileKey({ volumes, realpath: () => target });
    key.pin('/a/link');
    expect(key('/a/link')).toBe('/real/one');
    target = '/real/two';
    expect(key('/a/link')).toBe('/real/one');
    key.forget('/a/link');
    expect(key('/a/link')).toBe('/real/two');
  });

  it('forgets what lies under a folder with it', () => {
    let target = '/real/one';
    const key = makeRealFileKey({ volumes, realpath: () => target });
    key.pin('/a/dir/x.txt');
    key('/a/dir/x.txt');
    target = '/real/two';
    key.forget('/a/dir');
    expect(key('/a/dir/x.txt')).toBe('/real/two');
  });

  it('never remembers a path nothing watches, and forgets one once it is released (082 FR-099, FR-100)', () => {
    let target = '/real/one';
    const key = makeRealFileKey({ volumes, realpath: () => target });
    expect(key('/a/unwatched')).toBe('/real/one');
    target = '/real/two';
    expect(key('/a/unwatched')).toBe('/real/two');
    key.pin('/a/open');
    expect(key('/a/open')).toBe('/real/two');
    target = '/real/three';
    key.release('/a/open');
    expect(key('/a/open')).toBe('/real/three');
  });

  it('keeps a missing file under the nearest folder that resolves', () => {
    const key = makeRealFileKey({
      volumes,
      realpath: (p) => {
        if (p === '/a') return '/real/a';
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      },
    });
    expect(key('/a/gone.txt')).toBe(join('/real/a', 'gone.txt')); // the leaf is joined in this OS's form
  });
});
