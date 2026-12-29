/**
 * Find and reload in a PDF Preview, in the real engine: a match is tinted with the word still readable through it
 * (#850), the match outlines stay on their words through Next, Previous and scrolling (#851), and a PDF regenerated on
 * disk is shown as the file now is, with no page of the last revision left (#853). A page zoomed wider than the panel
 * scrolls to both its edges in each page layout (#926).
 *
 * Layer: E2E — jsdom paints no canvas, lays no text out and has no `CSS.highlights`, so it cannot say whether the
 * canvas's glyphs show through a match, where a match's outline lands against its word, how far a page wider than its
 * panel scrolls, or what the reloaded pages draw. The body's own bookkeeping is pinned over a fake PDF.js in `pdf-preview.test.ts` and `pdf-release.test.ts`.
 */
import { closeSync, ftruncateSync, mkdtempSync, openSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { openApp, createProject, cleanupTemp, type OpenApp } from './harness.js';
import { linesPdf } from './helpers/media-fixtures.js';

let shared: OpenApp | undefined;
let root = '';

const NEEDLE_PAGES = 30;

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'throng-pdf-find-'));
  writeFileSync(join(root, 'two-matches.pdf'), linesPdf([['First long line', 'Second long line'], ['Another page']]));
  writeFileSync(join(root, 'one-page.pdf'), linesPdf([['A page on its own']]));
  writeFileSync(
    join(root, 'needles.pdf'),
    linesPdf(Array.from({ length: NEEDLE_PAGES }, (_, i) => ['Filler text above', `A needle on page ${i + 1}`, 'Filler text below'])),
  );
  writeFileSync(join(root, 'rebuilt.pdf'), linesPdf(Array.from({ length: 3 }, (_, i) => [`Alpha page ${i + 1}`])));
  shared = await openApp();
  await createProject(shared.win, 'PdfFind', root);
});

test.afterAll(async () => {
  await shared?.close();
  if (root) cleanupTemp(root);
});

/** Click a PDF in the tree, which opens it in a PDF Preview, and return that panel's id once page 1 has its text. */
async function openPdfPreview(win: Page, file: string): Promise<string> {
  await win.getByTestId('file-explorer-tree').getByText(file, { exact: true }).click();
  const heading = win
    .locator('[data-testid^="panel-title-"]')
    .filter({ hasText: new RegExp(`^${file.replace(/\./g, '\\.')} - PDF Preview$`) })
    .first();
  await expect(heading).toBeAttached({ timeout: 10_000 });
  const id = ((await heading.getAttribute('data-testid')) ?? '').replace('panel-title-', '');
  await expect(win.getByTestId(`preview-pdf-${id}`).locator('canvas').first()).toBeVisible({ timeout: 20_000 });
  // Actual size: the text layer is laid out at 50% and above only, and a narrow panel fits the page below that.
  await win.getByTestId(`pdf-zoom-actual-${id}`).click();
  await expect(win.getByTestId(`pdf-text-${id}-1`)).not.toBeEmpty({ timeout: 20_000 });
  return id;
}

async function find(win: Page, id: string, term: string): Promise<Locator> {
  // Below the view controls, which are pinned over the pages' top-left corner.
  const pdf = win.getByTestId(`preview-pdf-${id}`);
  const box = (await pdf.boundingBox())!;
  await pdf.click({ position: { x: box.width / 2, y: box.height - 24 } });
  await win.keyboard.press('ControlOrMeta+F');
  const bar = win.getByTestId(`find-bar-${id}`);
  await expect(bar).toBeVisible();
  await bar.getByTestId('find-input').fill(term);
  return bar;
}

type Box = { x: number; y: number; width: number; height: number };

/** The window's client rect of each range painted under the highlight `name`. */
async function highlightRects(win: Page, name: string): Promise<Box[]> {
  return win.evaluate((n) => {
    const registry = (globalThis as unknown as { CSS: { highlights: Map<string, Iterable<Range>> } }).CSS.highlights;
    return [...(registry.get(n) ?? [])].map((r) => {
      const b = r.getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    });
  }, name);
}

