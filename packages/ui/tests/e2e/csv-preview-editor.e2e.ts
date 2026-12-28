/**
 * 073 US1, US2, US3 — the CSV Preview Editor and the spreadsheet preview in the real app.
 *
 * ══ WHY THIS IS AN E2E ══
 *
 * Each lower layer proves one side: `csv-grid-service.integration.test.ts` resolves an operation against
 * the real authority and writes real bytes, and `csv-body.test.ts` turns a grid commit into that operation.
 * Only the running app joins them — the preload bridge, the `throng:preview:grid*` channels, the default
 * open action routing a tree click to the preview, Ctrl+S reaching a preview's editor actions, and the
 * workbook bytes crossing the confined source route into the worker. Both journeys share one declaration, so the suite pays one.
 *
 * One app: nothing is seeded into the config root before launch.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import * as XLSX from 'xlsx';
import { openApp, createProject, cleanupTemp, geom, headerControlDrawn, type OpenApp, TITLE_BAR_MENU } from './harness.js';

const CSV = 'name,note\r\n"Smith, J","said ""hi"""\r\nLee,plain\r\n';

/**
 * #856 — wider and taller than any panel: every value is unique, so each Find below has exactly one match. Row 6 holds
 * `edge<c>Q` in every column (the test picks the column at run time, from where the panel's edge falls), row 5 column
 * 1 holds `west1Q`, and column 0 holds `rowA<r>Z`.
 */
const WIDE_COLS = 40;
const WIDE_ROWS = 60;
const WIDE_CSV = Array.from({ length: WIDE_ROWS }, (_, r) =>
  Array.from({ length: WIDE_COLS }, (_, c) => (r === 6 ? `edge${c}Q` : r === 5 && c === 1 ? 'west1Q' : c === 0 ? `rowA${r}Z` : `v${r}x${c}`)).join(','),
).join('\n') + '\n';

let shared: OpenApp | undefined;
let root = '';


test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'throng-csv-preview-'));
  writeFileSync(join(root, 'people.csv'), CSV);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['first sheet']]), 'Alpha');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['second sheet']]), 'Beta');
  writeFileSync(join(root, 'book.xlsx'), XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' }) as Buffer);
  // Row 9 column 1 holds a match its column is too narrow to reach.
  writeFileSync(join(root, 'wide.csv'), WIDE_CSV.split('\n').map((line, r) => (r === 9 ? line.replace(/^([^,]*),[^,]*/, `$1,${'before '.repeat(12)}inner9Q${' after'.repeat(12)}`) : line)).join('\n'));
  shared = await openApp();
  await createProject(shared.win, 'CsvPreview', root);
});

test.afterAll(async () => {
  await shared?.close();
  if (root) cleanupTemp(root);
});

/** Click a file in the tree (its default open action is Preview); the preview panel's id. */
async function previewFromTree(win: Page, file: string): Promise<string> {
  await win.getByTestId('file-explorer-tree').getByText(file, { exact: true }).click();
  // 074 FR-104: `<name> - <Type> Preview`, the type being the provider's display name.
  const title = `${file} - ${file.endsWith('.csv') ? 'CSV' : 'Spreadsheet'} Preview`;
  const heading = win
    .locator('[data-testid^="panel-title-"]')
    .filter({ hasText: new RegExp(`^${title.replace(/\./g, '\\.')}$`) })
    .first();
  // Attached, not visible: the preview opens beside the panels already there, and in a window of 1024 px or less (a
  // hosted macOS runner's) each panel is too narrow for its header to show any of its title — the title box is 0 px
  // wide, which Playwright reports as hidden although the panel is open and showing the file.
  await expect(heading).toBeAttached({ timeout: 8000 });
  const testId = await heading.getAttribute('data-testid');
  if (!testId) throw new Error(`previewFromTree(${file}): no preview panel titled ${title}`);
  return testId.replace('panel-title-', '');
}

