import { chmodSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildShippedDefaults, reservedThemeNames } from '@throng/core';
import { skipOnWindows, NOTHING_TO_PROTECT } from '@throng/core/testing';
import { FileConfigStore } from '../../src/main/config-store.js';
import { ShippedDefaultsService } from '../../src/main/shipped-defaults-service.js';

/**
 * 082 FR-138: the startup upgrade leaves a built-in theme file it cannot read exactly as it found it, says so in the
 * diagnostic log, and still adds a built-in whose file is absent. Restore All Themes still restores a broken one.
 *
 * Layer: integration — the real service over real files on disk; the bytes left behind are the claim.
 */
const tempDirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const SHIPPED = buildShippedDefaults();
const BUILT_INS = reservedThemeNames(SHIPPED);

async function seeded(): Promise<{ root: string; service: ShippedDefaultsService; themePath: (name: string) => string }> {
  const root = mkdtempSync(join(tmpdir(), 'throng-broken-theme-'));
  tempDirs.push(root);
  const service = new ShippedDefaultsService(new FileConfigStore(root, NOTHING_TO_PROTECT), SHIPPED);
  expect((await service.seed()).ok).toBe(true);
  return { root, service, themePath: (name) => join(root, 'themes', `${name}.json`) };
}

describe('the startup upgrade and a built-in theme file it cannot read', () => {
  it.each([
    ['unparsable text', '{ "name": "tampered", '],
    ['an empty file', ''],
    ['whitespace only', '  \n'],
  ])('leaves %s byte for byte, and logs which theme it left alone and why', async (_label, text) => {
    const { service, themePath } = await seeded();
    const name = BUILT_INS[0]!;
    writeFileSync(themePath(name), text, 'utf8');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const result = await service.upgrade();

    expect(result.ok).toBe(true);
    expect(readFileSync(themePath(name), 'utf8')).toBe(text);
    const logged = warn.mock.calls.map((c) => String(c[0])).join('\n');
    expect(logged).toContain(name);
    expect(result.ok && result.added).not.toContain(name);
  });

  it.skipIf(skipOnWindows('a mode of 000 is a POSIX permission; Windows has no such bit') || process.getuid?.() === 0)('leaves a theme file it may not read as it was', async () => {
    const { service, themePath } = await seeded();
    const name = BUILT_INS[0]!;
    const before = readFileSync(themePath(name), 'utf8');
    chmodSync(themePath(name), 0o000);
    try {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const result = await service.upgrade();

      expect(result.ok).toBe(true);
      chmodSync(themePath(name), 0o644);
      expect(readFileSync(themePath(name), 'utf8')).toBe(before);
    } finally {
      chmodSync(themePath(name), 0o644);
    }
  });

  it.each([
    ['unparsable text', '{ nope', /not valid JSON/],
    ['an empty file', '', /empty or cannot be read/],
  ])('says in the log why it left %s alone', async (_label, text, why) => {
    const { service, themePath } = await seeded();
    const name = BUILT_INS[0]!;
    writeFileSync(themePath(name), text, 'utf8');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await service.upgrade();

    const line = warn.mock.calls.map((c) => String(c[0])).find((l) => l.includes(name));
    expect(line, 'no log line names the theme').toBeDefined();
    expect(line).toMatch(why);
  });

  it.skipIf(skipOnWindows('a mode of 000 is a POSIX permission; Windows has no such bit') || process.getuid?.() === 0)(
    'logs the theme it could not read, and leaves it as it was',
    async () => {
      const { service, themePath } = await seeded();
      const name = BUILT_INS[0]!;
      chmodSync(themePath(name), 0o000);
      try {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        await service.upgrade();

        expect(warn.mock.calls.map((c) => String(c[0])).some((l) => l.includes(name))).toBe(true);
      } finally {
        chmodSync(themePath(name), 0o644);
      }
    },
  );

  it('leaves a broken built-in alone when the configuration was last upgraded by an older version', async () => {
    const { root, service, themePath } = await seeded();
    writeFileSync(join(root, 'defaults-state.json'), JSON.stringify({ version: 1 }), 'utf8');
    const name = BUILT_INS[0]!;
    writeFileSync(themePath(name), '{ nope', 'utf8');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const result = await service.upgrade();

    expect(result.ok).toBe(true);
    expect(readFileSync(themePath(name), 'utf8')).toBe('{ nope');
  });

  it('still adds a built-in theme whose file is absent', async () => {
    const { service, themePath } = await seeded();
    const gone = BUILT_INS[1] ?? BUILT_INS[0]!;
    unlinkSync(themePath(gone));
    const broken = BUILT_INS[0]!;
    if (broken !== gone) writeFileSync(themePath(broken), '{ nope', 'utf8');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const result = await service.upgrade();

    expect(result.ok && result.added).toContain(gone);
    expect(JSON.parse(readFileSync(themePath(gone), 'utf8'))).toEqual(SHIPPED.themes[gone]);
  });

  it('is still restored by Restore All Themes', async () => {
    const { service, themePath } = await seeded();
    const name = BUILT_INS[0]!;
    writeFileSync(themePath(name), '{ nope', 'utf8');

    expect((await service.restoreAllThemes()).ok).toBe(true);

    expect(JSON.parse(readFileSync(themePath(name), 'utf8'))).toEqual(SHIPPED.themes[name]);
  });
});
