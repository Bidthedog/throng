/**
 * #922, #923, #924 — projects load without holding a window, and a load long enough to notice shows on its row without
 * moving anything.
 *
 * Layer: E2E — the row's box is the engine's layout, and a hold is shared by UI main (which delivers every window's
 * input) and the renderer, which only a running app has both of. The rules behind the figures (one watch per loaded
 * project, work in slices, a toggle that does not wait for its save) are proved at the lower layers.
 *
 * The figures are asserted against a 100 ms ceiling, which means nothing on a contended or non-reference host
 * (`helpers/sla.ts`), so that half is skipped there and the missing number recorded. It takes in what
 * `terminal-activation-cost.e2e.ts` measured on its own: a tab of four terminals, against 250 ms.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { runApp, reloadWindow, settle, mkdtempSync, tmpdir, cleanupTemp } from './harness.js';
import { expectWithinSla, noteSlaNotMeasured, slaMeasurable } from './helpers/sla.js';

/** A real large project: 15,000 folders below the root, most of its files in them. */
const FOLDERS = 15_000;
const FILES_PER_FOLDER = 4;
const CEILING_MS = 100;
const REQUIREMENT = '#922 (no window stops answering for longer than 100 ms)';

function writeLargeProject(root: string): void {
  for (let made = 0; made < FOLDERS; made += 1) {
    const dir = join(root, `pkg${Math.floor(made / 50)}`, `mod${made % 50}`);
    mkdirSync(dir, { recursive: true });
    for (let f = 0; f < FILES_PER_FOLDER; f += 1) writeFileSync(join(dir, `file${f}.ts`), `export const x = ${f};\n`);
  }
  const code = Array.from({ length: 8000 }, (_, i) => `export function fn${i}(a: number): string { return \`\${a}-${i}\`; }`);
  writeFileSync(join(root, 'one.ts'), code.join('\n'));
  writeFileSync(join(root, 'two.ts'), code.join('\n'));
  const sections = Array.from(
    { length: 1500 },
    (_, i) => `## Heading ${i}\n\nSome **bold** text with \`code\` and [a link](./x${i}.md).\n\n- one\n- two\n\n\`\`\`ts\nconst a${i} = ${i};\n\`\`\`\n`,
  );
  writeFileSync(join(root, 'long.md'), sections.join('\n'));
  writeFileSync(join(root, 'other.md'), sections.join('\n'));
}

interface Seeded {
  large: string;
  small: string;
  category: string;
}

/** Two projects with real layouts, among 50 projects in 5 categories. */
async function seed(win: Page, base: string): Promise<Seeded> {
  return win.evaluate(async (dir) => {
    const invoke = async <T>(method: string, params: unknown): Promise<T> => {
      const answer = await window.throng!.invoke(method, params);
      if (!answer.ok) throw new Error(`${method}: ${JSON.stringify(answer.error)}`);
      return answer.result as T;
    };
    const create = async (name: string, folder: string): Promise<string> =>
      (await invoke<{ project: { id: string } }>('projects.create', { name, colour: '#3fb950', rootFolder: `${dir}/${folder}` })).project.id;
    const large = await create('Large', 'large');
    const small = await create('Small', 'small');
    const categories: string[] = [];
    for (let c = 0; c < 4; c += 1) {
      categories.push((await invoke<{ category: { id: string } }>('projects.categories.create', { name: `Category ${c}` })).category.id);
    }
    const ids = [large, small];
    for (let i = 0; i < 48; i += 1) {
      const id = await create(`Project ${i}`, `p${i}`);
      ids.push(id);
      await invoke('projects.move', { id, categoryId: categories[i % 4], orderedIds: ids });
    }
    const panel = (id: string, project: string, kind: string, config: unknown): unknown => ({ type: 'panel', id, originProjectId: project, title: id, kind, config });
    const split = (orientation: string, children: unknown[]): unknown => ({ type: 'split', orientation, sizes: children.map(() => 1 / children.length), children });
    const save = (project: string, root: unknown): Promise<unknown> =>
      invoke('workspace.save', { projectId: project, layout: { projectId: project, schemaVersion: 3, activeTabId: `tab-${project}`, tabs: [{ id: `tab-${project}`, title: 'Work', root }] } });
    const shell = { flavourId: 'bash' };
    const work = split('row', [
      split('column', [panel('large-t1', large, 'terminal', shell), panel('large-t2', large, 'terminal', shell)]),
      split('column', [panel('large-e1', large, 'editor', { filePath: `${dir}/large/one.ts` }), panel('large-e2', large, 'editor', { filePath: `${dir}/large/two.ts` })]),
      panel('large-p1', large, 'preview', { filePath: `${dir}/large/long.md` }),
    ]);
    const shells = split('row', [1, 2, 3, 4].map((n) => panel(`large-s${n}`, large, 'terminal', shell)));
    const reading = split('row', [panel('large-e3', large, 'editor', { filePath: `${dir}/large/one.ts` }), panel('large-p2', large, 'preview', { filePath: `${dir}/large/other.md` })]);
    await invoke('workspace.save', { projectId: large, layout: { projectId: large, schemaVersion: 3, activeTabId: 'large-work', tabs: [
      { id: 'large-work', title: 'Work', root: work },
      { id: 'large-shells', title: 'Shells', root: shells },
      { id: 'large-reading', title: 'Reading', root: reading },
    ] } });
    await save(small, split('row', [panel('small-t1', small, 'terminal', shell), panel('small-e1', small, 'editor', { filePath: `${dir}/small/a.ts` })]));
    return { large, small, category: categories[0]! };
  }, base.replace(/\\/g, '/'));
}

