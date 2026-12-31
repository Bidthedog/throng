/** Layer: unit — the program search over a detection that honours the skip list, while the project list is late or changes. */
import { describe, expect, it, vi } from 'vitest';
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
    expect(list.given()).toBe(false);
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
    expect(list.given()).toBe(true);
    await service.prepareForDialog();
    expect(offered()).toContain('/repo/bin/git');
    expect(list.given()).toBe(false);
  });
});
