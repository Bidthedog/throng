import { win32 } from 'node:path';
import { expect, it, vi } from 'vitest';
import { NodeProgramDetection } from '../../src/program-detection.js';

/**
 * Layer: unit. Windows keeps the server and share a path was given with, so a folder on a share has names that no link
 * connects. The disk is stood in for, since only Windows has these paths: `C:\work` is also a server's `work` share.
 */
const disk = vi.hoisted(() => {
  const folder = (path: string): string => path.toLowerCase().replace('\\\\host-a.example.com\\work', 'c:\\work').replace(/\\$/, '');
  const numbers = new Map<string, bigint>();
  const stat = (path: string): { dev: bigint; ino: bigint } => {
    const at = folder(path);
    const ino = numbers.get(at) ?? BigInt(numbers.size + 1);
    numbers.set(at, ino);
    return { dev: 7n, ino };
  };
  const notALink = (): never => {
    throw Object.assign(new Error('EINVAL'), { code: 'EINVAL' });
  };
  return { stat, notALink };
});
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  realpathSync: (path: string) => path,
  statSync: disk.stat,
  readlinkSync: disk.notALink,
}));
vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof import('node:fs/promises')>()),
  realpath: async (path: string) => path,
  stat: async (path: string) => disk.stat(path),
  readlink: async () => disk.notALink(),
}));

it('leaves out a project folder on Windows when the search path names it through a share', async () => {
  const detection = new NodeProgramDetection({
    os: 'win32',
    env: {},
    searchPath: ['\\\\host-a.example.com\\work\\repo\\bin', '\\\\host-a.example.com\\work\\tools'],
    isProgram: (file) => win32.extname(file) === '.exe',
  });
  const probe = { searchName: 'probe', candidates: [] };
  const skip = { launchDir: '', projectRoots: ['C:\\work\\repo'] };
  expect(detection.detect(probe, skip)).toBe('\\\\host-a.example.com\\work\\tools\\probe.exe');
  expect(await detection.detectAsync(probe, skip)).toBe('\\\\host-a.example.com\\work\\tools\\probe.exe');
});
