/**
 * The home page's pictures (`site/assets/shots/`).
 *
 * NOT a test of throng: a generator, like `guide-screenshots.spec.ts` beside it, on a demo workspace of its own
 * (`home-page-demo.ts`) in the Ubuntu theme the page is designed round. It leaves PNGs in
 * `packages/ui/test-results/home-page/`; the `throng-release` skill says when to retake them and how they become WebP.
 *
 *   npm run build && npm run guide:screenshots -- home-page
 *
 * Linux only: the prepared terminals are bash scripts.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { test, expect, type Locator, type Page } from '@playwright/test';
import { TERMINAL_OUTPUT_TIMEOUT_MS, cleanupTemp, mkdtempSync, openApp, reloadWindow, tmpdir } from '../e2e/harness.js';
import { HOME_DEMO_ROOT, seedHomeDemo, writeHomeDemo } from './home-page-demo.js';

const IMAGES = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'test-results', 'home-page');
const SETUP = `. ${join(HOME_DEMO_ROOT, '.demo', 'shell')}`;
const WIDTH = 1920;
const HEIGHT = 1006;

test('home page pictures', async () => {
  test.skip(process.platform !== 'linux', 'the prepared terminals are bash scripts');
  test.setTimeout(5 * 60_000);
  mkdirSync(IMAGES, { recursive: true });
  writeHomeDemo();
  const cfgRoot = mkdtempSync(join(tmpdir(), 'throng-home-cfg-'));
  writeFileSync(join(cfgRoot, 'settings.json'), JSON.stringify({ appearance: { theme: 'Ubuntu' } }));
  // 1920 x 1006 drawn at 4/3 is a 2560 x 1341 picture: sharp when the page enlarges it.
  const { app, win, close } = await openApp({
    env: { THRONG_CONFIG_ROOT: cfgRoot },
    electronArgs: ['--force-device-scale-factor=1.3333'],
  });

  /** Type a command at a terminal's prompt. */
  const type = async (panel: string, command: string): Promise<void> => {
    const term = win.getByTestId(`terminal-${panel}`);
    await expect(term).toContainText('$', { timeout: TERMINAL_OUTPUT_TIMEOUT_MS });
    await term.click();
    await win.keyboard.type(`${command}\r`, { delay: 15 });
  };
  const save = async (name: string, target: Page | Locator): Promise<void> => {
    await win.mouse.move(0, 0);
    await win.waitForTimeout(400);
    await target.screenshot({ path: join(IMAGES, `${name}.png`) });
  };

  const size = (height: number): Promise<void> =>
    app.evaluate(
      ({ BrowserWindow }, to) => {
        const w = BrowserWindow.getAllWindows()[0]!;
        if (w.isMaximized()) w.unmaximize();
        w.setBounds({ x: 0, y: 0, ...to });
      },
      { width: WIDTH, height },
    );

  try {
    await size(HEIGHT);
    await win.emulateMedia({ reducedMotion: 'reduce' }); // an attention mark pulses, and a picture can catch it faded
    const { projects } = await seedHomeDemo(win);
    await reloadWindow(win);

    // Two other projects ring once this one is on screen, so the list counts what needs attention.
    for (const name of ['payments-api', 'handbook']) {
      await win.getByTestId(`project-switch-${projects[name]}`).click();
      await type(`bell-${name}`, SETUP);
      await type(`bell-${name}`, "read -t 4; printf '\\a'");
    }
    await win.getByTestId(`project-switch-${projects['storefront']}`).click();

    for (const name of ['payments-api', 'handbook']) {
      await expect(win.getByTestId(`attention-project-${projects[name]}`)).toBeVisible();
    }

    // Their toasts leave by themselves; the marks and the Notifications panel keep them.
    await expect(win.locator('.notices .notice')).toHaveCount(0, { timeout: 60_000 });

    const workspace = win.getByTestId('workspace-pane');
    // Two terminals need less height than the whole window has.
    await size(760);
    await win.getByTestId('tab-home-terminals').click();
    await type('term-build', SETUP);
    await type('term-build', 'npm run build -- --watch');
    await type('term-agent', SETUP);
    await type('term-agent', 'claude');
    await expect(win.getByTestId('terminal-term-agent')).toContainText('Ready for you');
    await expect(win.getByTestId('panel-handle-term-agent')).toContainText('Basket rewrite');
    await save('terminals', workspace);
    await size(HEIGHT);

    await win.getByTestId('tab-home-editor').click();
    await expect(win.getByTestId('editor-edit-spec').locator('.cm-content')).toContainText('pricing service');
    // The first section after the introduction, folded in the editor and so in its preview.
    await win.getByTestId('editor-edit-spec').locator('.cm-throng-fold-marker').nth(1).click();
    await win.waitForTimeout(3000); // the preview and its diagram draw
    await save('editor-full', workspace);

    await win.getByTestId('tab-home-hero').click();
    await type('hero-shell', SETUP);
    await type('hero-agent', SETUP);
    await type('hero-agent', 'claude');
    await expect(win.getByTestId('terminal-hero-agent')).toContainText('Ready for you');
    await win.getByTestId('file-explorer-tree').getByText('src', { exact: true }).dblclick();
    await win.waitForTimeout(2000);
    await save('hero-full', win);
    await save('panels', workspace);
    // The list down to its last row, without the empty space under it.
    const list = (await win.getByTestId('projects-panel').boundingBox())!;
    const last = (await win.locator('.project-item').last().boundingBox())!;
    await win.screenshot({
      path: join(IMAGES, 'projects.png'),
      clip: { x: list.x, y: list.y, width: list.width, height: last.y + last.height + 8 - list.y },
    });
  } finally {
    await close();
    cleanupTemp(cfgRoot);
  }
});
