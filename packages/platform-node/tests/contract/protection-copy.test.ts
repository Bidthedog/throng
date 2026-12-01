import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NO_PROGRAMS } from '@throng/core';
import { skipOnWindows, skipUnlessLinux } from '@throng/core/testing';
import { NodeProtectionCopy } from '../../src/node-protection-copy.js';

/**
 * ProtectionCopy on POSIX: permission bits, group and ACL pass from a file to its replacement, and a protection the
 * replacement cannot carry answers false (082 FR-090a).
 *
 * Layer: contract — the modes and ACLs are those of real files in a real temp folder.
 */
describe.skipIf(skipOnWindows('POSIX modes and ACL tools; Windows has its own copier'))('NodeProtectionCopy', () => {
  let dir: string;
  // The ACL tools start from a confirmed path (082 FR-014): here, the ones on this machine's PATH.
  const copy = new NodeProtectionCopy({ resolve: (id: string) => ({ kind: 'ok' as const, path: id }), searchSkips: () => ({ launchDir: '', projectRoots: [] }) });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'throng-protect-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it.skipIf(skipUnlessLinux('getfacl and setfacl are the Linux ACL tools'))('keeps the file in place when the ACL tools are not set, rather than lose a list it could not read (082 FR-090a)', async () => {
    const unset = new NodeProtectionCopy(NO_PROGRAMS);
    const from = file('from', 0o640);
    const to = file('to', 0o600);
    const captured = await unset.capture(from);
    expect(await unset.applyTo(to, captured)).toBe(false);
  });

  it.skipIf(skipUnlessLinux('getfacl is the Linux ACL tool'))('treats a getfacl that fails as an unreadable list, not as no list (082 FR-090a)', async () => {
    const failing = new NodeProtectionCopy({ resolve: () => ({ kind: 'ok' as const, path: 'false' }), searchSkips: () => ({ launchDir: '', projectRoots: [] }) });
    const from = file('from', 0o640);
    const to = file('to', 0o600);
    expect(await failing.applyTo(to, await failing.capture(from))).toBe(false);
  });

  describe('on macOS', () => {
    const none = { resolve: () => ({ kind: 'notSet' as const, id: 'x' }), searchSkips: () => ({ launchDir: '', projectRoots: [] }) } as never;
    const plain = 'drwxr-xr-x  2 u  staff  64 Jan  1 00:00 /p/a.txt\n';
    const withEntry = `${plain} 0: user:guest deny write\n`;
    const on = (listing: string | null | 'unavailable') => new NodeProtectionCopy(none, 'darwin', async () => listing);

    it('stages a file with no access entries', async () => {
      const from = file('from', 0o640);
      const to = file('to', 0o600);
      expect(await on(plain).applyTo(to, await on(plain).capture(from))).toBe(true);
    });

    it('writes in place when the file carries an access entry (082 FR-090a)', async () => {
      const from = file('from', 0o640);
      const to = file('to', 0o600);
      expect(await on(withEntry).applyTo(to, await on(withEntry).capture(from))).toBe(false);
    });

    it('writes in place when ls is not set', async () => {
      const from = file('from', 0o640);
      const to = file('to', 0o600);
      expect(await on('unavailable').applyTo(to, await on('unavailable').capture(from))).toBe(false);
    });

    it('writes in place when the entries could not be read', async () => {
      const from = file('from', 0o640);
      const to = file('to', 0o600);
      expect(await on(null).applyTo(to, await on(null).capture(from))).toBe(false);
    });
  });

  const file = (name: string, mode: number): string => {
    const path = join(dir, name);
    writeFileSync(path, 'x');
    chmodSync(path, mode);
    return path;
  };

  it('takes nothing from a file that is not there', async () => {
    expect(await copy.capture(join(dir, 'missing'))).toBeNull();
  });

  it('puts the permission bits of one file on another', async () => {
    const from = file('from', 0o750);
    const to = file('to', 0o600);
    expect(await copy.applyTo(to, await copy.capture(from))).toBe(true);
    expect(statSync(to).mode & 0o7777).toBe(0o750);
  });

  it('answers false for a file owned by another account when it cannot take ownership', async () => {
    const to = file('to', 0o600);
    const foreign = { mode: 0o600, uid: (process.getuid?.() ?? 0) + 1, gid: 0, acl: null };
    if (process.getuid?.() === 0) return; // root can hand a file to anyone
    expect(await copy.applyTo(to, foreign)).toBe(false);
  });

  it('puts an extended ACL on the replacement', async () => {
    const from = file('from', 0o640);
    try {
      execFileSync('setfacl', ['-m', 'u:root:r', from]);
    } catch {
      return; // no ACL support here
    }
    const to = file('to', 0o600);
    expect(await copy.applyTo(to, await copy.capture(from))).toBe(true);
    expect(execFileSync('getfacl', ['--absolute-names', '-c', to], { encoding: 'utf8' })).toContain('user:root:r--');
  });
});
