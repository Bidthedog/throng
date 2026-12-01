import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { skipUnlessLinux } from '@throng/core/testing';
import { LinuxTrash } from '@throng/platform-linux';

/**
 * Undo of a delete restores only an item the user's own account placed in the trash, from a trash location the
 * freedesktop trash standard trusts for that account (082 FR-089, R-74).
 *
 * Layer: contract — the trash is a layout on real disks, owned by real accounts; the test makes its own tree.
 */
const ME = process.getuid?.() ?? 0;
const SOMEONE_ELSE = ME + 1;

describe.skipIf(skipUnlessLinux('trust checks read real file ownership and modes'))('LinuxTrash trust (FR-089)', () => {
  let base: string;
  let home: string;
  let mount: string;
  let project: string;

  const trashed = (trashDir: string, name: string, original: string, date: string, content: string): void => {
    mkdirSync(join(trashDir, 'info'), { recursive: true });
    mkdirSync(join(trashDir, 'files'), { recursive: true });
    writeFileSync(join(trashDir, 'files', name), content);
    writeFileSync(join(trashDir, 'info', `${name}.trashinfo`), `[Trash Info]\nPath=${encodeURI(original)}\nDeletionDate=${date}\n`);
  };
  /** `mount` is the volume's top directory, `project` a folder inside it. */
  const subject = (uid = ME): LinuxTrash => new LinuxTrash({ env: {}, home: () => home, uid, mountOf: () => Promise.resolve(mount) });
  const when = Date.parse('2026-11-02T10:00:01');

  beforeEach(() => {
    base = mkdtempSync(join(tmpdir(), 'throng-trust-'));
    home = join(base, 'home');
    mount = join(base, 'mount');
    project = join(mount, 'shared', 'project');
    mkdirSync(home);
    mkdirSync(project, { recursive: true });
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  it('restores from the trash at the volume top directory that the user owns', async () => {
    const path = join(project, 'a.txt');
    trashed(join(mount, `.Trash-${ME}`), 'a.txt', path, '2026-11-02T10:00:00', 'mine');
    await subject().restore(path, when);
    expect(readFileSync(path, 'utf8')).toBe('mine');
  });

  it('ignores a trash folder in a folder above the project that is not the volume top directory', async () => {
    const path = join(project, 'a.txt');
    trashed(join(mount, 'shared', `.Trash-${ME}`), 'a.txt', path, '2026-11-02T10:00:00', 'elsewhere');
    await expect(subject().restore(path, when)).rejects.toThrow(/no longer in the Trash/);
    expect(existsSync(path)).toBe(false);
  });

  it('ignores a trash folder that belongs to another account', async () => {
    const path = join(project, 'a.txt');
    trashed(join(mount, `.Trash-${SOMEONE_ELSE}`), 'a.txt', path, '2026-11-02T10:00:00', 'not trusted for this account');
    await expect(subject(SOMEONE_ELSE).restore(path, when)).rejects.toThrow(/no longer in the Trash/);
  });

  it('ignores a trash folder that is a link', async () => {
    const path = join(project, 'a.txt');
    const real = join(base, 'real-trash');
    trashed(real, 'a.txt', path, '2026-11-02T10:00:00', 'through a link');
    symlinkSync(real, join(mount, `.Trash-${ME}`));
    await expect(subject().restore(path, when)).rejects.toThrow(/no longer in the Trash/);
  });

  it('ignores a shared .Trash folder without the sticky bit, and trusts one with it', async () => {
    const path = join(project, 'a.txt');
    trashed(join(mount, '.Trash', String(ME)), 'a.txt', path, '2026-11-02T10:00:00', 'shared trash');
    chmodSync(join(mount, '.Trash'), 0o777);
    await expect(subject().restore(path, when)).rejects.toThrow(/no longer in the Trash/);
    chmodSync(join(mount, '.Trash'), 0o1777);
    await subject().restore(path, when);
    expect(readFileSync(path, 'utf8')).toBe('shared trash');
  });

  it('prefers the user\'s own entry over an untrusted one dated later', async () => {
    const path = join(project, 'a.txt');
    trashed(join(home, '.local', 'share', 'Trash'), 'a.txt', path, '2026-11-02T10:00:00', 'mine');
    trashed(join(mount, 'shared', `.Trash-${ME}`), 'a.txt', path, '2026-11-02T10:00:01', 'planted');
    await subject().restore(path, when);
    expect(readFileSync(path, 'utf8')).toBe('mine');
  });
});