/**
 * How much of `rect` (inset past a match frame's border) differs sharply from its own median luminance, read from the
 * window's real pixels. A word drawn through the tint leaves its glyphs' pixels apart from the fill; a solid box leaves
 * none.
 */
async function contrastingShare(app: ElectronApplication, rect: Box): Promise<number> {
  return app.evaluate(async ({ BrowserWindow }, r) => {
    const inset = 3;
    const area = { x: Math.round(r.x + inset), y: Math.round(r.y + inset), width: Math.round(r.width - inset * 2), height: Math.round(r.height - inset * 2) };
    const image = await BrowserWindow.getAllWindows()[0]!.webContents.capturePage(area);
    const bitmap = image.toBitmap();
    const lum: number[] = [];
    for (let i = 0; i + 3 < bitmap.length; i += 4) lum.push(0.0722 * bitmap[i]! + 0.7152 * bitmap[i + 1]! + 0.2126 * bitmap[i + 2]!);
    if (lum.length === 0) return 0;
    const median = [...lum].sort((a, b) => a - b)[Math.floor(lum.length / 2)]!;
    return lum.filter((l) => Math.abs(l - median) > 64).length / lum.length;
  }, rect);
}

/** How far inside the view each side edge of page 1 lies, in px: negative while that edge is out of view. */
async function pageEdges(win: Page, id: string): Promise<{ left: number; right: number; overflow: number }> {
  return win.evaluate((panel) => {
    const view = document.querySelector<HTMLElement>(`[data-testid="preview-pdf-${panel}"]`)!;
    const page = view.querySelector('.preview-pdf__page')!.getBoundingClientRect();
    const from = view.getBoundingClientRect().left;
    return { left: page.left - from, right: from + view.clientWidth - page.right, overflow: page.width - view.clientWidth };
  }, id);
}

/** Zoom in until page 1 is wider than the view, then reach each side edge, and the gap beside it, by arrow key. */
async function reachBothEdges(win: Page, id: string, layout: 'single' | 'two' | 'wrap'): Promise<void> {
  await win.getByTestId(`pdf-layout-${layout}-${id}`).click();
  await expect
    .poll(
      async () => {
        const { overflow } = await pageEdges(win, id);
        if (overflow <= 100) await win.getByTestId(`pdf-zoom-in-${id}`).click();
        return overflow;
      },
      { timeout: 10_000, message: `${layout}: the page is wider than the view` },
    )
    .toBeGreaterThan(100);
  await win.getByTestId(`preview-pdf-${id}`).focus();
  for (const [key, edge] of [['ArrowLeft', 'left'], ['ArrowRight', 'right']] as const) {
    await expect
      .poll(
        async () => {
          for (let i = 0; i < 10; i += 1) await win.keyboard.press(key);
          return (await pageEdges(win, id))[edge];
        },
        { timeout: 10_000, message: `${layout}: ${key} reaches the page's ${edge} edge` },
      )
      .toBeGreaterThan(10);
  }
}

test('a PDF Find match, current or not, is tinted with its word still readable through it (#850), and a zoomed page scrolls to both edges in each layout (#926)', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  const win = shared!.win;
  const id = await openPdfPreview(win, 'two-matches.pdf');
  const bar = await find(win, id, 'long');
  await expect(bar.getByTestId('find-count')).toHaveText('1 of 2', { timeout: 10_000 });

  await expect.poll(async () => (await highlightRects(win, 'throng-preview-match')).length, { timeout: 10_000 }).toBe(2);
  const [current] = await highlightRects(win, 'throng-preview-match-current');
  expect(current, 'the current match is painted').toBeDefined();
  const other = (await highlightRects(win, 'throng-preview-match')).find((r) => Math.abs(r.y - current!.y) > 4);
  expect(other, 'the other match is painted').toBeDefined();
  // The glyphs of "long" cover a good part of the word's box; a solid fill leaves next to nothing apart from the fill.
  await expect.poll(() => contrastingShare(shared!.app, current!), { timeout: 10_000, message: 'the current match shows its word' }).toBeGreaterThan(0.05);
  await expect.poll(() => contrastingShare(shared!.app, other!), { timeout: 10_000, message: 'the other match shows its word' }).toBeGreaterThan(0.05);
  await win.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  // The control: with Find closed the same boxes hold the bare word, which the sampler must see.
  await expect.poll(() => contrastingShare(shared!.app, current!), { timeout: 10_000, message: 'the sampler sees the bare word' }).toBeGreaterThan(0.05);

  await test.step('zoomed wider than the panel, a page scrolls to both its edges in each layout (#926)', async () => {
    // One page, so its right edge is the content's in each layout. Single Page last: the next PDF opens in the last layout.
    const page = await openPdfPreview(win, 'one-page.pdf');
    for (const layout of ['wrap', 'two', 'single'] as const) await reachBothEdges(win, page, layout);
  });
});

