/** Layer: unit — the program search over a detection that honours the skip list, while the project list is late or changes. */
import { describe, expect, it, vi } from 'vitest';
import type { ProgramView } from '@throng/ipc-contract';
import { programsForPlatform, type ExternalProgram, type ExternalProgramsSettings } from '@throng/core';
import { ExternalProgramsService } from '../../src/main/external-programs-service.js';
import { FirstProjectList } from '../../src/main/first-project-list.js';

const IDS = programsForPlatform('linux').map((p) => p.id);
type Skip = { launchDir: string; projectRoots: string[] };

/** Every program but git is stored; git's only copy is in `/repo/bin`. */
function build(seen: 'seen' | 'cleared', list?: FirstProjectList) {
  let settings: ExternalProgramsSettings = { paths: Object.fromEntries(IDS.filter((id) => id !== 'git').map((id) => [id, `/x/${id}`])), autoEmpty: [], denied: [] };
  const world = { roots: [] as string[] };
  const detectAsync = vi.fn(async (p: ExternalProgram, skip: Skip): Promise<string | null> => (p.id === 'git' && !skip.projectRoots.includes('/repo') ? '/repo/bin/git' : null));
  const service = new ExternalProgramsService({
    platform: 'linux',
    readSettings: () => settings,
    writeSettings: async (next) => {
      settings = next;
    },
    detection: { detect: () => null, detectAsync: detectAsync as never },
    skip: () => (list?.isKnown() === false ? null : { launchDir: '', projectRoots: world.roots }),
    ...(list ? { whenSkipKnown: () => list.wait() } : {}),
    exists: () => true,
    seen: { read: async () => seen, write: async () => undefined },
  });
  const offered = (): (string | null)[] => [...service.state().unconfirmed, ...service.state().all].map((p) => p.detected).filter((path) => path !== null);
  return { service, world, offered, detectAsync };
}

describe('a program in a project folder', () => {
  it.each(['seen', 'cleared'] as const)('is not offered once the project is known, though a search ran before that (record %s)', async (seen) => {
    const { service, world, offered } = build(seen);
    await service.prepareForDialog();
    world.roots = ['/repo'];
    await service.prepareForDialog();
    expect(offered()).toEqual([]);
  });

  it('is not offered when every program was looked for before the project was known', async () => {
    const { service, world, offered } = build('seen');
    await service.prepareAll();
    world.roots = ['/repo'];
    await service.prepareForDialog();
    expect(offered()).toEqual([]);
  });

  it('is not offered when the project is opened while the search runs', async () => {
    const { service, world, offered, detectAsync } = build('seen');
    detectAsync.mockImplementationOnce(async () => {
      world.roots = ['/repo'];
      return '/repo/bin/git';
    });
    await service.prepareForDialog();
    expect(offered()).toEqual([]);
  });

  it('is not looked for until the project list is there', async () => {
    const list = new FirstProjectList();
    const { service, world, offered, detectAsync } = build('cleared', list);
    const ready = service.prepareForDialog();
    await new Promise((resolve) => setImmediate(resolve));
    expect(detectAsync).not.toHaveBeenCalled();
    world.roots = ['/repo'];
    expect(list.given([])).toBe(false);
    await ready;
    expect(detectAsync).toHaveBeenCalled();
    expect(offered()).toEqual([]);
  });
});

describe('a project list that does not come', () => {
  it.each(['seen', 'cleared'] as const)('holds nothing up for good, and programs are looked for once it is there (record %s)', async (seen) => {
    const list = new FirstProjectList(1);
    const { service, world, offered, detectAsync } = build(seen, list);
    await service.prepareForDialog();
    expect(detectAsync).not.toHaveBeenCalled();
    expect(offered()).toEqual([]);
    world.roots = ['/other'];
    expect(list.given([])).toBe(true);
    await service.prepareForDialog();
    expect(offered()).toContain('/repo/bin/git');
    expect(list.given([])).toBe(false);
  });
});

