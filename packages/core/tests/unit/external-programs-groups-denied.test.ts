/**
 * 082 FR-014g, FR-014j, T309, T311 — each catalogue program belongs to one named group, shown in a fixed order, and a
 * program can be stored as denied, which is its own value and not a cleared path.
 *
 * Layer: unit — the pure catalogue, resolver and settings parse.
 */
import { describe, expect, it } from 'vitest';
import {
  EXTERNAL_PROGRAMS,
  PROGRAM_GROUPS,
  PROGRAM_GROUP_NAMES,
  programDisabledReason,
  programNoticeMessage,
  effectiveProgramPaths,
  programsForPlatform,
  resolveProgram,
  confirmedShells,
  terminalRefusalMessage,
  shellProgramId,
} from '../../src/index.js';
import { parseAppSettings } from '../../src/config/app-settings.js';

describe('the catalogue groups (FR-014g)', () => {
  it('orders the groups Terminals, Version control, Files and folders, Fonts, System', () => {
    expect(PROGRAM_GROUPS).toEqual(['terminals', 'vcs', 'files', 'fonts', 'system']);
    expect(PROGRAM_GROUPS.map((g) => PROGRAM_GROUP_NAMES[g])).toEqual(['Terminals', 'Version control', 'Files and folders', 'Fonts', 'System']);
  });

  it('puts every program in exactly one group, shells in terminals', () => {
    for (const p of EXTERNAL_PROGRAMS) expect(PROGRAM_GROUPS).toContain(p.group);
    for (const p of EXTERNAL_PROGRAMS.filter((q) => q.flavourId !== undefined)) expect(p.group, p.id).toBe('terminals');
  });

  it('places each helper where the contract puts it', () => {
    const group = (id: string): string | undefined => EXTERNAL_PROGRAMS.find((p) => p.id === id)?.group;
    expect(['git', 'xcodeSelect'].map(group)).toEqual(['vcs', 'vcs']);
    for (const id of ['explorer', 'rundll32', 'stat', 'id', 'dscacheutil', 'getfacl', 'setfacl', 'ls', 'mount']) expect(group(id), id).toBe('files');
    expect(group('fcList')).toBe('fonts');
    for (const id of ['reg', 'taskkill', 'osascript']) expect(group(id), id).toBe('system');
    // Merged with the terminal of the same file (FR-014v): listed with the terminals.
    for (const id of ['powershell', 'sh']) expect(group(id), id).toBe('terminals');
  });

  it('has no group with no program on a platform listed for it', () => {
    for (const os of ['win32', 'linux', 'darwin'] as const) {
      const used = new Set(programsForPlatform(os).map((p) => p.group));
      expect(used.size).toBeGreaterThan(0);
    }
  });
});

describe('a denied program (FR-014j)', () => {
  it('resolves as denied, not as not set or missing', () => {
    expect(resolveProgram('git', { git: false }, () => true)).toEqual({ kind: 'denied', id: 'git' });
    expect(resolveProgram('git', { git: '' }, () => true)).toEqual({ kind: 'notSet', id: 'git' });
  });

  it('is stored beside the path, which stays a string (FR-014q)', () => {
    const parsed = parseAppSettings({ externalPrograms: { paths: { git: '/usr/bin/git', sh: '/bin/sh', junk: 3 }, autoEmpty: [], denied: ['git', 7, 'git'] } });
    expect(parsed.externalPrograms.paths).toEqual({ git: '/usr/bin/git', sh: '/bin/sh' });
    expect(parsed.externalPrograms.denied).toEqual(['git']);
  });

  it('reads a legacy false in paths as an empty path plus a denial', () => {
    const parsed = parseAppSettings({ externalPrograms: { paths: { git: false, sh: '/bin/sh' }, autoEmpty: [] } });
    expect(parsed.externalPrograms.paths).toEqual({ git: '', sh: '/bin/sh' });
    expect(parsed.externalPrograms.denied).toEqual(['git']);
  });

  it('answers denied for a denied id whatever its path, and the path again once it is allowed', () => {
    const settings = { paths: { git: '/usr/bin/git' }, autoEmpty: [], denied: ['git'] };
    expect(resolveProgram('git', effectiveProgramPaths(settings), () => true)).toEqual({ kind: 'denied', id: 'git' });
    expect(resolveProgram('git', effectiveProgramPaths({ ...settings, denied: [] }), () => true)).toEqual({ kind: 'ok', path: '/usr/bin/git' });
  });

  it('is told apart from a missing program in the disabled reason, with its own wording', () => {
    const reason = programDisabledReason([{ id: 'git', kind: 'denied', name: 'git', purpose: 'p', withoutIt: 'the explorer does not dim ignored files.' }], 'git');
    expect(reason).toBe('git is denied, so the explorer does not dim ignored files. Allow it in Settings.');
  });
});

