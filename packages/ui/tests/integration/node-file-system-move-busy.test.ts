/**
 * A File Explorer move survives the momentary hold Windows puts on a folder that was just read (v1 review, 2026-11-28).
 *
 * Layer: integration — the real `NodeFileSystem` and real files; only the rename's first refusals are forced.
 *
 * ══ WHAT THE USER SEES ══
 *
 * Expand a folder in the File Explorer, then drag it onto another folder straight away. The folder stays where it was
 * and a notice says "1 item could not be pasted", naming `EBUSY: resource busy or locked, rename …`. Dragging it again
 * a moment later works. A hosted Windows runner hit it twice in two runs (`explorer-tree-state.e2e.ts` (1b) and (5));
 * the app log reads `transfer-service: place item: EBUSY: resource busy or locked, rename`.
 *
 * ══ WHY ══
 *
 * On Windows a rename fails with EBUSY, EPERM or EACCES while another process, or our own folder listing, still holds
 * a handle on the item without share-delete. The handle goes milliseconds later, so the move is not failing; it is
 * arriving early. The config store's writes retry for exactly this (#75, `withTransientRetry`); the explorer's move
 * and rename did not.
 *
 * ══ HOW THE HOLD IS FORCED ══
 *
 * A real handle releases on the operating system's schedule, so the rename onto a held source fails with a
 * genuine-shaped EBUSY for its first attempts and then succeeds: the shape of a listing letting go.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';

/** Source path → renames still to refuse, and the code to refuse them with. */
const held = vi.hoisted(() => new Map<string, { remaining: number; code: string }>());

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const { resolve: resolvePath } = await import('node:path');
  const rename = async (from: string, to: string): Promise<void> => {
    const hold = held.get(resolvePath(String(from)));
    if (hold && hold.remaining > 0) {
      hold.remaining -= 1;
      throw Object.assign(new Error(`${hold.code}: resource busy or locked, rename '${from}' -> '${to}'`), {
        code: hold.code,
        syscall: 'rename',
      });
    }
    return actual.rename(from, to);
  };
  return { ...actual, rename, default: { ...actual, rename } };
});

let root = '';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'throng-move-busy-'));
  mkdirSync(join(root, 'movable'));
  writeFileSync(join(root, 'movable', 'child.txt'), 'x');
  mkdirSync(join(root, 'box'));
  held.clear();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('NodeFileSystem — a move or rename of a briefly held item', () => {
  it.each(['EBUSY', 'EPERM', 'EACCES'])('moves a folder whose first renames are refused with %s', async (code) => {
    held.set(resolve(root, 'movable'), { remaining: 3, code });
    const to = await new NodeFileSystem(undefined, undefined, undefined, undefined, NOTHING_TO_PROTECT).move(join(root, 'movable'), join(root, 'box'));
    expect(to).toBe(join(root, 'box', 'movable'));
    expect(existsSync(join(root, 'box', 'movable', 'child.txt'))).toBe(true);
    expect(existsSync(join(root, 'movable'))).toBe(false);
  });

  it('renames a folder whose first renames are refused with EBUSY', async () => {
    held.set(resolve(root, 'movable'), { remaining: 3, code: 'EBUSY' });
    await new NodeFileSystem(undefined, undefined, undefined, undefined, NOTHING_TO_PROTECT).rename(join(root, 'movable'), 'renamed');
    expect(existsSync(join(root, 'renamed', 'child.txt'))).toBe(true);
  });

  it('still fails a hold that outlasts the retry, and leaves the folder where it was', async () => {
    held.set(resolve(root, 'movable'), { remaining: Number.POSITIVE_INFINITY, code: 'EBUSY' });
    await expect(new NodeFileSystem(undefined, undefined, undefined, undefined, NOTHING_TO_PROTECT).move(join(root, 'movable'), join(root, 'box'))).rejects.toMatchObject({ code: 'EBUSY' });
    expect(existsSync(join(root, 'movable', 'child.txt'))).toBe(true);
  });
});
