/**
 * 074 — the four media preview types in the real engine: each opens from Files & Folders into its own panel type
 * (FR-001, FR-016: every one ships Throng Preview), and each type's hostile fixture runs nothing, requests nothing
 * off the machine, opens no window and does not navigate (FR-090, SC-002).
 *
 * ══ WHY THIS IS AN E2E ══
 *
 * The lower layers pin what throng HANDS the engine: the picture wrapper (`picture-blocks.test.ts`), the HTML
 * sanitiser's output (`html-sanitise.test.ts`), the PDF body against a fake PDF.js (`pdf-preview.test.ts`), the
 * request policy row by row and the CSP string (`renderer-csp.test.ts`). None of them can say what Chromium DID:
 * jsdom decodes no image, runs no SVG in image mode, honours no `sandbox` or CSP and starts no PDF.js worker. Only
 * the running renderer under the real CSP and the real main-process filter can show that a page in the sandboxed
 * frame loaded its stylesheet and nothing else, that the `srcdoc` frame loads under `frame-src`, and that the PDF
 * worker starts.
 *
 * ══ WHAT IS RECORDED ══
 *
 * As in `preview-hostile.e2e.ts`: requests in MAIN on `onCompleted` / `onErrorOccurred` (the app's own filter keeps
 * `onBeforeRequest`), attempted navigations (`will-navigate`, `will-frame-navigate`), new windows, dialogs and page
 * errors. Each absence has a fence: the hostile HTML page's relative stylesheet is requested through the protocol,
 * which proves the recorder sees this frame's loads at all.
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { openApp, createProject, cleanupTemp, geom, HOST_OS, pressAction, type OpenApp } from './harness.js';

/**
 * The app's primary modifier for input sent through Electron's own input path: macOS binds Cmd where the others bind
 * Ctrl (070 FR-029), so a chord sent with Ctrl there reaches nothing. Playwright's own keyboard says `ControlOrMeta`.
 */
const PRIMARY = HOST_OS === 'macos' ? ('meta' as const) : ('control' as const);
import { byTitle } from './helpers/titles.js';
import { longPdf } from './helpers/media-fixtures.js';

const FIXTURES = fileURLToPath(new URL('../fixtures/preview/', import.meta.url));
const RENDERER_DIR_URL = pathToFileURL(fileURLToPath(new URL('../../dist/renderer', import.meta.url))).href.toLowerCase();

interface Recorded {
  url: string;
  outcome: string;
}
interface Recorder {
  requests: Recorded[];
  navigations: string[];
  windows: number;
}

/** 074 FR-104 — the type a preview of `file` is titled with. */
const PREVIEW_TYPE: Record<string, string> = { png: 'Image', jpg: 'Image', gif: 'Image', svg: 'SVG', pdf: 'PDF', html: 'HTML', htm: 'HTML', md: 'Markdown', mmd: 'Mermaid' };
const previewType = (file: string): string => PREVIEW_TYPE[file.slice(file.lastIndexOf('.') + 1).toLowerCase()] ?? '';

let shared: OpenApp | undefined;
let root = '';

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'throng-preview-media-'));
  for (const name of ['picture.png', 'polyglot.png', 'hostile.svg', 'pages-3.pdf', 'hostile.pdf', 'hostile.html', 'hostile-style.css']) {
    cpSync(join(FIXTURES, name), join(root, name));
  }
  writeFileSync(join(root, 'pages-40.pdf'), longPdf(40));
  // 074 convergence T082 — FR-090: the hostile SVG as a ```svg fence and as an embedded picture in a Markdown document.
  const hostileSvg = readFileSync(join(FIXTURES, 'hostile.svg'), 'utf8');
  writeFileSync(join(root, 'hostile-fence.md'), `# Fence\n\n\`\`\`svg\n${hostileSvg}\n\`\`\`\n\n![embedded](hostile.svg)\n`);
  shared = await openApp({ markdownOpensIn: 'editor' });
  await createProject(shared.win, 'PreviewMedia', root);
  await installRecorder(shared.app);
});

test.afterAll(async () => {
  await shared?.close();
  if (root) cleanupTemp(root);
});

async function installRecorder(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ session, webContents, app: electronApp }) => {
    const g = globalThis as unknown as { __mediaE2E?: Recorder };
    g.__mediaE2E = { requests: [], navigations: [], windows: 0 };
    const rec = g.__mediaE2E;
    const filter = { urls: ['<all_urls>'] };
    session.defaultSession.webRequest.onCompleted(filter, (d) => {
      if (d.webContentsId !== undefined) rec.requests.push({ url: d.url, outcome: `completed ${d.statusCode}` });
    });
    session.defaultSession.webRequest.onErrorOccurred(filter, (d) => {
      if (d.webContentsId !== undefined) rec.requests.push({ url: d.url, outcome: d.error });
    });
    for (const wc of webContents.getAllWebContents()) {
      wc.on('will-navigate', (e) => rec.navigations.push(e.url));
      wc.on('will-frame-navigate', (e) => {
        // A plain click on a link in the HTML page navigates the frame to the follow route, which answers 204
        // and is never committed (research R6); anything else is a navigation.
        if (!e.url.startsWith('throng-preview://follow/')) rec.navigations.push(e.url);
      });
    }
    electronApp.on('browser-window-created', () => {
      rec.windows += 1;
    });
  });
}

