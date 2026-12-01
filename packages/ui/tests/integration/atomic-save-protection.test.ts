import { execFileSync } from 'node:child_process';
import { chmod, chown, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeProtectionCopy } from '@throng/platform-node';
import { writeFileAtomic, type SaveStep } from '../../src/main/atomic-file-replace.js';

/**
 * A save never exposes new content to an account the file refuses, keeps the file's protection, and makes the
 * content durable before it replaces the old (082 FR-090, FR-090a, FR-091, SC-037).
 *
 * Layer: integration — the modes, owners and ACLs are those of a real temp folder on the real filesystem.
 */
const posix = process.platform !== 'win32';
// The ACL tools start from a confirmed path (082 FR-014): here, the ones on this machine's PATH.
const copier = new NodeProtectionCopy({ resolve: (id: string) => ({ kind: 'ok' as const, path: id }), searchSkips: () => ({ launchDir: '', projectRoots: [] }) });

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'throng-save-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe.skipIf(!posix)('a save of a private file', () => {
  it('leaves no moment at which the staged copy is readable by group or others', async () => {
    const target = join(dir, 'secret.env');
    await writeFile(target, 'old');
    await chmod(target, 0o600);
    // Large enough that the write takes several turns of the loop, which the watcher below uses to look.
    const data = Buffer.alloc(48 * 1024 * 1024, 'a');
    let looking = true;
    const seen: number[] = [];
    const watcher = (async () => {
      while (looking) {
        for (const name of await readdir(dir)) {
          if (!name.endsWith('.tmp')) continue;
          const info = await stat(join(dir, name)).catch(() => null);
          if (info) seen.push(info.mode & 0o077);
        }
        await new Promise((r) => setImmediate(r));
      }
    })();
    await writeFileAtomic(copier, target, data);
    looking = false;
    await watcher;
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((bits) => bits === 0)).toBe(true);
  });

  it('keeps the permission bits, execute included', async () => {
    const target = join(dir, 'run.sh');
    await writeFile(target, 'old');
    await chmod(target, 0o750);
    await writeFileAtomic(copier, target, Buffer.from('new'));
    expect((await stat(target)).mode & 0o7777).toBe(0o750);
    expect(await readFile(target, 'utf8')).toBe('new');
  });

  it('keeps the group of a file when the user may set it (082 FR-090a)', async () => {
    const other = (process.getgroups?.() ?? []).find((g) => g !== process.getgid?.());
    if (other === undefined) return; // an account in one group has no second group to keep
    const target = join(dir, 'shared.txt');
    await writeFile(target, 'old');
    await chown(target, -1, other);
    await writeFileAtomic(copier, target, Buffer.from('new'));
    expect((await stat(target)).gid).toBe(other);
  });

  it('answers false rather than drop the group when the user may not set it (082 FR-090a)', async () => {
    const stranger = Math.max(...(process.getgroups?.() ?? [0]), process.getgid?.() ?? 0) + 7777;
    const target = join(dir, 'foreign.txt');
    await writeFile(target, 'old');
    const captured = { mode: 0o644, uid: process.getuid?.() ?? 0, gid: stranger, acl: null };
    const tmp = join(dir, 'tmp');
    await writeFile(tmp, '');
    expect(await copier.applyTo(tmp, captured)).toBe(false);
  });

  it('keeps the permission bits when the platform captured nothing to copy (082 FR-090)', async () => {
    const target = join(dir, 'plain.sh');
    await writeFile(target, 'old');
    await chmod(target, 0o755);
    await writeFileAtomic({ capture: async () => null, applyTo: async () => true }, target, Buffer.from('new'));
    expect((await stat(target)).mode & 0o7777).toBe(0o755);
    expect(await readFile(target, 'utf8')).toBe('new');
  });

  it('keeps an extended access control list', async () => {
    const target = join(dir, 'shared.txt');
    await writeFile(target, 'old');
    try {
      execFileSync('setfacl', ['-m', 'u:root:r', target]);
    } catch {
      return; // no ACL support on this machine or folder: nothing to keep
    }
    await writeFileAtomic(copier, target, Buffer.from('new'));
    expect(execFileSync('getfacl', ['--absolute-names', '-c', target], { encoding: 'utf8' })).toContain('user:root:r--');
  });

  it('writes into the existing file when the replacement could not carry its protection', async () => {
    const cannotCarry = { capture: (p: string) => copier.capture(p), applyTo: () => Promise.resolve(false) };
    const target = join(dir, 'x.txt');
    await writeFile(target, 'old content that is longer');
    const before = await stat(target);
    const steps: SaveStep[] = [];
    await writeFileAtomic(cannotCarry, target, Buffer.from('new'), (s) => steps.push(s));
    expect(await readFile(target, 'utf8')).toBe('new');
    expect((await stat(target)).ino).toBe(before.ino);
    expect(steps).toContain('inPlace');
  });
});

describe('the order of a save', () => {
  it('protects the copy before it writes, and syncs the content before it replaces the old file', async () => {
    const target = join(dir, 'a.txt');
    await writeFile(target, 'old');
    const steps: SaveStep[] = [];
    await writeFileAtomic(copier, target, Buffer.from('new'), (s) => steps.push(s));
    const at = (s: SaveStep): number => steps.indexOf(s);
    expect(at('create')).toBeGreaterThanOrEqual(0);
    expect(at('create')).toBeLessThan(at('write'));
    expect(at('write')).toBeLessThan(at('sync'));
    expect(at('sync')).toBeLessThan(at('rename'));
    if (posix) expect(at('rename')).toBeLessThan(at('syncDir'));
    if (posix) {
      // A file with a protection to copy has it copied before the first byte.
      expect(at('protect')).toBeGreaterThanOrEqual(0);
      expect(at('protect')).toBeLessThan(at('write'));
    }
  });

  // Windows used to capture the folder's protection, fail to stage, and reach the in-place write, which answered with an
  // EISDIR of its own: a different cause, after a slow capture, from a fallback a folder must never reach.
  it('refuses a folder before it captures, stages or writes anything, with the same cause everywhere', async () => {
    const target = join(dir, 'settings.json');
    await mkdir(target);
    const asked: string[] = [];
    const watching = { capture: async (p: string) => (asked.push(p), null), applyTo: async () => true };
    const steps: SaveStep[] = [];
    await expect(writeFileAtomic(watching, target, Buffer.from('new'), (s) => steps.push(s))).rejects.toMatchObject({ code: 'EISDIR' });
    expect(asked).toEqual([]);
    expect(steps).toEqual([]);
    expect(await readdir(dir)).toEqual(['settings.json']);
  });
});