describe('what stops working, as one sentence after "Without it, " (FR-014p)', () => {
  it('is one sentence that does not start with a capital unless a proper noun, for every program', () => {
    for (const p of EXTERNAL_PROGRAMS) {
      expect(p.withoutIt, p.id).toMatch(/^[^.]+\.$/);
      if (p.flavourId === undefined) expect(p.withoutIt[0], p.id).toBe(p.withoutIt[0]?.toLowerCase());
    }
  });

  it('names a shell\u2019s terminals: "<Label> terminals cannot start."', () => {
    for (const p of EXTERNAL_PROGRAMS.filter((q) => q.id.startsWith('shell:'))) expect(p.withoutIt).toBe(`${p.label} terminals cannot start.`);
    // A merged entry starts with its terminals and then names the other uses (FR-014v).
    for (const id of ['powershell', 'sh']) expect(EXTERNAL_PROGRAMS.find((p) => p.id === id)?.withoutIt, id).toMatch(/^\S.* terminals cannot start, and /);
  });

  it('starts with the problem, then what it stops, then what to do (FR-014w), in the notice and the disabled reason', () => {
    const base = { id: 'git', name: 'git', purpose: 'Asks which files a project ignores.', withoutIt: 'the explorer does not dim ignored files.' };
    const notSet = 'git is not configured, so the explorer does not dim ignored files. Set its path in Settings.';
    const missing = 'git is no longer at /gone/git, so the explorer does not dim ignored files. Set its new path in Settings.';
    const denied = 'git is denied, so the explorer does not dim ignored files. Allow it in Settings.';
    expect(programNoticeMessage({ ...base, kind: 'notSet' })).toBe(notSet);
    expect(programNoticeMessage({ ...base, kind: 'missing', path: '/gone/git' })).toBe(missing);
    expect(programNoticeMessage({ ...base, kind: 'denied' })).toBe(denied);
    expect(programDisabledReason([{ ...base, kind: 'notSet' }], 'git')).toBe(notSet);
    expect(programDisabledReason([{ ...base, kind: 'missing', path: '/gone/git' }], 'git')).toBe(missing);
    expect(programDisabledReason([{ ...base, kind: 'denied' }], 'git')).toBe(denied);
  });

  it('never opens with the purpose, and points a custom terminal at the terminal settings', () => {
    const custom = { id: 'flavour:nu', kind: 'missing' as const, name: 'Nu', path: '/opt/nu', purpose: 'The Nu terminal', withoutIt: 'the Nu terminal does not start.', settingKey: 'terminals.flavours' };
    const text = programNoticeMessage(custom);
    expect(text).toBe('Nu is no longer at /opt/nu, so the Nu terminal does not start. Set its new path in Settings.');
    expect(text.startsWith(custom.purpose)).toBe(false);
  });
});