/** What Confirm sends for rows nobody edited. */
const untouched = (rows: readonly ProgramView[]) => ({
  paths: Object.fromEntries(rows.map((p) => [p.id, p.stored ?? p.detected ?? ''])),
  denied: [],
  detected: Object.fromEntries(rows.map((p) => [p.id, p.detected])),
});

describe('what the dialog showed, when main has found other programs since', () => {
  /** Nothing is stored and every program is installed, as on a first start. */
  function firstStart(list: FirstProjectList, settings: ExternalProgramsSettings = { paths: {}, autoEmpty: [], denied: [] }) {
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => settings,
      writeSettings: async (next) => {
        settings = next;
      },
      detection: { detect: () => null, detectAsync: async (p) => `/usr/bin/${p.searchName}` },
      skip: () => (list.isKnown() ? { launchDir: '', projectRoots: [] } : null),
      whenSkipKnown: () => list.wait(),
      exists: () => true,
      seen: { read: async () => null, write: async () => undefined },
    });
    return { service, stored: () => settings };
  }

  it('asks again about every program that was shown as not found', async () => {
    const list = new FirstProjectList(1);
    const { service } = firstStart(list);
    await service.prepareForDialog();
    const rows = service.state().unconfirmed;
    expect(new Set(rows.map((p) => p.detected))).toEqual(new Set([null]));
    list.given([]);
    await service.prepareForDialog(); // the windows are told, and ask; the dialog on screen keeps its rows
    await service.confirm(untouched(rows));
    expect(service.state().unconfirmed.map((p) => p.id)).toEqual(IDS);
    // The rows it asks with hold what was found, so the next Confirm is the last.
    await service.confirm(untouched(service.state().unconfirmed));
    expect(service.state().unconfirmed).toEqual([]);
    expect(service.resolve('git')).toMatchObject({ kind: 'ok', path: '/usr/bin/git' });
  });

  /** A later start, git left empty the first time because it was not installed. */
  async function installedSince() {
    const list = new FirstProjectList(1);
    list.given([]);
    const paths = Object.fromEntries(IDS.map((id) => [id, id === 'git' ? '' : `/x/${id}`]));
    const { service, stored } = firstStart(list, { paths, autoEmpty: ['git'], denied: [] });
    await service.prepareForDialog();
    return { service, stored, rows: service.state().unconfirmed };
  }

  it('is done with a program installed since the last start after one Confirm', async () => {
    const { service, stored, rows } = await installedSince();
    expect(rows.map((p) => [p.id, p.detected])).toEqual([['git', '/usr/bin/git']]);
    await service.confirm(untouched(rows));
    expect(service.state().unconfirmed).toEqual([]);
    expect(stored().paths.git).toBe('/usr/bin/git');
  });

  it('is done with it too when the user clears what was found', async () => {
    const { service, stored, rows } = await installedSince();
    await service.confirm({ ...untouched(rows), paths: { git: '' } });
    expect(service.state().unconfirmed).toEqual([]);
    expect(stored()).toMatchObject({ paths: { git: '' }, autoEmpty: [] });
  });

  it('takes a path the user cleared as their choice', async () => {
    const list = new FirstProjectList(1);
    const { service, stored } = firstStart(list);
    list.given([]);
    await service.prepareForDialog();
    const shown = untouched(service.state().unconfirmed);
    await service.confirm({ ...shown, paths: { ...shown.paths, git: '' } });
    expect(stored().paths.git).toBe('');
    expect(service.state().unconfirmed).toEqual([]);
  });
});

