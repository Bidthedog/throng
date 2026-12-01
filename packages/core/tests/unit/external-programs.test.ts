import { describe, expect, it } from 'vitest';
import {
  EXTERNAL_PROGRAMS,
  isAbsoluteProgramPath,
  programsForPlatform,
  programToConfirm,
  resolveProgram,
  shellProgramId,
} from '../../src/config/external-programs.js';

describe('external programs catalogue', () => {
  it('lists every id once, with user-facing text and absolute system candidates', () => {
    const ids = EXTERNAL_PROGRAMS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const program of EXTERNAL_PROGRAMS) {
      expect(program.purpose.length).toBeGreaterThan(0);
      expect(program.withoutIt.length).toBeGreaterThan(0);
      expect(program.searchName.length).toBeGreaterThan(0);
      for (const candidate of program.candidates) expect(isAbsoluteProgramPath(candidate.replace(/%[^%]+%/g, 'C:'))).toBe(true);
    }
  });

  it('names every helper program and a shell entry for each built-in flavour', () => {
    const ids = new Set(EXTERNAL_PROGRAMS.map((p) => p.id));
    for (const helper of ['git', 'xcodeSelect', 'reg', 'powershell', 'taskkill', 'explorer', 'rundll32', 'osascript', 'fcList', 'mount', 'stat', 'id', 'dscacheutil', 'sh', 'getfacl', 'setfacl', 'ls']) {
      expect(ids.has(helper)).toBe(true);
    }
    expect(ids.has(shellProgramId('cmd'))).toBe(true);
    expect(ids.has(shellProgramId('bash'))).toBe(true);
    expect(shellProgramId('zsh')).toBe('shell:zsh');
  });

  it('shows an entry only on the platforms it applies to', () => {
    const win = programsForPlatform('win32').map((p) => p.id);
    const linux = programsForPlatform('linux').map((p) => p.id);
    const mac = programsForPlatform('darwin').map((p) => p.id);
    expect(win).toContain('reg');
    expect(win).not.toContain('osascript');
    expect(linux).toContain('fcList');
    expect(linux).not.toContain('reg');
    expect(mac).toContain('dscacheutil');
    expect(mac).toContain('ls');
    expect(linux).not.toContain('ls');
    expect(mac).not.toContain('taskkill');
    for (const list of [win, linux, mac]) expect(list).toContain('git');
  });
});

describe('isAbsoluteProgramPath', () => {
  it.each(['/usr/bin/git', 'C:\\Windows\\System32\\reg.exe', 'C:/Git/cmd/git.exe', '\\\\server\\share\\git.exe'])('accepts %s', (p) => {
    expect(isAbsoluteProgramPath(p)).toBe(true);
  });
  it.each(['git', 'git.exe', './git', '../bin/git', '.\\git.exe', '', '  ', 'bin/git', 'C:git.exe'])('refuses %j', (p) => {
    expect(isAbsoluteProgramPath(p)).toBe(false);
  });
});

describe('resolveProgram', () => {
  const exists = (p: string): boolean => p === '/usr/bin/git';

  it('is ok when the stored path names an existing program', () => {
    expect(resolveProgram('git', { git: '/usr/bin/git' }, exists)).toEqual({ kind: 'ok', path: '/usr/bin/git' });
  });
  it('is notSet for an empty path and for an absent key', () => {
    expect(resolveProgram('git', { git: '' }, exists)).toEqual({ kind: 'notSet', id: 'git' });
    expect(resolveProgram('git', {}, exists)).toEqual({ kind: 'notSet', id: 'git' });
  });
  it('is missing when the stored path names nothing', () => {
    expect(resolveProgram('git', { git: '/opt/gone/git' }, exists)).toEqual({ kind: 'missing', id: 'git', path: '/opt/gone/git' });
  });
  it('treats a stored relative or bare name as missing, never as a lookup', () => {
    expect(resolveProgram('git', { git: 'git' }, () => true)).toEqual({ kind: 'missing', id: 'git', path: 'git' });
  });
});

describe('programToConfirm', () => {
  const ids = ['git', 'reg', 'shell:cmd'];
  it('lists every id when nothing is stored', () => {
    expect(programToConfirm(ids, {}, [])).toEqual(ids);
  });
  it('lists nothing when every id has a key, including an explicit empty one', () => {
    expect(programToConfirm(ids, { git: '/usr/bin/git', reg: '', 'shell:cmd': '' }, [])).toEqual([]);
  });
  it('lists absent ids and only the empty ids marked as found-nothing', () => {
    expect(programToConfirm(ids, { git: '', reg: '' }, ['git'])).toEqual(['git', 'shell:cmd']);
  });
  it('never lists a path the user set', () => {
    expect(programToConfirm(ids, { git: '/x/git', reg: '/x/reg', 'shell:cmd': '/x/cmd' }, ['git'])).toEqual([]);
  });
});
