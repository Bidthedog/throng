/**
 * #922 — which folders a shared watch follows as readers come and go, and that a reader of one file does not wait for a
 * large watch still being set up.
 */
import { describe, expect, it, vi } from 'vitest';
import { OWN_ENTRIES_ONLY, type IFileWatcher, type RescopableWatch, type WatchBatch, type WatchOptions } from '@throng/core';
import { SharedFileWatcher } from '../../src/main/shared-file-watcher.js';

function rig() {
  let options: WatchOptions | undefined;
  const rescope = vi.fn();
  const ensure = vi.fn();
  const inner: IFileWatcher = {
    watch: (_dir: string, _onChange: (p: string, b?: WatchBatch) => void, given?: WatchOptions): RescopableWatch => {
      options = given;
      return { dispose: () => undefined, rescope, ensure, watched: () => 42 };
    },
  };
  return { shared: new SharedFileWatcher(inner), leavesOut: (rel: string) => options!.excluded!(rel), rescope, ensure };
}

const ignoresModules: WatchOptions = { excluded: (rel) => rel === 'node_modules' };

describe('what a shared watch follows', () => {
  it('follows a file’s folder ahead of a watch still being set up above it', () => {
    const { shared, ensure } = rig();
    shared.watch('/p', vi.fn(), ignoresModules);
    shared.watch('/p/src/deep', vi.fn(), { excluded: OWN_ENTRIES_ONLY });
    expect(ensure).toHaveBeenCalledExactlyOnceWith('/p/src/deep');
  });

  it('stops following the rest of the project once only open files are left, and never takes up an ignored folder', () => {
    const { shared, leavesOut, rescope } = rig();
    const tree = shared.watch('/p', vi.fn(), ignoresModules);
    shared.watch('/p', vi.fn(), { excluded: OWN_ENTRIES_ONLY }); // a file at the project's root
    shared.watch('/p/src/deep', vi.fn(), { excluded: OWN_ENTRIES_ONLY });
    expect(leavesOut('docs')).toBe(false);
    tree.dispose();
    expect(rescope).toHaveBeenCalled();
    expect(leavesOut('docs')).toBe(true);
    expect(leavesOut('node_modules')).toBe(true);
    expect(leavesOut('src')).toBe(false);
    expect(leavesOut('src/deep')).toBe(false);
    expect(leavesOut('src/deep/below')).toBe(true);
  });

  it('does not re-ask a whole project’s watch each time a file in a followed folder opens or closes', () => {
    const { shared, rescope } = rig();
    shared.watch('/p', vi.fn(), ignoresModules);
    shared.watch('/p', vi.fn(), { excluded: OWN_ENTRIES_ONLY }).dispose();
    shared.watch('/p/src', vi.fn(), { excluded: OWN_ENTRIES_ONLY }).dispose();
    expect(rescope).not.toHaveBeenCalled();
  });

  it('re-asks it for a file inside a folder the project ignores, on opening and on closing', () => {
    const { shared, rescope } = rig();
    shared.watch('/p', vi.fn(), ignoresModules);
    const file = shared.watch('/p/node_modules/x', vi.fn(), { excluded: OWN_ENTRIES_ONLY });
    expect(rescope).toHaveBeenCalledTimes(1);
    file.dispose();
    expect(rescope).toHaveBeenCalledTimes(2);
  });

  it('follows an open file’s folder at once in a watch opened again, before its reader is told to read', async () => {
    const order: string[] = [];
    const opened: WatchOptions[] = [];
    const inner: IFileWatcher = {
      watch: (_dir: string, _onChange: (p: string, b?: WatchBatch) => void, given?: WatchOptions): RescopableWatch => {
        opened.push(given!);
        const n = opened.length;
        return { dispose: () => undefined, rescope: () => undefined, ensure: (dir) => void order.push(`${n} ${dir}`) };
      },
    };
    const shared = new SharedFileWatcher(inner, () => true, () => false, () => true);
    shared.watch('/p', vi.fn(), ignoresModules);
    shared.watch('/p/src/deep', () => void order.push('read'), { excluded: OWN_ENTRIES_ONLY });
    opened[0]!.onFailed!('ENOSPC');
    await Promise.resolve();
    expect(order).toEqual(['1 /p/src/deep', '2 /p/src/deep', 'read']);
  });

  it('has every other watch let go of what it no longer needs before a refused one is opened again', () => {
    const order: string[] = [];
    const failing = new Map<string, (reason: string) => void>();
    const inner: IFileWatcher = {
      watch: (dir: string, _onChange: (p: string, b?: WatchBatch) => void, given?: WatchOptions): RescopableWatch => {
        order.push(`open ${dir}`);
        failing.set(dir, given!.onFailed!);
        return { dispose: () => undefined, rescope: () => undefined, narrowNow: () => void order.push(`narrow ${dir}`) };
      },
    };
    let release = (): void => undefined;
    const shared = new SharedFileWatcher(inner, () => true, () => false, () => (release(), true));
    const tree = shared.watch('/a', vi.fn(), ignoresModules);
    shared.watch('/a', vi.fn(), { excluded: OWN_ENTRIES_ONLY }); // a file still open in the project given up
    release = () => tree.dispose();
    shared.watch('/b', vi.fn(), ignoresModules);
    order.length = 0;
    failing.get('/b')!('ENOSPC');
    expect(order).toEqual(['narrow /a', 'open /b']);
  });

  it('answers how many folders the watch behind it follows', () => {
    const { shared } = rig();
    expect(shared.watch('/p', vi.fn()).watched?.()).toBe(42);
  });
});
