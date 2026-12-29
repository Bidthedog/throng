/**
 * #922 — the per-directory watch opens, re-asks and closes in pieces, so a project of thousands of folders does not hold
 * UI main, which delivers every window's input.
 *
 * Layer: integration — the changes missed or reported while the walk is part-way are real inotify events on real folders.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { skipUnlessLinux } from '@throng/core/testing';
import { watchDirectoryTree, type TreeWatch } from '../../src/main/directory-tree-watch.js';

const FOLDERS = 300;
const BOUND_MS = 8000;

describe.skipIf(skipUnlessLinux('the per-directory watch is the strategy only Linux uses; macOS and Windows watch natively'))('a folder watch opened in pieces', () => {
  let root = '';
  let watch: TreeWatch | null = null;
  const reported: string[] = [];

  const folder = (i: number): string => join(root, `d${i}`, 'inner');

  /** A budget of nothing: every folder is a piece of its own, so the walk is part-way for certain. */
  const open = (opts: { excluded?: (rel: string) => boolean; onGrew?: () => void } = {}): TreeWatch => {
    watch = watchDirectoryTree(root, (_event, name) => reported.push(name ?? ''), () => {}, opts.excluded, { budgetMs: 0, onGrew: opts.onGrew });
    return watch;
  };

  const make = (): void => {
    root = mkdtempSync(join(tmpdir(), 'throng-tree-slices-'));
    for (let i = 0; i < FOLDERS; i += 1) mkdirSync(folder(i), { recursive: true });
  };

  const until = async (what: string, met: () => boolean): Promise<void> => {
    const started = Date.now();
    while (!met()) {
      if (Date.now() - started > BOUND_MS) throw new Error(`never: ${what}`);
      await new Promise((r) => setTimeout(r, 10));
    }
  };

  const walked = (): Promise<void> => until('every folder watched', () => watch!.watched?.() === FOLDERS * 2 + 1);

  afterEach(() => {
    watch?.close();
    watch = null;
    reported.length = 0;
    rmSync(root, { recursive: true, force: true });
  });

  it('returns before the walk is done, and the thread takes turns while it goes on', async () => {
    make();
    open();
    expect(watch!.watched?.()).toBeLessThan(FOLDERS);
    let turns = 0;
    const beat = setInterval(() => (turns += 1), 0);
    await walked();
    clearInterval(beat);
    expect(turns).toBeGreaterThan(5);
  });

  it('reports a file created in a folder the walk has not reached yet', async () => {
    make();
    open();
    writeFileSync(join(folder(FOLDERS - 1), 'early.txt'), 'x');
    const early = join(`d${FOLDERS - 1}`, 'inner', 'early.txt');
    await until('the early file reported', () => reported.includes(early));
  });

  it('reports a folder emptied before the walk reached it', async () => {
    make();
    const only = join(folder(FOLDERS - 1), 'only.txt');
    writeFileSync(only, 'x');
    open();
    rmSync(only);
    // The folder holds nothing to name, so what is reported is a name in it: a reader re-reads the folder of each.
    const emptied = join(`d${FOLDERS - 1}`, 'inner');
    await until('the emptied folder reported', () => reported.some((r) => dirname(r) === emptied));
  });

  it('says as it goes that it has grown, and can be closed from there', async () => {
    make();
    let sizes: number[] = [];
    open({ onGrew: () => {
      sizes.push(watch!.watched!());
      if (sizes.length === 20) watch!.close();
    } });
    await until('twenty reports', () => sizes.length >= 20);
    await new Promise((r) => setTimeout(r, 100));
    expect(sizes).toHaveLength(20);
    expect(sizes[19]!).toBeGreaterThan(sizes[0]!);
    sizes = [];
  });

  it('says nothing about folders nobody changed', async () => {
    make();
    writeFileSync(join(folder(FOLDERS - 1), 'old.txt'), 'x');
    await new Promise((r) => setTimeout(r, 150)); // older than the walk by more than a file system's clock step
    open();
    await walked();
    expect(reported).toEqual([]);
  });

  it('follows a folder at once when a reader needs it, so a write to a file in it is reported', async () => {
    make();
    const file = join(folder(FOLDERS - 1), 'open.txt');
    writeFileSync(file, 'before');
    await new Promise((r) => setTimeout(r, 150));
    open().ensure?.(folder(FOLDERS - 1));
    writeFileSync(file, 'after');
    const name = join(`d${FOLDERS - 1}`, 'inner', 'open.txt');
    await until('the write reported', () => reported.includes(name));
  });

  it('does not follow an ignored folder a reader asks for', () => {
    make();
    const w = open({ excluded: (rel) => rel === 'd5' });
    const before = w.watched?.();
    w.ensure?.(folder(5));
    expect(w.watched?.()).toBe(before);
  });

  it('reports nothing once closed part-way, and stops walking', async () => {
    make();
    open().close();
    expect(watch!.watched?.()).toBe(0);
    writeFileSync(join(folder(0), 'late.txt'), 'x');
    writeFileSync(join(root, 'late.txt'), 'x');
    await new Promise((r) => setTimeout(r, 200));
    expect(watch!.watched?.()).toBe(0);
    expect(reported).toEqual([]);
  });

  it('lets go of ignored folders before it returns when room is needed, a slower pass under way or not', async () => {
    make();
    let ignore = false;
    open({ excluded: (rel) => ignore && /^d1\d\d$/.test(rel) });
    await walked();
    ignore = true;
    watch!.rescope?.();
    watch!.narrowNow?.();
    expect(watch!.watched?.()).toBe((FOLDERS - 100) * 2 + 1);
    ignore = false;
    watch!.rescope?.();
    await walked();
  });

  it('follows a changed answer about ignored folders in pieces too', async () => {
    make();
    let ignore = false;
    open({ excluded: (rel) => ignore && /^d1\d\d$/.test(rel) });
    await walked();
    ignore = true;
    watch!.rescope?.();
    await until('the ignored folders let go', () => watch!.watched?.() === (FOLDERS - 100) * 2 + 1);
    ignore = false;
    watch!.rescope?.();
    await walked();
  });
});
