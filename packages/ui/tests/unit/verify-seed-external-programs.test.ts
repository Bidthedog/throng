import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { programsForPlatform } from '@throng/core';
import { LinuxUserDirectories } from '@throng/platform-linux';
import { MacosUserDirectories } from '@throng/platform-macos';
// @ts-expect-error — a script module with no declarations
import { installedConfigRoot, seedConfigRoot } from '../../../../scripts/external-programs-seed.mjs';

/**
 * 082 FR-014b3 — the installer verification harness answers the external-programs confirmation the way the E2E harness
 * does, so an installed app's daemon accepts `terminal.attach` instead of refusing it as unconfirmed.
 */

const made: string[] = [];
const tmp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'throng-verify-seed-'));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Settings = { appearance?: { theme: string }; externalPrograms: { paths: Record<string, string>; denied: string[] } };

describe('the verification harness seeds the external programs', () => {
  it('writes a key for every program the platform lists, so the first-start dialog has nothing to ask', () => {
    const root = tmp();
    seedConfigRoot(root, 'linux', () => null);
    const written = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8')) as Settings;
    expect(Object.keys(written.externalPrograms.paths).sort()).toEqual(programsForPlatform('linux').map((p) => p.id).sort());
  });

  it('writes what detection found, and returns it for a caller that sends it to a daemon', () => {
    const root = tmp();
    const paths = seedConfigRoot(root, 'linux', (entry: { id: string }) => (entry.id === 'git' ? '/usr/bin/git' : null)) as Record<string, string>;
    expect(paths['git']).toBe('/usr/bin/git');
    const written = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8')) as Settings;
    expect(written.externalPrograms.paths['git']).toBe('/usr/bin/git');
  });

  it('keeps settings and a path already there', () => {
    const root = tmp();
    writeFileSync(join(root, 'settings.json'), JSON.stringify({ appearance: { theme: 'Light' }, externalPrograms: { paths: { git: '/mine/git' } } }));
    seedConfigRoot(root, 'linux', () => '/found');
    const written = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8')) as Settings;
    expect(written.appearance?.theme).toBe('Light');
    expect(written.externalPrograms.paths['git']).toBe('/mine/git');
  });

  it('seeds with the real detection of the machine running it, one entry per program', () => {
    const root = tmp();
    seedConfigRoot(root);
    const written = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8')) as Settings;
    expect(Object.keys(written.externalPrograms.paths).length).toBeGreaterThan(0);
  });
});

/**
 * The Linux and macOS harnesses seed the folder an installed build really reads, not a THRONG_CONFIG_ROOT override, so
 * the FR-014 checks still see the app keep its files in its own folders. The folder must be the product's, exactly.
 */
describe('the verification harness seeds the installed settings folder', () => {
  it('is the XDG settings folder an installed Linux build reads, with and without XDG_CONFIG_HOME', () => {
    for (const env of [{}, { XDG_CONFIG_HOME: '/xdg/config' }, { XDG_CONFIG_HOME: 'relative/is/ignored' }]) {
      // The product joins with the host's separator, so a Windows test host reads it with backslashes; on Linux, where
      // both run, the separator is `/`.
      const product = new LinuxUserDirectories(env, () => '/home/someone').configRoot(false).replaceAll('\\', '/');
      expect(installedConfigRoot('linux', env, '/home/someone')).toBe(product);
    }
    expect(installedConfigRoot('linux', {}, '/home/someone')).toBe('/home/someone/.config/throng');
  });

  it("is the settings folder inside an installed Mac copy's Application Support folder", () => {
    const product = new MacosUserDirectories(() => '/Users/someone').configRoot(false);
    expect(installedConfigRoot('darwin', {}, '/Users/someone')).toBe(product);
    expect(product).toBe('/Users/someone/Library/Application Support/throng/settings');
  });

  it('names no folder for Windows, whose harness moves the settings to the probe folder instead', () => {
    expect(() => installedConfigRoot('win32', {}, 'C:\\Users\\someone')).toThrow(/win32/);
  });
});
