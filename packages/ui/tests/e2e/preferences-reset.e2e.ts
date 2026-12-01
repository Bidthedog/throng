import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { FILE_OP_TIMEOUT_MS, openApp, runApp as runOwnApp, settle, cleanupTemp, type AppOptions, type OpenApp } from './harness.js';
import { settleAppConfig,
  configRootSeeded,
  settleConfigRoot,
  snapshotConfigRoot,
  type ConfigRootSnapshot,
} from './helpers/config-snapshot.js';
import { closePrefsWindow } from './helpers/prefs-window.js';
import { writeConfigAtomic } from './helpers/config-write.js';

/**
 * US6 (007 Phase G): reset-current restores the tab's defaults (disabled for a
 * user theme), reset-all reverts the session to the on-entry snapshot, and both
 * require an explicit confirmation (cancel is a no-op).
 */
const cfgRoots: string[] = [];
function freshCfgRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'throng-cfg-reset-'));
  cfgRoots.push(dir);
  return dir;
}

/** Put a custom theme into the RUNNING app's themes directory (see `helpers/config-snapshot.ts`). */
function seedTheme(name: string, theme: unknown): void {
  mkdirSync(join(cfgRoot, 'themes'), { recursive: true });
  writeConfigAtomic(join(cfgRoot, 'themes', `${name}.json`), `${JSON.stringify(theme, null, 2)}\n`);
}

/*
 * ONE app for this file, not one per test (034 FR-045, SC-010).
 *
 * Eight of the nine tests press reset/revert controls and then read settings.json or
 * keybindings.json — writes to the CONTENTS of a config root, which `restoreConfigRoot` undoes. One
 * seeded a custom theme, and a theme file is read per call, so it writes it into the running root.
 *
 * The ninth keeps its own app, and says why where it stands.
 *
 * The shim below REFUSES launch options rather than ignoring them: a swallowed config root does not
 * fail, it makes a test pass for the wrong reason.
 *
 * Serial mode is not optional. These tests share a window, a config root and the ONE preferences
 * window throng allows, so they must not interleave — and when one fails the rest are SKIPPED rather
 * than run against whatever state the failure left behind (see `openApp` in harness.ts).
 */
test.describe.configure({ mode: 'serial' });

let shared: OpenApp;
let cfgRoot: string;
let baseline: ConfigRootSnapshot;

test.beforeAll(async () => {
  cfgRoot = freshCfgRoot();
  shared = await openApp({ env: { THRONG_CONFIG_ROOT: cfgRoot } });
  await settle(shared.win);
  // Photograph the root only once first-run seeding has finished — settings, key bindings and every
  // shipped theme. A partial snapshot would have every later restore DELETE whatever arrived late.
  await expect.poll(() => configRootSeeded(cfgRoot), { timeout: 30_000 }).toBe(true);
  baseline = snapshotConfigRoot(cfgRoot);
});

/*
 * Put the config root back between tests — with the preferences window CLOSED FIRST.
 *
 * The order is load-bearing twice over. A dirty JSON buffer raises `json-external-change` when the
 * file changes underneath it, so restoring against an open window would hand the next test a notice
 * it never asked for. And the on-entry snapshot that Revert and Revert All compare against is
 * captured when the preferences window MOUNTS (`preferences-app.tsx`), so carrying one window across
 * tests would carry the first test's baseline into the last one.
 */
test.afterEach(async () => {
  await closePrefsWindow(shared.app);
  await settleConfigRoot(baseline);
  /*
   * …and then wait for the APP to have observed it — issue #284.
   *
   * `settleConfigRoot` settles the FILES, which is its whole contract. It cannot make the running
   * application notice, and for this file that gap is the bug: `preferences-app.tsx` photographs an
   * ON-ENTRY snapshot when it mounts, and Revert All restores THAT photograph. A window opened
   * before the restore has landed photographs the previous test's values, so "revert to on-entry"
   * faithfully restores them — and `:187` polls for `false` against an on-entry that says `true`.
   *
   * The failure was bimodal for exactly this reason: it passes in ~760 ms when the watcher has
   * caught up and never when it has not, which is a wrong value rather than a slow one. Raising the
   * poll budget from 15 s to 30 s changed nothing but the wait.
   *
   * `editor.autoSave` is the key every test in this file drives, so it is the one worth waiting on;
   * a whole-document compare would fail on any key the app normalises at load and report that as a
   * stale watcher.
   */
  await settleAppConfig(shared.win, { 'editor.autoSave': false });
});

