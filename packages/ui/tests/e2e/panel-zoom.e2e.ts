import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { TERMINAL_OUTPUT_TIMEOUT_MS, cleanupTemp, createProject as newProject, firstPanelId, installResizeProbe, openApp, panelIds, reloadWindow, settleOnActiveProject, type AppOptions, type OpenApp, splitPanelViaMenu, TEST_SHELL } from './harness.js';

/*
 * ONE app for this file, not one per test.
 *
 * Each test used to launch its own Electron app, daemon and window — roughly two seconds apiece, and
 * 604 such launches across the suite — to run assertions that never needed a pristine app. Only a
 * test that seeds state BEFORE launch genuinely does, and those keep their own app via `runOwnApp`.
 *
 * The shims below exist so the test bodies below are unchanged:
 *   runApp        runs the body against the shared window. It refuses options rather than ignoring
 *                 them: a dropped config root does not fail, it passes for the wrong reason.
 *   createProject appends a counter, because a shared app accumulates projects and duplicate names
 *                 make `.project-item` ambiguous.
 *
 * Serial mode is required — shared window, shared database — and it means a failure skips the rest
 * rather than running them against whatever state the failure left behind.
 */
test.describe.configure({ mode: 'serial' });

let shared: OpenApp;
test.beforeAll(async () => {
  shared = await openApp();
});
test.afterAll(async () => {
  await shared?.close();
});

const runApp = (
  fn: (app: OpenApp['app'], win: OpenApp['win'], ctx: { pipeName: string; userDataDir: string }) => Promise<void>,
  opts?: AppOptions,
): Promise<void> => {
  if (opts) {
    throw new Error(
      'this file shares one app; a test needing launch options must call runOwnApp instead',
    );
  }
  return fn(shared.app, shared.win, {
    pipeName: shared.pipeName,
    userDataDir: shared.userDataDir,
  });
};

let projectSeq = 0;
const createProject = (win: OpenApp['win'], name: string, root: string): Promise<void> =>
  newProject(win, `${name}-${(projectSeq += 1)}`, root);


// 012 US2 (per-instance revision, FR-009/012/013, SC-003/005): each panel has its
// OWN text zoom — every editor and every terminal zoom independently. Zoom composes
// on top of the app-wide global zoom, persists per panel, and recomputes the
// terminal grid; it never alters editor file content.

/** The computed px font-size of an editor panel's CodeMirror surface. */
function editorFontPx(win: Page, pid: string): Promise<number> {
  return win
    .getByTestId(`editor-${pid}`)
    .locator('.cm-editor')
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
}

/** A panel's stored zoom level (the `data-zoom` attribute on its panel box). */
function panelZoom(win: Page, pid: string): Promise<number> {
  return win.getByTestId(`panel-${pid}`).evaluate((el) => Number((el as HTMLElement).dataset.zoom));
}

/**
 * Every panel in the daemon's copy of a project's layout — what a reload will read — with its zoom.
 * `zoom` is absent until set, and absent means 0. A project with nothing saved loads as a freshly
 * synthesised default whose ids match no panel on screen, so it reads as "not there yet".
 */
function storedPanels(win: Page, projectId: string): Promise<{ id: string; zoom: number }[]> {
  return win.evaluate(async (id) => {
    const env = (await window.throng?.invoke?.('workspace.load', { projectId: id })) as
      | { result?: { layout?: unknown } }
      | undefined;
    const out: { id: string; zoom: number }[] = [];
    const walk = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const o = node as Record<string, unknown>;
      if (o.type === 'panel' && typeof o.id === 'string') out.push({ id: o.id, zoom: (o.zoom as number | undefined) ?? 0 });
      for (const v of Object.values(o)) {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') walk(v);
      }
    };
    walk(env?.result?.layout);
    return out;
  }, projectId);
}

async function newEditor(win: Page, pid: string): Promise<void> {
  await win.getByTestId(`panel-type-select-${pid}`).selectOption('editor');
  await win.getByTestId(`panel-type-confirm-${pid}`).click();
  await expect(win.getByTestId(`editor-${pid}`)).toBeVisible();
}

