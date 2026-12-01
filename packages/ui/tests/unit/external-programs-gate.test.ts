import { describe, expect, it, vi } from 'vitest';
import type { ExternalProgram, ExternalProgramsSettings } from '@throng/core';
import { ExternalProgramsService } from '../../src/main/external-programs-service.js';

function make(stored: Partial<ExternalProgramsSettings> = {}, found: Record<string, string> = {}, existing: string[] = []) {
  let settings: ExternalProgramsSettings = { paths: {}, autoEmpty: [], denied: [], ...stored };
  const writes: ExternalProgramsSettings[] = [];
  const detect = vi.fn((entry: ExternalProgram) => found[entry.id] ?? null);
  const service = new ExternalProgramsService({
    platform: 'linux',
    readSettings: () => settings,
    writeSettings: async (next) => {
      settings = next;
      writes.push(next);
    },
    detection: { detect },
    skip: () => ({ launchDir: '/launch', projectRoots: ['/project'] }),
    exists: (p) => existing.includes(p),
  });
  return { service, detect, writes, current: () => settings };
}

const linuxIds = ['git', 'fcList', 'getfacl', 'sh', 'shell:bash', 'shell:zsh'];

describe('external programs start gate', () => {
  it('holds every caller until the user confirms, then releases them', async () => {
    const { service } = make();
    let released = false;
    void service.whenConfirmed().then(() => {
      released = true;
    });
    await Promise.resolve();
    expect(service.isConfirmed()).toBe(false);
    expect(released).toBe(false);
    await service.confirm({ paths: Object.fromEntries(service.state().unconfirmed.map((p) => [p.id, ''])), denied: [] });
    await Promise.resolve();
    expect(released).toBe(true);
    expect(service.isConfirmed()).toBe(true);
  });

  it('shows no dialog for a settings file that holds a key for every program, an empty one included', () => {
    const paths = Object.fromEntries(service0().state().all.map((p) => [p.id, p.id === 'git' ? '' : '/x/' + p.id]));
    const { service, detect } = make({ paths });
    expect(service.state().unconfirmed).toEqual([]);
    expect(service.isConfirmed()).toBe(true);
    expect(detect).not.toHaveBeenCalled();
  });

  it('works the list out afresh when the stored paths change before it is confirmed', async () => {
    const { service, detect } = make({}, { git: '/usr/bin/git' });
    await service.prepare();
    expect(service.state().unconfirmed.find((p) => p.id === 'git')?.stored).toBeNull();
    detect.mockClear();
    // Another process (or the user, by hand) stores a path for git while the dialog is still open.
    (service as unknown as { deps: { readSettings: () => ExternalProgramsSettings } }).deps.readSettings = () => ({ paths: { git: '/opt/git' }, autoEmpty: [], denied: [] });
    await service.prepare();
    const again = service.state().unconfirmed;
    expect(detect).toHaveBeenCalled();
    expect(again.map((p) => p.id)).not.toContain('git');
  });

  it('never searches the disk synchronously: not for state(), isConfirmed() or after confirm (Constitution XII, review P3)', async () => {
    const detect = vi.fn(() => '/usr/bin/x');
    const detectAsync = vi.fn(async () => '/usr/bin/x');
    let settings: ExternalProgramsSettings = { paths: {}, autoEmpty: [], denied: [] };
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => settings,
      writeSettings: async (next) => {
        settings = next;
      },
      detection: { detect, detectAsync },
      skip: () => ({ launchDir: '', projectRoots: [] }),
      exists: () => true,
    });
    expect(service.isConfirmed()).toBe(false); // first start, from the settings alone
    service.state();
    await service.confirm({ paths: Object.fromEntries(service.state().all.map((p) => [p.id, '/usr/bin/' + p.id])), denied: [] });
    expect(service.isConfirmed()).toBe(true);
    await service.whenConfirmed();
    expect(detect).not.toHaveBeenCalled();
    expect(detectAsync).toHaveBeenCalled();
  });

  it('reports a helper a newer release added, once the dialog has been confirmed for the others (FR-014b1, T303)', async () => {
    const problems: string[] = [];
    // Confirmed earlier, before this release's helper existed: every other id has an entry, 'getfacl' has none.
    const everything = service0().state().all.map((p) => p.id);
    const paths = Object.fromEntries(everything.filter((id) => id !== 'getfacl').map((id) => [id, '/x/' + id]));
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => ({ paths, autoEmpty: [], denied: [] }),
      writeSettings: async () => undefined,
      detection: { detect: () => null },
      skip: () => ({ launchDir: '', projectRoots: [] }),
      exists: () => true,
      onProblem: (p) => problems.push(`${p.id}:${p.kind}`),
    });
    await service.prepare(); // the search ran and found nothing for it: the dialog does not offer it, so it is not set
    expect(service.resolve('getfacl').kind).toBe('notSet');
    expect(problems).toEqual(['getfacl:notSet']);
    expect(service.state().unavailable.map((p) => p.id)).toContain('getfacl');
  });

  it('tells the windows when a reported problem is cleared, so a second failure can raise its notice again (T297 review, P8)', () => {
    const cleared = vi.fn();
    let present = false;
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => ({ paths: { git: '/opt/git' }, autoEmpty: [], denied: [] }),
      writeSettings: async () => undefined,
      detection: { detect: () => null },
      skip: () => ({ launchDir: '', projectRoots: [] }),
      exists: () => present,
      onCleared: cleared,
    });
    service.resolve('git'); // missing: reported
    service.clearCustom('flavour:none'); // nothing to clear: nothing to say
    expect(cleared).not.toHaveBeenCalled();
    present = true;
    service.resolve('git'); // works again: the problem goes, and the windows are told
    expect(cleared).toHaveBeenCalledTimes(1);
    service.reportCustom({ id: 'flavour:nu', label: 'Nu', path: '/opt/nu' });
    service.clearCustom('flavour:nu');
    expect(cleared).toHaveBeenCalledTimes(2);
  });

  it('does not report a helper the first-start dialog is offering, in resolve() or in the unavailable list (P10)', async () => {
    const problems: string[] = [];
    const everything = service0().state().all.map((p) => p.id);
    const paths = Object.fromEntries(everything.filter((id) => id !== 'getfacl').map((id) => [id, '/x/' + id]));
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => ({ paths, autoEmpty: [], denied: [] }),
      writeSettings: async () => undefined,
      detection: { detect: (p: ExternalProgram) => (p.id === 'getfacl' ? '/usr/bin/getfacl' : null) },
      skip: () => ({ launchDir: '', projectRoots: [] }),
      exists: () => true,
      onProblem: (p) => problems.push(p.id),
    });
    await service.prepare(); // getfacl is found: the dialog offers it
    expect(service.state().unconfirmed.map((p) => p.id)).toEqual(['getfacl']);
    expect(service.resolve('getfacl').kind).toBe('notSet');
    expect(problems).toEqual([]);
    expect(service.state().unavailable.map((p) => p.id)).not.toContain('getfacl');
  });

  it('answers the menu\u2019s reasons after looking again, so a helper removed at runtime shows its reason (P12)', async () => {
    let there = true;
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => ({ paths: { git: '/opt/git' }, autoEmpty: [], denied: [] }),
      writeSettings: async () => undefined,
      detection: { detect: () => null },
      skip: () => ({ launchDir: '', projectRoots: [] }),
      exists: () => there,
      existsAsync: async () => there,
    });
    await service.prepare();
    there = false;
    expect(service.unavailableNow().find((p) => p.id === 'git')).toBeUndefined(); // the last look
    expect((await service.unavailableAfterLooking()).find((p) => p.id === 'git')).toMatchObject({ kind: 'missing' });
  });

  it('says once, loudly, that an id the catalogue lacks was asked for (Principle X, T334)', () => {
    const logged = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { service } = make({ paths: { git: '/usr/bin/git' } });
      expect(service.resolve('notInTheCatalogue').kind).toBe('notSet');
      service.resolve('notInTheCatalogue');
      service.resolve('git');
      const said = logged.mock.calls.map((c) => String(c[0])).filter((m) => m.includes('notInTheCatalogue'));
      expect(said).toHaveLength(1);
      expect(said[0]).toMatch(/catalogue/i);
    } finally {
      logged.mockRestore();
    }
  });

  it('serves state() and unavailableNow() from what prepare() checked, with no synchronous stat (Constitution XII, T295)', async () => {
    const exists = vi.fn(() => true);
    const existsAsync = vi.fn(async (p: string) => p !== '/gone/git');
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => ({ paths: { git: '/gone/git', sh: '/bin/sh' }, autoEmpty: [], denied: [] }),
      writeSettings: async () => undefined,
      detection: { detect: () => null },
      skip: () => ({ launchDir: '', projectRoots: [] }),
      exists,
      existsAsync,
    });
    await service.prepare();
    expect(existsAsync).toHaveBeenCalled();
    exists.mockClear();
    const problems = service.state().unavailable;
    expect(problems.find((p) => p.id === 'git')).toMatchObject({ kind: 'missing', path: '/gone/git' });
    expect(problems.find((p) => p.id === 'sh')).toBeUndefined();
    service.unavailableNow();
    expect(exists).not.toHaveBeenCalled();
  });

  it('holds a custom flavour\u2019s missing file as one problem that points at the flavours setting, until it is cleared (T297)', () => {
    const problems: string[] = [];
    const { service } = make();
    (service as unknown as { deps: { onProblem?: (p: { id: string }) => void } }).deps.onProblem = (p) => problems.push(p.id);
    service.reportCustom({ id: 'flavour:nu', label: 'Nu', path: '/opt/nu' });
    service.reportCustom({ id: 'flavour:nu', label: 'Nu', path: '/opt/nu' });
    expect(problems).toEqual(['flavour:nu']);
    const listed = service.state().problems.find((p) => p.id === 'flavour:nu');
    expect(listed).toMatchObject({ kind: 'missing', path: '/opt/nu', settingKey: 'terminals.flavours' });
    service.clearCustom('flavour:nu');
    expect(service.state().problems.find((p) => p.id === 'flavour:nu')).toBeUndefined();
    service.reportCustom({ id: 'flavour:nu', label: 'Nu', path: '/opt/nu' });
    expect(problems).toEqual(['flavour:nu', 'flavour:nu']);
  });

  it('raises no not-set notice for a helper asked about before the user has confirmed it (082 FR-014b, T275)', () => {
    const problems: string[] = [];
    let settings: ExternalProgramsSettings = { paths: {}, autoEmpty: [], denied: [] };
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => settings,
      writeSettings: async () => undefined,
      detection: { detect: () => null },
      skip: () => ({ launchDir: '', projectRoots: [] }),
      exists: () => false,
      onProblem: (p) => problems.push(`${p.id}:${p.kind}`),
    });
    // First start: the dialog is up, nothing is confirmed. The answer is still "not set", but nobody is told yet.
    expect(service.resolve('git').kind).toBe('notSet');
    expect(problems).toEqual([]);
    expect(service.state().problems).toEqual([]);
    // Confirmed with this one left empty: now a start that needs it is a real problem, said once.
    settings = { paths: { git: '' }, autoEmpty: [], denied: [] };
    service.resolve('git');
    service.resolve('git');
    expect(problems).toEqual(['git:notSet']);
  });

  it('raises the one notice for a program the background component could not start, and only once (082 FR-014d)', () => {
    const problems: string[] = [];
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => ({ paths: {}, autoEmpty: [], denied: [] }),
      writeSettings: async () => undefined,
      detection: { detect: () => null },
      skip: () => ({ launchDir: '', projectRoots: [] }),
      exists: () => false,
      onProblem: (p) => problems.push(`${p.id}:${p.kind}`),
    });
    service.reportRemote({ id: 'git', kind: 'notSet' });
    service.reportRemote({ id: 'git', kind: 'notSet' });
    service.reportRemote({ id: 'unknown-program', kind: 'notSet' });
    expect(problems).toEqual(['git:notSet']);
    expect(service.state().problems.map((p) => p.id)).toEqual(['git']);
  });

  it('looks for programs through the non-blocking search, so state() reads the answer instead of searching the disk (Constitution XII)', async () => {
    const detect = vi.fn(() => null);
    const detectAsync = vi.fn(async (entry: ExternalProgram) => (entry.id === 'git' ? '/usr/bin/git' : null));
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => ({ paths: {}, autoEmpty: [], denied: [] }),
      writeSettings: async () => undefined,
      detection: { detect, detectAsync },
      skip: () => ({ launchDir: '', projectRoots: [] }),
      exists: () => false,
    });
    await service.prepare();
    expect(detectAsync).toHaveBeenCalled();
    const listed = service.state().unconfirmed;
    expect(listed.find((p) => p.id === 'git')?.detected).toBe('/usr/bin/git');
    expect(detect).not.toHaveBeenCalled();
  });

  it('lists with each detected path or none when nothing is stored', async () => {
    const { service } = make({}, { git: '/usr/bin/git' });
    await service.prepare();
    const { unconfirmed, all } = service.state();
    expect(unconfirmed.map((p) => p.id)).toEqual(all.map((p) => p.id));
    expect(unconfirmed.find((p) => p.id === 'git')).toMatchObject({ detected: '/usr/bin/git', stored: null });
    expect(unconfirmed.find((p) => p.id === 'fcList')?.detected).toBeNull();
    for (const id of linuxIds) expect(all.map((p) => p.id)).toContain(id);
  });

  it('on a later start lists only absent ids and ids confirmed empty because nothing was found', async () => {
    const everything = service0().state().all.map((p) => p.id);
    const paths = Object.fromEntries(everything.map((id) => [id, '/x/' + id]));
    delete paths['getfacl'];
    paths['git'] = '';
    paths['fcList'] = '';
    const { service, detect } = make({ paths, autoEmpty: ['git'], denied: [] }, { git: '/usr/bin/git', getfacl: '/usr/bin/getfacl', fcList: '/usr/bin/fc-list' });
    await service.prepare();
    expect(service.state().unconfirmed.map((p) => p.id).sort()).toEqual(['getfacl', 'git']);
    expect(detect.mock.calls.map(([entry]) => entry.id).sort()).toEqual(['getfacl', 'git']);
  });

  it('on a later start shows nothing when the programs it looks for are still not found', () => {
    const everything = service0().state().all.map((p) => p.id);
    const paths = Object.fromEntries(everything.map((id) => [id, '/x/' + id]));
    delete paths['getfacl'];
    const { service } = make({ paths });
    expect(service.state().unconfirmed).toEqual([]);
    expect(service.isConfirmed()).toBe(true);
  });

  it('stores every entry as shown and marks the empty ones where nothing was found', async () => {
    const { service, writes } = make({}, { git: '/usr/bin/git' });
    const ids = service.state().all.map((p) => p.id);
    const shown = Object.fromEntries(ids.map((id) => [id, id === 'git' ? '/usr/bin/git' : id === 'getfacl' ? '/opt/getfacl' : '']));
    shown['sh'] = ''; // detected nothing, left empty
    await service.confirm({ paths: shown, denied: [] });
    expect(writes).toHaveLength(1);
    expect(writes[0]?.paths['git']).toBe('/usr/bin/git');
    expect(writes[0]?.paths['fcList']).toBe('');
    expect(writes[0]?.autoEmpty).toContain('fcList');
    expect(writes[0]?.autoEmpty).not.toContain('git');
    expect(writes[0]?.autoEmpty).not.toContain('getfacl');
  });

  it('does not mark an id the user cleared when something had been detected', async () => {
    const { service, writes } = make({}, { git: '/usr/bin/git' });
    const shown = Object.fromEntries(service.state().all.map((p) => [p.id, '']));
    await service.confirm({ paths: shown, denied: [] });
    expect(writes[0]?.paths['git']).toBe('');
    expect(writes[0]?.autoEmpty).not.toContain('git');
  });

  it('refuses a relative path or a bare name and writes nothing', async () => {
    const { service, writes } = make();
    await expect(service.confirm({ paths: { git: 'git' }, denied: [] })).rejects.toThrow(/absolute/);
    await expect(service.confirm({ paths: { git: './git' }, denied: [] })).rejects.toThrow(/absolute/);
    expect(writes).toHaveLength(0);
    expect(service.isConfirmed()).toBe(false);
  });

  it('resolves a program only from its stored path', () => {
    const { service } = make({ paths: { git: '/usr/bin/git', getfacl: '/gone', fcList: '' } }, {}, ['/usr/bin/git']);
    expect(service.resolve('git')).toEqual({ kind: 'ok', path: '/usr/bin/git' });
    expect(service.resolve('getfacl')).toEqual({ kind: 'missing', id: 'getfacl', path: '/gone' });
    expect(service.resolve('fcList')).toEqual({ kind: 'notSet', id: 'fcList' });
  });
});

function service0() {
  return make().service;
}
