import { test, expect, type Page } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shellProgramId } from '@throng/core';
import { TEST_SHELL, cleanupTemp, createProject, firstPanelId, runApp } from './harness.js';

/**
 * 082 FR-014ac — opened from inside throng, the program dialog is a modal of the Preferences window, as the glob
 * exclusions' list editor is, and never of the main window.
 *
 * Real windows are the E2E reason: which BrowserWindow shows the dialog, and that the other one does not, is a fact about
 * the app's windows. The app is launched with the harness's seed, so no start dialog is in the way.
 */
test('the program dialog opened from inside throng is a modal of the Preferences window, not the main window', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  await runApp(async (app, win) => {
    const openPreferences = async (): Promise<Page> => {
      await win.getByTestId('title-bar-cog').click();
      const [prefs] = await Promise.all([app.waitForEvent('window'), win.getByTestId('cog-menu-settings').click()]);
      await prefs.waitForLoadState('domcontentloaded');
      return prefs;
    };

    // From Preferences' own External programs entry.
    const prefs = await openPreferences();
    await prefs.getByTestId('list-edit-externalPrograms.paths').click();
    const dialog = prefs.getByTestId('external-programs-dialog');
    await expect(dialog, 'the dialog is a modal of the Preferences window').toBeVisible();
    await expect(win.getByTestId('external-programs-dialog'), 'and not of the main window').toHaveCount(0);
    await expect(prefs.getByTestId('external-programs-thanks'), 'no welcome from inside the app').toHaveCount(0);
    await expect(prefs.getByTestId('external-programs-later')).toHaveText('Cancel');
    await expect(prefs.getByTestId('external-programs-confirm')).toHaveText('Save');
    await expect(prefs.getByTestId('external-programs-dialog-help'), 'its (?) is there').toBeVisible();

    // The modal sits inside the Preferences window's box, as a list editor does.
    const inside = await prefs.evaluate(() => {
      const box = document.querySelector<HTMLElement>('[data-testid="external-programs-dialog"]')!.getBoundingClientRect();
      return box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
    });
    expect(inside, 'the dialog fits inside the Preferences window').toBe(true);

    // Cancel closes it and stores nothing; the main window never showed one.
    await prefs.getByTestId('external-programs-later').click();
    await expect(dialog).toHaveCount(0);
    await expect(win.getByTestId('external-programs-dialog')).toHaveCount(0);

    // Asked for from the main window at one program (a notice's cog does exactly this): Preferences takes the request, the
    // dialog opens there at that program's entry with its field focused, and the main window still shows none.
    await win.evaluate(() => window.throng!.externalPrograms!.open!('git'));
    await expect(dialog).toBeVisible();
    await expect(prefs.getByTestId('external-program-path-git')).toBeFocused();
    await expect(win.getByTestId('external-programs-dialog')).toHaveCount(0);
    await prefs.getByTestId('external-programs-later').click();
    await expect(dialog).toHaveCount(0);
  });
});

test('closing the program dialog with an edited path asks first, and Discard closes it storing nothing (FR-174)', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  await runApp(async (app, win) => {
    await win.getByTestId('title-bar-cog').click();
    const [prefs] = await Promise.all([app.waitForEvent('window'), win.getByTestId('cog-menu-settings').click()]);
    await prefs.waitForLoadState('domcontentloaded');
    await prefs.getByTestId('list-edit-externalPrograms.paths').click();
    const dialog = prefs.getByTestId('external-programs-dialog');
    await expect(dialog).toBeVisible();
    await expect(prefs.getByTestId('external-programs-dialog-close'), 'the X is in the header').toBeVisible();

    // No change: Esc closes at once, no question.
    await prefs.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(prefs.getByTestId('external-programs-unsaved')).toHaveCount(0);

    // An edited path: Esc asks, Keep editing returns to the edit, Discard closes with nothing stored.
    await prefs.getByTestId('list-edit-externalPrograms.paths').click();
    const field = prefs.locator('[data-testid^="external-program-path-"]').first();
    await field.fill('/definitely/edited/path');
    await prefs.keyboard.press('Escape');
    await expect(prefs.getByTestId('external-programs-unsaved'), 'a change not stored raises the save prompt').toBeVisible();
    await prefs.getByTestId('external-programs-unsaved-keep').click();
    await expect(field).toHaveValue('/definitely/edited/path');
    await prefs.getByTestId('external-programs-dialog-close').click();
    await prefs.getByTestId('external-programs-unsaved-discard').click();
    await expect(dialog).toHaveCount(0);

    // Nothing was stored: reopened, the row holds what it held before.
    await prefs.getByTestId('list-edit-externalPrograms.paths').click();
    await expect(prefs.locator('[data-testid^="external-program-path-"]').first()).not.toHaveValue('/definitely/edited/path');
  });
});

