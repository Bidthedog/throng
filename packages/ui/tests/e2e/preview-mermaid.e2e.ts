/**
 * 054 T068 — Mermaid diagrams in a real window: a ```mermaid fence in a Markdown preview draws a themed SVG
 * under the shipped dark theme, a standalone `.mmd` file draws through its own provider (MT-05 below), and a source that
 * does not parse shows the inline notice (FR-040, FR-042, FR-044, FR-046; research R5).
 *
 * ══ WHY THIS IS AN E2E (`@reserve:layout`) ══
 *
 * Everything around the drawing is pinned lower down, against a fake mermaid: the block registry and the
 * renderer's call order (`unit/block-renderers`, `unit/mermaid-renderer`), the SVG profile
 * (`unit/diagram-svg-sanitise`, `component/preview-diagram-hostile`), the frame and the notice
 * (`component/preview-diagram-frame`, `component/preview-diagram-block`) and the standalone body
 * (`component/preview-mermaid-standalone`). jsdom cannot lay out SVG, so none of them runs the real
 * library: whether mermaid 12, loaded through the lazy `diagram` chunk under the app's real CSP, actually
 * produces a drawing — and paints it in the theme's colours rather than its own light defaults — is only
 * visible in a running renderer.
 *
 * One shared app: nothing here is seeded before launch, and each test opens its own preview.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, type Page } from '@playwright/test';
import { openApp, createProject, firstPanelId, cleanupTemp, closePanelViaHeader, type OpenApp } from './harness.js';
import { byTitle } from './helpers/titles.js';

const FLOW = 'graph TD\n  Start[Begin here] --> Finish[Done]\n';

let shared: OpenApp | undefined;
let root = '';
let editorId = '';

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'throng-preview-mermaid-'));
  writeFileSync(join(root, 'diagram.md'), `# Diagram doc\n\n\`\`\`mermaid\n${FLOW}\`\`\`\n`);
  writeFileSync(join(root, 'flow.mmd'), FLOW);
  // 068 MT-01: a note whose diagrams and embeds sit BELOW its heading, reached through a vault link.
  // The maintainer's shape: a short head, the heading EARLY, and every diagram and embed BELOW it — so before they
  // draw the document is too short for the heading to reach the top, and a jump made then clamps and lands short.
  const head = '# Platform\n\n| | |\n|---|---|\n| **Status** | Draft |\n| **Owner** | Platform |\n\n## 1. Summary\n\nThe platform takes an order from checkout to delivery.\n\n- Checkout p99 under 400 ms\n- No lost orders\n\n';
  // Large real diagrams (the maintainer's fixture): they take real time to lay out and draw, as theirs do.
  const large = readFileSync(fileURLToPath(new URL('./fixtures/mermaid-order-platform.mmd', import.meta.url)), 'utf8');
  const fence = (_n: number): string => `\`\`\`mermaid\n${large}\n\`\`\`\n`;
  writeFileSync(join(root, 'sysctx.md'), `${head}## 2. System Context\n\n${fence(1)}\n${fence(2)}\n${fence(3)}\n![[flow.mmd|300]]\n\n![Flow](flow.mmd)\n\n![[missing.mmd]]\n`);
  writeFileSync(join(root, 'nav.md'), '# Nav\n\n[[sysctx#2. System Context]]\n');
  writeFileSync(join(root, 'broken.mmd'), 'graph TD\n  A -->\n');
  // MT-05: the maintainer's file, byte for byte, under a folder whose name has a space and capitals.
  mkdirSync(join(root, 'UPPER TEST'));
  copyFileSync(fileURLToPath(new URL('./fixtures/mermaid-order-platform.mmd', import.meta.url)), join(root, 'UPPER TEST', 'test.mmd'));
  shared = await openApp({ markdownOpensIn: 'editor' });
  await createProject(shared.win, 'PreviewMermaid', root);
  editorId = await firstPanelId(shared.win);
  await shared.win.getByTestId(`panel-type-select-${editorId}`).selectOption('editor');
  await shared.win.getByTestId(`panel-type-confirm-${editorId}`).click();
  await expect(shared.win.getByTestId(`editor-${editorId}`)).toBeVisible();
});

test.afterAll(async () => {
  await shared?.close();
  if (root) cleanupTemp(root);
});

/** Click a file in the tree into the editor, then open its preview from the status bar; the preview panel's id. */
async function previewFromEditor(win: Page, file: string, text: string): Promise<string> {
  await win.getByTestId('file-explorer-tree').getByText(file, { exact: true }).click();
  await expect(win.getByTestId(`editor-${editorId}`).locator('.cm-content')).toContainText(text, { timeout: 8000 });
  const button = win.getByTestId(`editor-preview-${editorId}`);
  await expect(button).toBeEnabled();
  // The button must take a press where it is drawn, as it does for a person. In an editor squeezed narrower than its
  // strip's controls, the button lies past the panel's edge: Playwright's click then scrolls the panel's overflow-hidden
  // wrap to reach it, and the strip's clip (#862) hides the part that overflowed, so the click times out on
  // "editor-panel-wrap intercepts pointer events". Fail on the cause instead, before the click.
  await expect
    .poll(
      () =>
        button.evaluate((b) => {
          const r = b.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return hit !== null && b.contains(hit);
        }),
      { timeout: 5000, message: `the editor's Preview button is not where a press lands: the editor panel is narrower than its status strip's controls` },
    )
    .toBe(true);
  await button.click();
  // 075 (2026-11-20) — under Last Active the button reuses the preview already open rather than adding one, so
  // the panel is found by its title (054 FR-005a: the full file name), whether it is new or reused.
  const title = `${file} - Markdown Preview`; // 054 FR-005a: the full file name; 074 FR-104: its type
  const titled = win
    .locator('[data-testid^="panel-title-"]')
    .filter({ hasText: new RegExp(`^${title.replace(/\./g, '\\.')}$`) })
    .first();
  await expect(titled).toBeAttached({ timeout: 8000 });
  const testId = await titled.getAttribute('data-testid');
  if (!testId) throw new Error(`previewFromEditor(${file}): no preview panel titled ${title}`);
  return testId.replace('panel-title-', '');
}