/** Hold every layout load in UI main until the answer is let go, as a slow daemon would. */
async function holdLayoutLoads(app: ElectronApplication): Promise<() => Promise<void>> {
  await app.evaluate(({ ipcMain }) => {
    const g = globalThis as unknown as { __letGo?: () => void };
    const channel = 'throng:rpc';
    const real = (ipcMain as unknown as { _invokeHandlers: Map<string, (...a: unknown[]) => unknown> })._invokeHandlers.get(channel)!;
    const gate = new Promise<void>((resolve) => (g.__letGo = resolve));
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, async (event, method: unknown, params: unknown) => {
      if (method === 'workspace.load') await gate;
      return real(event, method, params);
    });
  });
  return () => app.evaluate(() => (globalThis as unknown as { __letGo: () => void }).__letGo());
}

/** Where every project row, and each thing in it but its second line's own content, stands. */
async function listGeometry(win: Page): Promise<string> {
  return win.evaluate(() =>
    JSON.stringify([...document.querySelectorAll('.project-item')].map((row) =>
      [row, ...row.querySelectorAll('.project-item__name, .project-item__labels > :last-child, .project-item__controls')].map((el, i) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        // The second line's width is its content's own; its place and height are the row's.
        return i === 0 || el.matches('.project-item__name') ? [x, y, width, height] : [x, y, height];
      }))));
}

/** A load long enough to notice shows on its row and moves nothing, and a change made meanwhile is there on return. */
async function progressMovesNothing(): Promise<void> {
  const base = mkdtempSync(join(tmpdir(), 'throng-load-row-'));
  for (const folder of ['large', 'small']) mkdirSync(join(base, folder));
  try {
    await runApp(async (app, win) => {
      await settle(win);
      const ids = await seed(win, base);
      await reloadWindow(win);
      await settle(win);
      const pane = win.getByTestId('workspace-pane');
      await win.getByTestId(`project-switch-${ids.small}`).click();
      await expect(pane).toHaveAttribute('data-project', ids.small);
      await expect(win.getByTestId(`project-load-${ids.small}`)).toHaveCount(0);

      const letGo = await holdLayoutLoads(app);
      await win.getByTestId(`project-switch-${ids.large}`).click();
      const progress = win.getByTestId(`project-load-${ids.large}`);
      await expect(progress).toContainText('Restoring tabs…');
      const during = await listGeometry(win);
      await letGo();
      await expect(pane).toHaveAttribute('data-project', ids.large);
      await expect(progress).toHaveCount(0);
      expect(await listGeometry(win), 'the list moved when progress came or went').toBe(during);

      writeFileSync(join(base, 'small', 'made-while-away.txt'), 'x');
      await win.getByTestId(`project-switch-${ids.small}`).click();
      await expect(win.getByTestId('file-explorer-pane').getByText('made-while-away.txt')).toBeVisible();
    });
  } finally {
    cleanupTemp(base);
  }
}

/** Work split too finely never holds the window and takes for ever, so how long the long preview takes is judged too. */
const PREVIEW_MS = 4000;

/** Held as long as a person holds a button. With no time between them, the press and the release are handled as one task. */
const PRESS = { delay: 80 };

