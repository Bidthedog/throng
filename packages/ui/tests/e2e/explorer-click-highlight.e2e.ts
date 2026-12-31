/**
 * #800, 081 FR-061c — while the user works in the File Explorer, only the rows they selected are highlighted. The
 * active-file mark (the file the focused panel shows) draws only while a panel has focus.
 *
 * Layer: E2E — the highlight is the stylesheet's cascade over the pane's active state, the selection and the mark,
 * read as computed colour in a real window after real clicks (@reserve:layout). jsdom applies no stylesheet, and the
 * reported case needs a real preview to open and keep the panel active while a second file is clicked.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { openApp, createProject, cleanupTemp, type OpenApp } from './harness.js';

/** A 1×1 PNG: enough for the Image preview to open it. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Every row that LOOKS highlighted: a background or an accent bar the user can see. The pointer is moved off the tree
 * first, so a hover background never counts.
 */
async function highlighted(win: Page): Promise<string[]> {
  await win.mouse.move(0, 0);
  return win.evaluate(() =>
    [...document.querySelectorAll('[data-testid="file-explorer-tree"] .tree-row')]
      .filter((row) => {
        const style = getComputedStyle(row);
        const bg = style.backgroundColor;
        return (bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') || style.boxShadow !== 'none';
      })
      .map((row) => row.querySelector('.tree-label')?.textContent ?? ''),
  );
}

let app: OpenApp;
let root = '';
test.beforeAll(async () => {
  app = await openApp();
});
test.afterAll(async () => {
  await app?.close();
  if (root) cleanupTemp(root);
});

test('clicking a file the OS opens leaves no mark on the file the preview shows (#800)', { tag: ['@extended', '@explorer', '@reserve:layout'] }, async () => {
  const win = app.win;
  root = mkdtempSync(join(tmpdir(), 'throng-i800-'));
  mkdirSync(join(root, 'images'));
  writeFileSync(join(root, 'images', 'sample.png'), PNG);
  writeFileSync(join(root, 'images', 'sample.tga'), Buffer.from([0, 1, 2, 3, 255, 254, 0, 0]));
  for (let i = 0; i < 60; i++) writeFileSync(join(root, `a${String(i).padStart(2, '0')}.txt`), `BODY_${i}\n`);
  writeFileSync(join(root, 'zz.png'), PNG);
  await createProject(win, 'ClickHighlight', root);
  const tree = win.getByTestId('file-explorer-tree');
  await tree.getByTestId('tree-twisty-images').click();

  // The PNG opens in a preview, which becomes the active panel; the TGA is a file throng hands to the OS, so a single
  // click selects it and opens nothing, and the preview stays the active panel.
  await tree.getByText('sample.png', { exact: true }).click();
  await expect(win.locator('.panel-box [data-testid^="preview-"]').first()).toBeVisible({ timeout: 8000 });
  await tree.getByText('sample.tga', { exact: true }).click();
  await expect(tree.locator('.tree-row--selected')).toHaveText(/sample\.tga/);
  await expect(tree.locator('.tree-row--active-file')).toHaveText(/sample\.png/);

  await expect.poll(() => highlighted(win)).toEqual(['sample.tga']);

  // 081 FR-061b — a preview reused for a file clicked far down the tree. The preview panel can become active a moment
  // before it shows the new file; the tree must not scroll to the file it showed before.
  await tree.getByText('a01.txt', { exact: true }).click();
  await expect(win.locator('.panel-box .cm-content').first()).toContainText('BODY_1', { timeout: 8000 });
  const scrolledToEnd = await win.evaluate(() => {
    const list = [...document.querySelectorAll<HTMLElement>('[data-testid="file-explorer-tree"] div')].find(
      (d) => d.style.overflow === 'auto',
    )!;
    list.scrollTop = list.scrollHeight;
    return list.scrollTop;
  });
  expect(scrolledToEnd).toBeGreaterThan(0);
  await tree.getByText('zz.png', { exact: true }).click();
  // How far the list is from its end over the next second, frame by frame. From its end, not from the position read
  // above: the pane can still be settling to its height then, which moves the end by a few pixels and scrolls nothing.
  const frames = await win.evaluate(
    () =>
      new Promise<{ fromEnd: number; at: number; pane: number }[]>((resolve) => {
        const list = [...document.querySelectorAll<HTMLElement>('[data-testid="file-explorer-tree"] div')].find(
          (d) => d.style.overflow === 'auto',
        )!;
        const seen: { fromEnd: number; at: number; pane: number }[] = [];
        const end = performance.now() + 1000;
        const tick = (): void => {
          const fromEnd = Math.round(list.scrollHeight - list.clientHeight - list.scrollTop);
          seen.push({ fromEnd, at: Math.round(list.scrollTop), pane: list.clientHeight });
          if (performance.now() < end) requestAnimationFrame(tick);
          else resolve(seen);
        };
        tick();
      }),
  );
  const kinds = [...new Set(frames.map((frame) => JSON.stringify(frame)))];
  console.log(`scroll after clicking zz.png, from ${Math.round(scrolledToEnd)}: ${kinds.join(' ')}`);
  await expect(tree.locator('.tree-row--active-file')).toHaveText(/zz\.png/);
  expect(Math.max(...frames.map((frame) => frame.fromEnd)), 'the tree left its end').toBeLessThanOrEqual(1);
});