/**
 * Every match outline on screen sits on a match that is on screen, and every match on screen has its outline: a frame
 * left where a match was, or drawn from text that is not on screen, is a stray mark.
 */
async function frameAgreement(win: Page, id: string): Promise<{ frames: number; stray: number; missing: number }> {
  return win.evaluate((panel) => {
    const view = document.querySelector(`[data-testid="preview-pdf-${panel}"]`)!.getBoundingClientRect();
    const onScreen = (r: DOMRect): boolean => r.width > 0 && r.bottom > view.top + 1 && r.top < view.bottom - 1 && r.right > view.left && r.left < view.right;
    const frames = [...document.querySelectorAll(`[data-testid="preview-match-frames-${panel}"] .preview-match-frame`)]
      .map((el) => el.getBoundingClientRect())
      .filter(onScreen);
    const registry = (globalThis as unknown as { CSS: { highlights: Map<string, Iterable<Range>> } }).CSS.highlights;
    const words = [...(registry.get('throng-preview-match') ?? [])]
      .filter((r) => !r.collapsed && r.startContainer.isConnected && (r.startContainer.parentElement?.checkVisibility({ visibilityProperty: true }) ?? false))
      .flatMap((r) => [...r.getClientRects()])
      .filter(onScreen);
    const same = (a: DOMRect, b: DOMRect): boolean => Math.abs(a.left - b.left) < 2 && Math.abs(a.top - b.top) < 2 && Math.abs(a.width - b.width) < 2;
    return {
      frames: frames.length,
      stray: frames.filter((f) => !words.some((w) => same(f, w))).length,
      missing: words.filter((w) => !frames.some((f) => same(f, w))).length,
    };
  }, id);
}

/**
 * Set the main window's content height, past a maximise (which ignores a resize), and wait for the renderer to take it.
 * Returns the call that puts the window back as it was.
 */
async function setWindowHeight(app: ElectronApplication, win: Page, height: number): Promise<() => Promise<void>> {
  const innerWidth = await win.evaluate(() => window.innerWidth);
  // The size is read before the unmaximise, which on macOS can restore an earlier frame, and the width is held where it
  // was: only the height is the test's variable.
  const original = await app.evaluate(({ BrowserWindow }, h) => {
    const bw = BrowserWindow.getAllWindows()[0]!;
    const maximized = bw.isMaximized();
    const size = bw.getContentSize();
    if (maximized) bw.unmaximize();
    bw.setContentSize(size[0]!, h);
    return { maximized, size };
  }, height);
  // macOS animates an unmaximise, and a size set while it runs is overwritten when it ends: set it again until it holds.
  await expect
    .poll(
      () =>
        app.evaluate(({ BrowserWindow }, o) => {
          const bw = BrowserWindow.getAllWindows()[0]!;
          const [w, ch] = bw.getContentSize();
          if (w !== o.w || ch !== o.h) bw.setContentSize(o.w, o.h);
          return `${w}x${ch}`;
        }, { w: original.size[0]!, h: height }),
      { timeout: 10_000, message: `the window never took a ${original.size[0]}x${height} content size` },
    )
    .toBe(`${original.size[0]}x${height}`);
  await expect.poll(() => win.evaluate(() => `${window.innerWidth}x${window.innerHeight}`), { timeout: 10_000 }).toBe(`${innerWidth}x${height}`);
  // On both hosted macOS runners the Explorer's tree was gone after this resize even with the width held (run
  // 49251072367), so the caller opens what it needs first. What the window holds afterwards is printed on every run.
  console.log(`[setWindowHeight] ${await win.evaluate(() => {
    const tree = document.querySelector('[data-testid="file-explorer-tree"]');
    const r = tree?.getBoundingClientRect();
    return `window ${window.innerWidth}x${window.innerHeight}, tree ${r === undefined ? 'absent' : `${r.width}x${r.height}`}`;
  })}, content ${JSON.stringify(original)}`);
  return async () => {
    await app.evaluate(({ BrowserWindow }, o) => {
      const bw = BrowserWindow.getAllWindows()[0]!;
      bw.setContentSize(o.size[0]!, o.size[1]!);
      if (o.maximized) bw.maximize();
    }, original);
  };
}