test('a CSV cell edited in the grid saves only that field, and a workbook previews every sheet read-only', { tag: ['@extended', '@editor', '@reserve:runtime'] }, async () => {
  const win = shared!.win;
  const id = await previewFromTree(win, 'people.csv');
  const grid = win.getByTestId(`csv-grid-${id}`);
  const cell = (r: number, c: number) => grid.locator(`[data-grid-cell][data-row="${r}"][data-col="${c}"]`);
  await expect(cell(1, 0)).toHaveText('Smith, J', { timeout: 8000 });

  await cell(2, 1).click();
  await win.keyboard.press('Enter');
  const editor = win.getByLabel('Cell value');
  await editor.fill('now, with a comma');
  await win.keyboard.press('Enter');
  await expect(cell(2, 1)).toHaveText('now, with a comma');
  await expect(win.getByTestId(`panel-title-${id}`)).toHaveText(/people\.csv - CSV Preview/);

  await grid.focus();
  await win.keyboard.press('ControlOrMeta+s'); // Cmd+S on macOS, where the Ctrl of a binding is Cmd
  // Every other byte kept: the CRLF endings, the doubled quote, the unedited records.
  await expect
    .poll(() => readFileSync(join(root, 'people.csv'), 'utf8'), { timeout: 8000 })
    .toBe('name,note\r\n"Smith, J","said ""hi"""\r\nLee,"now, with a comma"\r\n');

  // US3 — the workbook bytes cross the confined source route into the worker, in the same app.
  const bookId = await previewFromTree(win, 'book.xlsx');
  const firstCell = () => win.getByTestId(`spreadsheet-grid-${bookId}`).locator('[data-grid-cell][data-row="0"][data-col="0"]');
  await expect(firstCell()).toHaveText('first sheet', { timeout: 15_000 });
  await win.getByTestId('spreadsheet-sheet-Beta').click();
  await expect(firstCell()).toHaveText('second sheet');
  await win.keyboard.press('Enter');
  await expect(win.getByLabel('Cell value')).toHaveCount(0);
});

/*
 * #856, #875 — Find reveals its match the way the grid reveals a cell, one the grid has not drawn too. Only a real engine lays the grid out: the sticky row
 * numbers and locked column drawn over the cells, the scrollbar, and which element is on top at a point. jsdom lays
 * nothing out, so a reveal there cannot be told from no reveal at all.
 */