async function recorded(app: ElectronApplication): Promise<Recorder> {
  return app.evaluate(() => {
    const g = globalThis as unknown as { __mediaE2E: Recorder };
    return { requests: [...g.__mediaE2E.requests], navigations: [...g.__mediaE2E.navigations], windows: g.__mediaE2E.windows };
  });
}

function allowed(url: string): boolean {
  const u = url.toLowerCase();
  return u.startsWith('throng-preview:') || u.startsWith(`${RENDERER_DIR_URL}/`) || u.startsWith('blob:') || u.startsWith('data:');
}

/**
 * App zoom back to 1, and the Explorer it folded back too, before the next test in this app reaches for the tree. At app
 * zoom 1.33 the window is under the Explorer's auto-collapse width, and the pane restores itself on widening — but only
 * to a width that holds it (`app.tsx`'s width coordinator). macOS runners have a 1024px display, so the window opens
 * 1024px wide: the Explorer shows there only because opening the project revealed it, and a reveal holds until the next
 * width change. The zoom is one, so at 1 the pane stays a rail (measured at 1024×740 locally; at 1280 it comes back).
 * Show it again, as a reader would.
 */
async function restoreAppZoom(app: ElectronApplication, win: Page): Promise<void> {
  const contentWidth = await app.evaluate(({ BrowserWindow }) => {
    const bw = BrowserWindow.getAllWindows()[0]!;
    bw.webContents.setZoomFactor(1);
    return bw.getContentSize()[0]!;
  });
  // setZoomFactor returns before the relayout: until the page is as wide as the window again, the pane still shows
  // the last zoom's state (shown at 0.9), which the coordinator then collapses at 1.
  await expect.poll(() => win.evaluate(() => window.innerWidth), { timeout: 10_000 }).toBe(contentWidth);
  // The width coordinator runs from a ResizeObserver, whose callback lands before the next frame's paint: two frames
  // after the relayout, the pane is in its settled state — restored in a wide window, a rail in a narrow one.
  await win.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const show = win.getByTestId('pane-show-right');
  if (await show.isVisible()) await show.click();
  await expect(win.getByTestId('pane-hide-right')).toBeVisible({ timeout: 10_000 });
  await expect(
    win.getByTestId('file-explorer-tree').getByText('picture.png', { exact: true }),
    'the Explorer came back after app zoom returned to 1',
  ).toBeVisible({ timeout: 10_000 });
}

/**
 * Close every preview the earlier tests in this app left open. On a macOS runner's 1024px window, the eight they leave
 * squeeze a new preview to its placeholder, which draws no body (measured at 1024×740: the HTML page had no link to
 * click). The ✕ may be clipped from a squeezed header, so it is pressed by its event; a header too narrow for it draws
 * none at all (067 FR-069b), and then the header menu's row closes the preview.
 */
async function closePreviews(win: Page): Promise<void> {
  const titles = win.locator('[data-testid^="panel-title-"]').filter({ hasText: / Preview$/ });
  /*
   * One at a time, reading what is open after each close. Closing one preview re-lays the others out (a header can
   * gain or lose its ✕, 067 FR-069b) and can close another with it, so a list read up front names panels and controls
   * that are gone by the time it reaches them: a macOS run waited 30 s on the ✕ of a panel already closed.
   */
  for (let round = 0; round < 20 && (await titles.count()) > 0; round++) {
    const testId = (await titles.first().getAttribute('data-testid')) ?? '';
    const id = testId.replace('panel-title-', '');
    const close = win.getByTestId(`panel-close-${id}`);
    if ((await close.count()) > 0) {
      await close.dispatchEvent('click', undefined, { timeout: 2_000 }).catch(() => undefined);
    } else {
      // 067 FR-069b — a header too narrow for its ✕ draws none; the header menu's row is the same action.
      await win.getByTestId(`panel-handle-${id}`).dispatchEvent('contextmenu', undefined, { timeout: 2_000 }).catch(() => undefined);
      await win
        .locator('[data-testid="menu-item-Destroy Panel"], [data-testid="menu-item-Close Panel"], [data-testid="menu-item-Remove Panel"]')
        .first()
        .click({ timeout: 2_000 })
        .catch(() => undefined);
    }
    await expect(win.getByTestId(testId)).toHaveCount(0, { timeout: 5_000 }).catch(() => undefined);
  }
  await expect(titles).toHaveCount(0, { timeout: 10_000 });
}

