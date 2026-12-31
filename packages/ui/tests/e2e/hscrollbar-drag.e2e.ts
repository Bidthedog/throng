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
 * Three probes per bar. First a drag: the thumb (scrolled halfway, so centred on the bar) is pressed at
 * y = k / devicePixelRatio for every device row k whose centre lies in the bottom half of the bar, dragged sideways,
 * and `scrollLeft` read. Then a hit test at every eighth of a CSS pixel down the bottom half to the box's edge:
 * a pointer can report positions between device pixels (macOS trackpad points, Wayland's fixed-point coordinates,
 * XI2's), and every one of them inside the scroller's box must land on the scroller, never on the strip below.
 *
 * Measured before the fix: at zoom 1 the strip took the bottom 0.875 px of both bars, which only the sub-pixel probe
 * reaches; at 1.1 (the editor's bar) and 1.25 and 1.65 (the CSV Preview's grid) it took a whole device row as well.
 * The map of every row is logged on every run, failing or not, so a regression shows where it moved to.
 *
 * Third, the drag at sub-pixel positions, against what is painted. Chromium takes a press on a `::-webkit-scrollbar`
 * thumb only up to a fraction of a device pixel short of the scroller's outer edge, whatever the scroller's top:
 * measured on a bare scroller placed at top fractions 0, 0.3, 0.5 and 0.8, the last 0.5 CSS px at zoom 1 and the last
 * 0.375 at zoom 1.25 hit the scroller and start nothing, while a default (unstyled) scrollbar takes every pixel it
 * paints. In the app the dead part of the last painted row reached 0.8 of a device pixel (the CSV grid at zoom 1.1).
 * So the last painted row of the thumb was only partly grabbable. The probe captures the column of device pixels under the press through Electron and presses every eighth
 * of a CSS pixel down the bar's bottom 2 px whose row is painted in the thumb's colour: each must start a drag. The fix
 * leaves the thumb's outer pixel unpainted (theme.css), so what is painted and what takes the press agree.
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
import { openApp, createProject, cleanupTemp, firstPanelId, type OpenApp } from './harness.js';
import { writeSettingsAtomic } from './helpers/config-write.js';

const COLS = 40;
const CSV = [
  Array.from({ length: COLS }, (_, c) => `column_${c}`).join(','),
  ...Array.from({ length: 30 }, (_, r) => Array.from({ length: COLS }, (_, c) => `value ${r}-${c}`).join(',')),
  '',
].join('\n');
const TXT = Array.from({ length: 80 }, (_, i) => `${i} ${'y'.repeat(500)}`).join('\n');

/*
 * Two fractional zooms, where the strip took a whole device row. Zooms 1 and 1.65 were here too, and proved nothing these
 * do not: with the strip's clip removed, and with the thumb's unpainted pixel and the pointer handling removed together,
 * every one of the four failed; with either of those last two removed alone, none did. Each zoom costs 10 to 20 s a runner.
 */
const ZOOMS = [1.1, 1.25];
// Short enough that a drag from the middle never reaches the end of the content, where a further drag reads as none.
const DRAG_PX = 30;

async function setZoom(app: ElectronApplication, win: Page, zoom: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, z) => {
    BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(z);
  }, zoom);
  await expect.poll(() => win.evaluate(() => window.devicePixelRatio)).toBeCloseTo(zoom, 2);
}

/** The scroller's box and scroll extent: what the presses below are aimed from. */
function layoutOf(win: Page, selector: string): Promise<string> {
  return win.evaluate((s) => {
    const e = document.querySelector<HTMLElement>(s)!;
    const r = e.getBoundingClientRect();
    return `${r.left},${r.top} ${r.width}x${r.height} scroll ${e.scrollWidth}/${e.clientWidth}`;
  }, selector);
}