test('Find in a CSV Preview brings each match to the middle of the view, clear of a locked column', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  const win = shared!.win;
  const id = await previewFromTree(win, 'wide.csv');
  const grid = win.getByTestId(`csv-grid-${id}`);
  const cell = (r: number, c: number) => grid.locator(`[data-grid-cell][data-row="${r}"][data-col="${c}"]`);
  await expect(cell(1, 0)).toHaveText('rowA1Z', { timeout: 8000 });
  const scroller = grid.locator('.data-grid__scroller');
  // Focus Mode gives the grid the whole window. Without it the preview shares the window with the two the test above
  // opened, and on a 1024 px display (a hosted macOS runner's) its grid was 146 px wide: narrower than column 0, so no
  // column lay past the edge for Find to reveal. The header draws the control only when it is wide enough; its menu
  // always carries the row.
  if (await headerControlDrawn(win, id, 'panel-maximise')) {
    await win.getByTestId(`panel-maximise-${id}`).click();
  } else {
    await win.getByTestId(`panel-handle-${id}`).click(TITLE_BAR_MENU);
    await win.getByTestId('menu-item-Enter Focus Mode').click();
  }
  await expect(win.getByTestId('tab-body')).toHaveAttribute('data-maximised', id);
  // The side panes leave and the panel grows over a few frames: measure the grid once it has stopped moving.
  await geom(scroller);
  /**
   * Whether the start of the cell's text is what a reader sees there: not under the row numbers, a locked column or a
   * scrollbar. Its start, not its centre: a panel narrower than a column cannot show the whole cell.
   */
  const onTopAtStart = (r: number, c: number) =>
    cell(r, c).evaluate((el) => {
      const box = el.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + 8, box.top + box.height / 2)?.closest('[data-grid-cell]');
      return top === el;
    });
  /** Whether the current match's frame is drawn inside the cell. */
  const framedOn = (r: number, c: number) =>
    cell(r, c).evaluate((el) => {
      const frame = document.querySelector('.preview-match-frame--current');
      if (frame === null) return false;
      const f = frame.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const x = f.left + f.width / 2;
      const y = f.top + f.height / 2;
      return x > box.left && x < box.right && y > box.top && y < box.bottom;
    });
  const bar = win.getByTestId(`find-bar-${id}`);
  // Every query has one match, so the count reads the same before and after a new one lands: clear it first, so the
  // count can only read "1 of 1" again once the new query has run.
  const find = async (value: string) => {
    await bar.getByTestId('find-input').fill('');
    await expect(bar.getByTestId('find-count')).not.toHaveText(/of/);
    await bar.getByTestId('find-input').fill(value);
    await expect(bar.getByTestId('find-count')).toHaveText(/^1 of 1$/);
  };

  // The first column on row 6 whose cell is drawn but not wholly inside the window: to the right, off screen.
  const offRight = await grid.evaluate((g) => {
    const s = g.querySelector('.data-grid__scroller')!.getBoundingClientRect();
    const cells = [...g.querySelectorAll<HTMLElement>('[data-grid-cell][data-row="6"]')];
    const past = cells.find((c) => c.getBoundingClientRect().right > s.right - 20);
    return past ? Number(past.getAttribute('data-col')) : -1;
  });
  expect(offRight, 'a drawn column reaches past the right edge').toBeGreaterThan(0);
  await cell(2, 1).click();
  await win.keyboard.press('ControlOrMeta+F');
  await expect(bar).toBeVisible();
  // The bar starts under the column letters, so a column edge beneath it can still be dragged.
  const underLetters = () =>
    bar.evaluate((b, gridId) => {
      const corner = document.querySelector(`[data-testid="${gridId}"] [data-grid-corner]`)!.getBoundingClientRect();
      return b.getBoundingClientRect().top - corner.bottom;
    }, `csv-grid-${id}`);
  expect(Math.abs(await underLetters())).toBeLessThan(1);
  await find(`edge${offRight}Q`);
  await expect.poll(() => onTopAtStart(6, offRight), { timeout: 4000 }).toBe(true);
  // The current match's outline follows the grid's scroll: it is drawn on the match, not where the cell was before.
  await expect.poll(() => framedOn(6, offRight), { timeout: 4000 }).toBe(true);
  // …and when the reader scrolls the grid by hand: a frame left behind would outline whatever cell scrolled under it.
  await scroller.evaluate((s) => {
    s.scrollLeft -= 30;
  });
  await expect.poll(() => framedOn(6, offRight), { timeout: 4000 }).toBe(true);

  // With the first column locked, a match to the left is revealed beside the locked column, not under it.
  await win.getByTestId(`preview-lock-column-${id}`).click();
  await scroller.evaluate((s, at) => {
    s.scrollLeft = at;
  }, await cell(6, 4).evaluate((el) => (el as HTMLElement).offsetLeft));
  await expect(cell(5, 1)).toBeAttached();
  await find('west1Q');
  await expect.poll(() => onTopAtStart(5, 1), { timeout: 4000 }).toBe(true);
  await expect.poll(() => framedOn(5, 1), { timeout: 4000 }).toBe(true);
  // A column edge dragged moves the cells beside it, and the outline with them while the button is still down.
  const frameInCell = () =>
    cell(5, 1).evaluate((el) => Math.round(document.querySelector('.preview-match-frame--current')!.getBoundingClientRect().left - el.getBoundingClientRect().left));
  const cellLeft = () => cell(5, 1).evaluate((el) => el.getBoundingClientRect().left);
  const [inCell, leftBefore] = [await frameInCell(), await cellLeft()];
  const edge = (await grid.locator('[data-grid-resize][data-col="0"]').boundingBox())!;
  await win.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await win.mouse.down();
  await win.mouse.move(edge.x + edge.width / 2 + 40, edge.y + edge.height / 2, { steps: 4 });
  await expect.poll(async () => Math.round((await cellLeft()) - leftBefore), { timeout: 4000 }).toBe(40);
  await expect.poll(frameInCell, { timeout: 4000 }).toBe(inCell);
  await win.mouse.up();
  await win.getByTestId(`preview-lock-column-${id}`).click();

  // A match further into its text than the column shows: the cell shows the text round it, cut at both ends.
  await find('inner9Q');
  const inCellText = () =>
    cell(9, 1).evaluate((el) => {
      const text = el.querySelector('.data-grid__cell-text')!;
      const range = document.createRange();
      const at = text.textContent!.indexOf('inner9Q');
      range.setStart(text.firstChild!, at);
      range.setEnd(text.firstChild!, at + 7);
      const [m, t, c] = [range.getBoundingClientRect(), text.getBoundingClientRect(), el.getBoundingClientRect()];
      const frame = document.querySelector('.preview-match-frame--current')?.getBoundingClientRect();
      return {
        whole: m.left >= t.left && m.right <= t.right,
        startCut: t.left - c.left > 8 && getComputedStyle(el, '::before').content === '"…"',
        endCut: c.right - t.right > 8 && getComputedStyle(el, '::after').content === '"…"',
        // One outline per match: the browser counts a text its own ellipsis cuts twice.
        outlines: document.querySelectorAll('.preview-match-frame').length,
        framed: frame !== undefined && Math.abs(frame.left - m.left) < 2 && Math.abs(frame.right - m.right) < 2,
      };
    });
  await expect.poll(inCellText, { timeout: 4000 }).toEqual({ whole: true, startCut: true, endCut: true, outlines: 1, framed: true });

  // Other matches in that cell: one outline for each, and none round the ellipsis that stands for the rest of the text.
  await bar.getByTestId('find-input').fill('before');
  await expect(bar.getByTestId('find-count')).toHaveText(/^1 of 12$/);
  const outlinesInCell = () =>
    cell(9, 1).evaluate((el) => {
      const text = el.querySelector('.data-grid__cell-text')!.getBoundingClientRect();
      const boxes = [...document.querySelectorAll('.preview-match-frame')].map((f) => f.getBoundingClientRect());
      return {
        some: boxes.length > 0,
        once: new Set(boxes.map((b) => Math.round(b.left))).size === boxes.length,
        clear: boxes.every((b) => b.right <= text.right - 6 && b.width >= 3),
      };
    });
  await expect.poll(outlinesInCell, { timeout: 4000 }).toEqual({ some: true, once: true, clear: true });

  // A match already in view is brought to the middle of the rows too.
  await scroller.evaluate((s) => {
    s.scrollLeft = 0;
    s.scrollTop = 0;
  });
  const lastInView = await grid.evaluate((g) => {
    const s = g.querySelector('.data-grid__scroller')!.getBoundingClientRect();
    const rows = [...g.querySelectorAll<HTMLElement>('[data-grid-cell][data-col="0"]')].filter((c) => c.getBoundingClientRect().bottom < s.bottom - 20);
    return Math.max(...rows.map((c) => Number(c.getAttribute('data-row'))));
  });
  expect(lastInView).toBeGreaterThan(6);
  await find(`rowA${lastInView}Z`);
  /** How far the current match's middle is from the middle of the rows, unless the grid can scroll no further down. */
  const offMiddle = () =>
    scroller.evaluate((s) => {
      const frame = document.querySelector('.preview-match-frame--current')?.getBoundingClientRect();
      if (frame === undefined) return Infinity;
      if (s.scrollTop + s.clientHeight >= s.scrollHeight - 1) return 0;
      const header = s.querySelector('[data-grid-corner]')!.getBoundingClientRect().bottom;
      return Math.abs(frame.top + frame.height / 2 - (header + s.getBoundingClientRect().top + s.clientHeight) / 2);
    });
  await expect.poll(offMiddle, { timeout: 4000 }).toBeLessThan(3);
  expect(await scroller.evaluate((s) => s.scrollTop)).toBeGreaterThan(0);

  // #875 — a value in a cell the grid has not drawn, columns and rows past the window: Find counts it and brings it in.
  await expect(cell(50, 34)).toHaveCount(0);
  await find('v50x34');
  await expect.poll(() => onTopAtStart(50, 34), { timeout: 4000 }).toBe(true);
  await expect.poll(() => framedOn(50, 34), { timeout: 4000 }).toBe(true);
  await win.keyboard.press('Escape');
});
