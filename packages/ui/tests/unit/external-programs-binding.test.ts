/**
 * Constitution IX, T009/T279 — the external programs service is bound in the composition root and its IPC channels are
 * registered by one function that receives it, not assembled by hand in main.ts.
 *
 * Layer: unit — a container, a fake `handle`.
 */
import { readFileSync } from 'node:fs';
import { Container } from 'inversify';
import { describe, expect, it, vi } from 'vitest';
import { DeferredProgramResolver } from '@throng/core';
import { bindExternalPrograms } from '../../src/main/composition-root.js';
import { registerExternalProgramsIpc } from '../../src/main/external-programs-ipc.js';
import type { ExternalProgramsService } from '../../src/main/external-programs-service.js';
import { UI_TYPES } from '../../src/main/tokens.js';

const deps = (paths: Record<string, string> = { git: '/usr/bin/git' }) => ({
  platform: 'linux' as const,
  readSettings: () => ({ paths, autoEmpty: [], denied: [] }),
  writeSettings: async () => undefined,
  detection: { detect: () => null },
  skip: () => ({ launchDir: '', projectRoots: [] }),
  exists: (p: string) => p === '/usr/bin/git',
});

describe('the external programs service in the composition root', () => {
  it('is bound once and answers through the resolver every service was handed', () => {
    const container = new Container();
    const resolver = new DeferredProgramResolver();
    container.bind(UI_TYPES.ExternalPrograms).toConstantValue(resolver);
    const service = bindExternalPrograms(container, deps(), () => ({ launchDir: '', projectRoots: [] }));
    expect(container.get<ExternalProgramsService>(UI_TYPES.ExternalProgramsService)).toBe(service);
    expect(resolver.resolve('git')).toMatchObject({ kind: 'ok', path: '/usr/bin/git' });
  });

  it('is registered under its channels by one function that is handed the service', async () => {
    const handlers = new Map<string, (event: { sender: unknown }, ...args: unknown[]) => unknown>();
    const container = new Container();
    container.bind(UI_TYPES.ExternalPrograms).toConstantValue(new DeferredProgramResolver());
    const service = bindExternalPrograms(container, deps(), () => ({ launchDir: '', projectRoots: [] }));
    const sendToDaemon = vi.fn();
    const broadcastChanged = vi.fn();
    const requestOpen = vi.fn();
    registerExternalProgramsIpc({
      handle: (channel, handler) => handlers.set(channel, handler),
      service,
      sendToDaemon,
      broadcastChanged,
      requestOpen,
      browse: async (_sender, start) => start,
      homeDirectory: () => '/home/u',
    });
    expect([...handlers.keys()].sort()).toEqual([
      'throng:externalPrograms:browse',
      'throng:externalPrograms:confirm',
      'throng:externalPrograms:later',
      'throng:externalPrograms:names',
      'throng:externalPrograms:open',
      'throng:externalPrograms:setShowAtStart',
      'throng:externalPrograms:showAgain',
      'throng:externalPrograms:state',
      'throng:externalPrograms:takeOpen',
    ]);
    expect(await handlers.get('throng:externalPrograms:browse')?.({ sender: 1 }, '/opt/tools/x')).toBe('/opt/tools');
    expect(await handlers.get('throng:externalPrograms:browse')?.({ sender: 1 }, 'relative')).toBe('/home/u');
    await handlers.get('throng:externalPrograms:confirm')?.({ sender: 1 }, { paths: { git: '/usr/bin/git' }, denied: [] });
    expect(sendToDaemon).toHaveBeenCalledTimes(1);
    expect(broadcastChanged).toHaveBeenCalledTimes(1);
  });

  it('is no longer constructed or wired by hand in main.ts', () => {
    const main = readFileSync(new URL('../../src/main/main.ts', import.meta.url), 'utf8');
    expect(main).not.toMatch(/new ExternalProgramsService\(/);
    expect(main).not.toMatch(/ipcMain\.handle\('throng:externalPrograms:/);
    expect(main).not.toMatch(/programs\.attach\(/);
  });

  it('looks for programs only once main has the project list', () => {
    const main = readFileSync(new URL('../../src/main/main.ts', import.meta.url), 'utf8');
    expect(main).toMatch(/skip: \(\) => \(firstProjectList\.isKnown\(\) \? programSkips\(\) : null\),\s+whenSkipKnown: \(\) => firstProjectList\.wait\(\)/);
    // The search for the desktop's file manager reads the same folders, and is told when they are not all there yet.
    expect(main).toMatch(/const programSkips = [^;]*projectsKnown: firstProjectList\.isKnown\(\)/);
    expect(main).toMatch(/projectsByRoot\.set\(key, project\);[^;]*firstProjectList\.given\(/);
  });
});
