import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { programsForPlatform, type ExternalProgram } from '@throng/core';
import { ExternalProgramsService } from '../../src/main/external-programs-service.js';
import { externalProgramsSeed, seedExternalPrograms } from '../e2e/support/external-programs-seed.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'throng-seed-'));
  dirs.push(d);
  return d;
};

describe('the E2E harness seed for external programs (FR-014b3)', () => {
  it.each(['win32', 'linux', 'darwin'] as const)('covers the whole %s catalogue, found or not', (os) => {
    const found = (entry: ExternalProgram): string | null => (entry.id === 'git' ? '/usr/bin/git' : null);
    const seed = externalProgramsSeed(os, found);
    const ids = programsForPlatform(os).map((p) => p.id);
    expect(Object.keys(seed.paths).sort()).toEqual([...ids].sort());
    expect(seed.paths['git']).toBe('/usr/bin/git');
    expect(Object.values(seed.paths).filter((v) => v === '').length).toBe(ids.length - 1);
  });

  it('is enough to get past the first-start dialog', () => {
    const seed = externalProgramsSeed('linux', () => null);
    const service = new ExternalProgramsService({
      platform: 'linux',
      readSettings: () => ({ paths: seed.paths, autoEmpty: seed.autoEmpty, denied: [] }),
      writeSettings: async () => undefined,
      detection: { detect: () => '/somewhere/new' },
      skip: () => ({ launchDir: '', projectRoots: [] }),
      exists: () => true,
    });
    expect(service.state().unconfirmed).toEqual([]);
  });

  it('merges into the config root settings and keeps what a spec seeded itself', () => {
    const root = tmp();
    writeFileSync(join(root, 'settings.json'), JSON.stringify({ appearance: { theme: 'Light' }, externalPrograms: { paths: { git: '/mine/git' } } }));
    seedExternalPrograms(root, 'linux', () => null);
    const written = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8')) as {
      appearance: { theme: string };
      externalPrograms: { paths: Record<string, string> };
    };
    expect(written.appearance.theme).toBe('Light');
    expect(written.externalPrograms.paths['git']).toBe('/mine/git');
    expect(Object.keys(written.externalPrograms.paths).length).toBe(programsForPlatform('linux').length);
  });

  it('creates the settings file when the root has none', () => {
    const root = tmp();
    seedExternalPrograms(root, 'linux', () => null);
    const written = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8')) as { externalPrograms: { paths: object } };
    expect(Object.keys(written.externalPrograms.paths).length).toBe(programsForPlatform('linux').length);
  });

  it('leaves a settings file it cannot read alone', () => {
    const root = tmp();
    writeFileSync(join(root, 'settings.json'), '{ not json');
    seedExternalPrograms(root, 'linux', () => null);
    expect(readFileSync(join(root, 'settings.json'), 'utf8')).toBe('{ not json');
  });
});