/** Click a file in the tree (it ships Open … in: Throng Preview), and return the preview panel's id by its title. */
async function previewFromTree(win: Page, file: string): Promise<string> {
  await win.getByTestId('file-explorer-tree').getByText(file, { exact: true }).click();
  const title = `${file} - ${previewType(file)} Preview`;
  const heading = win.locator('[data-testid^="panel-title-"]').filter({ hasText: new RegExp(`^${title.replace(/\./g, '\\.')}$`) }).first();
  // Attached, not visible: each type opens its own panel beside the last, and by the fourth the panels are ~160px
  // wide, so the header's controls leave a title no width at all (measured 2026-11-19). The title is the panel's id.
  await expect(heading).toBeAttached({ timeout: 10_000 });
  const testId = await heading.getAttribute('data-testid');
  if (!testId) throw new Error(`previewFromTree(${file}): no preview panel titled ${title}`);
  return testId.replace('panel-title-', '');
}

/**
 * Dismiss the hostile page's blocked-sources notice. The notices sit above the page and push it down; by the fourth
 * preview the panel is ~126px wide, where that notice wraps to 715px and leaves the page frame 0px tall (measured
 * 2026-12-07), so a frame assertion reads "hidden". Its own behaviour is not under test here.
 */
async function dismissBlockedSources(win: Page, html: string): Promise<void> {
  const notice = win.getByTestId(`preview-html-blocked-${html}`);
  await expect(notice).toBeVisible({ timeout: 15_000 });
  await notice.getByRole('button', { name: 'Dismiss' }).click();
  await expect(notice).toHaveCount(0);
}

