/**
 * 082 FR-136 and FR-137 — a key-binding edit changes only the action edited, and a Reset is on screen before the
 * next edit.
 *
 * Layer: component — the tab over a stub config bridge whose "disk" the test can read. The loss is an ordering
 * between a Reset that main carried out and an edit the stale tab then wrote over it.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, DEFAULT_KEYBINDINGS, THRONG_THEME, resetBindingValue, type Keybindings } from '@throng/core';
import { ConfigProvider } from '../../src/renderer/config/config-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { ResetNoticeProvider } from '../../src/renderer/preferences/reset-notice.js';
import { KeybindingsTab } from '../../src/renderer/preferences/keybindings-tab.js';

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

/**
 * The tab over a one-document disk. A Reset is carried out in main and reaches the window only when the test
 * lets the watcher's broadcast through; `get` always answers with the disk as it is.
 */
function mountOverDisk(overrides: Record<string, string[]>) {
  let disk: Keybindings = { version: 1, bindings: { ...DEFAULT_KEYBINDINGS.bindings, ...overrides } };
  let push: (payload: unknown) => void = () => undefined;
  const payload = () => ({ settings: DEFAULT_APP_SETTINGS, theme: THRONG_THEME, keybindings: disk });
  const wholeDocumentWrites = vi.fn();
  Reflect.set(window, 'throng', {
    config: {
      get: () => Promise.resolve(payload()),
      onChange: (cb: (p: unknown) => void) => {
        push = cb;
        return () => undefined;
      },
      resetBinding: (action: string) => {
        const restored = resetBindingValue(disk, action);
        if (restored) disk = restored;
        return Promise.resolve({ ok: true }); // no broadcast: the watcher has not fired yet
      },
      setBinding: (action: string, chords: string[]) => {
        disk = { ...disk, bindings: { ...disk.bindings, [action]: chords } };
        return Promise.resolve({ ok: true });
      },
      // The old route: the whole document, as the tab last saw it.
      write: (id: { kind?: string }, json: string) => {
        if (id.kind === 'keybindings') {
          wholeDocumentWrites();
          disk = JSON.parse(json) as Keybindings;
        }
        return Promise.resolve({ ok: true });
      },
    },
  });
  render(
    createElement(
      NotificationProvider,
      null,
      createElement(
        ConfigProvider,
        null,
        createElement(ResetNoticeProvider, null, createElement(ContextMenuProvider, null, createElement(KeybindingsTab))),
      ),
    ),
  );
  return { disk: () => disk, wholeDocumentWrites, broadcast: () => push(payload()) };
}

describe('an edit made while a Reset is still pending (FR-137)', () => {
  it('goes through for another action and is held only for the action being reset', async () => {
    const user = userEvent.setup({ delay: null });
    let releaseReset: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      releaseReset = resolve;
    });
    const setBinding = vi.fn((_action: string, _chords: string[]) => Promise.resolve({ ok: true }));
    Reflect.set(window, 'throng', {
      config: {
        get: () => Promise.resolve({ settings: DEFAULT_APP_SETTINGS, theme: THRONG_THEME, keybindings: { version: 1, bindings: { ...DEFAULT_KEYBINDINGS.bindings, 'zoom.reset': ['Ctrl+9'] } } }),
        onChange: () => () => undefined,
        resetBinding: () => pending.then(() => ({ ok: true })),
        setBinding,
      },
    });
    render(
      createElement(
        NotificationProvider,
        null,
        createElement(
          ConfigProvider,
          null,
          createElement(ResetNoticeProvider, null, createElement(ContextMenuProvider, null, createElement(KeybindingsTab))),
        ),
      ),
    );
    await waitFor(() => expect(screen.getByTestId('binding-zoom.reset-pill-0')).toHaveTextContent('Ctrl+9'));

    await user.click(screen.getByTestId('binding-reset-zoom.reset')); // pending: not resolved yet
    await user.click(screen.getByTestId('binding-view.toggleProjects-remove-0')); // another action
    await waitFor(() => expect(setBinding).toHaveBeenCalledWith('view.toggleProjects', expect.any(Array)));

    await user.click(screen.getByTestId('binding-zoom.reset-remove-0')); // the action being reset
    expect(setBinding.mock.calls.map((c) => c[0])).not.toContain('zoom.reset');
    releaseReset();
  });
});

describe('an edit right after a Reset', () => {
  it('keeps the reset on disk and changes only the action that was edited', async () => {
    const user = userEvent.setup({ delay: null });
    const { disk, wholeDocumentWrites } = mountOverDisk({ 'zoom.reset': ['Ctrl+9'] });
    await waitFor(() => expect(screen.getByTestId('binding-zoom.reset-pill-0')).toHaveTextContent('Ctrl+9'));
    const shipped = DEFAULT_KEYBINDINGS.bindings['view.toggleProjects'] as string[];

    await user.click(screen.getByTestId('binding-reset-zoom.reset'));
    await user.click(screen.getByTestId('binding-view.toggleProjects-remove-0'));

    await waitFor(() => expect(disk().bindings['view.toggleProjects']).toEqual(shipped.slice(1)));
    expect(disk().bindings['zoom.reset'], 'the Reset was written over').toEqual(DEFAULT_KEYBINDINGS.bindings['zoom.reset']);
    expect(wholeDocumentWrites).not.toHaveBeenCalled();
  });

  it('shows the reset bindings before it accepts another edit to them', async () => {
    const user = userEvent.setup({ delay: null });
    mountOverDisk({ 'zoom.reset': ['Ctrl+9'] });
    await waitFor(() => expect(screen.getByTestId('binding-zoom.reset-pill-0')).toHaveTextContent('Ctrl+9'));

    await user.click(screen.getByTestId('binding-reset-zoom.reset'));

    // No broadcast has arrived: the tab itself re-read what main now holds.
    await waitFor(() => {
      const row = screen.getByTestId('binding-zoom.reset-chord');
      expect(within(row).getByTestId('binding-zoom.reset-pill-0')).toHaveTextContent('Ctrl+Shift+Alt+Numpad0');
    });
  });
});
