/**
 * 080 FR-010 — F1 (`help.open`) opens the guide's start page from the window dispatcher, in every
 * scope except a terminal, where it reaches the program running in it.
 *
 * Pressed through the real `KeybindingsHandler` (`app.tsx`), which mounts the one window dispatcher.
 * `window-chords.ts` names this file as `help.open`'s coverage: F1 is a function key, so the manifest
 * guard (`window-chord-manifest.test.ts`) discovers it and wants a press that carries it.
 *
 * What stays elsewhere: that a real shell receives F1 is the pty's; this proves the window does not
 * take it (the key is not consumed, no browser is opened).
 */
import { act, fireEvent } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HELP_APP_BASE_URL, createDefaultLayout, helpUrl, startPageUrl, type Panel, type WorkspaceLayout } from '@throng/core';
import { KeybindingsHandler } from '../../src/renderer/app.js';
import { setActivePane } from '../../src/renderer/workspace/active-pane.js';
import { mountWorkspace, type MountedWorkspace } from './helpers/mount-workspace.js';

const PROJECT = 'proj';
let m: MountedWorkspace | undefined;

const panel = (kind: 'editor' | 'terminal' | undefined): Panel => ({
  type: 'panel',
  id: 'p1',
  originProjectId: PROJECT,
  title: 'p1',
  ...(kind === undefined ? {} : { kind }),
  ...(kind === undefined ? {} : { config: kind === 'editor' ? { filePath: 'D:/proj/a.ts' } : {} }),
});

function layoutOf(kind: 'editor' | 'terminal' | undefined): WorkspaceLayout {
  const l = createDefaultLayout(PROJECT, { tab: 't1', panel: 'p1' });
  l.tabs[0].root = panel(kind);
  l.tabs[0].activePanelId = 'p1';
  return l;
}

const openHelp = vi.fn();

async function mount(kind: 'editor' | 'terminal' | undefined, throng: Record<string, unknown> = {}): Promise<void> {
  m = await mountWorkspace(layoutOf(kind), {
    extras: [createElement(KeybindingsHandler, { key: 'keys', onToggleProjects: () => {}, onToggleExplorer: () => {}, onRevealLeft: () => {}, onRevealRight: () => {} })],
    throng: { openHelp, ...throng },
  });
}

/** Returns false when the window consumed the key (default prevented). */
function pressF1(): boolean {
  let taken = true;
  act(() => {
    taken = fireEvent.keyDown(document.body, { key: 'F1', code: 'F1' });
  });
  return taken;
}

beforeEach(() => {
  openHelp.mockClear();
  setActivePane('workspace');
});

afterEach(() => {
  m?.unmount();
  m = undefined;
});

describe('help.open — F1 from the window dispatcher (FR-010)', () => {
  // 082 FR-164: the guide opens at what has focus, not at the start page.
  it('opens the top of the Editing page once (FR-177), and consumes the key, over an editor', async () => {
    await mount('editor');
    expect(pressF1()).toBe(false);
    expect(openHelp).toHaveBeenCalledExactlyOnceWith(helpUrl({ page: 'editing' }, { base: HELP_APP_BASE_URL }));
  });

  it.each([
    ['files', 'files'],
    ['projects', 'projects'],
    ['subworkspaces', 'sub-workspaces'],
    ['notifications', 'notifications'],
  ] as const)('opens the top of the %s side panel\'s page (FR-173, FR-180) — the scope is every surface but a terminal', async (pane, page) => {
    await mount('editor');
    act(() => setActivePane(pane));
    pressF1();
    expect(openHelp).toHaveBeenCalledExactlyOnceWith(helpUrl({ page }, { base: HELP_APP_BASE_URL }));
  });

  it('opens the generic panel section over a blank panel', async () => {
    await mount(undefined);
    pressF1();
    expect(openHelp).toHaveBeenCalledExactlyOnceWith(helpUrl({ page: 'layout', anchor: 'choose-what-a-panel-shows' }, { base: HELP_APP_BASE_URL }));
  });

  it('opens the sub-workspaces page from a sub-workspace window, over an editor too (FR-171)', async () => {
    window.history.replaceState(null, '', '/?sw=sw1');
    try {
      await mount('editor');
      pressF1();
      expect(openHelp).toHaveBeenCalledExactlyOnceWith(
        helpUrl({ page: 'sub-workspaces', anchor: 'tear-a-tab-or-panel-off-into-its-own-window' }, { base: HELP_APP_BASE_URL }),
      );
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('still passes F1 to a terminal in a sub-workspace window', async () => {
    window.history.replaceState(null, '', '/?sw=sw1');
    try {
      await mount('terminal');
      document.body.insertAdjacentHTML('beforeend', '<div class="xterm" id="xt2"><textarea id="xta2"></textarea></div>');
      (document.getElementById('xta2') as HTMLElement).focus();
      expect(pressF1()).toBe(true);
      expect(openHelp).not.toHaveBeenCalled();
      document.getElementById('xt2')?.remove();
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('opens a surface\'s own section when focus is inside one that names it (the in-window Preferences panel, FR-169)', async () => {
    await mount('editor');
    document.body.insertAdjacentHTML('beforeend', '<div data-help-url="throng-help://app/guide/preferences/#open-preferences"><input id="pf"></div>');
    (document.getElementById('pf') as HTMLElement).focus();
    pressF1();
    expect(openHelp).toHaveBeenCalledExactlyOnceWith('throng-help://app/guide/preferences/#open-preferences');
    document.getElementById('pf')?.parentElement?.remove();
  });

  it('opens the start page when nothing has a section of its own', async () => {
    await mount('editor');
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog" id="d" tabindex="-1"></div>');
    (document.getElementById('d') as HTMLElement).focus();
    pressF1();
    expect(openHelp).toHaveBeenCalledExactlyOnceWith(startPageUrl(HELP_APP_BASE_URL));
    document.getElementById('d')?.remove();
  });

  it('passes F1 to the program when focus is inside the terminal: the key is not consumed and no browser is opened', async () => {
    await mount('terminal');
    document.body.insertAdjacentHTML('beforeend', '<div class="xterm" id="xt"><textarea class="xterm-helper-textarea" id="xta"></textarea></div>');
    (document.getElementById('xta') as HTMLElement).focus();
    expect(pressF1()).toBe(true);
    expect(openHelp).not.toHaveBeenCalled();
    document.getElementById('xt')?.remove();
  });

  it('opens the top of the Terminals page when the terminal panel is active but focus is on its title bar (082 FR-164)', async () => {
    await mount('terminal');
    document.body.insertAdjacentHTML('beforeend', '<div id="hd"><button id="hdb">header</button></div>');
    (document.getElementById('hdb') as HTMLElement).focus();
    expect(pressF1()).toBe(false);
    expect(openHelp).toHaveBeenCalledExactlyOnceWith(helpUrl({ page: 'terminals' }, { base: HELP_APP_BASE_URL }));
    document.getElementById('hd')?.remove();
  });

  it('opens it with nothing focused either, and still withholds every other terminal-scope command', async () => {
    await mount('terminal');
    expect(pressF1()).toBe(false);
    expect(openHelp).toHaveBeenCalledTimes(1);
  });
});