test('an image, an SVG, a PDF and an HTML file each open from the tree into their own preview type', { tag: ['@core', '@editor', '@reserve:layout'] }, async () => {
  const win = shared!.win;

  const image = await previewFromTree(win, 'picture.png');
  const picture = win.getByTestId(`diagram-frame-${image}-diagram-0`).locator('svg[data-throng-picture] image');
  await expect(picture).toHaveAttribute('href', /^throng-preview:\/\/source\//, { timeout: 15_000 });
  await expect(win.getByTestId(`preview-status-readout-${image}`)).toContainText('4 × 2 pixels');
  // FR-031 (2026-11-19) — the picture's viewport fills its panel's body in the real layout; the fill rules once named
  // Mermaid alone, and an image's viewport sat at its 36px floor with the toolbar clipped (`diagram-declared-css.test.ts`).
  const viewport = await win.getByTestId(`diagram-frame-${image}-diagram-0`).locator('.preview-diagram-frame__viewport').boundingBox();
  const body = await win.getByTestId(`preview-image-${image}`).boundingBox();
  expect(viewport!.height).toBeGreaterThan(body!.height - 4);

  const svg = await previewFromTree(win, 'hostile.svg');
  await expect(win.getByTestId(`diagram-frame-${svg}-diagram-0`).locator('svg[data-throng-picture] image')).toHaveAttribute('href', /^blob:/, {
    timeout: 15_000,
  });

  const pdf = await previewFromTree(win, 'pages-3.pdf');
  await expect(win.getByTestId(`preview-pdf-${pdf}`).locator('canvas').first()).toBeVisible({ timeout: 20_000 });
  await expect(win.getByTestId(`preview-status-readout-${pdf}`)).toContainText('of 3');
  // FR-068a (2026-11-19) — the real PDF.js text layer lays page one's text over its canvas, to be selected; at 50% and
  // above only (FR-065e), and this panel fits the page well below that, so it is read at actual size.
  await win.getByTestId(`pdf-zoom-actual-${pdf}`).click();
  await expect(win.getByTestId(`pdf-text-${pdf}-1`)).toContainText('Page one', { timeout: 20_000 });

  const html = await previewFromTree(win, 'hostile.html');
  await dismissBlockedSources(win, html);
  await expect(win.getByTestId(`preview-html-frame-${html}`)).toBeVisible({ timeout: 15_000 });
  // FR-072 (2026-11-19) — the page's own linked stylesheet APPLIES, not merely gets requested: the `srcdoc` frame
  // inherits the renderer's CSP, so its `style-src` must admit the asset route (`renderer-csp.test.ts`).
  const page = win.frameLocator(`[data-testid="preview-html-frame-${html}"]`);
  await expect(page.locator('h1')).toHaveCSS('color', 'rgb(200, 0, 0)', { timeout: 15_000 });
  // FR-070 (2026-11-19) — the page is DRAWN, not merely parsed: a computed colour holds even for a document that was
  // never laid out, which is what a second navigation of the frame left (measured: every box 0 × 0, a blank panel).
  await expect.poll(async () => (await page.locator('h1').boundingBox())?.height ?? 0, { timeout: 10_000 }).toBeGreaterThan(0);
});

test('a long PDF zoomed in, scrolled to its end and fitted again has no pages wider than its panel, in each page layout', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  // 2026-11-19 — a horizontal scrollbar where every page fits: a page painted at a larger zoom and since left outside
  // the painted range kept that zoom's text layer, which PDF.js sizes itself, wider than the page.
  const win = shared!.win;
  const pdf = await previewFromTree(win, 'pages-40.pdf');
  const scroller = win.getByTestId(`preview-pdf-${pdf}`);
  // Text is laid out at 50% and above (FR-065e); this panel fits the page below that, so start from actual size.
  await win.getByTestId(`pdf-zoom-actual-${pdf}`).click();
  await expect(win.getByTestId(`pdf-text-${pdf}-1`)).toContainText('Page 1 of', { timeout: 20_000 });
  for (let i = 0; i < 4; i += 1) await win.getByTestId(`pdf-zoom-in-${pdf}`).click();
  await expect(win.getByTestId(`pdf-text-${pdf}-1`)).toContainText('Page 1 of', { timeout: 10_000 });
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(win.getByTestId(`pdf-text-${pdf}-40`)).toContainText('Page 40 of', { timeout: 10_000 });
  await win.getByTestId(`pdf-fit-${pdf}`).click();
  // macOS CI twice held a 27px overflow here for the whole wait, and Linux has not reproduced it (10/10 locally). So a
  // failure names what sticks out past the scroller, and by how much, for the next run to say where it comes from.
  try {
    await expect
      .poll(() => scroller.evaluate((el) => el.scrollWidth - el.clientWidth), { timeout: 10_000 })
      .toBeLessThanOrEqual(0);
  } catch (error) {
    const offenders = await scroller.evaluate((el) => {
      const edge = el.getBoundingClientRect().left + el.clientWidth;
      const out: string[] = [];
      for (const d of el.querySelectorAll<HTMLElement>('*')) {
        const over = d.getBoundingClientRect().right - edge;
        if (over > 0.5) out.push(`${d.tagName.toLowerCase()}.${d.className} ${d.dataset.pdfPage ?? d.dataset.testid ?? ''} +${Math.round(over)}px w=${Math.round(d.getBoundingClientRect().width)}`);
      }
      return { clientWidth: el.clientWidth, scrollWidth: el.scrollWidth, offenders: out.slice(0, 10) };
    });
    throw new Error(`${(error as Error).message}\nafter Fit, past the scroller's edge: ${JSON.stringify(offenders)}`, { cause: error });
  }

  // FR-062c — the layouts in a real layout: Two Pages puts pages 1 and 2 on one row and, fitted, still fits across;
  // Side by Side, zoomed out, holds more than one page to a row.
  const top = (n: number): Promise<number> => win.locator(`[data-testid="preview-pdf-${pdf}"] [data-pdf-page="${n}"]`).evaluate((el) => el.getBoundingClientRect().top);
  // A panel of a reader's width: this is the fourth panel in its tab (~114px), narrower than two pages at the 10% floor.
  await scroller.focus();
  await win.keyboard.press('Shift+Alt+Enter');
  await expect.poll(() => scroller.evaluate((el) => el.clientWidth), { timeout: 10_000 }).toBeGreaterThan(400);
  await win.getByTestId(`pdf-layout-two-${pdf}`).click();
  await expect.poll(async () => (await top(2)) - (await top(1)), { timeout: 10_000 }).toBe(0);
  expect(await top(3)).toBeGreaterThan(await top(1));
  await expect
    .poll(() => scroller.evaluate((el) => el.scrollWidth - el.clientWidth), { timeout: 10_000 })
    .toBeLessThanOrEqual(0);
  await win.getByTestId(`pdf-layout-wrap-${pdf}`).click();
  for (let i = 0; i < 6; i += 1) await win.getByTestId(`pdf-zoom-out-${pdf}`).click();
  await expect.poll(async () => (await top(2)) - (await top(1)), { timeout: 10_000 }).toBe(0);
  // Out of Focus Mode again, so the tree is back for the next test in this app.
  await scroller.focus();
  await win.keyboard.press('Shift+Alt+Enter');
  await expect(win.getByTestId('file-explorer-tree')).toBeVisible({ timeout: 10_000 });
});


