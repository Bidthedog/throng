import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runProtectionCopyContract, skipUnlessWindows } from '@throng/core/testing';
import { WindowsProtectionCopy, type WindowsAclPort } from '../../src/windows-protection-copy.js';

/**
 * ProtectionCopy on Windows: an explicit access control entry passes from a file to its replacement (082 FR-090a).
 *
 * Layer: contract — the list is NTFS's; only a real file on a real volume carries one.
 */
describe.skipIf(skipUnlessWindows('reads and sets NTFS access control lists'))('WindowsProtectionCopy on real files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'throng-acl-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name: string): string => {
    const path = join(dir, name);
    writeFileSync(path, 'x');
    return path;
  };
  const icacls = (path: string): string => execFileSync('icacls', [path], { encoding: 'utf8' });

  it('meets the shared contract', async () => {
    await runProtectionCopyContract({
      make: () => new WindowsProtectionCopy(),
      existing: () => file('shared-existing.txt'),
      replacement: () => file('shared-replacement.txt'),
      missing: () => join(dir, 'shared-missing.txt'),
    });
  });

  it('captures a real DACL and puts its explicit entry on the replacement', async () => {
    const from = file('from.txt');
    const to = file('to.txt');
    execFileSync('icacls', [from, '/grant', '*S-1-5-32-545:(R)']);
    const copy = new WindowsProtectionCopy();
    const captured = await copy.capture(from);
    expect(captured).toMatch(/^D:/);
    // SDDL names a well-known SID by its alias (BU for S-1-5-32-545); the entry has no ID flag, so it is explicit.
    expect(captured).toMatch(/\(A;;FR;;;(BU|S-1-5-32-545)\)/);
    // icacls marks an inherited entry (I); the folder already gives Users an inherited one, so only an explicit (R) shows the copy.
    const explicitUsersRead = /(BUILTIN\\Users|\*S-1-5-32-545):\(R\)/;
    expect(icacls(to)).not.toMatch(explicitUsersRead);
    expect(await copy.applyTo(to, captured)).toBe(true);
    expect(icacls(to)).toMatch(explicitUsersRead);
  });

  it('keeps a protected list protected, with none of the folder’s entries added back', async () => {
    const folder = join(dir, 'inheriting');
    mkdirSync(folder);
    execFileSync('icacls', [folder, '/grant', '*S-1-5-32-545:(OI)(CI)(R)']);
    const from = join(folder, 'private.txt');
    const to = join(folder, 'private.tmp');
    writeFileSync(from, 'x');
    writeFileSync(to, 'x');
    // Break inheritance and drop the inherited entries: the file keeps only what was set on it.
    execFileSync('icacls', [from, '/inheritance:r', '/grant:r', `${process.env['USERNAME'] ?? '*S-1-3-4'}:(F)`]);
    const copy = new WindowsProtectionCopy();
    const captured = await copy.capture(from);
    expect(captured).toMatch(/^D:P/);
    expect(await copy.applyTo(to, captured)).toBe(true);
    expect(icacls(to)).not.toMatch(/BUILTIN\\Users|\*S-1-5-32-545/);
  });
});

describe('WindowsProtectionCopy with the system calls injected', () => {
  const port = (over: Partial<WindowsAclPort>): WindowsAclPort => ({
    readDacl: () => 'D:(A;;FA;;;WD)',
    writeDacl: () => undefined,
    ...over,
  });

  it('carries the list it read to the replacement', async () => {
    const written: [string, string][] = [];
    const copy = new WindowsProtectionCopy(port({ writeDacl: (path, sddl) => void written.push([path, sddl]) }));
    const sddl = await copy.capture('C:\\p\\a.txt');
    expect(sddl).toBe('D:(A;;FA;;;WD)');
    expect(await copy.applyTo('C:\\p\\tmp', sddl)).toBe(true);
    expect(written).toEqual([['C:\\p\\tmp', 'D:(A;;FA;;;WD)']]);
  });

  it('answers false when the list cannot be set, and never reads a failed read as "no list" (082 FR-090a)', async () => {
    const refuse = (): never => {
      throw new Error('Access denied');
    };
    const failing = new WindowsProtectionCopy(port({ readDacl: refuse, writeDacl: refuse }));
    expect(await failing.applyTo('C:\\p\\tmp', 'D:')).toBe(false);
    // A refused read says nothing about the list: the save must write into the file, not replace it.
    const captured = await failing.capture('C:\\p\\a.txt');
    expect(captured).not.toBeNull();
    expect(await new WindowsProtectionCopy(port({})).applyTo('C:\\p\\tmp', captured)).toBe(false);
  });

  it('reads a path with no file, or an empty answer, as nothing to keep', async () => {
    expect(await new WindowsProtectionCopy(port({ readDacl: () => null })).capture('C:\\p\\a.txt')).toBeNull();
    expect(await new WindowsProtectionCopy(port({ readDacl: () => '' })).capture('C:\\p\\a.txt')).toBeNull();
  });
});
