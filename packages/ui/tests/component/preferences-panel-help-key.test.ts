/**
 * 082 FR-181, FR-183 — F1 in the in-window Preferences panel (FR-169), through the window dispatcher's `help.open`.
 * The window of its own, with every tab's page, is covered in `preferences-app.test.ts`; both routes ask the same
 * `preferencesHelpUrl`, so this proves the dispatcher's wiring with one case per behaviour.
 *
 * Layer: component — the real `KeybindingsHandler` (the one window dispatcher) and the real `PreferencesPanelHost`
 * inside a mounted workspace, with main's request and the guide opener stubbed at `window.throng`.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, DEFAULT_KEYBINDINGS, HELP_APP_BASE_URL, THRONG_THEME, createDefaultLayout, helpUrl, keyBindingGroupHelpUrl, settingGroupHelpUrl, themeGroupHelpUrl, type Panel } from '@throng/core';
import { KeybindingsHandler } from '../../src/renderer/app.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { PreferencesPanelHost } from '../../src/renderer/preferences/preferences-panel-host.js';
import { setActivePane } from '../../src/renderer/workspace/active-pane.js';
import { mountWorkspace, type MountedWorkspace } from './helpers/mount-workspace.js';

type Tab = 'settings' | 'keybindings' | 'themes';

const openHelp = vi.fn();
let m: MountedWorkspace | undefined;

async function openPanel(tab: Tab): Promise<void> {
  const layout = createDefaultLayout('proj', { tab: 't1', panel: 'p1' });
  layout.tabs[0].root = { type: 'panel', id: 'p1', originProjectId: 'proj', title: 'p1', kind: 'editor', config: { filePath: 'D:/proj/a.ts' } } as Panel;
  layout.tabs[0].activePanelId = 'p1';
  m = await mountWorkspace(layout, {
    extras: [
      createElement(KeybindingsHandler, { key: 'keys', onToggleProjects: () => {}, onToggleExplorer: () => {}, onRevealLeft: () => {}, onRevealRight: () => {} }),
      createElement(ConfirmProvider, { key: 'prefs' }, createElement(ContextMenuProvider, null, createElement(PreferencesPanelHost))),
    ],
    throng: {
      openHelp,
      config: {
        get: () => Promise.resolve({ settings: { ...DEFAULT_APP_SETTINGS, appearance: { theme: 'throng' } }, theme: THRONG_THEME, keybindings: DEFAULT_KEYBINDINGS }),
        onChange: () => () => undefined,
        listThemes: () => Promise.resolve(['throng']),
        listFonts: () => Promise.resolve([]),
      },
      onPreferencesPanel: () => () => undefined,
      takePreferencesPanelRequest: () => Promise.resolve({ tab }),
    },
  });
  await screen.findByTestId(`prefs-panel-${tab}`, {}, { timeout: 10_000 });
}

function pressF1(on: Element): string[] {
  openHelp.mockClear();
  act(() => {
    fireEvent.keyDown(on, { key: 'F1', code: 'F1' });
  });
  return openHelp.mock.calls.map((c) => c[0] as string);
}

/** Rows holding exactly one (?), once the tab has drawn them. */
async function rowsWithHelp(): Promise<HTMLElement[]> {
  return waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>('.settings-row')].filter((r) => r.querySelectorAll('[data-help-link-url]').length === 1);
    expect(found.length).toBeGreaterThan(1);
    return found;
  });
}

const urlOf = (row: HTMLElement): string | null => row.querySelector('[data-help-link-url]')!.getAttribute('data-help-link-url');

beforeEach(() => {
  openHelp.mockClear();
  setActivePane('workspace');
});

afterEach(() => {
  m?.unmount();
  m = undefined;
});

describe('F1 in the in-window Preferences panel (082 FR-181, FR-183)', () => {
  it('with the panel itself focused, opens the top of the tab\'s page', async () => {
    await openPanel('keybindings');
    const root = screen.getByTestId('preferences-window');
    act(() => root.focus());
    expect(pressF1(root)).toEqual([helpUrl({ page: 'key-bindings' }, { base: HELP_APP_BASE_URL })]);
  });

  it('with the Settings search field focused, opens the section on finding a setting', async () => {
    await openPanel('settings');
    const search = await screen.findByTestId('settings-search');
    act(() => search.focus());
    expect(pressF1(search)).toEqual([helpUrl({ page: 'preferences', anchor: 'find-a-setting' }, { base: HELP_APP_BASE_URL })]);
  });

  it('opens the (?) of the row under the pointer, and a focused control still opens its own row', async () => {
    await openPanel('settings');
    const [first, second] = (await rowsWithHelp()) as [HTMLElement, HTMLElement];
    const root = screen.getByTestId('preferences-window');
    act(() => root.focus());
    fireEvent.pointerOver(second);
    expect(pressF1(root)).toEqual([urlOf(second)]);

    const control = first.querySelector<HTMLElement>('.settings-row__control input, .settings-row__control button, .settings-row__control select')!;
    act(() => control.focus());
    expect(pressF1(control)).toEqual([urlOf(first)]);
  });

  it.each(['settings', 'themes', 'keybindings'] as const)('on the %s tab, opens the hovered group heading\'s page (FR-185)', async (tab) => {
    await openPanel(tab);
    const heading = await waitFor(() => {
      const h = document.querySelector<HTMLElement>('.settings-group__title[data-help-section]');
      expect(h).not.toBeNull();
      return h!;
    });
    const root = screen.getByTestId('preferences-window');
    act(() => root.focus());
    fireEvent.pointerOver(heading.querySelector('.fold-heading__name')!);
    const group = heading.querySelector('.fold-heading__name')!.textContent!;
    const build = { settings: settingGroupHelpUrl, themes: themeGroupHelpUrl, keybindings: keyBindingGroupHelpUrl }[tab];
    expect(pressF1(root)).toEqual([build(group, HELP_APP_BASE_URL)]);
    expect(heading.getAttribute('data-help-section')).toMatch(/\/reference\/[a-z-]+\/[a-z0-9-]+\/$/);
  });

  it('leaves F1 to the workspace when focus is outside the panel, whatever row is under the pointer', async () => {
    await openPanel('settings');
    const [row] = (await rowsWithHelp()) as [HTMLElement];
    fireEvent.pointerOver(row);
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(pressF1(document.body)).toEqual([helpUrl({ page: 'editing' }, { base: HELP_APP_BASE_URL })]);
  });
});