test('a click inside an HTML page activates its panel undimmed, and the zoom chord, Ctrl+wheel and Ctrl+middle-click there zoom and reset the page, which fills its panel', { tag: ['@extended', '@editor', '@reserve:input'] }, async () => {
  // 2026-11-19 — the page is a sandboxed document of its own: nothing pressed or wheeled inside it reached the app,
  // so the panel did not activate on a click, and neither the panel zoom chord nor Ctrl+wheel zoomed it. Input is sent
  // through Electron's own input path (`sendInputEvent`), as a real keyboard and mouse are; Playwright's synthesised
  // input bypasses the main-process events the relay reads.
  const { app, win } = shared!;
  const html = await previewFromTree(win, 'hostile.html');
  const frame = win.getByTestId(`preview-html-frame-${html}`);
  await expect(frame).toBeVisible({ timeout: 15_000 });
  const host = win.locator(`[data-panel-host="${html}"]`);
  // Another panel active first, so the click is what activates this one.
  await win.locator('[data-panel-host]').filter({ hasNot: frame }).first().click({ position: { x: 5, y: 5 } });
  await expect(host).toHaveAttribute('data-active', 'false');
  const box = (await frame.boundingBox())!;
  await win.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(host).toHaveAttribute('data-active', 'true');
  // …and shows it as the foreground window's active panel, not dimmed: focus went into the page, not out of the window.
  await expect(host).toHaveAttribute('data-active-dimmed', 'false');

  const zoom = (): Promise<string | null> => host.getAttribute('data-zoom');
  const before = await zoom();
  await app.evaluate(({ BrowserWindow }, mod) => {
    const wc = BrowserWindow.getAllWindows()[0]!.webContents;
    wc.sendInputEvent({ type: 'keyDown', keyCode: '=', modifiers: [mod, 'alt'] });
    wc.sendInputEvent({ type: 'keyUp', keyCode: '=', modifiers: [mod, 'alt'] });
  }, PRIMARY);
  await expect.poll(zoom, { timeout: 10_000 }).not.toBe(before);
  const afterChord = await zoom();
  await app.evaluate(({ BrowserWindow }, pt) => {
    BrowserWindow.getAllWindows()[0]!.webContents.sendInputEvent({ type: 'mouseWheel', x: pt.x, y: pt.y, deltaX: 0, deltaY: 120, wheelTicksY: 1, canScroll: true, modifiers: [pt.mod] });
  }, { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), mod: PRIMARY });
  await expect.poll(zoom, { timeout: 10_000 }).not.toBe(afterChord);

  // FR-083 — zoomed, the frame still covers the whole space under the notice: its right edge is the body's.
  const edges = await frame.evaluate((f) => {
    const stage = f.parentElement!.getBoundingClientRect();
    const r = f.getBoundingClientRect();
    return { right: Math.abs(r.right - stage.right), bottom: Math.abs(r.bottom - stage.bottom) };
  });
  expect(edges.right).toBeLessThan(1.5);
  expect(edges.bottom).toBeLessThan(1.5);

  // A Ctrl+middle-click on the page, the reset gesture, puts the panel back as it was — and leaves the next test an
  // unzoomed page, which Playwright's own clicks into a frame need (they aim without the frame's scale).
  await app.evaluate(({ BrowserWindow }, pt) => {
    const wc = BrowserWindow.getAllWindows()[0]!.webContents;
    wc.sendInputEvent({ type: 'mouseDown', x: pt.x, y: pt.y, button: 'middle', clickCount: 1, modifiers: [pt.mod] });
    wc.sendInputEvent({ type: 'mouseUp', x: pt.x, y: pt.y, button: 'middle', clickCount: 1, modifiers: [pt.mod] });
  }, { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), mod: PRIMARY });
  await expect.poll(zoom, { timeout: 10_000 }).toBe(before);
});


