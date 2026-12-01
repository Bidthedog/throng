/**
 * 082 FR-013, SC-005 — an OS drag carries only items whose real location, with every link resolved, lies inside the
 * active project's root. A drag that includes any other item hands over nothing and names the item that lies outside.
 *
 * Layer: unit — the resolution of a path to its real location is a seam, faked here with a table of links.
 */
import { describe, expect, it, vi } from 'vitest';
import { join, sep } from 'node:path';
import { startOsDrag } from '../../src/main/os-drag.js';

const ROOT = join(sep, 'work', 'beta');
const OUTSIDE = join(sep, 'elsewhere', 'secret');

/** A real-path resolver over a table of links: a path not in it resolves to itself. */
const links = (table: Record<string, string>) => (path: string): string => {
  const hit = table[path];
  if (hit === 'ENOENT') throw Object.assign(new Error('gone'), { code: 'ENOENT' });
  return hit ?? path;
};

describe('an OS drag confined by real location (FR-013)', () => {
  it('carries items that are inside the root, links resolved', () => {
    const start = vi.fn();
    const real = links({ [join(ROOT, 'link')]: join(ROOT, 'dir', 'target.txt') });
    expect(startOsDrag(['a.txt', 'link'], ROOT, start, real)).toEqual({ started: true });
    expect(start).toHaveBeenCalledWith([join(ROOT, 'a.txt'), join(ROOT, 'link')]);
  });

  it('hands over nothing, and names the item, when a link inside the root leads outside it', () => {
    const start = vi.fn();
    const real = links({ [join(ROOT, 'docs', 'shortcut')]: OUTSIDE });
    expect(startOsDrag(['a.txt', join('docs', 'shortcut')], ROOT, start, real)).toEqual({ started: false, outside: join('docs', 'shortcut') });
    expect(start).not.toHaveBeenCalled();
  });

  it('names the first outside item when several are', () => {
    const real = links({ [join(ROOT, 'x')]: OUTSIDE, [join(ROOT, 'y')]: OUTSIDE });
    expect(startOsDrag(['x', 'y'], ROOT, vi.fn(), real)).toEqual({ started: false, outside: 'x' });
  });

  it('judges the root by its real location too, so a linked project root works', () => {
    const real = links({ [ROOT]: join(sep, 'mnt', 'data', 'beta'), [join(ROOT, 'a.txt')]: join(sep, 'mnt', 'data', 'beta', 'a.txt') });
    expect(startOsDrag(['a.txt'], ROOT, vi.fn(), real)).toEqual({ started: true });
  });

  it('refuses an item it cannot resolve, rather than hand over what it cannot place', () => {
    const real = links({ [join(ROOT, 'gone.txt')]: 'ENOENT' });
    expect(startOsDrag(['gone.txt'], ROOT, vi.fn(), real)).toEqual({ started: false, unresolved: 'gone.txt' });
  });

  it('says so, naming the first item, when the project root itself cannot be resolved (T282)', () => {
    const start = vi.fn();
    const real = (): string => {
      throw new Error('ENOENT');
    };
    expect(startOsDrag(['a.txt', 'b.txt'], ROOT, start, real)).toEqual({ started: false, unresolved: 'a.txt' });
    expect(start).not.toHaveBeenCalled();
  });

  // 082 FR-013, US24 (T306): a refused drag is always reported, so the root row and a missing project say so.
  it('says why, for the project folder itself or with no project, and starts nothing', () => {
    const start = vi.fn();
    expect(startOsDrag([''], ROOT, start, links({}))).toEqual({ started: false, refused: 'root' });
    expect(startOsDrag(['a.txt', ''], ROOT, start, links({}))).toEqual({ started: false, refused: 'root' });
    expect(startOsDrag(['a.txt'], null, start, links({}))).toEqual({ started: false, refused: 'noProject' });
    // Nothing selected is no drag at all, not a refused one.
    expect(startOsDrag([], ROOT, start, links({}))).toEqual({ started: false });
    expect(start).not.toHaveBeenCalled();
  });

  it('refuses a spelling that climbs out of the root before any link is read', () => {
    const real = vi.fn((p: string) => p);
    expect(startOsDrag(['../secret'], ROOT, vi.fn(), real)).toEqual({ started: false, outside: '../secret' });
    expect(real).not.toHaveBeenCalled();
  });
});
