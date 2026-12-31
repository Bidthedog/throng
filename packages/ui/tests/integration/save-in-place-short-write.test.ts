import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { writeInPlace } from '../../src/main/atomic-file-replace.js';

/**
 * Layer: integration, on a real file. Only the room on the disk is stood in for: a write takes part of what it is given and
 * says so without failing, and the one after the last of the room is refused, as the system does it.
 */
const disk = vi.hoisted(() => ({ atOnce: Infinity, room: Infinity }));

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  return {
    ...fs,
    open: async (...args: Parameters<typeof fs.open>) => {
      const handle = await fs.open(...args);
      const write = handle.write.bind(handle) as (data: Uint8Array, offset: number, length: number, position: number) => Promise<{ bytesWritten: number }>;
      const limited = async (data: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesWritten: number }> => {
        if (disk.room === 0) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
        const taken = await write(data, offset, Math.min(length, disk.atOnce, disk.room), position);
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
  Object.assign(disk, { atOnce: Infinity, room: Infinity });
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
