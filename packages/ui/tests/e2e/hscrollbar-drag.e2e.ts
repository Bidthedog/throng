/**
 * #862 — a horizontal scrollbar drags from every pixel row of its height, the bottom row included, when a status
 * bar sits directly below it.
 *
 * ══ WHY THIS IS AN E2E (`@reserve:input`) ══
 *
 * The defect is which element a real pointer press lands on, at the device-pixel row a scroller's bottom edge
 * shares with the panel's status bar. At a fractional device pixel ratio the status bar, a positioned box painted
 * after the scroller, won that row: the press went to the bar and the scrollbar never started a drag. jsdom has no
 * layout, no scrollbars and no hit test, so nothing below a running Chromium can see it.
 *
 * ══ HOW A ROW IS MEASURED ══
 *
 * Two probes per bar. First a drag: the thumb (scrolled halfway, so centred on the bar) is pressed at
 * y = k / devicePixelRatio for every device row k whose centre lies in the bottom half of the bar, dragged sideways,
 * and `scrollLeft` read. Then a hit test at every eighth of a CSS pixel down the bottom half to the box's edge:
 * a pointer can report positions between device pixels (macOS trackpad points, Wayland's fixed-point coordinates,
 * XI2's), and every one of them inside the scroller's box must land on the scroller, never on the strip below.
 *
 * Measured before the fix: at zoom 1 the strip took the bottom 0.875 px of both bars, which only the sub-pixel probe
 * reaches; at 1.1 (the editor's bar) and 1.25 and 1.65 (the CSV Preview's grid) it took a whole device row as well.
 * What the hit test does not assert is the drag at sub-pixel positions: Chromium rounds the press to a whole pixel
 * measured from the scroller's own top, so where that top sits between pixels the last fraction of the bottom row
 * can miss the thumb while still hitting the scroller. No stylesheet rule moves that, and it is not the strip's.
 * The map of every row is logged on every run, failing or not, so a regression shows where it moved to.
 *
 * The fix clips the strip's hit area to its box, and lifts the clip while a picker that pops upward out of the strip
 * is open; the last step opens the language picker and checks it still takes the pointer above the strip.
 *
 * One app, seeded before launch: word wrap off, so the editor has a horizontal scrollbar at all.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { runApp, createProject, cleanupTemp, firstPanelId } from './harness.js';
import { writeSettingsAtomic } from './helpers/config-write.js';

const COLS = 40;
const CSV = [
  Array.from({ length: COLS }, (_, c) => `column_${c}`).join(','),
  ...Array.from({ length: 30 }, (_, r) => Array.from({ length: COLS }, (_, c) => `value ${r}-${c}`).join(',')),
  '',
].join('\n');
const TXT = Array.from({ length: 80 }, (_, i) => `${i} ${'y'.repeat(500)}`).join('\n');

const ZOOMS = [1, 1.1, 1.25, 1.65];
// Short enough that a drag from the middle never reaches the end of the content, where a further drag reads as none.
const DRAG_PX = 30;

async function setZoom(app: ElectronApplication, win: Page, zoom: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, z) => {
    BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(z);
  }, zoom);
  await expect.poll(() => win.evaluate(() => window.devicePixelRatio)).toBeCloseTo(zoom, 2);
}

/** The bottom half of `selector`'s horizontal scrollbar, as the device rows a real mouse can press. */
async function bottomRows(win: Page, selector: string): Promise<{ rows: number[]; x: number; dpr: number; middle: number; bottom: number }> {
  await expect
    .poll(() => win.evaluate((s) => { const e = document.querySelector<HTMLElement>(s); return e !== null && e.scrollWidth > e.clientWidth; }, selector), { timeout: 15_000 })
    .toBe(true);
  // A zoom change re-lays the splits out over several frames after devicePixelRatio has moved, so the box is read only
  // once two reads in a row agree.
  let last = '';
  await expect
    .poll(async () => {
      const now = await win.evaluate((s) => JSON.stringify(document.querySelector(s)!.getBoundingClientRect()), selector);
      const still = now === last;
      last = now;
      return still;
    }, { timeout: 10_000, intervals: [100, 100, 200] })
    .toBe(true);
  return win.evaluate((s) => {
    const e = document.querySelector<HTMLElement>(s)!;
    const r = e.getBoundingClientRect();
    const bottom = r.bottom - parseFloat(getComputedStyle(e).borderBottomWidth);
    const thickness = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--throng-size-scrollbar')) || 12;
    const dpr = window.devicePixelRatio;
    const rows: number[] = [];
    for (let k = Math.floor((bottom - thickness / 2) * dpr); (k + 0.5) / dpr < bottom; k += 1) {
      if ((k + 0.5) / dpr >= bottom - thickness / 2) rows.push(k / dpr);
    }
    // Scrolled halfway (below), the thumb is centred on the bar, whatever its length.
    return { rows, x: r.left + e.clientLeft + e.clientWidth / 2, dpr, middle: bottom - thickness / 2, bottom };
  }, selector);
}

