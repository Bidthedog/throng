import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type IProtectionCopy } from '@throng/core';
import { writeInPlace } from '../../src/main/atomic-file-replace.js';
import { FileConfigStore } from '../../src/main/config-store.js';

/**
 * Layer: integration, on a real file. Only the room on the disk is stood in for: a write takes part of what it is given and
 * says so without failing, and the one after the last of the room is refused, as the system does it.
 *
 * `largest` is a full disk: a file keeps the room it has and cannot grow past it. `room` is all that can be written, as on
 * a share that drops: once it is used up, nothing can be put back either.
 */
const disk = vi.hoisted(() => ({ atOnce: Infinity, room: Infinity, largest: Infinity }));

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  return {
    ...fs,
    open: async (...args: Parameters<typeof fs.open>) => {
      const handle = await fs.open(...args);
      const write = handle.write.bind(handle) as (data: Uint8Array, offset: number, length: number, position: number) => Promise<{ bytesWritten: number }>;
      const limited = async (data: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesWritten: number }> => {
        const free = Math.min(disk.room, disk.largest - position);
        if (free <= 0) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
        const taken = await write(data, offset, Math.min(length, disk.atOnce, free), position);
        disk.room -= taken.bytesWritten;
        return taken;
      };
      return Object.assign(handle, { write: limited });
    },
  };
});

const text = Buffer.from(Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n'));
let dir: string;
let file: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'throng-in-place-'));
  file = join(dir, 'file');
  await writeFile(file, 'old text');
});
afterEach(async () => {
  Object.assign(disk, { atOnce: Infinity, room: Infinity, largest: Infinity });
  await rm(dir, { recursive: true, force: true });
});

it('writes the whole text when the system takes it in parts', async () => {
  disk.atOnce = 1_000;
  await writeInPlace(file, text);
  expect((await readFile(file)).equals(text)).toBe(true);
});

it('fails when the disk has no room for all of the text', async () => {
  disk.room = 1_000;
  await expect(writeInPlace(file, text)).rejects.toMatchObject({ code: 'ENOSPC' });
});

it('leaves the file as it was when the disk has no room for the new text', async () => {
  disk.largest = 1_000;
  await expect(writeInPlace(file, text)).rejects.toMatchObject({ code: 'ENOSPC' });
  expect(await readFile(file, 'utf8')).toBe('old text');
});

/** A protection no copy can carry, so every save of a file that exists is written in place. */
const IN_PLACE_ONLY: IProtectionCopy = { capture: () => Promise.resolve({} as never), applyTo: () => Promise.resolve(false) };

it('puts every file of a settings write back when one of them does not fit', async () => {
  const store = new FileConfigStore(dir, IN_PLACE_ONLY);
  const other = join(dir, 'other');
  await writeFile(other, 'other text');
  disk.largest = 1_000;
  const result = await store.writeFilesAtomic([
    { path: other, content: 'new' },
    { path: file, content: text.toString() },
  ]);
  expect(result).toMatchObject({ ok: false, failedPath: file });
  expect(await readFile(other, 'utf8')).toBe('other text');
  expect(await readFile(file, 'utf8')).toBe('old text');
});