/**
 * Click a Mermaid file in the tree: its default open action ships as Preview (054 MT-04), so the click
 * itself opens the preview. Under Last Active a later file reuses the earlier Mermaid preview, so the
 * panel is found by its title rather than as a newly added body. Returns the panel's id.
 */
async function previewFromTree(win: Page, file: string): Promise<string> {
  await win.getByTestId('file-explorer-tree').getByText(file, { exact: true }).click();
  const title = `${file} - Mermaid Preview`; // 054 FR-005a: the full file name; 074 FR-104: its type
  const heading = win.locator('[data-testid^="panel-title-"]').filter({ hasText: new RegExp(`^${title.replace(/\./g, '\\.')}$`) }).first();
  // Attached, not visible: this only finds the panel's id. A panel squeezed beside an earlier preview in a small
  // window (a hosted macOS runner's) draws its title too narrow to count as visible; the callers assert what the
  // preview shows.
  await expect(heading).toBeAttached({ timeout: 8000 });
  const testId = await heading.getAttribute('data-testid');
  if (!testId) throw new Error(`previewFromTree(${file}): no preview panel titled ${title}`);
  return testId.replace('panel-title-', '');
}

/** A theme token as the renderer resolves it, in the `rgb(…)` form `getComputedStyle` reports. */
async function resolvedToken(win: Page, token: string): Promise<string> {
  return win.evaluate((name) => {
    const probe = document.createElement('span');
    probe.style.color = `var(--throng-colour-${name})`;
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, token);
}

test('a mermaid fence in a Markdown preview draws an SVG in the dark theme’s colours', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  const win = shared!.win;
  const id = await previewFromEditor(win, 'diagram.md', 'Diagram doc');
  const frame = win.getByTestId(`diagram-frame-${id}-diagram-0`);
  const svg = frame.locator('.preview-diagram-frame__layer svg').first();
  await expect(svg).toBeVisible({ timeout: 15_000 });
  await expect(svg).toContainText('Begin here');
  await expect(svg).toContainText('Done');
  // Its view controls are the frame's.
  await expect(byTitle(frame, 'Fit diagram')).toBeVisible();

  // Themed: a node is painted with the theme's surface token, never mermaid's own light default.
  const surface = await resolvedToken(win, 'surfaceActive');
  const nodeFill = await svg.locator('.node rect, .node polygon, .node path').first().evaluate((el) => getComputedStyle(el).fill);
  expect(nodeFill).toBe(surface);
  expect(nodeFill).not.toBe('rgb(236, 236, 255)');
});

