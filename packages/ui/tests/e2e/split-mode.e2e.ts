/**
 * 048 US3 (FR-020 – FR-025, SC-003) and FR-091 — splitting a panel from the keyboard, where only a
 * running application can answer.
 *
 * ══ WHAT A CHEAPER LAYER CANNOT SEE ══
 *
 * `tests/component/split-mode.test.ts` drives every split-mode rule through the window dispatcher in
 * jsdom: the arrow with modifiers held and released, Escape, another key, the timeout, blur, another
 * panel, the re-arm. What it cannot observe is a REAL SHELL not receiving the strokes (FR-023, SC-003):
 * xterm's hidden textarea holds the keystroke, ConPTY turns a leaked `Ctrl+Shift+Alt+End` into a
 * `1;8`-modified End and a leaked Escape clears cmd's line, and whether any of that happens is decided
 * by the capture-phase listener in the shipped app. And it cannot open a sub-workspace window, which
 * is a separate renderer realm that FR-091 says must split by chord exactly as the main window does.
 *
 * ══ THE SENTINEL ══
 *
 * A made-up command typed WITHOUT Enter, then every chord variant, then Enter. cmd answers with the
 * line it actually received, quoted: `'zqsplit048' is not recognized…`. A leaked Escape would have
 * cleared the line (no quote at all); a leaked arrow would have recalled or moved; a leaked modified
 * End would have typed its escape sequence into the quote. So the one assertion is exact.
 *
 * ══ TIER: SERIAL ══
 *
 * A real `cmd` (starves at high worker counts) and, in the second test, a context menu (throng closes
 * menus on blur) — `parallel-plan.json` lists it.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { openApp, createProject as newProject, chordFor, firstPanelId, panelIds, cleanupTemp, HOST_OS, type AppOptions, type OpenApp, TEST_SHELL, TITLE_BAR_MENU } from './harness.js';

/*
 * ONE app for this file, not one per test: none of these tests seeds state before launch, so each launch
 * bought nothing (see `launch-sharing.md`). `runApp` runs the body against the shared window and refuses
 * options rather than ignoring them; `createProject` appends a counter because a shared app accumulates
 * projects and duplicate names make `.project-item` ambiguous. Serial mode: shared window, shared database;
 * a failure skips the rest rather than running them against whatever state it left.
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
  fn: (app: OpenApp['app'], win: OpenApp['win']) => Promise<void>,
  opts?: AppOptions,
): Promise<void> => {
  if (opts) throw new Error('this file shares one app; a test needing launch options must use runOwnApp');
  return fn(shared.app, shared.win);
};

let projectSeq = 0;
const createProject = (win: OpenApp['win'], name: string, root: string): Promise<void> =>
  newProject(win, `${name}-${(projectSeq += 1)}`, root);

const SENTINEL = 'zqsplit048';

/** The split chord's first stroke as this platform ships it: `Control+Shift+Alt+End`, Cmd for Ctrl on macOS. */
const SPLIT_PREFIX = chordFor('panel.splitRight')[0]!;
/** The modifier the held variant keeps down in Ctrl's place. */
const PRIMARY = HOST_OS === 'macos' ? 'Meta' : 'Control';

/** Every line the panel's view holds, scrollback included (061's test seam). */
function terminalLines(win: Page, panelId: string): Promise<string[]> {
  return win.evaluate((id) => (window as unknown as { __throngTerminalLines?: (p: string) => string[] }).__throngTerminalLines?.(id) ?? [], panelId);
}

/** Right-click the panel handle and sync it into a brand-new sub-workspace window. */
async function syncToNewSubWorkspace(app: ElectronApplication, win: Page, panelId: string): Promise<Page> {
  await win.getByTestId(`panel-handle-${panelId}`).click(TITLE_BAR_MENU);
  await win.getByTestId('menu-item-Sync to').click();
  const [child] = await Promise.all([
    app.waitForEvent('window'),
    win.getByTestId('menu-item-New Sub-workspace').click(),
  ]);
  await child.waitForLoadState('domcontentloaded');
  return child;
}

