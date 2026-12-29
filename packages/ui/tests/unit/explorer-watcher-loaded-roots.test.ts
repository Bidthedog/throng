/**
 * #922 — a loaded project keeps its folder watch while another is shown, so switching never rebuilds one; and what that
 * costs the machine's watch limit is bounded.
 */
import { describe, expect, it, vi } from 'vitest';
import type { IFileWatcher, RescopableWatch, WatchBatch, WatchOptions } from '@throng/core';
import { ExplorerWatcher } from '../../src/main/explorer-watcher.js';

interface Opened {
  dir: string;
  live: boolean;
  change: (path: string, batch?: WatchBatch) => void;
  fail: (reason: string) => void;
  grow: (folders: number) => void;
}

/** Every folder under `/big…` counts 1,000 folders, any other 10. */
class FakeWatcher implements IFileWatcher {
  readonly opened: Opened[] = [];
  /** Roots whose watch fails before `watch` has returned its handle, and why. */
  readonly refused = new Map<string, string>();

  watch(dir: string, onChange: (path: string, batch?: WatchBatch) => void, options?: WatchOptions): RescopableWatch {
    let folders = dir.startsWith('/big') ? 1000 : 10;
    const entry: Opened = {
      dir, live: true, change: onChange,
      fail: (reason) => options?.onFailed?.(reason),
      grow: (to) => {
        folders = to;
        options?.onGrew?.();
      },
    };
    this.opened.push(entry);
    const refusal = this.refused.get(dir);
    if (refusal !== undefined) entry.fail(refusal);
    return { dispose: () => void (entry.live = false), rescope: () => undefined, watched: () => folders };
  }

  live(): string[] {
    return this.opened.filter((o) => o.live).map((o) => o.dir);
  }

  of(dir: string): Opened {
    return this.opened.filter((o) => o.dir === dir).at(-1)!;
  }
}

function rig(inactiveLimit: number | null = null) {
  const inner = new FakeWatcher();
  const heard: { root: string; active: boolean }[] = [];
  const failed = vi.fn();
  const released: string[] = [];
  const watcher = new ExplorerWatcher(
    inner,
    (_evt, root, _paths, active) => heard.push({ root, active }),
    failed,
    undefined,
    { inactiveFolders: inactiveLimit, onReleased: (root) => released.push(root) },
  );
  return { inner, heard, failed, released, watcher };
}

