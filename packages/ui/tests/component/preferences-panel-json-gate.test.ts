/**
 * 082 FR-169 — "everything Preferences shows and does is the same" in the panel and the window, for the JSON editor's
 * close gate too (032 FR-017 to FR-020).
 *
 * In the window of its own the gate is main's close request to the window, and the only ways a close reaches it are the
 * window's own: its X, Esc, Alt+F4 and the taskbar. Quitting throng never asks it: on Windows and Linux the main window's
 * close destroys the parented window natively, and on macOS the shutdown stands the gate aside (070 FR-028). What
 * the quit does with the buffer is the shutdown drain's: a valid buffer is applied (032 FR-020), an invalid one is dropped.
 *
 * In the panel the same two things hold, in the one renderer: every exit the panel has (its X, Esc) goes through the
 * gate and is refused while the buffer is invalid, and the drain (`settleConfigWrites`, which the main window's
 * shutdown drain awaits) applies a valid buffer and writes nothing for an invalid one. So a quit with the panel open
 * ends exactly as a quit with the window open does.
 *
 * Layer: component — the panel host over a recording config bridge, the JSON editor stubbed as the textarea
 * `preferences-app.test.ts` uses (CodeMirror cannot be typed into from jsdom).
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_KEYBINDINGS, THRONG_THEME } from '@throng/core';
import { ConfigProvider } from '../../src/renderer/config/config-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { PreferencesPanelHost } from '../../src/renderer/preferences/preferences-panel-host.js';
import { settleConfigWrites } from '../../src/renderer/config/write-config.js';

vi.mock('../../src/renderer/editor/standalone-editor.js', async () => {
  const { createElement: h } = await import('react');
  return {
    StandaloneEditor: ({ value, onChange, testId }: { value: string; onChange: (v: string) => void; testId?: string }) =>
      h('textarea', { 'data-testid': testId ?? 'json-editor', value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }),
  };
});

const SETTINGS = { appearance: { theme: 'throng' } };
const VALID = '{\n  "appearance": { "theme": "throng" },\n  "editor": { "autoSave": true }\n}';
const INVALID = '{\n  "appearance": { "theme": "throng" },\n  "editor": { "autoSave": ';

let push: ((request: { tab: 'settings' }) => void) | null = null;
let written: Array<{ json: string }> = [];

beforeEach(() => {
  written = [];
  Reflect.set(window, 'throng', {
    config: {
      get: () => Promise.resolve({ settings: SETTINGS, theme: THRONG_THEME, keybindings: DEFAULT_KEYBINDINGS }),
      onChange: () => () => undefined,
      write: (_id: unknown, json: string) => {
        written.push({ json });
        return Promise.resolve({ ok: true });
      },
      writePatch: () => Promise.resolve({ ok: true }),
      readRaw: () => Promise.resolve(JSON.stringify(SETTINGS)),
    },
    onPreferencesPanel: (cb: (request: { tab: 'settings' }) => void) => {
      push = cb;
      return () => undefined;
    },
    takePreferencesPanelRequest: () => Promise.resolve(null),
    openHelp: vi.fn(),
  });
});

afterEach(async () => {
  cleanup();
  await settleConfigWrites();
  Reflect.deleteProperty(window, 'throng');
});

async function openInJson() {
  const user = userEvent.setup();
  render(
    createElement(ConfigProvider, null, createElement(NotificationProvider, null, createElement(ConfirmProvider, null, createElement(ContextMenuProvider, null, createElement(PreferencesPanelHost))))),
  );
  await act(async () => push?.({ tab: 'settings' }));
  await screen.findByTestId('prefs-panel');
  await waitFor(() => expect(screen.getByTestId('settings-tab')).toBeInTheDocument());
  await user.click(screen.getByTestId('prefs-mode-toggle'));
  await waitFor(() => expect(screen.getByTestId('json-editor-settings')).toBeInTheDocument());
  return user;
}

const type = (text: string): void => {
  act(() => {
    fireEvent.change(screen.getByTestId('json-editor-settings'), { target: { value: text } });
  });
};

describe('the panel keeps the JSON editor\'s close gate (FR-169, 032 FR-018)', () => {
  it('refuses its X and Esc while the buffer is invalid, and writes nothing', async () => {
    await openInJson();
    type(INVALID);
    await waitFor(() => expect(screen.getByTestId('json-invalid')).toBeVisible());

    fireEvent.click(screen.getByTestId('prefs-panel-close'));
    expect(screen.getByTestId('prefs-panel')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByTestId('preferences-window'), { key: 'Escape' });
    expect(screen.getByTestId('prefs-panel')).toBeInTheDocument();
    expect(screen.queryAllByTestId('json-invalid')).toHaveLength(1); // one notice, as in the window
    expect(written).toEqual([]);
  });

  it('closes by its X once the buffer parses, applying it on the way out', async () => {
    await openInJson();
    type(VALID);
    fireEvent.click(screen.getByTestId('prefs-panel-close'));
    await waitFor(() => expect(screen.queryByTestId('prefs-panel')).toBeNull());
    await waitFor(() => expect(written).toHaveLength(1));
    expect(JSON.parse(written[0]!.json)).toEqual({ appearance: { theme: 'throng' }, editor: { autoSave: true } });
  });
});

describe('what a quit does with the buffer is the drain\'s, panel or window (032 FR-020)', () => {
  it('applies a valid buffer when the shutdown drain settles the window\'s writes', async () => {
    await openInJson();
    type(VALID);
    expect(written).toEqual([]);
    await settleConfigWrites();
    expect(written).toHaveLength(1);
    expect(JSON.parse(written[0]!.json)).toEqual({ appearance: { theme: 'throng' }, editor: { autoSave: true } });
  });

  it('writes nothing for an invalid one: the drain cannot ask, and a broken document must not reach the file', async () => {
    await openInJson();
    type(INVALID);
    await settleConfigWrites();
    expect(written).toEqual([]);
  });
});