test.afterAll(async () => {
  await shared?.close();
  for (const dir of cfgRoots.splice(0)) cleanupTemp(dir);
});

const runApp = (
  fn: (app: OpenApp['app'], win: OpenApp['win']) => Promise<void>,
  opts?: AppOptions,
): Promise<void> => {
  if (opts) {
    throw new Error(
      'this file shares one app; a test needing launch options must call runOwnApp instead',
    );
  }
  return fn(shared.app, shared.win);
};

function readSettings(cfgRoot: string): any {
  try {
    return JSON.parse(readFileSync(join(cfgRoot, 'settings.json'), 'utf8'));
  } catch {
    return null;
  }
}
/**
 * Confirm a reset, and PROVE the confirmation was acted on before anything reads the disk (#341).
 *
 * Five call sites clicked `prefs-reset-confirm-yes` and went straight to polling the settings file.
 * When that click does not register — the dialog is in the DOM and painted, but React has not
 * attached its handler yet, which on a loaded machine is a real interval — nothing is written, and
 * the test spends its whole thirty-second budget polling a value that was never going to change.
 * The report is then "Expected: false, Received: true" about a reset that never happened, which
 * says nothing about the cause and is exactly the shape #341 records for this family.
 *
 * The dialog CLOSING is the signal that Yes was handled, so it is waited on rather than assumed —
 * and if it is still open the click is simply re-issued. A second Yes is safe in a way a general
 * retry is not: the `count()` guard means it is only ever sent while the dialog is still there, so
 * it cannot land on whatever replaces it. This is deliberately unlike a poll that re-drives the UI
 * it is measuring; nothing here is torn down and rebuilt between attempts.
 *
 * Three of the five call sites did not even wait for the dialog to appear first. They do now.
 */
async function confirmReset(prefs: Page): Promise<void> {
  const dialog = prefs.getByTestId('prefs-reset-confirm');
  await expect(dialog).toBeVisible();
  await expect
    .poll(
      async () => {
        if ((await dialog.count()) === 0) return 'closed';
        await prefs
          .getByTestId('prefs-reset-confirm-yes')
          .click({ timeout: 2000 })
          .catch(() => {});
        return 'open';
      },
      {
        timeout: 15_000,
        message:
          'the reset confirmation never closed, so Yes was never handled and nothing was written — ' +
          'the settings file was never going to change',
      },
    )
    .toBe('closed');
}

/**
 * Open (or re-open) the Preferences window on a tab.
 *
 * Deliberately does NOT wait for a `window` event. throng has ONE shared Preferences window, so if a
 * previous test left it open the cog re-uses it and no new window is ever created — `waitForEvent`
 * then waits the full test timeout and the test fails at exactly 30s with no useful message. That is
 * an ordering dependency, not a defect: measured twice in one run, in a file that passes 5/5 alone.
 *
 * Instead: bring the main window forward (a stray window elsewhere on the desktop can otherwise eat
 * the cog click), then look for the Preferences page among the app's windows however it arrived.
 */
async function openPrefs(
  app: ElectronApplication,
  win: Page,
  tab: 'settings' | 'keybindings' | 'themes',
): Promise<Page> {
  await win.bringToFront();
  await win.getByTestId('title-bar-cog').click();
  await win.getByTestId(`cog-menu-${tab}`).click();

  let prefs: Page | undefined;
  await expect
    .poll(
      async () => {
        for (const page of app.windows()) {
          if (page === win || page.isClosed()) continue;
          if ((await page.getByTestId('prefs-mode-toggle').count()) > 0) {
            prefs = page;
            return true;
          }
        }
        return false;
      },
      { timeout: 20_000 },
    )
    .toBe(true);

  await prefs!.waitForLoadState('domcontentloaded');
  return prefs!;
}

