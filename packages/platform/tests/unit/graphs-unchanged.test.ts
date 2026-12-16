import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  WINDOWS_HOST_TRAITS,
  linuxHostTraits,
  pathCompareKey,
  resolveIpcAddress,
  shippedBindingsFor,
  trashTerm,
  type OsName,
} from '@throng/core';
import { withHostTraits } from '@throng/core/testing';
import { LinuxUserDirectories } from '@throng/platform-linux';
import { selectPlatform } from '@throng/platform';
import { appMenuTemplate } from '../../../ui/src/main/app-menu-template.js';

/**
 * 070 FR-013, SC-008: adding macOS changes nothing a Windows or Linux user has. Every figure here was computed from
 * master's own core before 070 and is pinned, so a macOS change that leaks into a shared rule fails here, not on a
 * user's machine. The classes each set selects are pinned in `select-platform.test.ts`.
 */

/** Sorted-key JSON, so the digest is of the content and not of the order keys were written in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(record[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Commands added after 070, each on a chord no earlier command held in its scope. They are new, not changed, so the
 * pinned figure leaves them out rather than being re-pinned to include them.
 */
const ADDED_AFTER_070 = new Set([
  'preview.print',
  'editor.print',
  'help.open',
  'file.newFolder',
  'panel.toggleFlag',
  // 083 Phase 2a: the section ring's two chords and Select panel, each on a window-family chord nothing held.
  'focus.nextSection',
  'focus.previousSection',
  'focus.panel',
  // 083 Phases 2b and 3: next and previous tab, on Ctrl+Shift+PageDown / PageUp, which nothing held.
  'tabs.next',
  'tabs.previous',
  // 083 slice 2: the find-bar toggles, live only in a find bar, and the terminal's paste and pager keys, which were
  // hard-coded before and are now commands.
  'search.toggleCaseSensitive',
  'search.toggleWholeWord',
  'terminal.paste',
  'terminal.pageUp',
  'terminal.pageDown',
  // #849: a preview's Refresh, on Ctrl+F5 in the preview scope, which no command held there.
  'preview.refresh',
  // 083 slice 1 row 12: the terminal's copy and text-selection commands, new.
  'terminal.copy',
  'terminal.selectionMode',
  // 083 slice 1 row 13: caret browsing in a preview, new.
  'preview.caretBrowsing',
]);

/**
 * Commands that shipped unbound at 070 and took a chord later, on a chord no other command held in their scope. Their
 * pinned value is the empty array the filter below already leaves out, so the figure stays master's.
 */
const BOUND_AFTER_070 = new Set([
  // v1 review (#732): the four outlining commands, on Ctrl+M chords beside the ones 047 shipped.
  'markdown.expandSection',
  'markdown.expandAll',
  'markdown.collapseAllInside',
  'markdown.expandAllInside',
  // 083 Phase 1: Settings takes Ctrl+, on Windows and Linux, a chord no other command holds.
  'app.settings',
  // 083 slice 2: Copy line down takes Ctrl+D in the editor, a chord no command held there.
  'editor.copyLineDown',
]);

/**
 * Defaults a later spec changed on Windows and Linux on purpose, pinned at their 070 value so the digest still proves
 * macOS changed nothing. Each entry names the spec that changed it.
 */
const CHANGED_AFTER_070: Readonly<Record<string, readonly string[]>> = {
  // 083 Phase 1: the window zoom reset gains the main-row 0 beside the keypad zero.
  'zoom.reset': ['Ctrl+Shift+Alt+Numpad0'],
  // 083 Phases 2b and 3: the panel moves take I, J, K and L (Linux drops the arrows), and the toggles move to U and O.
  'focus.left': ['Ctrl+Shift+Alt+ArrowLeft'],
  'focus.right': ['Ctrl+Shift+Alt+ArrowRight'],
  'focus.up': ['Ctrl+Shift+Alt+ArrowUp'],
  'focus.down': ['Ctrl+Shift+Alt+ArrowDown'],
  'view.toggleProjects': ['Ctrl+Shift+Alt+J'],
  'view.toggleExplorer': ['Ctrl+Shift+Alt+K'],
  // 083 slice 2: terminal scroll to top and bottom move to Ctrl+Shift+Home / Ctrl+Shift+End, off PSReadLine's and cmd's keys.
  'terminal.scrollToTop': ['Ctrl+Home'],
  'terminal.scrollToBottom': ['Ctrl+End'],
};

