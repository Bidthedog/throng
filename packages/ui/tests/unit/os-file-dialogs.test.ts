/**
 * #932 — every folder, file and save dialog asks the user's file manager first and falls back to Electron's, and reveal
 * does the same. The rules for which one answers are the platform's, tested there.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { IOsFileManager, OsPickAnswer, OsPickRequest } from '@throng/core';
import { ElectronShellIntegration } from '../../src/main/electron-shell-integration.js';
import { OsFileDialogs, type DialogOwner, type FileDialogOptions, type OsFileDialogsDeps } from '../../src/main/os-file-dialogs.js';

function rig(answer: OsPickAnswer | Promise<OsPickAnswer>, windowsAreX11 = true) {
  const asked: OsPickRequest[] = [];
  const electron: [string, FileDialogOptions][] = [];
  const fileManager: IOsFileManager = {
    reveal: async () => false,
    pick: (request) => {
      asked.push(request);
      return Promise.resolve(answer);
    },
  };
  const deps: OsFileDialogsDeps<DialogOwner> = {
    fileManager,
    windowsAreX11,
    isFolder: (path) => path === '/work',
    electron: {
      open: async (_owner, options) => {
        electron.push(['open', options]);
        return { canceled: false, filePaths: ['/from/electron'] };
      },
      save: async (_owner, options) => {
        electron.push(['save', options]);
        return { canceled: false, filePath: '/from/electron' };
      },
    },
  };
  return { dialogs: new OsFileDialogs(deps), deps, asked, electron };
}

function owner() {
  const listeners = new Set<() => void>();
  const handle = Buffer.alloc(8);
  handle.writeUInt32LE(0x1a00003, 0);
  const window: DialogOwner = {
    getNativeWindowHandle: () => handle,
    once: (_event, listener) => listeners.add(listener),
    removeListener: (_event, listener) => listeners.delete(listener),
  };
  return { window, listeners };
}

describe('OsFileDialogs', () => {
  it('returns the folder chosen in the file manager\'s dialog, opened over the window that asked', async () => {
    const r = rig({ path: '/work/p' });
    expect(await r.dialogs.open(owner().window, { properties: ['openDirectory'], defaultPath: '/work' })).toEqual({ canceled: false, filePaths: ['/work/p'] });
    expect(r.asked[0]).toMatchObject({ mode: 'folder', folder: '/work', parentWindow: 'x11:1a00003' });
    expect(r.electron).toEqual([]);
  });

  it.each([
    ['/work/notes.md', { folder: '/work', name: 'notes.md' }],
    ['/work', { folder: '/work' }],
    ['notes.md', { name: 'notes.md' }],
  ])('reads a save\'s one path %s as its folder and name', async (defaultPath, expected) => {
    const r = rig({ path: '/work/x' });
    expect(await r.dialogs.save(undefined, { defaultPath })).toEqual({ canceled: false, filePath: '/work/x' });
    const { folder, name } = r.asked[0] ?? {};
    expect({ folder, name }).toEqual({ folder: undefined, name: undefined, ...expected });
  });

  it('reports a cancelled dialog without opening Electron\'s', async () => {
    const r = rig({ path: null });
    expect(await r.dialogs.open(undefined, { properties: ['openFile'] })).toEqual({ canceled: true, filePaths: [] });
    expect(await r.dialogs.save(undefined, {})).toEqual({ canceled: true });
    expect(r.asked.map((a) => a.mode)).toEqual(['file', 'save']);
    expect(r.electron).toEqual([]);
  });

  it('opens Electron\'s, with the caller\'s own options, when the request is left to the OS', async () => {
    const r = rig(null);
    const options = { properties: ['openDirectory'], defaultPath: '/work' };
    expect(await r.dialogs.open(undefined, options)).toEqual({ canceled: false, filePaths: ['/from/electron'] });
    expect(await r.dialogs.save(undefined, { defaultPath: '/work/a' })).toEqual({ canceled: false, filePath: '/from/electron' });
    expect(r.electron).toEqual([['open', options], ['save', { defaultPath: '/work/a' }]]);
  });

  it('still opens a dialog when the starting path cannot be looked at', async () => {
    const r = rig(null);
    const dialogs = new OsFileDialogs<DialogOwner>({ ...r.deps, isFolder: undefined });
    const defaultPath = join(import.meta.dirname, `${'n'.repeat(300)}.md`);
    expect(await dialogs.save(undefined, { defaultPath })).toEqual({ canceled: false, filePath: '/from/electron' });
    expect(r.asked[0]).toMatchObject({ folder: import.meta.dirname });
  });

  it('names no window to the dialog under native Wayland', async () => {
    const r = rig({ path: null }, false);
    await r.dialogs.open(owner().window, {});
    expect(r.asked[0]?.parentWindow).toBe('');
  });

  it('withdraws the dialog when its window closes, and leaves no listener behind', async () => {
    let finish: (answer: OsPickAnswer) => void = () => {};
    const r = rig(new Promise<OsPickAnswer>((done) => (finish = done)));
    const o = owner();
    const open = r.dialogs.open(o.window, {});
    for (const listener of o.listeners) listener();
    expect(r.asked[0]?.signal?.aborted).toBe(true);
    finish({ path: null });
    await open;
    expect(o.listeners.size).toBe(0);
  });

  it('is the only way main opens one, so no dialog can follow another file manager', () => {
    const dir = resolve(import.meta.dirname, '../../src/main');
    const uses = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.ts'))
      .flatMap((name) => [...readFileSync(join(dir, name), 'utf8').matchAll(/dialog\.show(?:Open|Save)Dialog\(/g)].map(() => name));
    // The four are the two fallbacks handed to OsFileDialogs, each with and without an owner.
    expect(uses).toEqual(['main.ts', 'main.ts', 'main.ts', 'main.ts']);
  });
});

describe('revealing a file', () => {
  const integration = (taken: boolean, seen: string[]) =>
    new ElectronShellIntegration(
      { showItemInFolder: (p) => seen.push(`electron ${p}`), openPath: async () => '', openExternal: async () => {} },
      async () => 'file',
      {},
      { platform: 'linux' },
      { reveal: async (p) => (seen.push(`file manager ${p}`), taken), pick: async () => null },
    );

  it('goes to the chosen file manager, and to the OS only when that leaves it', async () => {
    const taken: string[] = [];
    expect(await integration(true, taken).revealInFileManager('/a')).toEqual({ ok: true });
    expect(taken).toEqual(['file manager /a']);
    const left: string[] = [];
    expect(await integration(false, left).revealInFileManager('/a')).toEqual({ ok: true });
    expect(left).toEqual(['file manager /a', 'electron /a']);
  });
});