test('the per-tab reset restores the Settings editor from the shipped record (with confirm)', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  await runApp(
    async (app, win) => {
      const prefs = await openPrefs(app, win, 'settings');
      await expect(prefs.getByTestId('settings-tab')).toBeVisible();
      // Change a setting away from default.
      await prefs.getByTestId('control-editor.autoSave').click();
      await expect.poll(() => readSettings(cfgRoot)?.editor?.autoSave, { timeout: FILE_OP_TIMEOUT_MS }).toBe(true);
      /*
       * The FILE says true; wait until the PREFERENCES WINDOW does too (issue #284).
       *
       * The reset no longer depends on the window's view. It runs in main, under the document lock,
       * against the file as it stands (`shipped-defaults-service.ts`), so it cannot write a stale
       * view back. The window's view still decides what the test is pressing: whether a row offers
       * its reset at all (FR-004a), and the document the editors compose their next edit from
       * (#348). The settle keeps the test acting on the state the user would see.
       *
       * The symptom this guarded against — a poll for `false` that returns `true` for its whole
       * budget, in a test that otherwise finishes in under a second — was measured again on a hosted
       * runner after resets moved to main. That one was the reset's rename failing on a momentary
       * hold and rolling back (#341, 032 FR-009; `reset-transient-sharing.test.ts`).
       *
       * `readSettings` cannot see the window's view: it reads the disk, and the disk was never the
       * laggard.
       */
      await settleAppConfig(prefs, { 'editor.autoSave': true });
      // Reset-current → confirm.
      await prefs.getByTestId('prefs-reset-current').click();
      await confirmReset(prefs);
      await expect.poll(() => readSettings(cfgRoot)?.editor?.autoSave, { timeout: FILE_OP_TIMEOUT_MS }).toBe(false); // default
    },
  );
});

/*
 * MOVED to `packages/ui/tests/component/preferences-toolbar.test.ts` (034 FR-045) — two tests:
 *   - the per-tab reset is HIDDEN on the Themes tab, present and named on the editor tabs (FR-011)
 *   - every toolbar control is a themed icon with a truthful title, no inline <svg>, and the
 *     misleading `prefs-reset-all` identifier is still gone (FR-009b/FR-012a)
 *
 * Each launched Electron, seeded a config root on disk and opened the preferences window in order
 * to read four `title` attributes and count `<svg>` elements. Nothing they asserted depended on a
 * process, a window, a file or a write.
 *
 * The blocker was structural rather than a judgement about layers: the markup lived inside
 * `PreferencesShell`, which reaches the config store, the confirm dialog, the reset notice, the
 * JSON edit gate and IPC, and so cannot mount outside Electron. `preferences-toolbar.tsx` was
 * extracted first and verified against these specs UNCHANGED — 11 here and 17 in
 * `preferences-json.e2e.ts`, both green — before a single test was touched.
 *
 * Red-proved, five mutations: the per-tab reset returning on Themes, a control regaining the
 * `prefs-reset-all` id, a title that stops naming its editor, reset-all and revert-all wired to
 * each other's handler, and the glyph losing its `aria-hidden`.
 *
 * WHAT STAYS: every test below that PRESSES one of these buttons and then reads the config off
 * disk. A component test sees a callback fire; that a click reaches a confirm dialog, an IPC call,
 * an atomic write and a reload is what those are for, and none of it is visible from jsdom.
 */

test('reset-all reverts the session to on-entry; cancel is a no-op', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  await runApp(
    async (app, win) => {
      const prefs = await openPrefs(app, win, 'settings');
      await expect(prefs.getByTestId('settings-tab')).toBeVisible();
      // Edit a setting.
      await prefs.getByTestId('control-editor.autoSave').click();
      await expect.poll(() => readSettings(cfgRoot)?.editor?.autoSave, { timeout: FILE_OP_TIMEOUT_MS }).toBe(true);
      /*
       * The FILE says true; wait until the PREFERENCES WINDOW does too (issue #284).
       *
       * Revert All is the one control in this file that is still planned in the window, and it is
       * planned from the window's ON-ENTRY snapshot (`planRevertAll`), not from its live view. The
       * plan is applied in main as a key-scoped patch, under the document lock, against the file as
       * it stands (032 FR-001a/FR-002a), so a stale live view cannot be written back by it. The
       * settle stays so the revert is pressed against the state the user would see, toggle included:
       * the window's view is what the editors compose their next edit from (#348).
       *
       * `readSettings` cannot see the window's view: it reads the disk, and the disk was never the
       * laggard.
       */
      await settleAppConfig(prefs, { 'editor.autoSave': true });
      // Reset-all → cancel: no change.
      await prefs.getByTestId('prefs-revert-all').click();
      await prefs.getByTestId('prefs-reset-confirm-no').click();
      expect(readSettings(cfgRoot)?.editor?.autoSave).toBe(true);
      // Reset-all → confirm: reverts to on-entry (autoSave false).
      await prefs.getByTestId('prefs-revert-all').click();
      await confirmReset(prefs);
      await expect.poll(() => readSettings(cfgRoot)?.editor?.autoSave, { timeout: FILE_OP_TIMEOUT_MS }).toBe(false);
    },
  );
});

