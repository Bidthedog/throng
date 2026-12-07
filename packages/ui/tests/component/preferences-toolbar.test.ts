/**
 * The preferences toolbar — which controls exist, what they are called, and what they are made of.
 *
 * MIGRATED FROM `packages/ui/tests/e2e/preferences-reset.e2e.ts` (034 FR-045).
 *
 * Two tests there each launched Electron, seeded a config root on disk and opened the preferences
 * window, in order to read four `title` attributes and count `<svg>` elements. Nothing they asserted
 * depended on a process, a window, a file, or a write — only on what the toolbar renders for a given
 * tab and mode. The blocker was that the markup lived inside `PreferencesShell`, which cannot mount
 * outside Electron; `preferences-toolbar.tsx` was extracted first, verified against the unchanged
 * E2E specs, and only then were these written.
 *
 * It mounts with NO provider. `ConfigContext`'s default state carries the shipped throng theme, so
 * `Icon` resolves a real glyph from the real theme — which is what makes "each renders a themed
 * glyph" a true statement here rather than an assertion about a stub.
 *
 * WHAT STAYS END-TO-END: every test in `preferences-reset.e2e.ts` that presses one of these buttons
 * and then reads the config off disk. That a click reaches a confirm dialog, an IPC call, an atomic
 * write and a reload is the behaviour those tests are for, and none of it is visible from here.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  PREFS_TABPANEL_ID,
  PreferencesToolbar,
  prefsTabId,
  type PreferencesTab,
} from '../../src/renderer/preferences/preferences-toolbar.js';

function mount(overrides: Partial<Parameters<typeof PreferencesToolbar>[0]> = {}) {
  const handlers = {
    onSelectTab: vi.fn(),
    onToggleMode: vi.fn(),
    onResetCurrent: vi.fn(),
    onResetPreferences: vi.fn(),
    onRevertAll: vi.fn(),
  };
  render(
    createElement(PreferencesToolbar, {
      tab: 'settings' as PreferencesTab,
      mode: 'ui' as const,
      ...handlers,
      ...overrides,
    }),
  );
  return { ...handlers, user: userEvent.setup({ delay: null }) };
}

describe('the per-tab reset (015, FR-011)', () => {
  it('is HIDDEN on the Themes tab', () => {
    // It used to be shown-but-disabled for a custom theme. Feature 014 gives every built-in theme
    // row its own restore-to-shipped affordance, so a per-tab reset here would be a second control
    // performing an identical write — removed rather than disabled.
    mount({ tab: 'themes' });
    expect(screen.queryByTestId('prefs-reset-current')).toBeNull();
  });

  it.each([
    ['settings', 'Settings'],
    ['keybindings', 'Key Bindings'],
  ] as const)('on the %s tab it is present and names that editor', (tab, label) => {
    mount({ tab });
    const button = screen.getByTestId('prefs-reset-current');
    expect(button).toBeVisible();
    expect(button).toHaveAttribute('title', `Reset the ${label} editor to its defaults`);
  });

  it('still offers the two global controls on Themes, where only the per-tab one is withdrawn', () => {
    // The absence above must be ONE control's absence. A toolbar that lost its whole right-hand side
    // on Themes would satisfy the first test and be a different, worse bug.
    mount({ tab: 'themes' });
    expect(screen.getByTestId('prefs-reset-preferences')).toBeVisible();
    expect(screen.getByTestId('prefs-revert-all')).toBeVisible();
    expect(screen.getByTestId('prefs-mode-toggle')).toBeVisible();
  });
});

describe('every toolbar control is a themed icon with a truthful title (015, FR-009b/FR-012a)', () => {
  const CONTROLS = ['prefs-reset-current', 'prefs-reset-preferences', 'prefs-revert-all', 'prefs-mode-toggle'];

  it('names the true scope of each control', () => {
    // "Revert All" was a session undo calling itself a reset-all, and the id `prefs-reset-all` named
    // a scope it did not have.
    mount();
    expect(screen.getByTestId('prefs-reset-current')).toHaveAttribute(
      'title',
      'Reset the Settings editor to its defaults',
    );
    expect(screen.getByTestId('prefs-reset-preferences')).toHaveAttribute('title', 'Reset All Preferences');
    expect(screen.getByTestId('prefs-revert-all')).toHaveAttribute('title', 'Revert All Preferences');
  });

  it('has not brought back the misleading identifier', () => {
    // `prefs-reset-all` used to belong to the SESSION UNDO.
    mount();
    expect(screen.queryByTestId('prefs-reset-all')).toBeNull();
  });

  it('draws no inline <svg> of its own: every svg in the toolbar sits inside the shared <Icon>', () => {
    // Constitution v3.12.0 — these were recorded as known violations at that amendment. Icons come
    // from the active set now, and since 069 that art IS svg markup, so the rule is where it is drawn.
    mount();
    for (const id of CONTROLS) {
      for (const svg of screen.getByTestId(id).querySelectorAll('svg')) {
        expect(svg.closest('.icon'), `${id} draws an inline <svg> outside <Icon>`).not.toBeNull();
      }
    }
  });

  it('draws a themed glyph inside each one, and names the action only once', () => {
    mount();
    for (const id of CONTROLS) {
      const button = screen.getByTestId(id);
      expect(button.querySelectorAll('.icon svg').length, `${id} rendered no icon`).toBeGreaterThan(0);
      expect(button.textContent?.trim(), `${id} carries text beside its icon`).toBe('');
      // The glyph is decorative: the accessible name is the button's, and a screen reader that also
      // announced the character would read the raw glyph aloud.
      expect(button.querySelector('.icon')).toHaveAttribute('aria-hidden', 'true');
      expect(button).toHaveAttribute('aria-label', button.getAttribute('title') as string);
    }
  });
});

describe('the mode toggle (FR-020)', () => {
  it('offers JSON editing while the visual editor is showing', () => {
    mount({ mode: 'ui' });
    expect(screen.getByTestId('prefs-mode-toggle')).toHaveAttribute('title', 'Switch to JSON editing');
  });

  it('names the visual editor as the destination once JSON is showing', () => {
    mount({ mode: 'json' });
    expect(screen.getByTestId('prefs-mode-toggle')).toHaveAttribute(
      'title',
      'Switch to the visual editor',
    );
  });
});

describe('what each control asks the shell to do', () => {
  it('routes every click to its own callback, and to no other', async () => {
    // The extraction's real risk: four buttons wired to five callbacks by hand. A crossed pair would
    // reset all preferences when the user asked to revert the session, which no title would reveal.
    const h = mount();
    for (const [id, fn] of [
      ['prefs-mode-toggle', h.onToggleMode],
      ['prefs-reset-current', h.onResetCurrent],
      ['prefs-reset-preferences', h.onResetPreferences],
      ['prefs-revert-all', h.onRevertAll],
    ] as const) {
      await h.user.click(screen.getByTestId(id));
      expect(fn, `${id} did not call its own handler`).toHaveBeenCalledTimes(1);
    }
    expect(h.onSelectTab).not.toHaveBeenCalled();
  });

  it('asks for the tab that was clicked, rather than switching to it itself', async () => {
    // The shell refuses the switch while the JSON buffer is invalid (FR-018), so the decision is
    // not this component's to make — it reports the request and renders whatever `tab` comes back.
    const h = mount({ tab: 'settings' });
    await h.user.click(screen.getByTestId('prefs-tab-themes'));
    expect(h.onSelectTab).toHaveBeenCalledWith('themes');
    // Still on Settings: the caller has not said yes.
    expect(screen.getByTestId('prefs-tab-settings')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('prefs-reset-current')).toBeVisible();
  });
});

describe('the tab list and the actions are two keyboard stops (083 re-plan row 25)', () => {
  /** The shell's part: it says yes to every switch. */
  function Shell({ onSelect }: { onSelect: (tab: PreferencesTab) => void }): ReturnType<typeof createElement> {
    const [tab, setTab] = useState<PreferencesTab>('settings');
    return createElement(PreferencesToolbar, {
      tab,
      mode: 'ui',
      onSelectTab: (next) => {
        onSelect(next);
        setTab(next);
      },
      onToggleMode: () => {},
      onResetCurrent: () => {},
      onResetPreferences: () => {},
      onRevertAll: () => {},
    });
  }

  it('the tab list holds the three tabs and nothing else, the selected one its only Tab stop, controlling the panel', () => {
    mount({ tab: 'keybindings' });
    const list = screen.getByRole('tablist');
    expect([...list.querySelectorAll('button')].map((b) => b.getAttribute('role'))).toEqual(['tab', 'tab', 'tab']);
    expect(screen.getAllByRole('tab').map((t) => t.tabIndex)).toEqual([-1, 0, -1]);
    const selected = screen.getByTestId('prefs-tab-keybindings');
    expect(selected).toHaveAttribute('aria-selected', 'true');
    expect(selected).toHaveAttribute('aria-controls', PREFS_TABPANEL_ID);
    expect(selected.id).toBe(prefsTabId('keybindings'));
  });

  it('Left and Right (wrapping), Home and End move along the tabs and select', async () => {
    const onSelect = vi.fn();
    render(createElement(Shell, { onSelect }));
    const user = userEvent.setup({ delay: null });
    await user.click(screen.getByTestId('prefs-tab-settings'));
    onSelect.mockClear();
    const expectOn = (id: PreferencesTab): void => {
      expect(document.activeElement).toBe(screen.getByTestId(`prefs-tab-${id}`));
      expect(screen.getByTestId(`prefs-tab-${id}`)).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByTestId(`prefs-tab-${id}`).tabIndex).toBe(0);
    };
    await user.keyboard('{ArrowRight}');
    expectOn('keybindings');
    await user.keyboard('{End}');
    expectOn('themes');
    await user.keyboard('{ArrowRight}');
    expectOn('settings');
    await user.keyboard('{ArrowLeft}');
    expectOn('themes');
    await user.keyboard('{Home}');
    expectOn('settings');
    expect(onSelect.mock.calls.map((c) => c[0])).toEqual(['keybindings', 'themes', 'settings', 'themes', 'settings']);
  });

  it('the four buttons are their own group: one Tab stop, Left and Right along them, and no tab selected by them', async () => {
    const h = mount();
    const tools = screen.getByRole('toolbar');
    expect(tools).toHaveAttribute('data-tab-group');
    expect(screen.getByRole('tablist').contains(screen.getByTestId('prefs-mode-toggle'))).toBe(false);
    const buttons = [...tools.querySelectorAll('button')];
    expect(buttons).toHaveLength(4);
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1]);
    buttons[0]!.focus();
    await h.user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(buttons[1]);
    await h.user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(document.activeElement).toBe(buttons[3]);
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, -1, -1, 0]);
    expect(h.onSelectTab).not.toHaveBeenCalled();
  });
});