/** Every chord shipped before 070. Commands 070 adds unbound on these platforms (`app.settings` and the like) are left out. */
function boundDigest(os: OsName): string {
  const shipped = shippedBindingsFor(os);
  const bound = Object.fromEntries(
    Object.entries(shipped.bindings)
      .filter(([action, chords]) => chords.length > 0 && !ADDED_AFTER_070.has(action) && !BOUND_AFTER_070.has(action))
      .map(([action, chords]) => [action, CHANGED_AFTER_070[action] ?? chords]),
  );
  return createHash('sha256').update(canonical({ ...shipped, bindings: bound })).digest('hex');
}

/** master's digest, the same for both platforms. */
const MASTER_BINDINGS = '7b7fca5e82b975582dc3d238c92ca34060bfb997f3564350d4fc9cf81f0f1d62';
const SAMPLES = ['C:\\Users\\Dev\\A.md', '/home/dev/A.md', '/home/dev/a/../B/'];

describe('Windows and Linux are unchanged by macOS (070 FR-013, SC-008)', () => {
  it.each(['windows', 'linux'] as const)('%s ships every chord it shipped before', (os) => {
    expect(boundDigest(os)).toBe(MASTER_BINDINGS);
  });

  it('compares paths as before: Windows folds case and separators, Linux compares them as written', () => {
    withHostTraits(WINDOWS_HOST_TRAITS, () => {
      expect(SAMPLES.map(pathCompareKey)).toEqual(['c:/users/dev/a.md', '/home/dev/a.md', '/home/dev/a/../b/']);
    });
    withHostTraits(linuxHostTraits('/run/user/1000/throng'), () => {
      expect(SAMPLES.map(pathCompareKey)).toEqual(SAMPLES);
    });
  });

  it('reaches the daemon at the same address', () => {
    withHostTraits(WINDOWS_HOST_TRAITS, () => expect(resolveIpcAddress('throng.dev.x.daemon')).toBe('throng.dev.x.daemon'));
    withHostTraits(linuxHostTraits('/run/user/1000/throng'), () => {
      expect(resolveIpcAddress('throng.dev.x.daemon')).toBe('/run/user/1000/throng/throng.dev.x.daemon.sock');
    });
  });

  it('calls the bin by the same name', () => {
    expect(trashTerm('windows')).toBe('Recycle Bin');
    expect(trashTerm('linux')).toBe('Trash');
  });

  it('keeps Linux data, settings and logs where they were', () => {
    const dirs = new LinuxUserDirectories({}, () => '/home/dev');
    expect(dirs.dataDir(false)).toBe(join('/home/dev', '.local', 'share', 'throng'));
    expect(dirs.configRoot(true)).toBe(join('/home/dev', '.config', 'throng-dev'));
    // No logDir of its own: logs stay in `<dataDir>/logs`.
    expect(selectPlatform('linux').userDirectories().logDir).toBeUndefined();
    expect(selectPlatform('win32').userDirectories().logDir).toBeUndefined();
  });

  it.each(['windows', 'linux'] as const)('%s has the one menu it had: Help, About throng', (os) => {
    const menu = appMenuTemplate(os, { onAbout: () => {}, onSettings: () => {} });
    expect(menu.map((m) => ({ label: m.label, role: m.role, items: (m.submenu as { label?: string }[]).map((i) => i.label) }))).toEqual([
      { label: 'Help', role: 'help', items: ['About throng'] },
    ]);
  });
});