/* ------------------------------------------------------------------------- *
 * Feature 015 — granular reset controls.
 *
 * Feature 010 shipped the reset API and no UI; these journeys are the UI. The
 * per-item affordance is shown ONLY while the item is overridden, so it doubles as
 * the row's "modified" cue (FR-004a).
 * ------------------------------------------------------------------------- */

function readKeybindings(cfgRoot: string): any {
  try {
    return JSON.parse(readFileSync(join(cfgRoot, 'keybindings.json'), 'utf8'));
  } catch {
    return null;
  }
}

/*
 * DELETED (test-suite audit, pass 1): "US1: a key binding shows a reset icon only once overridden, and resetting it
 * restores the shipped chords". Every claim is held lower or by a neighbour that makes it:
 *   - resetting restores the FULL shipped chord set → `preferences-row-actions.e2e.ts` "clear unbinds an action
 *     entirely, and reset brings the chords back" (panel.zoomIn, more than one chord restored) and
 *     `integration/reset-ipc.test.ts` "restores the full shipped chord set for one action, leaving every other
 *     binding alone" (which is the "other customisation untouched" assertion, on the real main-side reset);
 *   - the affordance is disabled while pristine and enabled once overridden, and goes quiet after reset →
 *     `component/preferences-keybindings-tab.test.ts` "resetting a user override restores the one default chord".
 */

/*
 * NARROWED (test-suite audit, pass 1): "US2: a setting shows a reset icon only once overridden, and resetting it
 * leaves its siblings alone" — the sibling-untouched and the affordance-state assertions moved down
 * (`integration/reset-ipc.test.ts` "restores exactly one leaf, leaving its siblings byte-identical"; the
 * enabled/disabled state machine is `component/preferences-app.test.ts`). What stays is the wiring a lower layer
 * cannot see: pressing a REAL row's reset in the Preferences window reaches main and the file changes.
 */
test('US2: resetting a modified setting from its row writes the shipped value back (JSON mode hides the row affordance but keeps the toolbar)', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  await runApp(
    async (app, win) => {
      const prefs = await openPrefs(app, win, 'settings');
      await expect(prefs.getByTestId('settings-tab')).toBeVisible();

      await prefs.getByTestId('control-editor.autoSave').click();
      await expect.poll(() => readSettings(cfgRoot)?.editor?.autoSave, { timeout: FILE_OP_TIMEOUT_MS }).toBe(true);
      /*
       * The FILE says true; wait until the PREFERENCES WINDOW does too (issue #284). The reset runs in main, under
       * the document lock, against the file as it stands (`shipped-defaults-service.ts`), so it cannot write a
       * stale view back; the window's view still decides whether the row offers its reset at all (FR-004a), and
       * the settle keeps the test acting on the state the user would see. `readSettings` cannot see the window's
       * view: it reads the disk, and the disk was never the laggard.
       */
      await settleAppConfig(prefs, { 'editor.autoSave': true });
      await expect(prefs.getByTestId('setting-reset-editor.autoSave')).toBeEnabled();

      // Switch to JSON: the row affordances are GONE, not merely disabled. Disabled means "this
      // action does not apply to this row yet"; in JSON mode there is no row at all, so the
      // affordance has nothing to be an affordance OF (FR-013a).
      await prefs.getByTestId('prefs-mode-toggle').click();
      await expect(
        prefs.getByTestId('setting-reset-editor.autoSave'),
        'JSON mode hides the row affordance',
      ).toHaveCount(0);
      // … but every toolbar control remains reachable.
      await expect(prefs.getByTestId('prefs-reset-preferences')).toBeVisible();
      await expect(prefs.getByTestId('prefs-revert-all')).toBeVisible();
      await expect(prefs.getByTestId('prefs-reset-current')).toBeVisible();
      // And back to the form, where the override still offers its reset.
      await prefs.getByTestId('prefs-mode-toggle').click();
      await expect(prefs.getByTestId('setting-reset-editor.autoSave')).toBeEnabled();

      // Reset the leaf — immediate, no confirmation.
      await prefs.getByTestId('setting-reset-editor.autoSave').click();
      await expect.poll(() => readSettings(cfgRoot)?.editor?.autoSave, { timeout: FILE_OP_TIMEOUT_MS }).toBe(false);
    },
  );
});

