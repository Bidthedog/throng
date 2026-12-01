import { chmod, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { IFileSystem } from '@throng/core';
import { FsDecorator, disposeHarness, makeHarness, put, type Harness } from './helpers/transfer-harness.js';

/**
 * A copy keeps each file's permissions, and a cut that is carried out as copy-then-remove keeps modified times,
 * so either result matches a move (082 FR-092, FR-093, SC-038).
 *
 * Layer: integration — modes and times are those of real files in a real temp folder.
 */
const posix = process.platform !== 'win32';
const LONG_AGO = new Date('2020-01-02T03:04:05Z');

/** A rename that cannot cross volumes, so a cut falls back to copy-then-remove. */
class OtherVolume extends FsDecorator {
  override async move(src: string): Promise<string> {
    throw Object.assign(new Error(`EXDEV: cross-device link not permitted, rename '${src}'`), { code: 'EXDEV' });
  }
}

let h: Harness;
beforeEach(async () => {
  h = await makeHarness({ wrapFs: (inner: IFileSystem) => new OtherVolume(inner) });
  await put(join(h.rootA, 'run.sh'), '#!/bin/sh');
  await put(join(h.rootA, 'secret.env'), 'KEY=1');
  await put(join(h.rootA, 'tree', 'inner.sh'), '#!/bin/sh');
  await put(join(h.rootB, 'dest', 'keep.txt'), 'keep');
  await chmod(join(h.rootA, 'run.sh'), 0o755);
  await chmod(join(h.rootA, 'secret.env'), 0o600);
  await chmod(join(h.rootA, 'tree', 'inner.sh'), 0o750);
  for (const p of [join(h.rootA, 'run.sh'), join(h.rootA, 'tree', 'inner.sh')]) await utimes(p, LONG_AGO, LONG_AGO);
});
afterEach(async () => {
  await disposeHarness(h);
});

const item = (name: string) => ({ absPath: join(h.rootA, name), projectId: 'A', projectRoot: h.rootA });
const modeOf = async (...p: string[]): Promise<number> => (await stat(join(...p))).mode & 0o7777;

describe.skipIf(!posix)('permissions on pasted files', () => {
  it('a copy keeps the source mode, execute bit and owner-only files included', async () => {
    await h.svc.paste(1, join(h.rootB, 'dest'), { mode: 'copy', items: [item('run.sh'), item('secret.env'), item('tree')] }).result;
    expect(await modeOf(h.rootB, 'dest', 'run.sh')).toBe(0o755);
    expect(await modeOf(h.rootB, 'dest', 'secret.env')).toBe(0o600);
    expect(await modeOf(h.rootB, 'dest', 'tree', 'inner.sh')).toBe(0o750);
  });

  it('a cut carried out as copy-then-remove keeps the mode and the modified time', async () => {
    await h.svc.paste(1, join(h.rootB, 'dest'), { mode: 'cut', items: [item('run.sh'), item('tree')] }).result;
    expect(await modeOf(h.rootB, 'dest', 'run.sh')).toBe(0o755);
    expect(await modeOf(h.rootB, 'dest', 'tree', 'inner.sh')).toBe(0o750);
    expect((await stat(join(h.rootB, 'dest', 'run.sh'))).mtimeMs).toBe(LONG_AGO.getTime());
    expect((await stat(join(h.rootB, 'dest', 'tree', 'inner.sh'))).mtimeMs).toBe(LONG_AGO.getTime());
  });

  it('an undo that moves an item back across volumes keeps its mode and modified time (082 FR-092)', async () => {
    const r = await h.svc.paste(1, join(h.rootB, 'dest'), { mode: 'cut', items: [item('run.sh'), item('tree')] }).result;
    if (r.undo === null) throw new Error('expected an undo entry');
    const res = await h.svc.applyUndo(r.undo, 'undo');
    expect(res).toMatchObject({ ok: true });
    expect(await modeOf(h.rootA, 'run.sh')).toBe(0o755);
    expect(await modeOf(h.rootA, 'tree', 'inner.sh')).toBe(0o750);
    expect((await stat(join(h.rootA, 'run.sh'))).mtimeMs).toBe(LONG_AGO.getTime());
    expect((await stat(join(h.rootA, 'tree', 'inner.sh'))).mtimeMs).toBe(LONG_AGO.getTime());
  });
});