test('starting a denied shell raises one warning with the cog, which opens the dialog at that shell in Preferences', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  const cfgRoot = mkdtempSync(join(tmpdir(), 'throng-denied-cfg-'));
  const root = mkdtempSync(join(tmpdir(), 'throng-denied-root-'));
  const id = shellProgramId(TEST_SHELL);
  writeFileSync(join(cfgRoot, 'settings.json'), JSON.stringify({ externalPrograms: { paths: {}, autoEmpty: [], denied: [id] } }));
  try {
    await runApp(
      async (app, win) => {
        await createProject(win, 'deniedshell', root);
        const panel = await firstPanelId(win);
        await win.getByTestId(`panel-type-select-${panel}`).selectOption('terminal');
        await win.getByTestId(`panel-type-form-${panel}`).getByTestId('terminal-flavour').selectOption(TEST_SHELL);
        await win.getByTestId(`panel-type-confirm-${panel}`).click();

        // FR-014z, FR-163: ONE notice for the one condition, a warning, headed by what went wrong, with its place once.
        const notice = win.getByTestId(`panel-exit-${panel}`);
        await expect(notice).toBeVisible();
        await expect(win.locator('.notice'), 'one notice for one condition').toHaveCount(1);
        await expect(notice).toHaveClass(/notice--warning/);
        await expect(notice).toContainText('Terminal not started');
        await expect(notice).toContainText(/is denied\. Allow it in Settings\./);
        const text = (await notice.textContent()) ?? '';
        expect(text.split('deniedshell').length - 1, 'the place names the project once').toBe(1);

        // FR-014y, FR-014ac: the cog is the first control and opens the program dialog in Preferences at that shell.
        const cog = win.getByTestId(`external-program-notice-${id}-settings`);
        await expect(win.getByTestId('notice-controls').first().locator('> *').first()).toHaveAttribute('data-testid', `external-program-notice-${id}-settings`);
        const [prefs] = await Promise.all([app.waitForEvent('window'), cog.click()]);
        await prefs.waitForLoadState('domcontentloaded');
        await expect(prefs.getByTestId('external-programs-dialog')).toBeVisible();
        // A denied entry's field is disabled, so it cannot hold focus: the dialog brings that entry into view instead.
        await expect(prefs.getByTestId(`external-program-path-${id}`)).toBeInViewport();
        await expect(win.getByTestId('external-programs-dialog')).toHaveCount(0);

        // FR-014y: the persistent entry in the Notifications panel carries the same cog, beside its Copy.
        await prefs.getByTestId('external-programs-later').click();
        await expect(prefs.getByTestId('external-programs-dialog')).toHaveCount(0);
        await win.bringToFront();
        // The toast floats over the window's bottom-right corner by design, and on a small window (Windows' runner) it covers
        // the Notifications panel's entry. Dismiss it, as a user reaching for the entry would: the entry is the record that
        // outlives the toast.
        await win.getByTestId(`exit-dismiss-${panel}`).click();
        await expect(notice).toHaveCount(0);
        const notifications = win.getByTestId('notifications-panel');
        if (!(await notifications.isVisible())) await win.getByTestId('pane-show-right').click();
        await expect(notifications).toBeVisible();
        const entryCog = notifications.locator('[data-testid^="notification-action-"]');
        await expect(entryCog, 'the entry offers the cog').toHaveCount(1);
        const beside = await entryCog.evaluate((el) => (el.nextElementSibling as HTMLElement | null)?.dataset.testid ?? '');
        expect(beside, 'immediately before its Copy').toMatch(/^notification-copy-/);
        await entryCog.click();
        await expect(prefs.getByTestId('external-programs-dialog')).toBeVisible();
        await expect(prefs.getByTestId(`external-program-path-${id}`)).toBeInViewport();
      },
      { env: { THRONG_CONFIG_ROOT: cfgRoot } },
    );
  } finally {
    cleanupTemp(cfgRoot);
    cleanupTemp(root);
  }
});

test('asking for the program dialog with Preferences closed opens Preferences with the dialog on it', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  await runApp(async (app, win) => {
    const [prefs] = await Promise.all([
      app.waitForEvent('window'),
      win.evaluate(() => window.throng!.externalPrograms!.open!('git')),
    ]);
    await prefs.waitForLoadState('domcontentloaded');
    await expect(prefs.getByTestId('external-programs-dialog'), 'the request waited for the window it opened').toBeVisible();
    await expect(prefs.getByTestId('external-program-path-git')).toBeFocused();
    await expect(win.getByTestId('external-programs-dialog')).toHaveCount(0);
  });
});