test('US3: Reset All Preferences restores settings + bindings, states both sides of its scope, and spares custom themes', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  await runApp(
    async (app, win) => {
      seedTheme('MyUser', { name: 'MyUser', colours: { accent: '#abcdef' }, fonts: { family: 'x', baseSizePx: 13, weights: { normal: 400, bold: 600 } } });
      const prefs = await openPrefs(app, win, 'settings');
      await expect(prefs.getByTestId('settings-tab')).toBeVisible();

      // Customise a setting and a binding.
      await prefs.getByTestId('control-editor.autoSave').click();
      await expect.poll(() => readSettings(cfgRoot)?.editor?.autoSave, { timeout: FILE_OP_TIMEOUT_MS }).toBe(true);
      /*
       * The FILE says true; wait until the PREFERENCES WINDOW does too (issue #284).
       *
       * The reset no longer depends on the window's view. It runs in main, under the document lock,
       * against the file as it stands (`shipped-defaults-service.ts`), so it cannot write a stale
       * view back. The window's view still decides what the test is pressing: whether a row offers
       * its reset at all (FR-004a), and the document the editors compose their next edit from
       * (#348). The settle keeps the test acting on the state the user would see.
       *
       * The symptom this guarded against — a poll for `false` that returns `true` for its whole
       * budget, in a test that otherwise finishes in under a second — was measured again on a hosted
       * runner after resets moved to main. That one was the reset's rename failing on a momentary
       * hold and rolling back (#341, 032 FR-009; `reset-transient-sharing.test.ts`).
       *
       * `readSettings` cannot see the window's view: it reads the disk, and the disk was never the
       * laggard.
       */
      await settleAppConfig(prefs, { 'editor.autoSave': true });
      await prefs.getByTestId('prefs-tab-keybindings').click();
      // `panel.zoomIn` rather than `zoom.in` (046 T142): it still ships more than one binding, so the
      // edit leaves something on disk for Reset All to restore around.
      const shippedZoomIn: string[] = readKeybindings(cfgRoot).bindings['panel.zoomIn'];
      await prefs.getByTestId('binding-panel.zoomIn-remove-0').click();
      await expect(prefs.getByTestId('binding-reset-panel.zoomIn')).toBeEnabled();
      await expect
        .poll(() => readKeybindings(cfgRoot)?.bindings?.['panel.zoomIn']?.length)
        .toBe(shippedZoomIn.length - 1);

      // The confirmation must state BOTH what is reset AND what survives (FR-006).
      await prefs.getByTestId('prefs-reset-preferences').click();
      const confirm = prefs.getByTestId('prefs-reset-confirm');
      await expect(confirm).toBeVisible();
      const copy = (await confirm.innerText()).toLowerCase();
      expect(copy).toContain('settings');
      expect(copy).toContain('key bindings');
      expect(copy).toContain('projects');

      await confirmReset(prefs);

      // Settings and bindings are back to shipped …
      await expect.poll(() => readSettings(cfgRoot)?.editor?.autoSave, { timeout: FILE_OP_TIMEOUT_MS }).toBe(false);
      await expect.poll(() => readKeybindings(cfgRoot)?.bindings?.['panel.zoomIn'], { timeout: FILE_OP_TIMEOUT_MS }).toEqual(shippedZoomIn);
      // … and the user's CUSTOM theme is still on disk, untouched.
      const custom = JSON.parse(readFileSync(join(cfgRoot, 'themes', 'MyUser.json'), 'utf8'));
      expect(custom.colours.accent).toBe('#abcdef');
    },
  );
});