/** The bottom half of `selector`'s horizontal scrollbar, as the device rows a real mouse can press. */
async function bottomRows(win: Page, selector: string): Promise<{ rows: number[]; x: number; dpr: number; middle: number; bottom: number; layout: string }> {
  await expect
    .poll(() => win.evaluate((s) => { const e = document.querySelector<HTMLElement>(s); return e !== null && e.scrollWidth > e.clientWidth; }, selector), { timeout: 15_000 })
    .toBe(true);
  // A zoom change re-lays the splits out over several frames after devicePixelRatio has moved, so the box and the
  // scroll extent are read only once two reads in a row agree.
  let last = '';
  await expect
    .poll(async () => {
      const now = await layoutOf(win, selector);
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
  }, selector).then(async (m) => ({ ...m, layout: await layoutOf(win, selector) }));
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

/** Scroll `selector` halfway, so the thumb is centred on the bar, and return the offset once it has held for two frames. */
async function centreThumb(win: Page, selector: string): Promise<number> {
  return win.evaluate(async (s) => {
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
}

/** Press the thumb at (x, y), drag sideways, and return how far `scrollLeft` moved. */
async function pressAndDrag(win: Page, selector: string, x: number, y: number): Promise<{ start: number; moved: number }> {
  // On the hosted Linux runner every other row read as dead while its press hit the scroller itself, and each dead
  // row followed one whose drag had run to the end of the content. A thumb drag can reach `scrollLeft` frames
  // later, so each press starts from an offset that has held for two frames, drags a short way, and is read once its
  // own drag has arrived.
  const start = await centreThumb(win, selector);
  await win.mouse.move(x, y);
  await win.mouse.down();
  await win.mouse.move(x + DRAG_PX / 2, y, { steps: 4 });
  await win.mouse.move(x + DRAG_PX, y, { steps: 4 });
  await win.mouse.up();
  const read = (): Promise<number> => win.evaluate((s) => document.querySelector<HTMLElement>(s)!.scrollLeft, selector);
  // Polled, not read once: a press that never scrolls costs the bound, one that does returns at once.
  await expect.poll(async () => (await read()) - start, { timeout: 1500, intervals: [50, 100, 200] }).toBeGreaterThan(0).catch(() => undefined);
  return { start, moved: (await read()) - start };
}

/**
 * The colour Chromium painted down one device-pixel column, from CSS y `from` to `to`, through Electron's own capture:
 * one entry per device row, as `[r, g, b]`. Only the pixel says which rows the thumb covers; layout cannot.
 */
async function paintedColumn(app: ElectronApplication, x: number, from: number, to: number): Promise<{ firstRow: number; rows: number[][] }> {
  return app.evaluate(async ({ BrowserWindow }, a) => {
    const wc = BrowserWindow.getAllWindows()[0]!.webContents;
    const zoom = wc.getZoomFactor();
    // capturePage takes window DIPs (CSS px times zoom); the bitmap comes back at the display's own scale.
    const y0 = Math.floor(a.from * zoom);
    const h = Math.ceil(a.to * zoom) - y0 + 1;
    const img = await wc.capturePage({ x: Math.floor(a.x * zoom), y: y0, width: 1, height: h });
    const scale = img.getSize().height / h;
    const bmp = img.toBitmap();
    const width = img.getSize().width;
    const rows: number[][] = [];
    for (let i = 0; i < img.getSize().height; i += 1) {
      const o = i * width * 4;
      rows.push([bmp[o + 2]!, bmp[o + 1]!, bmp[o]!]); // BGRA
    }
    return { firstRow: Math.round(y0 * scale), rows };
  }, { x, from, to });
}

/**
 * Every eighth of a CSS pixel down the bottom two pixels of the bar whose device row is painted in the thumb's colour,
 * and does not start a drag. A pointer reports positions between device pixels (macOS trackpad points, Wayland's
 * fixed-point coordinates, XI2's), and Chromium takes a press on a `::-webkit-scrollbar` thumb only up to a fraction of a
 * device pixel short of the scroller's edge (up to 0.8 of one measured): the rest of the thumb's last painted row
 * looked grabbable and was not.
 */
async function paintedButDead(app: ElectronApplication, win: Page, label: string, selector: string, x: number, bottom: number, dpr: number, stillAimed: () => Promise<void>): Promise<string[]> {
  const thumb = await win.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.color = 'var(--throng-colour-scrollbarThumb)';
    document.body.appendChild(probe);
    const rgb = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number);
    probe.remove();
    return rgb;
  });
  await centreThumb(win, selector);
  // Off the bar, so no hover state repaints the thumb while it is captured.
  await win.mouse.move(x, bottom - 200);
  const from = bottom - 2;
  await stillAimed();
  let { firstRow, rows } = await paintedColumn(app, x, from, bottom);
  const isThumb = (y: number): boolean => {
    const row = Math.floor(y * dpr);
    // Chromium snaps a box to whole device rows: a row whose centre lies below the box's edge is painted by whatever
    // sits below it (the status strip, which on the shipped theme is the thumb's colour), not by the bar.
    if ((row + 0.5) / dpr >= bottom) return false;
    const px = rows[row - firstRow];
    return px !== undefined && px.every((v, i) => Math.abs(v - thumb[i]!) <= 8);
  };
  // The capture can be of a frame drawn before the scroll above, with the thumb still elsewhere on the bar, so it is taken
  // again until the thumb is under the aim. A bar that never paints it there still fails below.
  for (let again = 1; !isThumb(from) && again <= 10; again += 1) {
    await win.waitForTimeout(100); // sleep-justified: nothing says which frame a capture is of
    await centreThumb(win, selector);
    await stillAimed();
    ({ firstRow, rows } = await paintedColumn(app, x, from, bottom));
    console.log(`[#862] ${label} @${dpr.toFixed(3)}: no thumb in the capture, taken again (${again}): ${isThumb(from) ? 'found' : 'not found'}`);
  }
  const dead: string[] = [];
  const map: string[] = [];
  let painted = 0;
  let below = false;
  for (let y = from; y < bottom; y += 0.125) {
    // The thumb is one run of rows from the top of this window down. Once a row is not the thumb, nothing lower is:
    // the strip under the bar can share the thumb's colour, and a row of it inside the box's last fraction of a pixel
    // would otherwise read as thumb.
    if (below || !isThumb(y)) { below ||= painted > 0; map.push(`${(y - bottom).toFixed(3)}:-`); continue; }
    painted += 1;
    const { start, moved } = await pressAndDrag(win, selector, x, y);
    map.push(`${(y - bottom).toFixed(3)}:${moved > 0 ? 'd' : 'DEAD'}`);
    if (moved <= 0) {
      dead.push(`${label} @${dpr.toFixed(3)} y=${y.toFixed(3)} (box bottom ${bottom.toFixed(3)}) is painted as the thumb, scrollLeft ${start} moved ${moved}`);
      // One dead point fails the bar; each costs the poll's whole bound, so the rest of a broken bar is not pressed.
      break;
    }
  }
  console.log(`[#862] ${label} @${dpr.toFixed(3)} painted thumb, last 2 px: ${map.join(' ')} (device rows from ${firstRow}: ${rows.map((r) => r.join('/')).join(' ')}; thumb ${thumb.join('/')})`);
  // The guard against a vacuous pass: the capture must have found the thumb in the bar's bottom two pixels at all.
  expect(painted, `${label} @${dpr.toFixed(3)}: the thumb must be painted in the bar's bottom 2 px (column ${rows.map((r) => r.join('/')).join(' ')}, thumb ${thumb.join('/')})`).toBeGreaterThan(0);
  return dead;
}

