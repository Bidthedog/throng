/**
 * #272 / #482 — `SharedFileWatcher` opens ONE underlying watch per directory, however many readers
 * ask for it, and keeps each reader's contract (reports, failure, dispose) exactly as if it were alone.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Disposable, IFileWatcher, WatchBatch, WatchOptions } from '@throng/core';
import { SharedFileWatcher, namesPath } from '../../src/main/shared-file-watcher.js';

class FakeWatcher implements IFileWatcher {
  readonly opened: Array<{
    dir: string;
    onChange: (path: string, batch?: WatchBatch) => void;
    options?: WatchOptions;
    disposed: boolean;
  }> = [];

  watch(dir: string, onChange: (path: string, batch?: WatchBatch) => void, options?: WatchOptions): Disposable {
    const entry = { dir, onChange, options, disposed: false };
    this.opened.push(entry);
    return { dispose: () => (entry.disposed = true) };
  }

  live(): number {
    return this.opened.filter((o) => !o.disposed).length;
  }
}

describe('namesPath — does a watch report concern this file? (#482, #778)', () => {
  const file = '/w/tree/.claude/skills/release/SKILL.md';

  it('is true for the file itself, and false for a sibling', () => {
    expect(namesPath(['/w/tree/.claude/skills/release/SKILL.md'], file)).toBe(true);
    expect(namesPath(['/w/tree/.claude/skills/release/other.md'], file)).toBe(false);
  });

  it('is true for a folder the file sits in: removing or renaming that folder takes the file with it', () => {
    // `git worktree remove` takes the whole tree; the report may name only a folder above the file.
    expect(namesPath(['/w/tree/.claude'], file)).toBe(true);
    expect(namesPath(['/w/tree'], file)).toBe(true);
  });

  it('is false for a folder that merely shares a prefix with one of the file’s folders', () => {
    expect(namesPath(['/w/tree/.claude-old'], file)).toBe(false);
  });
});

describe('SharedFileWatcher', () => {
  it('two readers of one root share one underlying watch, whatever the spelling', () => {
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner);
    const a = vi.fn();
    const b = vi.fn();
    shared.watch('C:/projects/x', a);
    shared.watch('C:\\projects\\x', b);

    expect(inner.live(), 'the root was watched more than once').toBe(1);
    const batch = { paths: ['C:\\projects\\x\\f.txt'], complete: true };
    inner.opened[0]!.onChange('C:\\projects\\x\\f.txt', batch);
    expect(a).toHaveBeenCalledWith('C:\\projects\\x\\f.txt', batch);
    expect(b).toHaveBeenCalledWith('C:\\projects\\x\\f.txt', batch);
  });

  it('a different directory gets its own watch', () => {
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner);
    shared.watch('C:/projects/x', vi.fn());
    shared.watch('C:/projects/y', vi.fn());
    expect(inner.live()).toBe(2);
  });

  it('closes the underlying watch only when the last reader leaves, and stops reporting to a reader that left', () => {
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner);
    const a = vi.fn();
    const b = vi.fn();
    const ha = shared.watch('C:/p', a);
    const hb = shared.watch('C:/p', b);

    ha.dispose();
    ha.dispose(); // idempotent — must not take the other reader's share with it
    expect(inner.live()).toBe(1);
    inner.opened[0]!.onChange('C:/p/f');
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);

    hb.dispose();
    expect(inner.live()).toBe(0);
    expect(shared.openWatches).toBe(0);
  });

  it('tells every reader a watch failed, and the next reader opens a fresh one', () => {
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner);
    const failedA = vi.fn();
    const failedB = vi.fn();
    shared.watch('C:/p', vi.fn(), { onFailed: failedA });
    shared.watch('C:/p', vi.fn(), { onFailed: failedB });

    inner.opened[0]!.options?.onFailed?.('EPERM');
    expect(failedA).toHaveBeenCalledWith('EPERM');
    expect(failedB).toHaveBeenCalledWith('EPERM');

    shared.watch('C:/p', vi.fn());
    expect(inner.opened, 'a reader joined the dead watch instead of opening a new one').toHaveLength(2);
  });
});

/**
 * #306 — one watch per project root serves everything under it. A watch is recursive, so a reader
 * of a folder INSIDE an already-watched one is served by that watch, filtered to its own subtree,
 * rather than opening a second recursive watch over part of the same tree.
 */