/*
 * MERGED (pass 2): "JSON mode hides the row affordances but keeps the toolbar controls" is the JSON-mode
 * round trip inside the row-reset test above — same `control-editor.autoSave` override, same window.
 */
test('a reset that cannot be written says so, and says nothing changed (FR-006a, SC-012)', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  /*
   * ITS OWN APP (034 FR-045). This test replaces settings.json with a NON-EMPTY DIRECTORY so the
   * atomic commit's rename fails. That deliberately corrupts the one resource every other test in
   * this file shares, and one Electron launch is a fair price for not making the file's remaining
   * tests depend on the repair at the bottom of this one having worked.
   */
  const ownCfgRoot = freshCfgRoot();
  await runOwnApp(
    async (app, win) => {
      const prefs = await openPrefs(app, win, 'settings');
      await expect(prefs.getByTestId('settings-tab')).toBeVisible();
      await prefs.getByTestId('control-editor.autoSave').click();
      await expect(prefs.getByTestId('setting-reset-editor.autoSave')).toBeEnabled();
      await expect.poll(() => readSettings(ownCfgRoot)?.editor?.autoSave, { timeout: FILE_OP_TIMEOUT_MS }).toBe(true);

      const settingsPath = join(ownCfgRoot, 'settings.json');
      const saved = readFileSync(settingsPath, 'utf8');
      const posix = process.platform !== 'win32';
      if (posix) {
        // POSIX: a read-only settings.json fails the save (it refuses a file the account may not write) while the file
        // stays readable. A read-only FOLDER no longer does: a writable file in a folder that takes no new files is
        // written in place (082 FR-090a). Replacing the file, as Windows must, lets the config watcher find it
        // unreadable and fall back to defaults (032 FR-008 G7) before the click on a slow runner, which disables the
        // very reset under test (hosted macOS).
        chmodSync(settingsPath, 0o444);
      } else {
        // Windows honours no read-only folder: replace settings.json with a NON-EMPTY directory, so the atomic
        // commit's rename fails and feature 010 rolls back.
        rmSync(settingsPath, { force: true });
        mkdirSync(settingsPath, { recursive: true });
        writeFileSync(join(settingsPath, 'blocker.txt'), 'x', 'utf8');
      }

      try {
        await prefs.getByTestId('setting-reset-editor.autoSave').click();

        // It must NOT fail silently: the message names the operation and states nothing changed.
        const notice = prefs.getByTestId('prefs-notice');
        await expect(notice).toBeVisible();
        expect((await notice.innerText()).toLowerCase()).toContain('nothing was changed');
        // And it is dismissable.
        await prefs.getByTestId('prefs-notice-dismiss').click();
        await expect(notice).toHaveCount(0);
        if (posix) expect(readSettings(ownCfgRoot)?.editor?.autoSave, 'the failed reset changed the file').toBe(true);
      } finally {
        // Put the folder and file back so teardown is clean.
        if (posix) {
          chmodSync(settingsPath, 0o644);
        } else {
          rmSync(settingsPath, { recursive: true, force: true });
          writeFileSync(settingsPath, saved, 'utf8');
        }
      }
    },
    { env: { THRONG_CONFIG_ROOT: ownCfgRoot } },
  );
});