describe('clearing a program in Preferences', () => {
  /** What is stored once git, which is nowhere throng looks, is cleared. */
  async function cleared(stored: string, autoEmpty: string[]): Promise<ExternalProgramsSettings> {
    let settings: ExternalProgramsSettings = { paths: Object.fromEntries(IDS.map((id) => [id, id === 'git' ? stored : `/x/${id}`])), autoEmpty, denied: [] };
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => settings,
      writeSettings: async (next) => {
        settings = next;
      },
      detection: { detect: () => null, detectAsync: async () => null },
      skip: () => ({ launchDir: '', projectRoots: [] }),
      exists: () => true,
      seen: { read: async () => 'seen', write: async () => undefined },
    });
    await service.prepare();
    await service.prepareAll();
    const sent = untouched(service.state().all);
    await service.confirm({ ...sent, paths: { ...sent.paths, git: '' } });
    return settings;
  }

  it('is the choice of the user, and no later start asks about it', async () => {
    expect(await cleared('/my/own/git', [])).toMatchObject({ paths: { git: '' }, autoEmpty: [] });
  });

  it('leaves one that was never found to be looked for again', async () => {
    expect(await cleared('', ['git'])).toMatchObject({ paths: { git: '' }, autoEmpty: ['git'] });
  });
});

describe('a program that moves while the dialog is open', () => {
  it('is offered where it is now once Confirm has been refused', async () => {
    const { service, detectAsync } = build('seen');
    await service.prepareForDialog();
    const rows = service.state().unconfirmed;
    detectAsync.mockImplementation(async (p) => (p.id === 'git' ? '/new/git' : null));
    await expect(service.confirm(untouched(rows))).rejects.toThrow('git');
    await service.prepareForDialog();
    const now = service.state().unconfirmed;
    expect(now.map((p) => p.detected)).toEqual(['/new/git']);
    await service.confirm(untouched(now));
    expect(service.resolve('git')).toMatchObject({ kind: 'ok', path: '/new/git' });
  });

  it('is offered where it is now in Preferences too', async () => {
    const { service, detectAsync } = build('seen');
    await service.prepareForDialog();
    await service.prepareAll();
    const rows = service.state().all;
    detectAsync.mockImplementation(async (p) => (p.id === 'git' ? '/new/git' : null));
    await expect(service.confirm(untouched(rows))).rejects.toThrow('git');
    await service.prepareForDialog();
    expect(service.state().all.find((p) => p.id === 'git')?.detected).toBe('/new/git');
  });

  it('is asked about with its path when it is installed while the dialog in Preferences is open', async () => {
    const { service, detectAsync } = build('seen');
    detectAsync.mockImplementation(async () => null);
    await service.prepareForDialog();
    await service.prepareAll();
    const rows = service.state().all;
    detectAsync.mockImplementation(async (p) => (p.id === 'git' ? '/new/git' : null));
    await service.confirm(untouched(rows));
    await service.prepareForDialog();
    expect(service.state().unconfirmed.map((p) => p.detected)).toEqual(['/new/git']);
  });
});

describe('a program whose folder becomes a project while the dialog is open', () => {
  it('is not stored from the path the dialog offered', async () => {
    const { service, world, offered } = build('seen');
    await service.prepareForDialog();
    const rows = service.state().unconfirmed;
    expect(rows.map((p) => p.detected)).toEqual(['/repo/bin/git']);
    world.roots = ['/repo'];
    await service.confirm(untouched(rows)).catch(() => undefined);
    expect(service.resolve('git')).toMatchObject({ kind: 'notSet' });
    expect(offered()).toEqual([]);
  });

  it('does not keep the terminals waiting when it was the only one to confirm', async () => {
    const { service, world } = build('seen');
    let started = false;
    void service.whenConfirmed().then(() => (started = true));
    await vi.waitFor(() => expect(service.isConfirmed()).toBe(false));
    await new Promise((resolve) => setImmediate(resolve));
    expect(started).toBe(false);
    world.roots = ['/repo'];
    await service.prepareForDialog();
    expect(service.state().unconfirmed).toEqual([]);
    await vi.waitFor(() => expect(started).toBe(true));
  });
});

it('has the windows ask again when the projects change, and not when the same ones are listed again', () => {
  const list = new FirstProjectList();
  expect(list.given(['/a', '/b'])).toBe(false);
  expect(list.given(['/b', '/a'])).toBe(false);
  expect(list.given(['/a', '/b', '/repo'])).toBe(true);
  expect(list.given(['/a', '/b', '/repo'])).toBe(false);
});
