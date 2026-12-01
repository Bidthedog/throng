import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IExternalProgramResolver, ProgramResolution } from '@throng/core';
import {
  ElectronShellIntegration,
  type DeElevatingLauncher,
  type ElectronShellLike,
} from '../../src/main/electron-shell-integration.js';

/**
 * 082 FR-018 — the file manager and the shell helper the de-elevated launch starts are the programs the user
 * confirmed. One that is not set, or no longer exists, starts nothing, and the action fails as a failed launch does.
 *
 * Layer: unit — the shell seam over a fake launcher; the program lookup is the resolver the integration is given.
 */
const resolver = (resolve: (id: string) => ProgramResolution): IExternalProgramResolver => ({
  resolve,
  searchSkips: () => ({ launchDir: '', projectRoots: [] }),
});

function setup(programs: IExternalProgramResolver) {
  const launched: string[] = [];
  const launcher: DeElevatingLauncher = { isAvailable: () => true, launch: (file) => void launched.push(file) };
  const shell: ElectronShellLike = {
    showItemInFolder: () => undefined,
    openPath: async () => '',
    openExternal: async () => undefined,
  };
  const integration = new ElectronShellIntegration(shell, async () => 'file', { launcher, isElevated: () => true, programs });
  return { integration, launched };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the de-elevated launch uses the confirmed programs (FR-018)', () => {
  it.each([
    ['not set', { kind: 'notSet' as const, id: 'x' }],
    ['missing', { kind: 'missing' as const, id: 'x', path: '/gone/x' }],
  ])('starts nothing when the program is %s', async (_label, outcome) => {
    const { integration, launched } = setup(resolver(() => outcome));
    await expect(integration.revealInFileManager('/p/a.txt')).resolves.toMatchObject({ ok: false });
    await expect(integration.openWithDefaultProgram('/p/a.txt')).resolves.toMatchObject({ ok: false });
    expect(launched).toEqual([]);
  });

  it('starts the confirmed path', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { integration, launched } = setup(resolver((id) => ({ kind: 'ok', path: `/confirmed/${id}` })));
    const done = integration.revealInFileManager('/p/a.txt');
    await vi.advanceTimersByTimeAsync(5000);
    await done;
    expect(launched).toEqual(['/confirmed/explorer']);
  });
});
