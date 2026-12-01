/**
 * 082 FR-135 — one action that changes several settings asks the Never display question once, from the state the
 * whole action leaves, and declining changes nothing.
 *
 * Layer: component — the question is the Settings tab's commit path over a row's Revert; the consent wording and
 * its two-keyed condition are `preferences-notification-switches.test.ts`'s.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS, DEFAULT_KEYBINDINGS } from '@throng/core';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ConfirmProvider } from '../../src/renderer/confirm-dialog.js';
import { ConfigProvider, useConfigLoaded } from '../../src/renderer/config/config-store.js';
import { OnEntryProvider } from '../../src/renderer/preferences/on-entry.js';
import { ResetNoticeProvider } from '../../src/renderer/preferences/reset-notice.js';
import { SettingsTab } from '../../src/renderer/preferences/settings-tab.js';

let writes: string[] = [];

beforeEach(() => {
  writes = [];
});
afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

let loaded = false;
function LoadProbe(): ReactElement | null {
  loaded = useConfigLoaded();
  return null;
}

/** The window opened with Toast and Panel of the error row both clear; the document now has both ticked. */
async function mountDriftedFromEntry(
  severity: 'error' | 'warning' = 'error',
  now: { toast: boolean; panel: boolean } = { toast: true, panel: true },
  atEntry: { toast: boolean; panel: boolean } = { toast: false, panel: false },
): Promise<void> {
  Reflect.set(window, 'throng', {
    notices: { log: () => {} },
    config: {
      get: () => Promise.resolve({ settings: { version: 1, notifications: { [severity]: now } } }),
      writePatch: (_id: unknown, changes: unknown) => {
        writes.push(JSON.stringify(changes));
        return Promise.resolve({ ok: true });
      },
    },
  });
  const entry = {
    ...DEFAULT_APP_SETTINGS,
    notifications: { ...DEFAULT_APP_SETTINGS.notifications, [severity]: { ...DEFAULT_APP_SETTINGS.notifications[severity], ...atEntry } },
  };
  loaded = false;
  render(
    createElement(
      ConfigProvider,
      null,
      createElement(
        NotificationProvider,
        null,
        createElement(
          ResetNoticeProvider,
          null,
          createElement(
            ConfirmProvider,
            null,
            createElement(
              OnEntryProvider,
              { value: { settings: entry, keybindings: DEFAULT_KEYBINDINGS } },
              createElement(LoadProbe, { key: 'probe' }),
              createElement(SettingsTab, { searchDebounceMs: 150, key: 'tab' }),
            ),
          ),
        ),
      ),
    ),
  );
  await waitFor(() => expect(loaded).toBe(true));
}

describe('Revert on the warning row when only its Toast differs from entry', () => {
  it('asks once when Panel is already clear, so the revert would leave both clear, and writes only the Toast', async () => {
    await mountDriftedFromEntry('warning', { toast: true, panel: false }, { toast: false, panel: false });

    fireEvent.click(await screen.findByTestId('setting-revert-notifications.warning'));

    const dialogs = await screen.findAllByTestId('confirm-dialog');
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0]?.textContent ?? '').toMatch(/Never display warning notices\?/i);
    fireEvent.click(await screen.findByTestId('confirm-accept'));
    await waitFor(() => expect(writes.join('')).toMatch(/"path":\["notifications","warning","toast"\],"value":false/));
    expect(writes.join('')).not.toMatch(/"warning","panel"/);
  });

  it('asks nothing when Panel stays on, and writes the Toast at once', async () => {
    await mountDriftedFromEntry('warning', { toast: true, panel: true }, { toast: false, panel: true });

    fireEvent.click(await screen.findByTestId('setting-revert-notifications.warning'));

    await waitFor(() => expect(writes.join('')).toMatch(/"path":\["notifications","warning","toast"\],"value":false/));
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  });
});

describe('Revert on a row that leaves Toast and Panel both clear', () => {
  it('asks the Never display question once before writing anything', async () => {
    await mountDriftedFromEntry();

    fireEvent.click(await screen.findByTestId('setting-revert-notifications.error'));

    const dialogs = await screen.findAllByTestId('confirm-dialog');
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0]?.textContent ?? '').toMatch(/Never display error notices\?/i);
    expect(writes).toEqual([]);
  });

  it('changes nothing when the question is declined, and writes both once it is accepted', async () => {
    await mountDriftedFromEntry();
    fireEvent.click(await screen.findByTestId('setting-revert-notifications.error'));
    fireEvent.click(await screen.findByTestId('confirm-cancel'));
    await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull());
    expect(writes).toEqual([]);

    fireEvent.click(await screen.findByTestId('setting-revert-notifications.error'));
    fireEvent.click(await screen.findByTestId('confirm-accept'));

    await waitFor(() => expect(writes.join('')).toMatch(/"toast"[^]*"panel"|"panel"[^]*"toast"/));
    expect(writes.join('')).toMatch(/"path":\["notifications","error","toast"\],"value":false/);
    expect(writes.join('')).toMatch(/"path":\["notifications","error","panel"\],"value":false/);
  });
});