describe('SharedFileWatcher — a folder inside a watched one (#306)', () => {
  it('opens no second watch, and hands the reader only reports about its own subtree', () => {
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner);
    const root = vi.fn();
    const sub = vi.fn();
    shared.watch('C:/p', root);
    shared.watch('C:\\p\\src', sub);
    expect(inner.live(), 'the sub-folder opened its own watch').toBe(1);

    inner.opened[0]!.onChange('C:/p/README.md', { paths: ['C:/p/README.md'], complete: true });
    expect(sub).not.toHaveBeenCalled();

    inner.opened[0]!.onChange('C:/p/src/a.ts', {
      paths: ['C:/p/README.md', 'C:/p/src/a.ts'],
      complete: true,
    });
    expect(sub).toHaveBeenCalledWith('C:/p/src/a.ts', { paths: ['C:/p/src/a.ts'], complete: true });
    expect(root).toHaveBeenCalledTimes(2);
  });

  it('does not take a sibling whose name merely starts the same for a sub-folder', () => {
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner);
    shared.watch('C:/p', vi.fn());
    shared.watch('C:/p2', vi.fn());
    expect(inner.live()).toBe(2);
  });

  it('says nothing to a reader whose folder went away, as a watch of its own would not', () => {
    // A watch on a folder that disappears waits for it, silently, and speaks when it returns. A
    // reader served by the root's watch must see the same: told now, an open editor marks its
    // document deleted and DIRTY, where 027 has it found `unloadable` and clean on its next mount.
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner, () => false); // the folder is not there
    const sub = vi.fn();
    shared.watch('C:/p', vi.fn());
    shared.watch('C:/p/src', sub);

    inner.opened[0]!.onChange('C:/p/src', { paths: ['C:/p/src', 'C:/p/src-moved'], complete: true });
    inner.opened[0]!.onChange('C:/p', { paths: ['C:/p/other'], complete: false });
    expect(sub).not.toHaveBeenCalled();
  });

  it('tells a reader below the watched folder when that folder itself goes, as a watch of its own would (#696, #778)', () => {
    // A worktree opened as its own project, then removed: on macOS and Windows the watch reports only that its own
    // folder went (the root guard), never the files inside it. A preview of a file deep inside must still learn it.
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner, () => false); // nothing is there any more
    const sub = vi.fn();
    shared.watch('C:/wt', vi.fn());
    shared.watch('C:/wt/.claude/skills/release', sub);

    inner.opened[0]!.onChange('C:/wt', { paths: ['C:/wt'], complete: false });
    expect(sub).toHaveBeenCalledWith('C:/wt', { paths: ['C:/wt'], complete: true });
  });

  it('tells the reader its whole folder may have changed when the folder or one above it is reported', () => {
    // A folder renamed away and back is reported, on Windows, as the folder alone — nothing names
    // the files inside it. A reader that only looked for its own paths would never re-check.
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner, () => true);
    const sub = vi.fn();
    shared.watch('C:/p', vi.fn());
    shared.watch('C:/p/src/deep', sub);

    inner.opened[0]!.onChange('C:/p/src', { paths: ['C:/p/src'], complete: true });
    expect(sub).toHaveBeenCalledWith('C:/p/src', { paths: [], complete: false });
  });

  it('passes an incomplete report to every reader under the watch', () => {
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner, () => true);
    const sub = vi.fn();
    shared.watch('C:/p', vi.fn());
    shared.watch('C:/p/src', sub);

    inner.opened[0]!.onChange('C:/p/other', { paths: ['C:/p/other'], complete: false });
    expect(sub).toHaveBeenCalledWith('C:/p/other', { paths: [], complete: false });
  });

  it('keeps the watch open while a reader under it remains, and closes it with the last', () => {
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner);
    const sub = vi.fn();
    const rootHandle = shared.watch('C:/p', vi.fn());
    const subHandle = shared.watch('C:/p/src', sub);

    rootHandle.dispose();
    expect(inner.live(), 'the root reader leaving closed the watch its sub-folder still needs').toBe(1);
    inner.opened[0]!.onChange('C:/p/src/a.ts', { paths: ['C:/p/src/a.ts'], complete: true });
    expect(sub).toHaveBeenCalledTimes(1);

    subHandle.dispose();
    expect(inner.live()).toBe(0);
    expect(shared.openWatches).toBe(0);
  });

  it('tells a reader under the watch when it fails', () => {
    const inner = new FakeWatcher();
    const shared = new SharedFileWatcher(inner);
    const failed = vi.fn();
    shared.watch('C:/p', vi.fn());
    shared.watch('C:/p/src', vi.fn(), { onFailed: failed });

    inner.opened[0]!.options?.onFailed?.('EPERM');
    expect(failed).toHaveBeenCalledWith('EPERM');
  });

  it('opens a watch of its own for a folder reached through a link below the watched one', () => {
    // A recursive watch does not follow a link, and macOS reports changes through one under the real path: a watch on
    // `/` never told a project under `/var/folders/…` about a file created in it.
    const inner = new FakeWatcher();
    const links = new Set(['/w/link']);
    const shared = new SharedFileWatcher(inner, () => true, (path) => links.has(path));
    shared.watch('/w', vi.fn());
    shared.watch('/w/link/proj', vi.fn());
    shared.watch('/w/plain/proj', vi.fn());
    expect(inner.opened.map((o) => o.dir)).toEqual(['/w', '/w/link/proj']);
  });
});

