import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { skipOnWindows } from '@throng/core/testing';
import { LinuxOsFileManager } from '../../src/linux-os-file-manager.js';
import { LinuxProgramDetection } from '../../src/linux-program-detection.js';
import type { Gio } from '../../src/linux-gio.js';

/**
 * A project folder on a mount whose server has gone. A synchronous call on it holds the whole process, and an
 * asynchronous one never settles and keeps its thread; both are stood in for here, since a test cannot make such a mount.
 */
const mount = vi.hoisted(() => ({ heldTheProcess: false, asked: [] as string[], unanswered: [] as string[], answer: [] as (() => void)[], failing: '' }));
const isGone = (path: unknown): boolean => String(path).startsWith('/gone');

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  const realpathSync = (path: string): string => {
    if (!isGone(path)) return fs.realpathSync(path);
    mount.heldTheProcess = true;
    return path;
  };
  return { ...fs, realpathSync };
});
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  const realpath = (path: string): Promise<string> => {
    mount.asked.push(path);
    if (path === mount.failing) return Promise.reject(Object.assign(new Error('EIO'), { code: 'EIO' }));
    if (!isGone(path)) return fs.realpath(path);
    mount.unanswered.push(path);
    return new Promise((resolve) => mount.answer.push(() => resolve(path)));
  };
  return { ...fs, realpath };
});

/** The promise's value, or `'still waiting'` when half a minute of timers does not settle it. */
async function within30s<T>(promise: Promise<T>): Promise<T | 'still waiting'> {
  let settled = false;
  void promise.finally(() => (settled = true));
  for (let i = 0; i < 300 && !settled; i += 1) {
    await vi.advanceTimersByTimeAsync(100);
    // The real files answer between timers. One read of this test's own takes as long as one of the search's, however
    // busy the machine is, where a bare turn of the event loop does not.
    await stat(tmpdir());
    await new Promise((resolve) => setImmediate(resolve));
  }
  return settled ? promise : 'still waiting';
}

describe.skipIf(skipOnWindows('uses /-rooted paths'))('a project folder that does not answer', () => {
  let bin: string;

  beforeEach(() => {
    bin = mkdtempSync(join(tmpdir(), 'throng-gone-'));
    for (const name of ['dolphin', 'git', 'rg']) writeFileSync(join(bin, name), '#!/bin/sh\n', { mode: 0o755 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });
  afterEach(async () => {
    for (const answer of mount.answer.splice(0)) answer();
    await new Promise((resolve) => setImmediate(resolve));
    Object.assign(mount, { heldTheProcess: false, asked: [], unanswered: [], failing: '' });
    vi.useRealTimers();
    rmSync(bin, { recursive: true, force: true });
  });

  it('does not hold the process while a file is shown in the default file manager', async () => {
    const launches: string[] = [];
    const gio: Gio = {
      defaultFolderApp: () => ({ id: 'org.kde.dolphin.desktop', executable: 'dolphin', args: '%u', terminal: false, categories: ['FileManager'] }),
      launch: (program) => launches.push(program) > 0,
      call: () => Promise.resolve(null),
    };
    const manager = new LinuxOsFileManager({ gio, env: { PATH: bin }, skip: () => ({ launchDir: '', projectRoots: ['/gone/project'] }) });
    expect(await within30s(manager.reveal('/work/a.txt'))).toBe(true);
    expect(launches).toEqual([join(bin, 'dolphin')]);
    expect(mount.heldTheProcess).toBe(false);
  });

  it('does not stop the search for a program', async () => {
    const detection = new LinuxProgramDetection({ env: {}, searchPath: [bin] });
    const found = detection.detectAsync({ searchName: 'git', candidates: [] }, { launchDir: '', projectRoots: ['/gone/project'] });
    expect(await within30s(found)).toBe(join(bin, 'git'));
  });

  /** A project opened through a link, whose own folder is on the search path before the installed program's. */
  function linkedProject(): { project: string; detection: LinuxProgramDetection } {
    mkdirSync(join(bin, 'real/bin'), { recursive: true });
    writeFileSync(join(bin, 'real/bin/git'), '#!/bin/sh\n', { mode: 0o755 });
    symlinkSync(join(bin, 'real'), join(bin, 'project'));
    return { project: join(bin, 'project'), detection: new LinuxProgramDetection({ env: {}, searchPath: [join(bin, 'real/bin'), bin] }) };
  }

  it('is not what a folder is taken for when it answered while this thread was busy', async () => {
    const { project, detection } = linkedProject();
    const found = detection.detectAsync({ searchName: 'git', candidates: [] }, { launchDir: '', projectRoots: [project] });
    while (!mount.asked.includes(project)) await new Promise((resolve) => setImmediate(resolve));
    // The answer comes from another thread while this one is held; the time limit is then reached before it is read.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    vi.advanceTimersByTime(60_000);
    expect(await found).toBe(join(bin, 'git'));
  });

  it('does not make the search forget where another project folder leads', async () => {
    const { project, detection } = linkedProject();
    const search = (projectRoots: string[]): Promise<string | null> => detection.detectAsync({ searchName: 'git', candidates: [] }, { launchDir: '', projectRoots });
    expect(await within30s(search([project]))).toBe(join(bin, 'git'));
    const all = [project, '/gone/a', '/gone/b'];
    expect(await within30s(search(all))).toBe(join(bin, 'git'));
    // Both folders are late by now, so no other is asked.
    expect(await within30s(search(all))).toBe(join(bin, 'git'));
  });

  it('is taken to lead where it last did when it answers with an error, then and in later searches', async () => {
    const { project, detection } = linkedProject();
    const search = (projectRoots: string[]): Promise<string | null> => detection.detectAsync({ searchName: 'git', candidates: [] }, { launchDir: '', projectRoots });
    expect(await within30s(search([project]))).toBe(join(bin, 'git'));
    mount.failing = project;
    expect(await within30s(search([project]))).toBe(join(bin, 'git'));
    mount.failing = '';
    // Two others are late, so this one is not asked again.
    expect(await within30s(search(['/gone/a', '/gone/b', project]))).toBe(join(bin, 'git'));
  });

  it('leaves threads free for other files, however many such folders and searches there are', async () => {
    const detection = new LinuxProgramDetection({ env: {}, searchPath: [bin] });
    const skip = { launchDir: '', projectRoots: ['/gone/a', '/gone/b', '/gone/c', '/gone/d', '/gone/e'] };
    const search = (): Promise<(string | null)[]> => Promise.all(['dolphin', 'git', 'rg'].map((searchName) => detection.detectAsync({ searchName, candidates: [] }, skip)));
    const all = ['dolphin', 'git', 'rg'].map((name) => join(bin, name));
    expect(await within30s(search())).toEqual(all);
    expect(await within30s(search())).toEqual(all);
    // Node reads files with four threads, and each unanswered question keeps one.
    expect(mount.unanswered.length).toBeLessThanOrEqual(2);
  });
});