test('a reset performed in JSON mode refreshes the visible document (FR-013b)', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  await runApp(
    async (app, win) => {
      const prefs = await openPrefs(app, win, 'settings');
      await expect(prefs.getByTestId('settings-tab')).toBeVisible();
      await prefs.getByTestId('control-editor.autoSave').click();
      await expect.poll(() => readSettings(cfgRoot)?.editor?.autoSave, { timeout: FILE_OP_TIMEOUT_MS }).toBe(true);
      /*
       * The FILE says true; wait until the PREFERENCES WINDOW does too (issue #284).
       *
       * The reset no longer depends on the window's view. It runs in main, under the document lock,
       * against the file as it stands (`shipped-defaults-service.ts`), so it cannot write a stale
       * view back. The window's view still decides what the test is pressing: whether a row offers
       * its reset at all (FR-004a), and the document the editors compose their next edit from
       * (#348). The settle keeps the test acting on the state the user would see.
       *
       * The symptom this guarded against — a poll for `false` that returns `true` for its whole
       * budget, in a test that otherwise finishes in under a second — was measured again on a hosted
       * runner after resets moved to main. That one was the reset's rename failing on a momentary
       * hold and rolling back (#341, 032 FR-009; `reset-transient-sharing.test.ts`).
       *
       * `readSettings` cannot see the window's view: it reads the disk, and the disk was never the
       * laggard.
       */
      await settleAppConfig(prefs, { 'editor.autoSave': true });

      // Switch to JSON — the buffer is CLEAN (we have typed nothing into it).
      await prefs.getByTestId('prefs-mode-toggle').click();
      const json = prefs.getByTestId('json-editor-settings');
      await expect(json).toBeVisible();

      /*
       * CodeMirror VIRTUALISES: only the lines in view exist in the DOM, so `toContainText` can
       * only see the rendered window. `editor.autoSave` sits below `terminals` in the document, and
       * this assertion was therefore silently dependent on how many settings happen to precede it.
       *
       * Spec 039 added four keys to `terminals` and broke it — the failure showed 54 rendered lines
       * ending mid-`editor`, with `autoSave` a few lines past the fold. Nothing about the behaviour
       * under test changed; the assertion had simply been reading a viewport and calling it a
       * document.
       *
       * `seesInDocument` pages through the document until the line appears, which makes the
       * assertion independent of BOTH the document's length and where in it the setting sits.
       * Scrolling to the end is not enough — `editor.autoSave` is mid-document, roughly line 56 of
       * 193, so the tail overshoots it just as the head fell short.
       *
       * It scrolls rather than typing, so the buffer stays CLEAN, which the comment above depends on.
       */
      const seesInDocument = async (needle: string): Promise<void> => {
        await expect
          .poll(
            async () => {
              const text = (await json.textContent()) ?? '';
              if (text.includes(needle)) return text;
              // Not in the rendered window — page down, wrapping at the end, and look again.
              await json.locator('.cm-scroller').evaluate((el) => {
                const next = el.scrollTop + el.clientHeight * 0.8;
                el.scrollTop = next >= el.scrollHeight ? 0 : next;
              });
              return await json.textContent();
            },
            { timeout: FILE_OP_TIMEOUT_MS },
          )
          .toContain(needle);
      };

      await seesInDocument('"autoSave": true');

      // Reset the whole editor from the toolbar while JSON mode is showing.
      await prefs.getByTestId('prefs-reset-current').click();
      await confirmReset(prefs);

      // The document the user is looking at follows the file — no stale text (FR-013b).
      await expect.poll(() => readSettings(cfgRoot)?.editor?.autoSave, { timeout: FILE_OP_TIMEOUT_MS }).toBe(false);
      // The reset reloads the document and returns the view to the top, so scan again.
      await seesInDocument('"autoSave": false');
    },
  );
});

test('resets are idempotent (SC-003, SC-008)', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  await runApp(
    async (app, win) => {
      const prefs = await openPrefs(app, win, 'settings');
      await expect(prefs.getByTestId('settings-tab')).toBeVisible();

      // Reset All Preferences on a pristine config: a successful no-op that changes nothing. The harness seeds only the
      // confirmed programs (082 FR-014b3), so the file is brought to the shipped values first, and the programs must come
      // through that reset too: they are confirmations, not preferences (082 T379).
      const seeded = readSettings(cfgRoot)?.externalPrograms;
      await prefs.getByTestId('prefs-reset-preferences').click();
      await confirmReset(prefs);
      await expect.poll(() => readSettings(cfgRoot)?.appearance?.theme, { timeout: FILE_OP_TIMEOUT_MS }).toBeDefined();
      expect(readSettings(cfgRoot)?.externalPrograms, 'a reset keeps the confirmed programs').toEqual(seeded);
      const before = JSON.stringify(readSettings(cfgRoot));
      await prefs.getByTestId('prefs-reset-preferences').click();
      await confirmReset(prefs);
      await expect(prefs.getByTestId('prefs-notice')).toHaveCount(0); // no failure
      await expect.poll(() => JSON.stringify(readSettings(cfgRoot))).toBe(before);
      // Nothing is overridden, so no row advertises itself as modified.
      await expect(prefs.getByTestId('setting-reset-editor.autoSave')).toBeDisabled();
      // MOVED DOWN: "the four scopes are distinguishable from their titles alone" (SC-011) is
      // `component/preferences-toolbar.test.ts`.
    },
  );
});