/**
 * With less than a pixel of the current match, page 4's, showing above the pages' bottom edge, the panel's body, which
 * holds the pages' own scroller, has nothing to scroll. An outline is never thinner than its border, so the sliver of
 * one cut there once stood past the body's edge: the body took a scrollbar of its own, which narrowed the pages.
 *
 * Sampled a frame at a time inside the page: that scrollbar refits the pages and moves the match off the edge again.
 */
async function bodyNeverScrolls(win: Page, id: string): Promise<void> {
  const pages = win.getByTestId(`preview-pdf-${id}`);
  // Fitted, the pages have no horizontal scrollbar of their own between them and the body's edge. Pressed by event: in
  // a narrow panel the find bar lies over it.
  await win.getByTestId(`pdf-fit-${id}`).dispatchEvent('click');
  await expect.poll(() => pages.evaluate((el) => el.scrollWidth - el.clientWidth), { timeout: 5_000 }).toBe(0);
  const seen = await win.evaluate(async (panel) => {
    const el = document.querySelector<HTMLElement>(`[data-testid="preview-pdf-${panel}"]`)!;
    const body = document.querySelector<HTMLElement>(`[data-testid="preview-body-${panel}"]`)!;
    const widths = new Set<number>();
    let slivers = 0;
    for (let frame = 0; frame < 120 && slivers < 10; frame += 1) {
      const current = document.querySelector(`[data-testid="preview-match-frames-${panel}"] .preview-match-frame--current`)?.getBoundingClientRect();
      const showing = current === undefined ? null : el.getBoundingClientRect().top + el.clientHeight - current.top;
      if (showing === null) el.querySelector('[data-pdf-page="4"]')!.scrollIntoView({ block: 'start' });
      else if (showing > 0 && showing <= 1) slivers += 1;
      else el.scrollTop += Math.floor(-showing) + 1;
      // Two frames: the outlines are drawn in the one after the scroll.
      for (let n = 0; n < 2; n += 1) {
        await new Promise((r) => requestAnimationFrame(r));
        widths.add(body.clientWidth);
      }
    }
    return { slivers, widths: [...widths] };
  }, id);
  expect(seen.widths, 'the body keeps its width, never giving some to a scrollbar').toHaveLength(1);
  expect(seen.slivers, 'a sliver of the current match stood at the bottom edge of the pages').toBeGreaterThan(0);
}