test('a fitted SVG holds still at an app zoom whose rounding overflows it, and raises no scrollbar', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  // 2026-11-19 — measured: at app zoom 1.33 and 0.9 a fitted picture's stage overflowed its viewport by under a pixel,
  // both scrollbars appeared, the narrower viewport fitted smaller, the scrollbars went, and the picture refitted —
  // for as long as the panel was open. Only a real layout rounds, so only a real window shows it.
  const { app, win } = shared!;
  writeFileSync(join(root, 'wide.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000"><rect width="1600" height="1000" fill="#48c"/></svg>');
  await win.getByTestId('file-explorer-tree').getByText('wide.svg', { exact: true }).waitFor({ timeout: 10_000 });
  const id = await previewFromTree(win, 'wide.svg');
  const frame = win.locator(`[data-panel-host="${id}"] [data-testid^="diagram-frame-"]`).first();
  await frame.waitFor({ timeout: 15_000 });
  try {
    for (const factor of [1.33, 0.9]) {
      await app.evaluate(({ BrowserWindow }, f) => BrowserWindow.getAllWindows()[0]!.webContents.setZoomFactor(f), factor);
      // The zoom's relayout has settled — the viewport's outer box, which a scrollbar does not move — so a scale that
      // still changes in the sampling window below is the picture refitting itself, never the relayout.
      await geom(frame.locator('.preview-diagram-frame__viewport'));
      // The box can read still twice before the zoom's relayout even begins (setZoomFactor returns first). And at 1.33 the
      // 1280px window is 962 CSS px, under the Explorer's auto-collapse width (~1,060), so the Explorer folds to its rail
      // and the workspace widens: CI sampled that one refit as two scales about 2x apart (0.03125 then 0.066875, never
      // back). So wait for the picture's scale and its viewport's width AND height to hold together for 600 ms: the fit
      // takes the smaller of the two ratios, and the nightly on macOS (#740, run 46091386892) sampled one late refit, 0.0625
      // then 0.07125, while the width held and the height was still settling. A picture that refits without end never
      // holds, and fails here instead.
      await expect
        .poll(
          () =>
            frame.evaluate(async (f) => {
              const vp = f.querySelector('.preview-diagram-frame__viewport') as HTMLElement;
              const read = (): string => {
                const r = vp.getBoundingClientRect();
                return `${f.getAttribute('data-scale')} ${r.width}x${r.height}`;
              };
              const first = read();
              await new Promise((r) => setTimeout(r, 600));
              // Both macOS runners (run 49253192006) held a stale scale through this wait in a viewport that had stopped
              // moving, 0.156875 against the 0.210625 its 337 px width fits, and refitted within 100 ms of the sampling
              // below. A resize reaches the picture through a ResizeObserver, whose notes are delivered only when a frame
              // runs, so the second read also waits for two frames; the sampling logs how long those took.
              await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
              return !first.startsWith('null') && read() === first;
            }),
          { timeout: 10_000 },
        )
        .toBe(true);
      // Sampled over a window in which the viewport's outer box held still: a window in which the box moved is sampled
      // again, since a picture must follow its viewport, and a picture that refits without end inside a still box still
      // shows two states and fails.
      const { seen, trace } = await frame.evaluate(async (f) => {
        const vp = f.querySelector('.preview-diagram-frame__viewport') as HTMLElement;
        const box = (): string => { const r = vp.getBoundingClientRect(); return `${r.width}x${r.height}`; };
        const t0 = performance.now();
        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        const framesMs = Math.round(performance.now() - t0);
        // Each distinct state with when it was first seen, the viewport's inner and outer size and the window's width:
        // printed on every run, so a refit shows what moved with it.
        const trace: string[] = [];
        let states = new Set<string>();
        for (let attempt = 0; attempt < 10; attempt++) {
          states = new Set<string>();
          const from = box();
          let moved = false;
          for (let i = 0; i < 20; i++) {
            const state = `${f.getAttribute('data-scale')} ${vp.offsetWidth - vp.clientWidth}x${vp.offsetHeight - vp.clientHeight}`;
            if (!states.has(state)) trace.push(`${Math.round(performance.now() - t0)}ms ${state} inner ${vp.clientWidth}x${vp.clientHeight} box ${box()} window ${window.innerWidth}x${window.innerHeight}`);
            states.add(state);
            if (box() !== from) moved = true;
            await new Promise((r) => setTimeout(r, 40));
          }
          if (!moved && box() === from) break;
          trace.push(`${Math.round(performance.now() - t0)}ms box moved from ${from} to ${box()}, sampling again`);
        }
        return { seen: [...states], trace: [`two frames took ${framesMs}ms`, ...trace] };
      });
      console.log(`[fitted SVG] app zoom ${factor}: ${trace.join(' | ')}`);
      expect(seen, `app zoom ${factor}: one scale, no scrollbar`).toHaveLength(1);
      expect(seen[0], `app zoom ${factor}: no scrollbar`).toMatch(/ 0x0$/);
    }
  } finally {
    await restoreAppZoom(app, win);
  }
});

test('a zoomed SVG holds still at every step zoomed out from 100%, and the zoom reset returns it to its opening view', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  // 2026-11-20 — zoomed out from 100% at a fractional app zoom, a picture no larger than its viewport lost and regained
  // its scrollbars without end: the stage was sized from the measured viewport, whose whole-pixel width lags a
  // scrollbar by a frame and rounds past the real one. Measured at app zoom 1.33 and 0.9 with the picture sized so the
  // third step out lands on the viewport: 24 of 24 sizes juddered; at 1, 1.1 and 1.25, 0 of 36.
  const { app, win } = shared!;
  const path = join(root, 'a-zoomed.svg');
  const svgOf = (w: number, h: number): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#4a8"/></svg>`;
  writeFileSync(path, svgOf(10, 10));
  await win.getByTestId('file-explorer-tree').getByText('a-zoomed.svg', { exact: true }).waitFor({ timeout: 10_000 });
  const id = await previewFromTree(win, 'a-zoomed.svg');
  const frame = win.locator(`[data-panel-host="${id}"] [data-testid^="diagram-frame-"]`).first();
  await frame.waitFor({ timeout: 15_000 });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.setZoomFactor(1.33));
  try {
    await geom(frame.locator('.preview-diagram-frame__viewport'));
    const vp = await frame.evaluate((f) => (f.querySelector('.preview-diagram-frame__viewport') as HTMLElement).getBoundingClientRect().toJSON() as DOMRect);
    // Three steps out from 100% (×0.512) lands the picture on the viewport; the steps after it are inside it.
    const w = Math.round(vp.width / 0.512);
    const h = Math.round(vp.height / 0.512);
    writeFileSync(path, svgOf(w, h));
    await expect
      .poll(() => frame.evaluate((f) => f.querySelector('svg[data-throng-picture]')?.getAttribute('viewBox') ?? ''), { timeout: 10_000 })
      .toBe(`0 0 ${w} ${h}`);
    const opening = await frame.getAttribute('data-scale');
    await byTitle(frame, 'Zoom 100%').click();
    for (let step = 1; step <= 5; step++) {
      const from = await frame.getAttribute('data-scale');
      await byTitle(frame, 'Zoom out').click();
      await expect(frame).not.toHaveAttribute('data-scale', from!);
      const seen = await frame.evaluate(async (f) => {
        const v = f.querySelector('.preview-diagram-frame__viewport') as HTMLElement;
        const states = new Set<string>();
        for (let i = 0; i < 15; i++) {
          states.add(`${v.offsetWidth - v.clientWidth}x${v.offsetHeight - v.clientHeight}`);
          await new Promise((r) => setTimeout(r, 30));
        }
        return [...states];
      });
      expect(seen, `step ${step} out from 100%: the scrollbars hold still`).toHaveLength(1);
    }
    // FR-020a — the reset chord returns the opening view (Fit, for a picture larger than its panel), not 100%.
    await frame.locator('.preview-diagram-frame__viewport').focus();
    await win.keyboard.press('ControlOrMeta+Alt+0');
    await expect(frame).toHaveAttribute('data-mode', 'open');
    await expect(frame).toHaveAttribute('data-scale', opening!);
  } finally {
    await restoreAppZoom(app, win);
  }
});