test('zooming one editor scales only that editor — its sibling editor and a terminal are untouched; content preserved; the level survives a reload (FR-013, SC-003)', { tag: ['@extended', '@window', '@reserve:layout'] }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'throng-pz-ed-'));
  try {
    await runApp(async (app, win) => {
      await createProject(win, 'ZoomEd', root);
      const projectId = await settleOnActiveProject(win, 'ZoomEd');
      const p1 = await firstPanelId(win);
      await newEditor(win, p1);

      // A second editor and a terminal, so we can prove per-INSTANCE isolation.
      await splitPanelViaMenu(win, p1);
      await expect(win.locator('.panel-box')).toHaveCount(2);
      await splitPanelViaMenu(win, p1);
      await expect(win.locator('.panel-box')).toHaveCount(3);
      const [, p2, p3] = await panelIds(win);
      await newEditor(win, p2);
      await win.getByTestId(`panel-type-select-${p3}`).selectOption('terminal');
      await win.getByTestId(`panel-type-form-${p3}`).getByTestId('terminal-flavour').selectOption(TEST_SHELL);
      await win.getByTestId(`panel-type-confirm-${p3}`).click();
      await expect(win.getByTestId(`terminal-${p3}`)).toContainText(basename(root), { timeout: TERMINAL_OUTPUT_TIMEOUT_MS });

      const content = win.getByTestId(`editor-${p1}`).locator('.cm-content');
      await content.click();
      await win.keyboard.type('const answer = 42;');
      await expect(content).toContainText('const answer = 42;');

      const baseP1 = await editorFontPx(win, p1);
      const baseP2 = await editorFontPx(win, p2);
      expect(baseP2).toBeCloseTo(baseP1, 1);

      // Focus the FIRST editor and zoom it in. Install + reset the resize probe so we
      // can assert the terminal (a different panel) is not resized.
      await win.getByTestId(`panel-${p1}`).click();
      const probe = await installResizeProbe(app);
      await probe.reset();
      await win.keyboard.press('ControlOrMeta+Alt+Equal');
      await win.keyboard.press('ControlOrMeta+Alt+Equal');

      // Only p1 grew. p2 (the other editor) is unchanged — the whole point of per-instance.
      await expect.poll(() => editorFontPx(win, p1)).toBeGreaterThan(baseP1);
      expect(await panelZoom(win, p1)).toBeGreaterThan(0);
      expect(await editorFontPx(win, p2)).toBeCloseTo(baseP2, 1);
      expect(await panelZoom(win, p2)).toBe(0);

      // The terminal (a third panel) got zero resizes — it was not the zoom target. The poll just
      // above already waited for p1's zoom to fully land (a render triggered by the same state
      // update as any stray resize would be), so no extra settle time is needed here.
      expect(await probe.count()).toBe(0);

      // Content is unchanged — zoom never touches the buffer (FR-013).
      await expect(content).toContainText('const answer = 42;');

      // SC-003 (merged in from "a panel keeps its own zoom across a reload"): the level survives a reload, and
      // only p1 carries it. The save is debounced and the reload reads the daemon's copy once.
      const level = await panelZoom(win, p1);
      /*
       * Wait for the daemon to HOLD the zoomed layout, not for a duration. A reload drops a save whose
       * debounce has not fired, and nothing after it can correct a reload that ran ahead of the write.
       * This used to be a 700 ms sleep — a verdict deadline, not a wait: on a hosted macOS runner the
       * reload read no layout at all for the project, the store synthesised a fresh default (one Blank
       * Panel, new id) and `panel-<p1>` could never appear. Asking the daemon what it holds is the
       * signal; a save that never lands now fails HERE, under its own name.
       */
      await expect
        .poll(
          async () => {
            const stored = await storedPanels(win, projectId);
            return {
              p1: stored.find((p) => p.id === p1)?.zoom ?? null,
              p2: stored.find((p) => p.id === p2)?.zoom ?? null,
            };
          },
          { message: 'the daemon never held the zoomed layout, so a reload could not restore it' },
        )
        .toEqual({ p1: level, p2: 0 });
      await reloadWindow(win);
      await win.locator('.project-item', { hasText: 'ZoomEd' }).click();
      await expect(win.getByTestId(`panel-${p1}`)).toBeVisible({ timeout: 15000 });
      await expect.poll(() => panelZoom(win, p1), { message: 'the zoomed panel keeps its level across a reload' }).toBe(level);
      expect(await panelZoom(win, p2), 'the sibling editor is still at the default after the reload').toBe(0);

      // Reset returns only p1 to its default size — on the keypad zero since 046 FR-114; the main-row
      // 0 no longer resets.
      await win.getByTestId(`panel-${p1}`).click();
      await win.keyboard.press('ControlOrMeta+Alt+Numpad0');
      await expect.poll(() => editorFontPx(win, p1)).toBeCloseTo(baseP1, 1);
      expect(await panelZoom(win, p1)).toBe(0);
    });
  } finally {
    cleanupTemp(root);
  }
});

// MERGED into the first test above: "a panel keeps its own zoom across a reload (SC-003)".

// MOVED DOWN: "the panel right-click menu zooms that panel in and out" - unit/panel-header-zoom-menu.test.ts
// ('runs the matching zoom action for each row, on every kind that zooms'): each Zoom row invokes its own
// action. The keyboard route above still drives the real store and the level it renders.

test('zooming a terminal recomputes its grid (SC-005)', { tag: ['@extended', '@window', '@reserve:pty'] }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'throng-pz-term-'));
  try {
    await runApp(async (app, win) => {
      await createProject(win, 'ZoomTerm', root);
      const pid = await firstPanelId(win);
      await win.getByTestId(`panel-type-select-${pid}`).selectOption('terminal');
      await win.getByTestId(`panel-type-form-${pid}`).getByTestId('terminal-flavour').selectOption(TEST_SHELL);
      await win.getByTestId(`panel-type-confirm-${pid}`).click();
      await expect(win.getByTestId(`terminal-${pid}`)).toContainText(basename(root), { timeout: TERMINAL_OUTPUT_TIMEOUT_MS });
      // sleep-justified: the terminal's own initial fit fires a resize the probe below must not
      // count, and it has no observable completion marker — the probe only starts counting once
      // installed, so any of this noise arriving late (after install) would be misread as the
      // zoom's own resize.
      await win.waitForTimeout(500);

      const probe = await installResizeProbe(app);
      await probe.reset();

      await win.getByTestId(`panel-${pid}`).click();
      await win.keyboard.press('ControlOrMeta+Alt+Equal');
      await win.keyboard.press('ControlOrMeta+Alt+Equal');
      await expect.poll(() => probe.count(), { timeout: 10000 }).toBeGreaterThan(0);
    });
  } finally {
    cleanupTemp(root);
  }
});