async function strayOutlines(win: Page, id: string): Promise<void> {
  const bar = await find(win, id, 'needle');
  await expect(bar.getByTestId('find-count')).toHaveText(`1 of ${NEEDLE_PAGES}`, { timeout: 20_000 });
  const scroller = win.getByTestId(`preview-pdf-${id}`);
  // A match is on screen at every step, so an agreement over no outline at all does not count.
  const agreed = async (what: string): Promise<void> => {
    await expect
      .poll(
        async () => {
          const seen = await frameAgreement(win, id);
          return seen.frames === 0 ? 'no match outlined on screen' : seen;
        },
        { timeout: 5_000, message: `the outlines agree with the matches ${what}` },
      )
      .toMatchObject({ stray: 0, missing: 0 });
  };
  await agreed('at the first match');

  // Previous from the first match reaches the last page, far from anything drawn: counted at once, outlined once drawn.
  await bar.getByTestId('find-previous').click();
  await expect(bar.getByTestId('find-count')).toHaveText(`${NEEDLE_PAGES} of ${NEEDLE_PAGES}`);
  await agreed('after Previous to the last page');
  await expect(win.locator(`[data-testid="preview-match-frames-${id}"] .preview-match-frame--current`)).toBeInViewport();
  await bar.getByTestId('find-next').click();
  await expect(bar.getByTestId('find-count')).toHaveText(`1 of ${NEEDLE_PAGES}`);
  await agreed('after Next round to the first page');

  for (let n = 0; n < 4; n += 1) await bar.getByTestId('find-next').click();
  await expect(bar.getByTestId('find-count')).toHaveText(`5 of ${NEEDLE_PAGES}`);
  await agreed('after Next across pages');

  await bar.getByTestId('find-previous').click();
  await expect(bar.getByTestId('find-count')).toHaveText(`4 of ${NEEDLE_PAGES}`);
  await agreed('after Previous');

  // A short scroll within the pages already painted, then one far enough to bring other pages in, then back.
  await scroller.evaluate((el) => el.scrollBy(0, 150));
  await agreed('after a short scroll');
  // Far past the paint margin, to the top of a page, whose match is near its top; then back past the margin.
  const toPage = (n: number): Promise<void> => scroller.evaluate((el, page) => el.querySelector(`[data-pdf-page="${page}"]`)!.scrollIntoView({ block: 'start' }), n);
  await toPage(14);
  await agreed('after a long scroll');
  await toPage(9);
  await agreed('after scrolling back');
  await bodyNeverScrolls(win, id);

  await win.keyboard.press('Escape');
  await expect(bar).toBeHidden();
  await expect(win.locator(`[data-testid="preview-match-frames-${id}"] .preview-match-frame`), 'closing Find removes every outline').toHaveCount(0);
}

type WriteMode = 'truncate' | 'in-place' | 'replace';

/**
 * Rewrite `path` as a document build does, in one of the three ways builds write: truncated and written in two parts a
 * moment apart; written over the old bytes in two parts and only then cut to length; or written beside it and renamed
 * over it.
 */
async function regenerate(path: string, text: string, mode: WriteMode): Promise<void> {
  const half = Math.floor(text.length / 2);
  const pause = (): Promise<void> => new Promise((r) => setTimeout(r, 250));
  if (mode === 'replace') {
    writeFileSync(`${path}.part`, text);
    renameSync(`${path}.part`, path);
    return;
  }
  const fd = openSync(path, mode === 'truncate' ? 'w' : 'r+');
  try {
    writeSync(fd, text.slice(0, half), 0);
    await pause();
    writeSync(fd, text.slice(half), half);
    if (mode === 'in-place') {
      await pause();
      ftruncateSync(fd, Buffer.byteLength(text));
    }
  } finally {
    closeSync(fd);
  }
}

/** From now on, record each page whose canvas is drawn again (a drawing sets the canvas's size). */
async function trackRedraws(win: Page, id: string): Promise<void> {
  await win.getByTestId(`pdf-pages-${id}`).evaluate((el) => {
    const g = window as unknown as { __pdfRedrawn?: Set<string>; __pdfRedrawWatch?: MutationObserver };
    g.__pdfRedrawWatch?.disconnect();
    const redrawn = new Set<string>();
    g.__pdfRedrawn = redrawn;
    g.__pdfRedrawWatch = new MutationObserver((records) => {
      for (const r of records) redrawn.add((r.target as HTMLElement).closest<HTMLElement>('[data-pdf-page]')?.dataset.pdfPage ?? '');
    });
    g.__pdfRedrawWatch.observe(el, { subtree: true, attributes: true, attributeFilter: ['width', 'height'] });
  });
}

/** Page `n`'s canvas: blank, drawn since {@link trackRedraws}, or still holding a drawing from before it. */
async function drawingOf(win: Page, id: string, n: number): Promise<'blank' | 'redrawn' | 'from before'> {
  return win.getByTestId(`pdf-pages-${id}`).evaluate((el, page) => {
    const canvas = el.querySelector(`[data-pdf-page="${page}"] canvas`) as HTMLCanvasElement | null;
    if (canvas === null || canvas.width === 0) return 'blank';
    return (window as unknown as { __pdfRedrawn: Set<string> }).__pdfRedrawn.has(String(page)) ? 'redrawn' : 'from before';
  }, n);
}

