import { lstat, mkdir, mkdtemp, readFile, readdir, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IProtectionCopy } from '@throng/core';
import { FileConfigStore } from '../../src/main/config-store.js';

/**
 * A configuration file that is a link is replaced where its real file stands: the staged copy is made beside the
 * real file and renamed onto it, so the write stays all-or-nothing and the link survives (082 FR-091).
 *
 * Layer: integration — the link, the folders and the rename are real.
 */
const posix = process.platform !== 'win32';

let base: string;
let staged: string[];
const protection: IProtectionCopy = {
  capture: () => Promise.resolve({}),
  applyTo: (tmp) => {
    staged.push(tmp);
    return Promise.resolve(true);
  },
};

beforeEach(async () => {
  // The real path: on macOS the temporary folder is reached through the /var link, and the store stages in the real one.
  base = await realpath(await mkdtemp(join(tmpdir(), 'throng-linked-write-')));
  staged = [];
});
afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

describe.skipIf(!posix)('a multi-file write over a linked configuration file', () => {
  it('stages beside the real file, renames onto it and keeps the link', async () => {
    const root = join(base, 'config');
    const dotfiles = join(base, 'dotfiles');
    await mkdir(root);
    await mkdir(dotfiles);
    await writeFile(join(dotfiles, 'settings.json'), '{"old":true}');
    await symlink(join(dotfiles, 'settings.json'), join(root, 'settings.json'));

    const store = new FileConfigStore(root, protection);
    const result = await store.writeFilesAtomic([{ path: join(root, 'settings.json'), content: '{"new":true}' }]);

    expect(result).toEqual({ ok: true });
    expect(staged.map((t) => dirname(t))).toEqual([dotfiles]);
    expect((await lstat(join(root, 'settings.json'))).isSymbolicLink()).toBe(true);
    expect(await readlink(join(root, 'settings.json'))).toBe(join(dotfiles, 'settings.json'));
    expect(await readFile(join(dotfiles, 'settings.json'), 'utf8')).toBe('{"new":true}');
    expect((await readdir(dotfiles)).sort()).toEqual(['settings.json']);
    expect((await readdir(root)).sort()).toEqual(['settings.json']);
  });
});
