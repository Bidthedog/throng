/**
 * 082 FR-031, SC-014 — when the per-user runtime folder is unavailable, throng still gets a folder only the user can
 * reach, and never tells the user to do something their account cannot.
 *
 * Layer: contract — the folders are real ones in a real temp location.
 */
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runRuntimeDirContract, skipUnlessLinux } from '@throng/core/testing';
import { LinuxRuntimeDir, ipcDirectoryCandidates, resolveIpcDirectory } from '../../src/linux-host.js';

describe.skipIf(skipUnlessLinux('the runtime folder rules are the Linux ones'))('the runtime folder', () => {
  let base: string;
  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'throng-rt-'));
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it('meets the shared RuntimeDir contract', () => {
    const blocker = join(base, 'blocked');
    writeFileSync(blocker, 'x');
    runRuntimeDirContract({
      working: () => new LinuxRuntimeDir({ XDG_RUNTIME_DIR: join(base, 'run') }, process.getuid?.(), join(base, 'home')),
      // The session folder is a file, so the first choice fails; the per-user folder under the temp folder is next.
      preferredUnusable: () => new LinuxRuntimeDir({ XDG_RUNTIME_DIR: blocker }, process.getuid?.(), join(base, 'home')),
      isOwnerOnly: (dir) => (statSync(dir).mode & 0o077) === 0,
      exists: (dir) => statSync(dir, { throwIfNoEntry: false }) !== undefined,
    });
  });

  it('prefers the session runtime folder when the user can use it', () => {
    const runtime = join(base, 'run');
    mkdirSync(runtime);
    const dir = resolveIpcDirectory([join(runtime, 'throng'), join(base, 'other')]);
    expect(dir).toBe(join(runtime, 'throng'));
    expect(statSync(dir).mode & 0o077).toBe(0);
  });

  it('falls back to a folder only the user can reach when the preferred one cannot be used', () => {
    const blocker = join(base, 'not-a-folder');
    writeFileSync(blocker, 'x');
    const fallback = join(base, 'fallback');
    const dir = resolveIpcDirectory([join(blocker, 'throng'), fallback]);
    expect(dir).toBe(fallback);
    expect(statSync(dir).mode & 0o077).toBe(0);
  });

  it('tightens a fallback that exists with wider permissions', () => {
    const wide = join(base, 'wide');
    mkdirSync(wide, { mode: 0o777 });
    expect(statSync(resolveIpcDirectory([wide])).mode & 0o077).toBe(0);
  });

  it('lists the session folder first, then per-user places that never depend on the session', () => {
    const list = ipcDirectoryCandidates({ XDG_RUNTIME_DIR: '/run/user/1000' }, 1000, '/home/u');
    expect(list[0]).toBe('/run/user/1000/throng');
    expect(list.length).toBeGreaterThan(1);
    expect(list.slice(1).every((p) => !p.startsWith('/run/user'))).toBe(true);
  });

  it('when no place works, explains the fact and asks the user for nothing they cannot do', () => {
    const blocker = join(base, 'f');
    writeFileSync(blocker, 'x');
    let message = '';
    try {
      resolveIpcDirectory([join(blocker, 'a'), join(blocker, 'b')]);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).not.toBe('');
    expect(message).not.toMatch(/\b(sudo|chmod|chown|remove|delete|administrator|root)\b/i);
  });
});