describe('the machine’s limit on watched folders (#922)', () => {
  const failing = (times: number, sync: boolean) => {
    const inner = new FakeWatcher();
    const real = inner.watch.bind(inner);
    let left = times;
    inner.watch = (dir, onChange, options) => {
      const handle = real(dir, onChange, options);
      if (sync && left > 0) {
        left -= 1;
        options?.onFailed?.('ENOSPC');
      }
      return handle;
    };
    return inner;
  };

  it.each([['while it is being opened', true], ['later', false]])('reopens a refused watch once there is room, with every reader still on it: %s', async (_when, sync) => {
    const inner = failing(1, sync);
    const makeRoom = vi.fn(() => true);
    const shared = new SharedFileWatcher(inner, () => true, () => false, makeRoom);
    const tree = { heard: vi.fn(), failed: vi.fn() };
    const editor = vi.fn();
    shared.watch('/p', tree.heard, { onFailed: tree.failed });
    shared.watch('/p/src', editor);
    if (!sync) inner.opened[0]!.options!.onFailed!('ENOSPC');
    await Promise.resolve();
    expect(makeRoom).toHaveBeenCalledExactlyOnceWith('/p');
    expect(tree.failed).not.toHaveBeenCalled();
    expect(inner.live(), 'the refused watch was left open').toBe(1);
    // Nobody saw what changed meanwhile, so whoever was reading is told to read again.
    expect(tree.heard.mock.calls.map((c) => (c[1] as WatchBatch).complete)).toEqual([false]);
    editor.mockClear();
    inner.opened.at(-1)!.onChange('/p/src/x.ts', { paths: ['/p/src/x.ts'], complete: true });
    expect(editor, 'the editor was left behind').toHaveBeenCalledTimes(1);
  });

  it('fails for every reader when no room can be made', () => {
    const inner = failing(0, false);
    const shared = new SharedFileWatcher(inner, () => true, () => false, () => false);
    const failed = vi.fn();
    shared.watch('/p', vi.fn(), { onFailed: failed });
    inner.opened[0]!.options!.onFailed!('ENOSPC');
    expect(failed).toHaveBeenCalledExactlyOnceWith('ENOSPC');
    expect(shared.openWatches).toBe(0);
  });

  it('asks for room for no other failure', () => {
    const inner = failing(0, false);
    const makeRoom = vi.fn(() => true);
    const shared = new SharedFileWatcher(inner, () => true, () => false, makeRoom);
    shared.watch('/p', vi.fn());
    inner.opened[0]!.options!.onFailed!('EPERM');
    expect(makeRoom).not.toHaveBeenCalled();
  });

  it('passes on that a watch has grown', () => {
    const inner = failing(0, false);
    const shared = new SharedFileWatcher(inner);
    const onGrew = vi.fn();
    shared.watch('/p', vi.fn(), { onGrew });
    inner.opened[0]!.options!.onGrew!();
    expect(onGrew).toHaveBeenCalledTimes(1);
  });
});
