import { basename } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { TERMINAL_OUTPUT_TIMEOUT_MS, cleanupTemp, createProject, firstPanelId, geom, quiesced, runApp, TEST_SHELL } from './harness.js';

// Regression (005 Phase C·1 UX): enlarging a Panel must NOT wipe the terminal's
// contents. ConPTY repaints the whole enlarged viewport on resize (cursor-home +
// one line-erase per row) — the same shape as a `cls` — so the cls-detection used
// to fire and drop the scrollback, losing all terminal text when a Panel grew.

/** Resize the app's main window to a fixed content size (drives the grid resize). */
async function setWindowSize(app: ElectronApplication, w: number, h: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.setContentSize(size.w, size.h);
  }, { w, h });
}

/**
 * The tallest content height the display can give the window, at most `wanted`. A macOS runner's work area is about 677
 * high, and there a 1040 request did not grow the grid at all (32 rows before and after). The margin leaves room for the
 * frame.
 */
async function tallestHeight(app: ElectronApplication, wanted: number): Promise<number> {
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
  return Math.min(wanted, area.height - 40);
}

/** The number of rows xterm currently renders for the panel's terminal. */
function xtermRows(win: Page, pid: string): Promise<number> {
  return win
    .getByTestId(`terminal-${pid}`)
    .evaluate((el) => el.querySelector('.xterm-rows')?.children.length ?? -1);
}

test('enlarging a Terminal Panel keeps its scrollback (does not clear on resize)', { tag: ['@extended', '@terminal', '@reserve:pty'] }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'throng-term-resize-'));
  try {
    await runApp(async (app, win) => {
      // Start with a short window so growing it adds many rows (a real enlarge).
      await setWindowSize(app, 1100, 560);

      await createProject(win, 'Resize', root);
      const pid = await firstPanelId(win);

      await win.getByTestId(`panel-type-select-${pid}`).selectOption('terminal');
      // cmd.exe on Windows (plain echo, no PSReadLine repainting — straightforward to assert); bash elsewhere.
      await win.getByTestId(`panel-type-form-${pid}`).getByTestId('terminal-flavour').selectOption(TEST_SHELL);
      const confirm = win.getByTestId(`panel-type-confirm-${pid}`);
      await expect(confirm).toBeEnabled();
      await confirm.click();

      const term = win.getByTestId(`terminal-${pid}`);
      await expect(term).toBeVisible();
      await expect(term).toContainText(basename(root), { timeout: TERMINAL_OUTPUT_TIMEOUT_MS });

      // Produce a distinctive line, then confirm it is on screen before resizing.
      await term.click();
      await win.keyboard.type('echo RESIZE_CANARY_777');
      await win.keyboard.press('Enter');
      await expect(term).toContainText('RESIZE_CANARY_777', { timeout: 15000 });
      const smallRows = await xtermRows(win, pid);

      // Enlarge the window → the terminal grid grows → ConPTY repaints the viewport.
      // Wait until the grid has actually grown (the resize propagated), THEN give the
      // async ConPTY repaint time to arrive — that repaint is what used to trigger the
      // erroneous clear. Asserting before it lands would race past the bug.
      const tall = await tallestHeight(app, 1040);
      expect(tall, 'the display leaves room to grow the window past its 560 floor').toBeGreaterThan(600);
      await setWindowSize(app, 1100, tall);
      await expect.poll(() => xtermRows(win, pid), { timeout: 10000 }).toBeGreaterThan(smallRows);
      // Wait for the panel to stop resizing, then for the async ConPTY repaint (the same shape as a
      // `cls`) to actually land and settle — that repaint is what used to trigger the erroneous
      // clear, and checking before it lands would race past the bug.
      await geom(term);
      const grownText = await quiesced(term, { what: 'terminal after enlarge repaint' });

      // The canary text must survive the enlarge (before the fix it was wiped).
      expect(grownText).toContain('RESIZE_CANARY_777');

      // Shrinking back must also keep it (the other half of the reported symptom).
      await setWindowSize(app, 1100, 560);
      await expect.poll(() => xtermRows(win, pid), { timeout: 10000 }).toBeLessThan(smallRows + 1);
      await geom(term);
      const shrunkText = await quiesced(term, { what: 'terminal after shrink repaint' });
      expect(shrunkText).toContain('RESIZE_CANARY_777');

      // Clean up: close the shell so the project root unlocks for teardown.
      await term.click();
      await win.keyboard.type('exit');
      await win.keyboard.press('Enter');
      await expect(win.getByTestId(`panel-type-form-${pid}`)).toBeVisible({ timeout: 15000 });
    });
  } finally {
    cleanupTemp(root);
  }
});
