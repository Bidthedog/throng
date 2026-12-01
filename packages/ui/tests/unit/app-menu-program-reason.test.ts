/**
 * 082 FR-014b1 — the Install 'throng' command menu item, while its program cannot start, is disabled, says why, and is
 * followed by an item that opens the setting. Also: the Undo row of the explorer menu, for the Recycle Bin restore.
 *
 * Layer: unit — the pure menu builders.
 */
import type { MenuItemConstructorOptions } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_KEYBINDINGS } from '@throng/core';
import { appMenuRebuilder, appMenuTemplate } from '../../src/main/app-menu-template.js';
import { buildContextMenuItems } from '../../src/renderer/explorer/context-menu-items.js';

const labels = (menu: MenuItemConstructorOptions): MenuItemConstructorOptions[] =>
  (menu.submenu as MenuItemConstructorOptions[]).filter((i) => i.type !== 'separator');

describe("the Install 'throng' command item", () => {
  const base = { onAbout: vi.fn(), onSettings: vi.fn() };

  it('is live while osascript works', () => {
    const items = labels(appMenuTemplate('macos', { ...base, commandLine: { onInstall: vi.fn(), onUninstall: vi.fn() } })[0]!);
    expect(items.find((i) => i.label === "Install 'throng' command")?.enabled).not.toBe(false);
  });

  it('is disabled with the reason, and a row to the setting, while it does not', () => {
    const show = vi.fn();
    const items = labels(
      appMenuTemplate('macos', { ...base, commandLine: { onInstall: vi.fn(), onUninstall: vi.fn(), unavailable: 'Installing the command does not work: the program is not set.', onShowSetting: show } })[0]!,
    );
    expect(items.find((i) => i.label === "Install 'throng' command")).toMatchObject({ enabled: false, sublabel: expect.stringContaining('not set') });
    items.find((i) => i.label?.startsWith('Show setting'))?.click?.({} as never, undefined, {} as never);
    expect(show).toHaveBeenCalled();
  });

  it('rebuilds when the reason changes', () => {
    const install = vi.fn();
    const rebuild = appMenuRebuilder(install);
    rebuild({ os: 'macos', settingsChord: undefined, commandLine: true, commandLineReason: null });
    rebuild({ os: 'macos', settingsChord: undefined, commandLine: true, commandLineReason: 'not set' });
    expect(install).toHaveBeenCalledTimes(2);
  });
});

describe('the explorer Undo row over a Recycle Bin that cannot be restored from', () => {
  const build = (programReason: ((s: { kind: string }) => string | null) | undefined) =>
    buildContextMenuItems({
      node: { relPath: 'a.txt', kind: 'file' },
      selectedRelPaths: [],
      clipboard: null,
      ops: {} as never,
      keybindings: DEFAULT_KEYBINDINGS,
      projectRoot: 'D:/p',
      undoState: { canUndo: false, canRedo: false },
      ...(programReason ? { programReason: programReason as never, showProgramSetting: vi.fn() } : {}),
    });

  it('says why it is disabled and offers the setting', () => {
    const items = build((s) => (s.kind === 'recycleBinRestore' ? 'Restoring deleted items does not work: the program is not set.' : null));
    expect(items.find((i) => i.label === 'Undo')).toMatchObject({ disabled: true, title: expect.stringContaining('not set') });
    expect(items.some((i) => i.label?.startsWith('Show setting'))).toBe(true);
  });

  it('adds nothing while the program works', () => {
    const items = build(() => null);
    expect(items.find((i) => i.label === 'Undo')?.title).toBeUndefined();
    expect(items.some((i) => i.label?.startsWith('Show setting'))).toBe(false);
  });
});
