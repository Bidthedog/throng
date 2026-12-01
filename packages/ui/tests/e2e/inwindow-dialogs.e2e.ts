import { test, expect } from '@playwright/test';
import { runApp } from './harness.js';

/**
 * 082 FR-169, FR-170 — under native Wayland, Preferences and About draw INSIDE the main window: Electron 45.5.0 never
 * sends `xdg_toplevel.set_parent` there, so a separate window falls behind throng.
 *
 * The harness runs on whatever session it is given, so the in-window path is forced with `THRONG_FORCE_INWINDOW_PREFS=1`,
 * a hook main honours on any platform (`in-window-dialogs.ts`); nothing sets it in the shipped app. The claims are about
 * real windows: that no second BrowserWindow opens, that the panel floats over a main window that stays usable, that a
 * real drag moves it and cannot take it out of the window, and that About blocks the app until it is dismissed.
 */
test('under the in-window path Preferences is a draggable panel and About a modal in the main window, and no second window opens', { tag: ['@extended', '@prefs', '@reserve:window'] }, async () => {
  await runApp(
    async (app, win) => {
      const openFromCog = async (item: string): Promise<void> => {
        await win.getByTestId('title-bar-cog').click();
        await win.getByTestId(item).click();
      };

      // Preferences: a panel in this window.
      await openFromCog('cog-menu-settings');
      const panel = win.getByTestId('prefs-panel');
      await expect(panel).toBeVisible();
      await expect(win.getByTestId('prefs-panel-settings')).toBeVisible();
      expect(app.windows(), 'no second window opened').toHaveLength(1);

      // It floats without blocking: the cog behind it still opens its menu.
      await win.getByTestId('title-bar-cog').click();
      await expect(win.getByTestId('cog-menu-about')).toBeVisible();
      await win.keyboard.press('Escape');
      await expect(panel).toBeVisible();

      // A real drag by the title bar moves it, and cannot take it out of the window.
      const box = async () => (await panel.boundingBox())!;
      // FR-176: the panel expands from the cog; measure only once that animation has finished.
      await expect.poll(() => panel.evaluate((el) => el.getAnimations().length)).toBe(0);
      const before = await box();
      const handle = (await win.getByTestId('prefs-panel-drag').boundingBox())!;
      // A drag that stays inside the window moves the panel exactly as far as the pointer. How far that is depends on the
      // window the runner gave us (a small macOS display leaves the panel 16px of room below it), so ask for what fits.
      const innerHeight = await win.evaluate(() => window.innerHeight);
      const dx = -Math.min(60, Math.floor(before.x));
      const dy = Math.min(40, Math.floor(innerHeight - (before.y + before.height)));
      expect(dy, 'the panel has room to move down inside this window').toBeGreaterThan(4);
      await win.mouse.move(handle.x + 40, handle.y + 10);
      await win.mouse.down();
      await win.mouse.move(handle.x + 40 + dx, handle.y + 10 + dy, { steps: 5 });
      await win.mouse.up();
      const moved = await box();
      expect(Math.round(moved.x - before.x)).toBe(dx);
      expect(Math.round(moved.y - before.y)).toBe(dy);

      await win.mouse.move(moved.x + 40, moved.y + 10);
      await win.mouse.down();
      await win.mouse.move(-2000, -2000, { steps: 5 });
      await win.mouse.up();
      const corner = await box();
      expect(Math.round(corner.x)).toBe(0);
      expect(Math.round(corner.y)).toBe(0);

      // Its X closes it; reopened, it is where the user left it.
      await win.getByTestId('prefs-panel-close').click();
      await expect(panel).toHaveCount(0);
      await openFromCog('cog-menu-settings');
      await expect(panel).toBeVisible();
      await expect.poll(() => panel.evaluate((el) => el.getAnimations().length)).toBe(0);
      const reopened = await box();
      expect(Math.round(reopened.x)).toBe(0);
      expect(Math.round(reopened.y)).toBe(0);
      await win.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);

      // About: a modal in this window that blocks the app until it is dismissed.
      await openFromCog('cog-menu-about');
      const about = win.getByTestId('about-modal');
      await expect(about).toBeVisible();
      await expect(win.getByTestId('about-version')).not.toHaveText('');
      expect(app.windows(), 'no About window opened').toHaveLength(1);
      // 082 T377: the title sits centred in its bar, as in the title bars beside it — equal space above and below.
      await expect.poll(() => about.evaluate((el) => el.getAnimations().length)).toBe(0);
      const gaps = await about.evaluate((el) => {
        const header = el.querySelector('.throng-modal__header')!.getBoundingClientRect();
        const title = el.querySelector('.throng-modal__title')!.getBoundingClientRect();
        return { top: title.top - header.top, bottom: header.bottom - title.bottom };
      });
      expect(Math.abs(gaps.top - gaps.bottom), `title gaps ${JSON.stringify(gaps)}`).toBeLessThanOrEqual(1);
      expect(await win.evaluate(() => document.querySelector('.throng-root')?.hasAttribute('inert'))).toBe(true);
      await win.getByTestId('about-close').click();
      await expect(about).toHaveCount(0);
      expect(await win.evaluate(() => document.querySelector('.throng-root')?.hasAttribute('inert'))).toBe(false);
    },
    { env: { THRONG_FORCE_INWINDOW_PREFS: '1' } },
  );
});