/** Page `n`'s text as it is laid out over the drawing: empty while the page is not near the view. */
const textOfPage = (win: Page, id: string, n: number): Promise<string> =>
  win.getByTestId(`pdf-text-${id}-${n}`).evaluate((el) => (el.textContent ?? '').replace(/\s+/g, ''));

test('a PDF regenerated on disk reloads as the file now is: its page count and its pages, nothing of the last revision (#853)', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  const win = shared!.win;
  const path = join(root, 'rebuilt.pdf');
  const id = await openPdfPreview(win, 'rebuilt.pdf');
  const pages = win.getByTestId(`pdf-pages-${id}`).locator('[data-pdf-page]');
  await expect(pages).toHaveCount(3);
  await win.getByTestId(`preview-pdf-${id}`).evaluate((el) => el.scrollBy(0, 500));

  // One revision for each way a build writes. The page count grows, shrinks under a query Find holds, and grows again.
  const revisions = [
    ['Bravo', 5, 'truncate', false],
    ['Charlie', 2, 'in-place', true],
    ['Delta', 4, 'replace', false],
  ] as const;
  let last = 'Alpha';
  for (const [word, count, mode, holdQuery] of revisions) {
    const held = holdQuery ? await find(win, id, 'page') : null;
    await trackRedraws(win, id);
    await regenerate(path, linesPdf(Array.from({ length: count }, (_, i) => [`${word} page ${i + 1}`])), mode);
    await expect(pages, `the ${word} revision's page count (${mode})`).toHaveCount(count, { timeout: 15_000 });
    if (held !== null) {
      await expect(held.getByTestId('find-count'), `Find counts the ${word} revision (${mode})`).toHaveText(new RegExp(` of ${count}$`), { timeout: 15_000 });
      await win.keyboard.press('Escape');
      await expect(held).toBeHidden();
    }
    // Each page in turn brought into view draws this revision: nothing on screen is a drawing from before the reload.
    for (let n = 1; n <= count; n += 1) {
      await pages.nth(n - 1).scrollIntoViewIfNeeded();
      await expect.poll(() => drawingOf(win, id, n), { timeout: 15_000, message: `page ${n} of the ${word} revision (${mode})` }).toBe('redrawn');
      await expect.poll(() => textOfPage(win, id, n), { timeout: 15_000, message: `page ${n}'s text in the ${word} revision (${mode})` }).toBe(`${word}page${n}`);
    }
    // Find reads the whole document: this revision's word once a page, and none of the last one's.
    const bar = await find(win, id, word);
    await expect(bar.getByTestId('find-count'), `the ${word} revision (${mode}) has its word once a page`).toHaveText(new RegExp(` of ${count}$`), { timeout: 15_000 });
    await bar.getByTestId('find-input').fill(last);
    await expect(bar.getByTestId('find-count'), `nothing of the ${last} revision is found`).toHaveText('No results');
    last = word;
    await win.keyboard.press('Escape');
    await expect(bar).toBeHidden();
  }
});

/*
 * Last in the file: it shrinks the window, and on a 1024 px display (the hosted macOS runners) any resize lets the
 * Explorer fold to its rail, which it does below about 1,060 px; restoring the size does not bring the tree back, and
 * a later test that opens its PDF from the tree could not (run 49256353765).
 */
test('PDF Find leaves no stray match outline after Next, Previous or a scroll (#851)', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  const win = shared!.win;
  /*
   * A view shorter than a page, as a macOS runner's window gives: a match on a page whose text is not laid out yet has
   * no place on the page until it is, so a step that only centres the page leaves the match, near the page's top,
   * above the view. Each page here is 792px at Actual size, its match about 93px down. The PDF is opened from the tree
   * before the window shrinks.
   */
  const id = await openPdfPreview(win, 'needles.pdf');
  const restoreWindow = await setWindowHeight(shared!.app, win, 600);
  try {
    await strayOutlines(win, id);
  } finally {
    await restoreWindow();
  }
});