/** Every eighth of a CSS pixel from the bar's middle to its box's bottom edge that does not hit the scroller. */
async function strayHits(win: Page, label: string, selector: string, x: number, middle: number, bottom: number, dpr: number): Promise<string[]> {
  return win.evaluate(({ s, px, from, to, label, dpr }) => {
    const e = document.querySelector(s);
    const stray: string[] = [];
    for (let y = from; y < to; y += 0.125) {
      const hit = document.elementFromPoint(px, y);
      if (hit !== e) stray.push(`${label} @${dpr.toFixed(3)} y=${y.toFixed(3)} (box bottom ${to.toFixed(3)}) hit ${hit === null ? 'nothing' : `${hit.tagName.toLowerCase()}.${String(hit.className).split(' ')[0]}`}`);
    }
    return stray;
  }, { s: selector, px: x, from: middle, to: bottom, label, dpr });
}

/** Press on each row, drag sideways, and return the rows that did not scroll and the sub-pixel points that missed the scroller. */
async function deadRows(win: Page, label: string, selector: string): Promise<string[]> {
  const { rows, x, dpr, middle, bottom } = await bottomRows(win, selector);
  // The guard against a vacuous pass or a misleading red: the bar's middle row must be the scroller's own, or the
  // press would be measuring whatever else the layout put there.
  const own = await win.evaluate(({ s, px, py }) => document.elementFromPoint(px, py) === document.querySelector(s), { s: selector, px: x, py: middle });
  expect(own, `${label}: the middle of its scrollbar must hit the scroller itself`).toBe(true);
  const map: string[] = [];
  const dead: string[] = [];
  for (const y of rows) {
    // On the hosted Linux runner every other row read as dead while its press hit the scroller itself, and each dead
    // row followed one whose drag had run to the end of the content. A thumb drag can reach `scrollLeft` frames
    // later, so each row starts from an offset that has held for two frames, drags a short way, and is read once its
    // own drag has arrived.
    const start = await win.evaluate(async (s) => {
      const e = document.querySelector<HTMLElement>(s)!;
      const frames = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const target = Math.round((e.scrollWidth - e.clientWidth) / 2);
      const near = (): boolean => Math.abs(e.scrollLeft - target) <= 1;
      for (let i = 0; i < 10; i += 1) {
        e.scrollLeft = target;
        await frames();
        if (!near()) continue;
        await frames();
        if (near()) break;
      }
      return e.scrollLeft;
    }, selector);
    await win.mouse.move(x, y);
    await win.mouse.down();
    await win.mouse.move(x + DRAG_PX / 2, y, { steps: 4 });
    await win.mouse.move(x + DRAG_PX, y, { steps: 4 });
    await win.mouse.up();
    const read = (): Promise<number> => win.evaluate((s) => document.querySelector<HTMLElement>(s)!.scrollLeft, selector);
    // Polled, not read once: a row that never scrolls costs the bound, a row that does returns at once.
    await expect.poll(async () => (await read()) - start, { timeout: 1500, intervals: [50, 100, 200] }).toBeGreaterThan(0).catch(() => undefined);
    const moved = (await read()) - start;
    const hit = await win.evaluate(({ px, py }) => {
      const e = document.elementFromPoint(px, py);
      return e === null ? 'nothing' : `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`;
    }, { px: x, py: y });
    map.push(`${(y * dpr).toFixed(0)}:${moved > 0 ? `+${moved}` : `DEAD(${moved})`}`);
    if (moved <= 0) dead.push(`${label} @${dpr.toFixed(3)} device row ${(y * dpr).toFixed(0)} (y=${y.toFixed(2)}) hit ${hit}, scrollLeft ${start} moved ${moved}`);
  }
  console.log(`[#862] ${label} @${dpr.toFixed(3)} ${map.join(' ')}`);
  dead.push(...(await strayHits(win, label, selector, x, middle, bottom, dpr)));
  return dead;
}