describe('the folder watch of a loaded project', () => {
  it('stays open while another project is shown, and is not opened again on the way back', () => {
    const { inner, watcher } = rig();
    watcher.setLoadedRoots(['/a', '/b']);
    watcher.setRoot('/a');
    watcher.setRoot('/b');
    watcher.setRoot('/a');
    expect(inner.opened.map((o) => o.dir)).toEqual(['/a', '/b']);
    expect(inner.live()).toEqual(['/a', '/b']);
  });

  it('closes when the project is unloaded, and with it whatever else is kept for that root', () => {
    const { inner, watcher, released } = rig();
    watcher.setLoadedRoots(['/a', '/b']);
    watcher.setRoot('/a');
    watcher.setRoot('/b');
    watcher.setLoadedRoots(['/b']);
    expect(inner.live()).toEqual(['/b']);
    expect(released).toEqual(['/a']);
  });

  it('closes when a project that is not loaded stops being shown', () => {
    const { inner, watcher } = rig();
    watcher.setRoot('/a');
    watcher.setRoot(null);
    expect(inner.live()).toEqual([]);
  });

  it('keeps the shown project’s watch although the loaded set has not named it yet', () => {
    const { inner, watcher } = rig();
    watcher.setRoot('/a');
    watcher.setLoadedRoots([]);
    expect(inner.live()).toEqual(['/a']);
  });

  it('closes when the project being shown is unloaded, and opens again when it is next shown', () => {
    const { inner, watcher, released } = rig();
    watcher.setLoadedRoots(['/a']);
    watcher.setRoot('/a');
    watcher.setLoadedRoots([]);
    expect(inner.live()).toEqual([]);
    expect(released).toEqual(['/a']);
    watcher.setRoot('/a');
    expect(inner.live()).toEqual(['/a']);
  });

  it('matches roots however they are spelled', () => {
    const { inner, watcher } = rig();
    watcher.setLoadedRoots(['C:/work/a', '/b']);
    watcher.setRoot('C:\\work\\a');
    watcher.setRoot('/b');
    expect(inner.live()).toEqual(['C:\\work\\a', '/b']);
  });

  it('says whether a change is in the shown project, so only that one reaches the windows', () => {
    const { inner, heard, watcher } = rig();
    watcher.setLoadedRoots(['/a', '/b']);
    watcher.setRoot('/a');
    watcher.setRoot('/b');
    inner.of('/a').change('/a/x.ts');
    inner.of('/b').change('/b/x.ts');
    expect(heard).toEqual([{ root: '/a', active: false }, { root: '/b', active: true }]);
  });

  it('gives up the projects unseen longest once the ones not shown hold too many folders', () => {
    const { inner, watcher, released } = rig(2000);
    watcher.setLoadedRoots(['/big1', '/big2', '/big3', '/big4']);
    for (const root of ['/big1', '/big2', '/big1', '/big3', '/big4']) watcher.setRoot(root);
    expect(inner.live()).toEqual(['/big1', '/big3', '/big4']);
    expect(released).toEqual(['/big2']);
    watcher.setRoot('/big2');
    expect(inner.live()).toEqual(['/big3', '/big4', '/big2']);
  });

  it('checks again while a project left early is still being walked', () => {
    const { inner, watcher, released } = rig(2000);
    watcher.setLoadedRoots(['/a', '/b']);
    watcher.setRoot('/a');
    watcher.setRoot('/b');
    inner.of('/a').grow(1500);
    expect(released).toEqual([]);
    inner.of('/b').grow(9000);
    expect(released, 'the shown project is not held to the share').toEqual([]);
    inner.of('/a').grow(2500);
    expect(released).toEqual(['/a']);
    expect(inner.live()).toEqual(['/b']);
  });

  it('frees every project not shown to make room, except for one of those itself', () => {
    const { inner, watcher, released } = rig();
    watcher.setLoadedRoots(['/a', '/b', '/c']);
    for (const root of ['/a', '/b', '/c']) watcher.setRoot(root);
    expect(watcher.makeRoom('/a')).toBe(false);
    expect(watcher.makeRoom('/a/src')).toBe(false);
    expect(released).toEqual([]);
    expect(watcher.makeRoom('/c')).toBe(true);
    expect(released).toEqual(['/a', '/b']);
    expect(inner.live()).toEqual(['/c']);
    expect(watcher.makeRoom('/c'), 'there was nothing left to give up').toBe(false);
  });

  it('says so when the shown project is refused a watch as it is opened', () => {
    const { inner, watcher, failed } = rig();
    inner.refused.set('/a', 'ENOSPC');
    watcher.setRoot('/a');
    expect(failed).toHaveBeenCalledExactlyOnceWith('/a', 'ENOSPC');
    expect(watcher.keeps('/a')).toBe(false);
    expect(inner.live(), 'the dead watch was kept').toEqual([]);
  });

  it('opens a failed project afresh when it is shown again', () => {
    const { inner, watcher, failed } = rig();
    watcher.setLoadedRoots(['/a', '/b']);
    watcher.setRoot('/a');
    inner.of('/a').fail('EPERM');
    expect(failed).toHaveBeenCalledTimes(1);
    expect(watcher.keeps('/a')).toBe(false);
    watcher.setRoot('/b');
    watcher.setRoot('/a');
    expect(inner.opened.filter((o) => o.dir === '/a')).toHaveLength(2);
  });

  it('raises nothing for a project not shown, and opens it afresh when it is', () => {
    const { inner, watcher, failed } = rig();
    watcher.setLoadedRoots(['/a', '/b']);
    watcher.setRoot('/a');
    watcher.setRoot('/b');
    inner.of('/a').fail('EPERM');
    expect(failed).not.toHaveBeenCalled();
    watcher.setRoot('/a');
    expect(inner.opened.filter((o) => o.dir === '/a')).toHaveLength(2);
  });

  it('closes everything on dispose', () => {
    const { inner, watcher } = rig();
    watcher.setLoadedRoots(['/a', '/b']);
    watcher.setRoot('/a');
    watcher.setRoot('/b');
    watcher.dispose();
    expect(inner.live()).toEqual([]);
  });
});