/** Thrown when the scroller's box or extent no longer matches the reading its presses were aimed from. */
class BoxMoved extends Error {
  constructor(readonly now: string) {
    super(`the box moved to ${now}`);
  }
}

/**
 * Press on each row, drag sideways, and return the rows that did not scroll and the sub-pixel points that missed the
 * scroller. Every press is aimed from one reading of the scroller's box, so a bar whose box or extent moved while it was
 * pressed is measured again: on the hosted macOS xcode-27 runner (run 49240695126) every press on the CSV grid's bar at
 * zoom 1.1 paged it left by about 256 px and the capture found only track under the aim, as if the thumb had moved.
 */
async function deadRows(app: ElectronApplication, win: Page, label: string, selector: string): Promise<string[]> {
  for (let attempt = 1; ; attempt += 1) {
    const measured = await bottomRows(win, selector);
    try {
      return await deadRowsAt(app, win, label, selector, measured);
    } catch (error) {
      if (!(error instanceof BoxMoved) || attempt === 3) throw error;
      console.log(`[#862] ${label} @${measured.dpr.toFixed(3)}: the box moved while pressed, ${measured.layout} -> ${error.now}, measuring again`);
    }
  }
}

async function deadRowsAt(
  app: ElectronApplication,
  win: Page,
  label: string,
  selector: string,
  { rows, x, dpr, middle, bottom, layout }: Awaited<ReturnType<typeof bottomRows>>,
): Promise<string[]> {
  // Checked after every press, so a round aimed from a box that has since moved stops at once rather than pressing on.
  const stillAimed = async (): Promise<void> => {
    const now = await layoutOf(win, selector);
    if (now !== layout) throw new BoxMoved(now);
  };
  // The guard against a vacuous pass or a misleading red: the bar's middle row must be the scroller's own, or the
  // press would be measuring whatever else the layout put there.
  const own = await win.evaluate(({ s, px, py }) => document.elementFromPoint(px, py) === document.querySelector(s), { s: selector, px: x, py: middle });
  expect(own, `${label}: the middle of its scrollbar must hit the scroller itself`).toBe(true);
  const map: string[] = [];
  const dead: string[] = [];
  for (const y of rows) {
    const { start, moved } = await pressAndDrag(win, selector, x, y);
    await stillAimed();
    const hit = await win.evaluate(({ px, py }) => {
      const e = document.elementFromPoint(px, py);
      return e === null ? 'nothing' : `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`;
    }, { px: x, py: y });
    map.push(`${(y * dpr).toFixed(0)}:${moved > 0 ? `+${moved}` : `DEAD(${moved})`}`);
    if (moved <= 0) dead.push(`${label} @${dpr.toFixed(3)} device row ${(y * dpr).toFixed(0)} (y=${y.toFixed(2)}) hit ${hit}, scrollLeft ${start} moved ${moved}`);
  }
  console.log(`[#862] ${label} @${dpr.toFixed(3)} ${map.join(' ')} (box ${layout})`);
  dead.push(...(await strayHits(win, label, selector, x, middle, bottom, dpr)));
  dead.push(...(await paintedButDead(app, win, label, selector, x, bottom, dpr, stillAimed)));
  return dead;
}