test('the hostile image, SVG (as a file, a fence and an embed), PDF and HTML fixtures run nothing, fetch nothing off the machine and navigate nowhere', { tag: ['@extended', '@failure', '@reserve:runtime'] }, async () => {
  const { app, win } = shared!;
  const pageErrors: string[] = [];
  const dialogs: string[] = [];
  win.on('pageerror', (e) => pageErrors.push(e.message));
  win.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });

  await closePreviews(win);
  await previewFromTree(win, 'polyglot.png');
  await previewFromTree(win, 'hostile.svg');
  const pdf = await previewFromTree(win, 'hostile.pdf');
  await expect(win.getByTestId(`preview-pdf-${pdf}`)).toBeVisible({ timeout: 20_000 });
  const html = await previewFromTree(win, 'hostile.html');
  await expect(win.getByTestId(`preview-html-scripts-${html}`)).toBeVisible({ timeout: 15_000 });
  await dismissBlockedSources(win, html);
  // FR-090 — the same SVG drawn from a ```svg fence and from a Markdown image embed: both drawn as pictures.
  // A Markdown file opens in an editor: its preview comes from the editor's Preview button.
  await win.getByTestId('file-explorer-tree').getByText('hostile-fence.md', { exact: true }).click();
  await win.locator('[data-testid^="editor-preview-"]').last().click();
  const mdTitle = win.locator('[data-testid^="panel-title-"]').filter({ hasText: /^hostile-fence\.md - Markdown Preview$/ }).first();
  await expect(mdTitle).toBeAttached({ timeout: 10_000 });
  const md = ((await mdTitle.getAttribute('data-testid')) ?? '').replace('panel-title-', '');
  await expect(win.getByTestId(`preview-body-${md}`).locator('svg[data-throng-picture]')).toHaveCount(2, { timeout: 15_000 });

  // The fence: the page's own relative stylesheet was requested through the protocol.
  await expect
    .poll(async () => (await recorded(app)).requests.some((r) => /^throng-preview:\/\/asset\/.+hostile-style\.css\?rev=\d+$/i.test(r.url)), { timeout: 15_000 })
    .toBe(true);
  // A plain click on the page's remote link follows nothing.
  const frame = win.frameLocator(`[data-testid="preview-html-frame-${html}"]`);
  await frame.locator('a').first().click();

  const after = await recorded(app);
  expect(after.requests.filter((r) => !allowed(r.url)), 'only renderer assets, blob: and throng-preview: may be requested').toEqual([]);
  expect(after.navigations, 'a navigation was attempted').toEqual([]);
  expect(after.windows, 'a window was opened').toBe(0);
  expect(dialogs, 'a dialog was raised').toEqual([]);
  expect(pageErrors.filter((m) => /throngHostile/.test(m))).toEqual([]);
  const flags = await win.evaluate(() =>
    Object.keys(window).filter((k) => k.startsWith('__throngHostile')),
  );
  expect(flags, 'a hostile script ran in the renderer').toEqual([]);
  await expect(frame.locator('script, iframe, object, embed, base, meta[http-equiv="refresh"]')).toHaveCount(0);
});

/**
 * 082 FR-178 — the last zoom and page layout set in a PDF preview are kept for the user, in a file in the app's state folder
 * (not settings.json), and the next PDF that opens in a NEW preview starts there. A real app is the reason: that main wrote the
 * file, and that a fresh panel reads it back through the preload bridge, are facts about two processes.
 */