test('MT-05: a large real-world flowchart in a folder with a space and capitals previews as a drawing', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  const win = shared!.win;
  await win.getByTestId('file-explorer-tree').getByTestId('tree-twisty-UPPER TEST').click(); // the name only selects (#121)
  const id = await previewFromTree(win, 'test.mmd');
  await expect(win.getByTestId(`preview-mermaid-${id}`)).toBeVisible();
  const svg = win.getByTestId(`diagram-frame-${id}-diagram-0`).locator('.preview-diagram-frame__layer svg').first();
  await expect(svg).toBeVisible({ timeout: 15_000 });
  // Mermaid wraps a label at the node's width, and where it wraps depends on the runner's fonts: a wrapped
  // "Catalog Service" is two <tspan>s whose text joins with no space ("CatalogService" on hosted Linux).
  await expect(svg).toContainText(/Catalog\s*Service/);
  await expect(win.getByTestId(`preview-mermaid-notice-${id}`)).toHaveCount(0);
  // Close the panel this test added. Left open, it is a third panel beside the editor and the Markdown preview, and in a
  // hosted macOS runner's small window it squeezes the editor narrower than its status strip's controls, which puts the
  // Preview button the next test presses past the panel's edge.
  await closePanelViaHeader(win, id);
  await expect(win.getByTestId(`panel-handle-${id}`)).toHaveCount(0);
});

test('MT-01: a followed #heading below drawing diagrams ends at the top of the body once they have drawn', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  const win = shared!.win;
  const id = await previewFromEditor(win, 'nav.md', 'Nav');
  const body = win.getByTestId(`preview-body-${id}`);
  await body.locator('a').first().click({ modifiers: ['ControlOrMeta'] }); // the note's one link: [[sysctx#2. System Context]]
  const heading = body.locator('h2', { hasText: 'System Context' });
  await expect(heading).toBeVisible({ timeout: 10_000 });
  // Every diagram has drawn: three fences and two embeds.
  for (let n = 0; n < 5; n += 1) await expect(win.getByTestId(`diagram-frame-${id}-diagram-${n}`).locator('.preview-diagram-frame__layer svg').first()).toBeVisible({ timeout: 15_000 });
  const offset = (): Promise<number> => win.evaluate(
    ([bodyId]) => {
      const host = document.querySelector(`[data-testid="${bodyId}"]`)!;
      const h = [...host.querySelectorAll('h2')].find((el) => el.textContent?.includes('System Context'))!;
      return h.getBoundingClientRect().top - host.getBoundingClientRect().top;
    },
    [`preview-body-${id}`],
  );
  // Let layout from the late draws settle, then measure; the numbers are printed on every run.
  const samples: number[] = [];
  for (let n = 0; n < 15; n += 1) {
    await win.evaluate(() => new Promise<void>((done) => setTimeout(done, 200)));
    samples.push(await offset());
  }
  const measured = samples[samples.length - 1]!;
  console.log(`MT-01 heading offset from the body's top, every 200ms after the last diagram drew: ${samples.map((s) => s.toFixed(1)).join(' ')} px`);
  expect(Math.abs(measured)).toBeLessThanOrEqual(2);
});

test('a Mermaid source that does not parse shows the shared banner instead of a drawing', { tag: ['@extended', '@editor', '@reserve:layout'] }, async () => {
  const win = shared!.win;
  const id = await previewFromTree(win, 'broken.mmd');
  const notice = win.getByTestId(`preview-mermaid-notice-${id}`);
  await expect(notice).toBeVisible({ timeout: 15_000 });
  await expect(notice).toContainText('This diagram could not be drawn');
  // Never drawn, so there is no last good diagram to keep beneath it.
  await expect(win.getByTestId(`diagram-frame-${id}-diagram-0`)).toHaveCount(0);
});