/*
 * One app for the file, one test per zoom: each zoom presses about 40 points and takes 10 to 20 s on a hosted runner, so
 * each has its own budget. The file runs in order in one worker
 * (`fullyParallel: false`), and each test sets its own zoom, so none depends on the zoom another left.
 */
let shared: OpenApp | undefined;
let root = '';
let cfgRoot = '';
let pid = '';

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'throng-hscroll-'));
  cfgRoot = mkdtempSync(join(tmpdir(), 'throng-hscroll-cfg-'));
  writeFileSync(join(root, 'wide.csv'), CSV);
  writeFileSync(join(root, 'wide.txt'), TXT);
  writeSettingsAtomic(cfgRoot, { editor: { defaultWordWrap: false } });
  shared = await openApp({ env: { THRONG_CONFIG_ROOT: cfgRoot } });
  const { win } = shared;
  await createProject(win, 'HScroll', root);
  // Two panels side by side: the first turned into the editor, the CSV Preview opened beside it. Both are opened
  // once; a tree row re-renders while a zoom settles, so it is not clicked again.
  pid = await firstPanelId(win);
  await win.getByTestId(`panel-type-select-${pid}`).selectOption('editor');
  await win.getByTestId(`panel-type-confirm-${pid}`).click();
  await win.getByTestId('file-explorer-tree').getByText('wide.txt', { exact: true }).click();
  await expect(win.getByTestId(`editor-${pid}`).locator('.cm-scroller')).toBeVisible({ timeout: 15_000 });
  await win.getByTestId('file-explorer-tree').getByText('wide.csv', { exact: true }).click();
  await expect(win.locator('[data-testid^="csv-grid-"] .data-grid__scroller')).toBeVisible({ timeout: 15_000 });
});

test.afterAll(async () => {
  await shared?.close();
  if (root) cleanupTemp(root);
  if (cfgRoot) cleanupTemp(cfgRoot);
});

for (const zoom of ZOOMS) {
  test(`a horizontal scrollbar above a status bar drags from its bottom pixel row, and the bar keeps every pixel of its box, at zoom ${zoom} (#862)`, { tag: ['@extended', '@editor', '@reserve:input'] }, async () => {
    const { app, win } = shared!;
    await setZoom(app, win, zoom);
    const dead: string[] = [];
    dead.push(...(await deadRows(app, win, 'CSV Preview grid', '[data-testid^="csv-grid-"] .data-grid__scroller')));
    dead.push(...(await deadRows(app, win, 'editor', '.cm-editor .cm-scroller')));
    expect(dead, 'every row in the bottom half of the bar must start a drag, and every point of it hit the scroller').toEqual([]);
    if (zoom !== ZOOMS[0]) return;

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
  });
}