describe('one entry for one file (FR-014v)', () => {
  it('has no separate terminal entry for the files a helper already names', () => {
    const ids = EXTERNAL_PROGRAMS.map((p) => p.id);
    expect(ids).not.toContain('shell:sh');
    expect(ids).not.toContain('shell:windows-powershell');
  });

  it('maps the two merged terminals to the helper\u2019s id, and every other terminal to shell:<id>', () => {
    expect(shellProgramId('sh')).toBe('sh');
    expect(shellProgramId('windows-powershell')).toBe('powershell');
    expect(shellProgramId('zsh')).toBe('shell:zsh');
  });

  it('names every use in the purpose and the consequence of a merged entry', () => {
    const sh = EXTERNAL_PROGRAMS.find((p) => p.id === 'sh');
    expect(sh?.purpose).toMatch(/terminal/i);
    expect(sh?.purpose).toMatch(/restart/i);
    expect(sh?.platforms).toEqual(['linux', 'darwin']);
    const ps = EXTERNAL_PROGRAMS.find((p) => p.id === 'powershell');
    expect(ps?.purpose).toMatch(/terminal/i);
    expect(ps?.purpose).toMatch(/font/i);
    expect(ps?.purpose).toMatch(/Recycle Bin/);
    expect(ps?.withoutIt).toMatch(/font list/);
  });

  it('starts a merged terminal from the one stored path, in confirmedShells', () => {
    const shells = confirmedShells([], { sh: '/bin/sh', powershell: 'C:\\ps\\powershell.exe' }, 'linux');
    expect(shells.map((s) => [s.id, s.file])).toEqual([['sh', '/bin/sh']]);
    expect(confirmedShells([], { powershell: 'C:\\ps\\powershell.exe' }, 'win32').map((s) => s.id)).toEqual(['windows-powershell']);
  });

  it('reads an old stored key for a merged terminal as the merged id, in paths, auto-empty and denied', () => {
    const parsed = parseAppSettings({
      externalPrograms: { paths: { 'shell:sh': '/bin/sh', 'shell:windows-powershell': '', git: '/usr/bin/git' }, autoEmpty: ['shell:windows-powershell'], denied: ['shell:sh'] },
    });
    expect(parsed.externalPrograms.paths).toEqual({ sh: '/bin/sh', powershell: '', git: '/usr/bin/git' });
    expect(parsed.externalPrograms.autoEmpty).toEqual(['powershell']);
    expect(parsed.externalPrograms.denied).toEqual(['sh']);
  });

  it('lets the merged key win over an old one when both are stored', () => {
    const parsed = parseAppSettings({ externalPrograms: { paths: { sh: '/usr/bin/sh', 'shell:sh': '/bin/sh' }, autoEmpty: [], denied: [] } });
    expect(parsed.externalPrograms.paths.sh).toBe('/usr/bin/sh');
  });
});

describe('a program that is not set reads "<Name> is not configured." (FR-014x)', () => {
  it('names a terminal exactly, with no consequence, since a terminal that cannot start says all there is', () => {
    const bash = { id: 'shell:bash', kind: 'notSet' as const, name: 'Bash', purpose: 'Runs Bash terminals.', withoutIt: 'Bash terminals cannot start.' };
    expect(programNoticeMessage(bash)).toBe('Bash is not configured. Set its path in Settings.');
    expect(programDisabledReason([bash], 'shell:bash')).toBe('Bash is not configured. Set its path in Settings.');
    expect(terminalRefusalMessage('Bash', { kind: 'notSet', id: 'shell:bash' })).toBe('Bash is not configured. Set its path in Settings.');
  });

  it('keeps the consequence for a helper, and the same Settings wording for a missing or denied terminal', () => {
    expect(terminalRefusalMessage('Bash', { kind: 'missing', id: 'shell:bash', path: '/gone/bash' })).toBe('Bash is no longer at /gone/bash. Set its new path in Settings.');
    expect(terminalRefusalMessage('Bash', { kind: 'denied', id: 'shell:bash' })).toBe('Bash is denied. Allow it in Settings.');
    const sh = { id: 'sh', kind: 'notSet' as const, name: 'POSIX sh', purpose: 'p', withoutIt: 'POSIX sh terminals cannot start, and restarting after an update does not work.' };
    expect(programNoticeMessage(sh)).toBe('POSIX sh is not configured. Set its path in Settings.'); // a merged entry that is a terminal
  });
});
