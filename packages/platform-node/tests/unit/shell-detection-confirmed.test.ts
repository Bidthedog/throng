import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, relative } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { absoluteSearchDirs, checkFlavourRecord, confirmedShells, type DetectedShell } from '@throng/core';
import { skipOnWindows } from '@throng/core/testing';
import { PosixShellDetection } from '@throng/platform-node';

/**
 * 082 FR-014, FR-014a — shells are proposed only from places the user can vouch for, started only from the path the
 * user confirmed, and a custom flavour names its program by absolute path.
 */
const base = realpathSync(mkdtempSync(join(tmpdir(), 'throng-shells-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));

function shellIn(dir: string, name: string): string {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, '#!/bin/sh\n');
  chmodSync(file, 0o755);
  return file;
}

describe('which folders shell detection looks in', () => {
  it('keeps absolute entries and drops relative ones, the launch folder and every project folder', () => {
    const dirs = absoluteSearchDirs(['/usr/bin', 'bin', '.', '', '/work/launch', '/work/proj/tools', '/other'].join(':'), ':', {
      launchDir: '/work/launch',
      projectRoots: ['/work/proj'],
    });
    expect(dirs).toEqual(['/usr/bin', '/other']);
  });

  // A POSIX detection: it looks for an executable bit and a bare name, which a Windows folder has neither of.
  it.skipIf(skipOnWindows('PosixShellDetection runs on Linux and macOS only'))('proposes a shell from an absolute entry, and none from a relative entry, the launch folder or a project', async () => {
    const good = shellIn(join(base, 'good'), 'zsh');
    shellIn(join(base, 'launch'), 'fish');
    shellIn(join(base, 'project', 'bin'), 'nu');
    const relativeToHere = relative(process.cwd(), join(base, 'rel'));
    shellIn(join(base, 'rel'), 'dash');
    const detection = new PosixShellDetection({
      env: { PATH: [join(base, 'good'), relativeToHere, join(base, 'launch'), join(base, 'project', 'bin')].join(delimiter) },
      readShellsFile: async () => '',
      passwdShell: () => undefined,
      skip: () => ({ launchDir: join(base, 'launch'), projectRoots: [join(base, 'project')] }),
    });
    const found = await detection.detectInstalledShells();
    expect(found.map((s) => [s.id, s.file])).toEqual([['zsh', good]]);
  });
});

describe('the shells that may start', () => {
  const detected: DetectedShell[] = [
    { id: 'bash', label: 'Bash', file: '/bin/bash', defaultArgs: [] },
    { id: 'zsh', label: 'Zsh', file: '/bin/zsh', defaultArgs: [] },
    { id: 'fish', label: 'fish', file: '/usr/bin/fish', defaultArgs: [] },
  ];

  it('offers nothing until the user has confirmed, and then only the confirmed paths', () => {
    expect(confirmedShells(detected, {}, 'linux')).toEqual([]);
    const paths = { 'shell:bash': '/opt/bash', 'shell:zsh': '', 'shell:fish': '/usr/bin/fish' };
    expect(confirmedShells(detected, paths, 'linux').map((s) => [s.id, s.file])).toEqual([
      ['bash', '/opt/bash'],
      ['fish', '/usr/bin/fish'],
    ]);
  });

  it('offers a shell the user pointed at even when detection did not find it', () => {
    const shells = confirmedShells([], { 'shell:nu': '/home/me/bin/nu' }, 'linux');
    expect(shells).toMatchObject([{ id: 'nu', file: '/home/me/bin/nu' }]);
  });

  it('refuses a stored path that is not absolute', () => {
    expect(confirmedShells(detected, { 'shell:bash': 'bash' }, 'linux')).toEqual([]);
  });
});

describe('a custom flavour', () => {
  it('refuses a bare name or a relative path, and accepts an absolute one', () => {
    expect(checkFlavourRecord({ id: 'mine', file: 'bash' }, [])).toMatchObject({ field: 'file', message: expect.stringMatching(/absolute/i) });
    expect(checkFlavourRecord({ id: 'mine', file: './bin/bash' }, [])).toMatchObject({ field: 'file' });
    expect(checkFlavourRecord({ id: 'mine', file: '/usr/bin/bash' }, [])).toBeNull();
    expect(checkFlavourRecord({ id: 'mine', file: 'C:\\Tools\\bash.exe' }, [])).toBeNull();
  });
});