test('neither stroke of a split chord reaches a real shell, completed or cancelled', { tag: ['@extended', '@terminal', '@reserve:pty'] }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'throng-splitmode-'));
  try {
    await runApp(async (_app, win) => {
      await createProject(win, 'SplitMode', root);
      const term = await firstPanelId(win);
      await win.getByTestId(`panel-type-select-${term}`).selectOption('terminal');
      await win.getByTestId(`panel-type-form-${term}`).getByTestId('terminal-flavour').selectOption(TEST_SHELL);
      await win.getByTestId(`panel-type-confirm-${term}`).click();
      const terminal = win.getByTestId(`terminal-${term}`);
      await expect(terminal).toContainText(basename(root), { timeout: 30_000 });

      // The sentinel sits on the shell's line, un-entered, through every chord below.
      await terminal.click();
      await win.keyboard.type(SENTINEL);
      await expect(terminal).toContainText(SENTINEL, { timeout: 10_000 });

      // ── Held: Ctrl (Cmd on macOS)+Shift+Alt stay down from End through the arrow (FR-020a). ──
      await win.keyboard.down(PRIMARY);
      await win.keyboard.down('Shift');
      await win.keyboard.down('Alt');
      await win.keyboard.press('End');
      await win.keyboard.press('ArrowDown');
      await win.keyboard.up('Alt');
      await win.keyboard.up('Shift');
      await win.keyboard.up(PRIMARY);
      await expect(win.locator('.panel-box')).toHaveCount(2);

      // ── Released: the arrow on its own after the first stroke. ──
      await terminal.click();
      await win.keyboard.press(SPLIT_PREFIX);
      await win.keyboard.press('ArrowRight');
      await expect(win.locator('.panel-box')).toHaveCount(3);

      // ── Cancelled: Escape ends split mode and is consumed (FR-022). ──
      await terminal.click();
      await win.keyboard.press(SPLIT_PREFIX);
      await win.keyboard.press('Escape');
      await expect(win.locator('.panel-box')).toHaveCount(3);

      // The shell reports the line it received: exactly the sentinel, nothing added, nothing cleared.
      await terminal.click();
      await win.keyboard.press('Enter');
      if (process.platform === 'win32') {
        await expect(terminal).toContainText(`'${SENTINEL}' is not recognized`, { timeout: 15_000 });
      } else {
        // bash names the word it could not run as a whole line of its own (`-bash: ` from a login shell), read
        // line by line because the view's text runs the echoed sentinel straight into that line.
        // Compared with whitespace removed: each row's trailing spaces are trimmed, so a wrap at a space loses it.
        const notFound = new RegExp(`^(?:-?bash:)?${SENTINEL}:commandnotfound$`);
        // The reader gives screen ROWS: after two splits on a small screen (a hosted macOS runner's) the panel is narrow
        // enough for that line to wrap, so up to three consecutive rows are read as one — a wrapped row is full width,
        // so joining them restores the line exactly.
        const reported = (rows: string[]): boolean =>
          rows.some((_, i) => [1, 2, 3].some((n) => notFound.test(rows.slice(i, i + n).join('').replace(/\s+/g, ''))));
        await expect.poll(async () => reported(await terminalLines(win, term)), { timeout: 15_000 }).toBe(true);
      }
    });
  } finally {
    cleanupTemp(root);
  }
});

test('a sub-workspace window splits by chord through the same dispatcher (FR-091)', { tag: ['@extended', '@window', '@reserve:input'] }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'throng-splitmode-sub-'));
  try {
    await runApp(async (app, win) => {
      await createProject(win, 'SplitModeSub', root);
      const a = await firstPanelId(win);
      const child = await syncToNewSubWorkspace(app, win, a);
      try {
        await expect(child.locator('.panel-box')).toHaveCount(1);
        await child.bringToFront();
        await child.getByTestId(`panel-${a}`).click();

        await child.keyboard.press(SPLIT_PREFIX);
        await child.keyboard.press('ArrowRight');

        await expect(child.locator('.panel-box')).toHaveCount(2);
        // The split belongs to this window only (FR-004).
        expect(await panelIds(win)).toEqual([a]);
      } finally {
        if (!child.isClosed()) await child.close();
      }
    });
  } finally {
    cleanupTemp(root);
  }
});