test('a horizontal scrollbar above a status bar drags from its bottom pixel row, and the bar keeps every pixel of its box (#862)', { tag: ['@extended', '@editor', '@reserve:input'] }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'throng-hscroll-'));
  const cfgRoot = mkdtempSync(join(tmpdir(), 'throng-hscroll-cfg-'));
  writeFileSync(join(root, 'wide.csv'), CSV);
  writeFileSync(join(root, 'wide.txt'), TXT);
  writeSettingsAtomic(cfgRoot, { editor: { defaultWordWrap: false } });
  try {
    await runApp(async (app, win) => {
      await createProject(win, 'HScroll', root);
      const dead: string[] = [];
      // Two panels side by side: the first turned into the editor, the CSV Preview opened beside it. Both are opened
      // once; a tree row re-renders while a zoom settles, so it is not clicked again.
      const pid = await firstPanelId(win);
      await win.getByTestId(`panel-type-select-${pid}`).selectOption('editor');
      await win.getByTestId(`panel-type-confirm-${pid}`).click();
      await win.getByTestId('file-explorer-tree').getByText('wide.txt', { exact: true }).click();
      await expect(win.getByTestId(`editor-${pid}`).locator('.cm-scroller')).toBeVisible({ timeout: 15_000 });
      await win.getByTestId('file-explorer-tree').getByText('wide.csv', { exact: true }).click();
      await expect(win.locator('[data-testid^="csv-grid-"] .data-grid__scroller')).toBeVisible({ timeout: 15_000 });
      for (const zoom of ZOOMS) {
        await setZoom(app, win, zoom);
        dead.push(...(await deadRows(win, 'CSV Preview grid', '[data-testid^="csv-grid-"] .data-grid__scroller')));
        dead.push(...(await deadRows(win, 'editor', '.cm-editor .cm-scroller')));
      }
      await setZoom(app, win, 1);
      expect(dead, 'every row in the bottom half of the bar must start a drag, and every point of it hit the scroller').toEqual([]);

      // The strip's clip must not cut off the picker that pops upward out of it: the picker's middle, which sits over
      // the editor's text, takes the pointer.
      await win.getByTestId(`editor-language-${pid}`).click();
      const picker = win.getByTestId(`language-picker-${pid}`);
      await expect(picker).toBeVisible();
      const onPicker = await picker.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      });
      expect(onPicker, 'the language picker must take the pointer above the strip').toBe(true);
      await win.keyboard.press('Escape');
      await expect(picker).toHaveCount(0);
    }, { env: { THRONG_CONFIG_ROOT: cfgRoot } });
  } finally {
    cleanupTemp(root);
    cleanupTemp(cfgRoot);
  }
});