test('a PDF zoomed and set to two pages leaves the next PDF preview opening at that zoom and layout (FR-178)', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  const { win, app } = shared!;
  await closePreviews(win);

  const first = await previewFromTree(win, 'pages-3.pdf');
  await expect(win.getByTestId(`preview-pdf-${first}`).locator('canvas').first()).toBeVisible({ timeout: 20_000 });
  await win.getByTestId(`pdf-zoom-actual-${first}`).click();
  await win.getByTestId(`pdf-zoom-in-${first}`).click();
  await win.getByTestId(`pdf-layout-two-${first}`).click();
  await expect(win.getByTestId(`preview-status-readout-${first}`)).toContainText('125%');

  // Main wrote it, outside settings.json.
  const userData = await app.evaluate(({ app: electronApp }) => electronApp.getPath('userData'));
  const file = join(userData, 'remembered-views.json');
  await expect
    .poll(() => {
      try {
        return JSON.parse(readFileSync(file, 'utf8')).pdf;
      } catch {
        return null;
      }
    }, { timeout: 10_000 })
    .toEqual({ fit: false, scale: 1.25, layout: 'two' });

  // Closed, and another PDF opens in a NEW preview: it starts there.
  await closePreviews(win);
  const next = await previewFromTree(win, 'pages-40.pdf');
  expect(next).not.toBe(first);
  await expect(win.getByTestId(`preview-pdf-${next}`).locator('canvas').first()).toBeVisible({ timeout: 20_000 });
  await expect(win.getByTestId(`pdf-layout-two-${next}`)).toHaveAttribute('aria-pressed', 'true');
  await expect(win.getByTestId(`preview-status-readout-${next}`)).toContainText('125%');

  // Put the app's remembered view back where the other tests expect it.
  await win.getByTestId(`pdf-layout-single-${next}`).click();
  await win.getByTestId(`pdf-fit-${next}`).click();
});

/**
 * 082 FR-184 — a PDF preview's scroll belongs to a history entry for one file, never to the panel. Real layout is the reason: a
 * PDF's pages have height only in a real window, so where the scroller sits after a file swap cannot be seen in jsdom.
 */
test('a PDF opens at its top whatever the last one left, Back and Forward bring each file\'s own place back, and the file already shown opens at its top again (FR-184)', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  const { win } = shared!;
  await closePreviews(win);

  const id = await previewFromTree(win, 'pages-40.pdf');
  const scroller = win.getByTestId(`preview-pdf-${id}`);
  await expect(scroller.locator('canvas').first()).toBeVisible({ timeout: 20_000 });
  const top = (): Promise<number> => scroller.evaluate((el) => el.scrollTop);
  // Read 40 pages down.
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight / 2;
  });
  await expect.poll(top).toBeGreaterThan(500);
  const left = await top();

  // Another file, opened from the explorer into the same preview: at ITS top, not where this one was left.
  await win.getByTestId('file-explorer-tree').getByText('pages-3.pdf', { exact: true }).click();
  await expect(win.getByTestId(`preview-status-readout-${id}`)).toContainText('of 3', { timeout: 20_000 });
  await expect.poll(top, { message: 'a new file opens at its top' }).toBe(0);

  // Back and Forward by their chords, once the panel holds the keyboard again (an explorer click took it): Back returns to the
  // long file at the place its entry recorded, Forward to the short one.
  const step = async (action: 'navigate.back' | 'navigate.forward'): Promise<void> => {
    await win.getByTestId(`panel-handle-${id}`).click();
    await pressAction(win, action);
  };
  await step('navigate.back');
  await expect(win.getByTestId(`preview-status-readout-${id}`)).toContainText('of 40', { timeout: 20_000 });
  await expect.poll(top, { message: 'Back restores the place the entry recorded' }).toBeGreaterThan(left / 2);
  await step('navigate.forward');
  await expect(win.getByTestId(`preview-status-readout-${id}`)).toContainText('of 3', { timeout: 20_000 });
  await step('navigate.back');
  await expect(win.getByTestId(`preview-status-readout-${id}`)).toContainText('of 40', { timeout: 20_000 });

  // The long file opened again from the explorer is a new open, not a return: at its top, not where it was left.
  await win.getByTestId('file-explorer-tree').getByText('pages-40.pdf', { exact: true }).click();
  await expect(win.getByTestId(`preview-status-readout-${id}`)).toContainText('of 40', { timeout: 20_000 });
  await expect.poll(top, { message: 'a file opened again opens at its top' }).toBe(0);
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight / 2;
  });
  await expect.poll(top).toBeGreaterThan(left / 2);

  // The same file opened again from the explorer opens as a new file: at its top.
  await win.getByTestId('file-explorer-tree').getByText('pages-40.pdf', { exact: true }).click();
  await expect.poll(top, { message: 'the file already shown, opened again, opens at its top' }).toBe(0);
});
