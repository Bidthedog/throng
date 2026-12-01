import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';
import { FileConfigStore } from '../../src/main/config-store.js';

/**
 * A configuration file that can be written but sits in a folder that takes no new files is still saved, in place,
 * as it was before saves were staged (082 FR-090a, FR-091); the refusal to stage is not a refusal to save.
 *
 * Layer: integration — the folder mode and the link are real. Root ignores folder modes, so it cannot arrange this.
 */
const canArrange = process.platform !== 'win32' && process.getuid?.() !== 0;

let base: string;
let locked: string;
beforeEach(async () => {
  base = await mkdtemp(join(tmpdir(), 'throng-ro-folder-'));
});
afterEach(async () => {
  if (locked) await chmod(locked, 0o755);
  await rm(base, { recursive: true, force: true });
});

describe.skipIf(!canArrange)('a write where the folder takes no new files', () => {
  it('saves the file in place, through a link into that folder too', async () => {
    const root = join(base, 'config');
    locked = join(base, 'dotfiles');
    await mkdir(root);
    await mkdir(locked);
    await writeFile(join(locked, 'settings.json'), '{"old":true}');
    await symlink(join(locked, 'settings.json'), join(root, 'settings.json'));
    await chmod(locked, 0o555);

    const store = new FileConfigStore(root, NOTHING_TO_PROTECT);
    const single = await store.write({ kind: 'settings' } as never, { version: 1 } as never);
    expect(single.ok).toBe(true);

    const many = await store.writeFilesAtomic([{ path: join(root, 'settings.json'), content: '{"new":true}' }]);
    expect(many).toEqual({ ok: true });
    expect(await readFile(join(locked, 'settings.json'), 'utf8')).toBe('{"new":true}');
    expect((await readdir(locked)).sort()).toEqual(['settings.json']);
  });
});