/** The longest hold of UI main and of the renderer while `act` runs and its work settles. */
async function longestHolds(app: ElectronApplication, win: Page, what: string, act: () => Promise<void>, settleMs: number): Promise<{ main: number; renderer: number }> {
  await win.evaluate(() => {
    const g = globalThis as unknown as { __tasks: number[]; __observer?: PerformanceObserver };
    g.__observer?.disconnect();
    g.__tasks = [];
    g.__observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) g.__tasks.push(entry.duration);
    });
    g.__observer.observe({ entryTypes: ['longtask'] });
  });
  await app.evaluate(() => {
    const g = globalThis as unknown as { __holds: number[]; __beat?: ReturnType<typeof setInterval> };
    clearInterval(g.__beat);
    g.__holds = [];
    let last = performance.now();
    g.__beat = setInterval(() => {
      const now = performance.now();
      g.__holds.push(now - last);
      last = now;
    }, 5);
  });
  await act();
  // sleep-justified: MEASUREMENT WINDOW, not a sync point — the panels, the folder watch and the preview must finish their work inside the recording.
  await win.waitForTimeout(settleMs);
  const holds = await app.evaluate(() => {
    const g = globalThis as unknown as { __holds: number[]; __beat?: ReturnType<typeof setInterval> };
    clearInterval(g.__beat);
    return g.__holds;
  });
  const tasks = await win.evaluate(() => (globalThis as unknown as { __tasks: number[] }).__tasks);
  const longest = { main: Math.round(Math.max(0, ...holds)), renderer: Math.round(Math.max(0, ...tasks)) };
  console.log(`[responsiveness] ${what}: UI main held ${longest.main}ms, renderer held ${longest.renderer}ms`);
  return longest;
}

test('loading a project moves nothing in the list and never holds a window', { tag: ['@extended', '@terminal', '@reserve:layout'] }, async () => {
  test.setTimeout(240_000);
  await progressMovesNothing();
  if (!slaMeasurable(test.info())) {
    noteSlaNotMeasured(test.info(), { what: 'the longest hold while a large project opens', requirement: REQUIREMENT, observed: 'not run (body skipped)' });
    return;
  }
  const base = mkdtempSync(join(tmpdir(), 'throng-responsive-'));
  mkdirSync(join(base, 'large'));
  mkdirSync(join(base, 'small'));
  writeLargeProject(join(base, 'large'));
  writeFileSync(join(base, 'small', 'a.ts'), 'export const a = 1;\n');
  try {
    await runApp(async (app, win) => {
      await settle(win);
      const ids = await seed(win, base);
      await reloadWindow(win);
      await settle(win);
      const show = async (id: string): Promise<void> => {
        await win.getByTestId(`project-switch-${id}`).click(PRESS);
        await expect(win.getByTestId('workspace-pane')).toHaveAttribute('data-project', id);
      };
      const tab = async (n: number, panel: string): Promise<void> => {
        await win.getByTestId('tab-strip').locator('.tab-chip').nth(n).click(PRESS);
        await expect(win.getByTestId(`panel-body-${panel}`)).toBeVisible();
      };
      const header = win.getByTestId(`category-header-${ids.category}`);
      let previewShownMs = 0;
      const openLarge = async (): Promise<void> => {
        const clicked = Date.now();
        await show(ids.large);
        await win.waitForFunction(() => {
          const el = document.querySelector<HTMLElement>('.preview-markdown');
          return el !== null && el.childNodes.length > 0 && el.style.opacity !== '0';
        }, undefined, { polling: 100, timeout: 30_000 });
        previewShownMs = Date.now() - clicked;
      };
      const steps: [string, () => Promise<void>, number][] = [
        ['open a small project', () => show(ids.small), 3000],
        ['open the large project', openLarge, 5000],
        ['switch to the small project', () => show(ids.small), 3000],
        ['switch back to the large project', () => show(ids.large), 6000],
        ['show a tab of four terminals', () => tab(1, 'large-s4'), 2500],
        ['show a tab with another long preview', () => tab(2, 'large-p2'), 3000],
        ['return to the four terminals', () => tab(1, 'large-s4'), 2500],
        ['collapse a category', () => header.click(PRESS), 1500],
        ['expand a category', () => header.click(PRESS), 1500],
      ];
      const measured: [string, { main: number; renderer: number }][] = [];
      for (const [what, act, settleMs] of steps) measured.push([what, await longestHolds(app, win, what, act, settleMs)]);
      // Every figure is printed before any is judged. The first step warms the window's lazy chunks and is not judged.
      console.log(`[responsiveness] the long preview was on screen ${previewShownMs}ms after its project was clicked`);
      expectWithinSla(test.info(), { what: 'the long preview to appear', requirement: REQUIREMENT, elapsedMs: previewShownMs, budgetMs: PREVIEW_MS });
      for (const [what, held] of measured.slice(1)) {
        expectWithinSla(test.info(), { what: `UI main's longest hold: ${what}`, requirement: REQUIREMENT, elapsedMs: held.main, budgetMs: CEILING_MS });
        expectWithinSla(test.info(), { what: `the renderer's longest hold: ${what}`, requirement: REQUIREMENT, elapsedMs: held.renderer, budgetMs: CEILING_MS });
      }
    });
  } finally {
    cleanupTemp(base);
  }
});
