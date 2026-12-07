import { TEST_SHELL } from './harness.js';
import { mkdtempSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { cleanupTemp, createProject, firstPanelId, NATIVE_WINDOW_CONTROLS, openApp, runTypedCommand, TERMINAL_OUTPUT_TIMEOUT_MS } from './harness.js';
import type { OpenApp } from './harness.js';
import { MONITOR_CHORD, closeMonitorWindow, monitorWindowPage, openMonitorWindow, openProjectsList, pressEscapeToClose, drillInto } from './helpers/monitor-window.js';
import { expectWithinSla, noteSlaNotMeasured, slaMeasurable } from './helpers/sla.js';

/**
 * The Resource Monitor in real windows (055): the status-bar totals (US1), the monitor window and its
 * drill-down (US2, FR-081), and the cost of having it open (SC-003).
 *
 * Layer: E2E, because each claim is about a real process tree and a real window — the figures come from
 * the OS, the busy loop is a real `node.exe` under a real shell under a real ConPTY, and "no input waits"
 * is Chromium's own event timing. Everything the figures are MADE of (roll-up, bands, ordering, estimates)
 * is pinned below this layer in core unit and component tests; this holds only what cannot be composed
 * there. One app is shared by the file (serial): a project, one terminal.
 *
 * Run it: `npx playwright test packages/ui/tests/e2e/resource-monitor.e2e.ts --workers=1`
 */
test.describe.configure({ mode: 'serial' });

let h: OpenApp;
let root: string;
let panelId: string;

const term = (win: Page): Locator => win.getByTestId(`terminal-${panelId}`);

/** A sum the shell works out, so seeing the answer proves the shell ran it. The answer is 42 in every use. */
const arithmetic = (sum: string): [string, { echoed: string; output: string }] => {
  const command = process.platform === 'win32' ? `set /a ${sum}` : `echo $((${sum}))`;
  return [command, { echoed: command, output: '42' }];
};

/** A "12.3%"-shaped figure as a number. Under 100, so no digit grouping can be in the way. */
const percent = (text: string): number => Number.parseFloat(text.replace(',', '.').replace(/[^\d.]/g, ''));

async function cpuFigure(win: Page): Promise<number> {
  return percent(await win.getByTestId('status-resources-cpu').innerText());
}

test.beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'throng-resmon-'));
  h = await openApp();
  const { win } = h;
  await createProject(win, 'Monitor', root);
  panelId = await firstPanelId(win);
  await win.getByTestId(`panel-type-select-${panelId}`).selectOption('terminal');
  await win.getByTestId(`panel-type-form-${panelId}`).getByTestId('terminal-flavour').selectOption(TEST_SHELL);
  const confirm = win.getByTestId(`panel-type-confirm-${panelId}`);
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(term(win)).toBeVisible();
  // A live shell, proved by an answer the command line itself does not contain.
  await runTypedCommand(win, term(win), ...arithmetic('40+2'));
});

test.afterAll(async () => {
  await h.close();
  cleanupTemp(root);
});

test('the status bar shows numeric CPU and memory within 5 s, and a busy loop in a terminal raises CPU', { tag: ['@core', '@window', '@reserve:process'] }, async () => {
  const { win } = h;
  const cpu = win.getByTestId('status-resources-cpu');
  const memory = win.getByTestId('status-resources-memory');
  await expect(cpu).toHaveText(/\d/, { timeout: 5000 });
  await expect(memory).toHaveText(/\d/, { timeout: 5000 });

  // not-a-clock: 100 bounds a percentage-of-machine figure to a valid reading, not a duration.
  // Let a reading or two settle so "before" is the idle shell, not the first sample's noise.
  await expect.poll(() => cpuFigure(win), { timeout: 10_000 }).toBeLessThan(100);
  // The idle figure is the lowest of three intervals' readings, not one. A single reading taken during startup's own work
  // read 30% on the hosted Macs (3 cores), and the loop's third of the machine then had to clear a bar a spike set (070).
  const idle: number[] = [];
  await expect
    .poll(
      async () => {
        idle.push(await cpuFigure(win));
        return idle.length;
      },
      { intervals: [1000], timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(6);
  const before = Math.min(...idle);

  // One core spinning is 100 / logicalProcessors percent of the machine; half of that is unmistakable.
  const cores = cpus().length;
  const floor = Math.max(before + 50 / cores, 0.5);

  await runTypedCommand(win, term(win), 'node -e "for(;;){}"', { echoed: 'for(;;)', output: 'for(;;)' });
  // "Within two intervals" at the shipped 2 s is 4 s; the first reading after a spawn is a rate from one
  // sample, so allow for the interval to elapse twice and then some on a loaded machine.
  await expect.poll(() => cpuFigure(win), { timeout: 20_000, message: `CPU stayed under ${floor}% with a busy loop running` }).toBeGreaterThan(floor);

  // End the loop so the later tests measure a quiet machine.
  await term(win).click();
  await win.keyboard.press('Control+C');
  await expect.poll(() => cpuFigure(win), { timeout: 20_000 }).toBeLessThan(floor);
});

/** The node's own figure plus its children's rolled figures must be its rolled figure (SC-006). */
type Value = number | { kind: string };
interface Node {
  id: string;
  label: string;
  own: Record<string, Value>;
  rolled: Record<string, Value>;
  children: Node[];
}

function rollUpMismatches(node: Node, out: string[] = []): string[] {
  for (const metric of ['cpu', 'memory', 'gpu', 'ioRead', 'ioWrite']) {
    const own = node.own[metric];
    const rolled = node.rolled[metric];
    const parts = node.children.map((c) => c.rolled[metric]);
    if (typeof own !== 'number' || typeof rolled !== 'number' || !parts.every((p) => typeof p === 'number')) continue;
    const sum = (own as number) + (parts as number[]).reduce((a, b) => a + b, 0);
    if (Math.abs(sum - rolled) > Math.max(1e-6, Math.abs(rolled) * 1e-9)) {
      out.push(`${node.id} ${metric}: rolled ${rolled} !== own + children ${sum}`);
    }
  }
  for (const c of node.children) rollUpMismatches(c, out);
  return out;
}

test('Ctrl+Shift+Alt+Y opens the monitor window on the components alone; Projects to the busy process is five clicks from the status bar, every level adds up, and Esc closes it', { tag: ['@extended', '@window', '@reserve:layout'] }, async () => {
  const { app, win } = h;

  // A process to find: an idle node under the terminal's shell.
  await runTypedCommand(win, term(win), 'node -e "setInterval(function(){},1000)"', { echoed: 'setInterval', output: 'setInterval' });

  // The chord opens it as a window of its own, with the first reading in (FR-051, FR-081).
  const monitor = await openMonitorWindow(app, () => win.keyboard.press(MONITOR_CHORD));
  // Esc closes it (FR-052).
  await pressEscapeToClose(monitor);
  await expect.poll(() => monitorWindowPage(app), { timeout: 15_000 }).toBeNull();

  // SC-005: click 1 — the status-bar item.
  const mon = await openMonitorWindow(app, () => win.getByTestId('status-resources').click());

  // The first view is the four components only (FR-103); no project is listed at the top.
  const components = mon.getByTestId('breakdown-section-components');
  await expect(components).toBeVisible();
  await expect(components.locator('[role="treeitem"][data-testid^="breakdown-row-c:"]')).toHaveCount(4);
  await expect(mon.locator('[data-testid^="breakdown-row-p:"]')).toHaveCount(0);

  // Clicks 2 to 5 (double-clicks, FR-096 — a row has no drill-down button): Projects, the project, its
  // tab, its panel. FR-103 put the projects one level down, so this is one more than SC-005's four.
  await mon.getByTestId('breakdown-row-c:projects').dblclick();
  await drillInto(mon, 'p:', 't:', 'Monitor');
  await drillInto(mon, 't:', 'n:');
  await drillInto(mon, 'n:', 'x:');

  // Five clicks in, the panel's processes are listed: the shell and the node under it.
  // A process row shows its friendly name (FR-020): node.exe reads "Node".
  // Matched on the NAME span: a row's text is its name run straight into its figures ("Node0.1%…"), so a
  // word boundary after the name never matches on the row as a whole.
  const nodeRow = mon.locator('[data-testid^="breakdown-row-x:"]').filter({ has: mon.locator('.breakdown-row__name', { hasText: /^Node$/ }) }).first();
  await expect(nodeRow).toBeVisible({ timeout: 15_000 });
  await expect(mon.getByTestId('breadcrumb')).toContainText('Monitor');

  // The right column describes what a single click selects (FR-096, FR-097): its bars and its line graphs,
  // and there is no treemap or stacked chart anywhere in the window.
  await nodeRow.click();
  await expect(mon.getByTestId('detail-name')).toHaveText('Node');
  await expect(mon.getByTestId('share-bars')).toBeVisible();
  await expect(mon.getByTestId('line-graphs')).toBeVisible();
  await expect(mon.locator('.treemap, [data-testid^="treemap-"], [data-testid="chart-pane"]')).toHaveCount(0);

  // SC-006, on a real hierarchy: a second subscription takes one frame as the app produced it.
  const frame = await mon.evaluate(
    () =>
      new Promise<{ hierarchy: unknown }>((resolve) => {
        const api = (window as unknown as { throng: { resources: { subscribeDetail: () => Promise<{ subscriptionId: number }>; unsubscribeDetail: (id: number) => Promise<void>; onDetail: (cb: (f: { hierarchy: unknown }) => void) => () => void } } }).throng.resources;
        let id: number | null = null;
        let off: () => void = () => {};
        off = api.onDetail((f) => {
          off();
          if (id !== null) void api.unsubscribeDetail(id);
          resolve(f);
        });
        void api.subscribeDetail().then((s) => {
          id = s.subscriptionId;
        });
      }),
  );
  expect(rollUpMismatches(frame.hierarchy as Node)).toEqual([]);

  // Esc closes the window again.
  await pressEscapeToClose(mon);
  await expect.poll(() => monitorWindowPage(app), { timeout: 15_000 }).toBeNull();

  await term(win).click();
  await win.keyboard.press('Control+C');
});

/** Echo latencies for `n` keystrokes into `terminal`, each from the page's own keydown to the glyph's paint. */
async function echoLatencies(win: Page, terminal: Locator, n: number): Promise<number[]> {
  await terminal.click();
  await win.evaluate(() => {
    const w = window as unknown as { __echo?: { down: number[]; seen: { at: number; count: number }[]; stop: () => void } };
    const host = document.querySelector('.xterm-rows') ?? document.body;
    const count = (): number => (host.textContent?.match(/x/g) ?? []).length;
    const state = { down: [] as number[], seen: [] as { at: number; count: number }[], stop: () => {} };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'x') state.down.push(performance.now());
    };
    const mo = new MutationObserver(() => state.seen.push({ at: performance.now(), count: count() }));
    mo.observe(host, { subtree: true, childList: true, characterData: true });
    document.addEventListener('keydown', onKey, true);
    state.stop = () => {
      mo.disconnect();
      document.removeEventListener('keydown', onKey, true);
    };
    w.__echo = state;
  });
  for (let i = 0; i < n; i += 1) {
    await win.keyboard.press('x');
    // One keystroke's echo is over before the next is sent: the claim is per keystroke, not throughput.
    await win.waitForFunction(
      (want) => (window as unknown as { __echo: { seen: { count: number }[] } }).__echo.seen.some((s) => s.count >= want),
      i + 1,
      { timeout: TERMINAL_OUTPUT_TIMEOUT_MS },
    );
  }
  const result = await win.evaluate(() => {
    const w = window as unknown as { __echo: { down: number[]; seen: { at: number; count: number }[]; stop: () => void } };
    w.__echo.stop();
    return { down: w.__echo.down, seen: w.__echo.seen };
  });
  // Erase what was typed.
  await win.keyboard.press('Control+C');
  return result.down.map((d, i) => {
    const echo = result.seen.find((s) => s.at >= d && s.count >= i + 1);
    return echo === undefined ? Number.NaN : echo.at - d;
  });
}

const median = (xs: number[]): number => {
  const s = xs.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? Number.NaN;
};

// Playwright rejects a first argument that is not an object pattern, at collection: the file would not load.
// eslint-disable-next-line no-empty-pattern
test('having the monitor open does not slow typing: terminal echo is within 5% of its median with detail collection on, and no keystroke in the monitor waits over 50 ms', { tag: ['@extended', '@terminal', '@reserve:input'] }, async ({}, testInfo) => {
  const { win } = h;
  test.setTimeout(120_000);
  // Both claims here are 055 SC-003 ceilings, adjudicated only where slaMeasurable (helpers/sla.ts);
  // elsewhere the only assertion left is that an echo was observed, which the 60 echo round-trips and
  // 24 interleaved keystrokes would cost ~13 s to learn. Skip the body there and record the skip.
  if (!slaMeasurable(testInfo)) {
    noteSlaNotMeasured(testInfo, { what: 'terminal echo with detail collection on, and the longest keydown in the open monitor', requirement: '055 SC-003', observed: 'not run (body skipped)' });
    return;
  }

  // Baseline: the terminal's echo with nothing collecting beyond the status bar's totals.
  const baseline = median(await echoLatencies(win, term(win), 30));

  // Detail collection ON — the collector walking and describing every process each tick, frames flowing
  // to this window — with the terminal still the thing being typed into.
  await win.evaluate(async () => {
    const api = (window as unknown as { throng: { resources: { subscribeDetail: () => Promise<{ subscriptionId: number }> } } }).throng.resources;
    const { subscriptionId } = await api.subscribeDetail();
    (window as unknown as { __detailSub: number }).__detailSub = subscriptionId;
  });
  const withDetail = median(await echoLatencies(win, term(win), 30));
  await win.evaluate(async () => {
    const w = window as unknown as { __detailSub: number; throng: { resources: { unsubscribeDetail: (id: number) => Promise<void> } } };
    await w.throng.resources.unsubscribeDetail(w.__detailSub);
  });

  expect(Number.isNaN(baseline) || Number.isNaN(withDetail), 'an echo was never observed').toBe(false);
  expectWithinSla(testInfo, {
    what: 'median terminal echo with detail collection on, against its median with it off',
    requirement: '055 SC-003',
    // 5% over the baseline, as the success criterion says.
    elapsedMs: Math.round(withDetail * 100) / 100,
    budgetMs: Math.round(baseline * 1.05 * 100) / 100 + 0.01,
  });

  // With the monitor window itself open and frames arriving, typing in it must never wait over 50 ms:
  // Chromium's own event timing for the keydowns, which covers input delay, handlers and the next paint.
  const mon = await openMonitorWindow(h.app, () => win.keyboard.press(MONITOR_CHORD));
  await mon.evaluate(() => {
    const w = window as unknown as { __events: number[]; __eventObserver: PerformanceObserver };
    w.__events = [];
    w.__eventObserver = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (e.name === 'keydown') w.__events.push(e.duration);
    });
    w.__eventObserver.observe({ type: 'event', durationThreshold: 16, buffered: false } as PerformanceObserverInit);
    const f = window as unknown as { __frames: number; __framesOff: () => void; throng: { resources: { onDetail: (cb: () => void) => () => void } } };
    f.__frames = 0;
    f.__framesOff = f.throng.resources.onDetail(() => void (f.__frames += 1));
  });
  const frames = () => mon.evaluate(() => (window as unknown as { __frames: number }).__frames);
  await mon.getByTestId('monitor-filter').click();
  // Typing interleaved with real frame renders: every fourth keystroke waits for the next detail frame.
  for (let i = 0; i < 24; i += 1) {
    await mon.keyboard.type(i % 2 === 0 ? 'n' : 'o', { delay: 0 });
    if (i % 4 === 3) {
      const before = await frames();
      await mon.waitForFunction((n) => (window as unknown as { __frames: number }).__frames > n, before, { timeout: 10_000 });
    }
  }
  await mon.evaluate(() => (window as unknown as { __framesOff: () => void }).__framesOff());
  const longest = await mon.evaluate(() => {
    const w = window as unknown as { __events: number[]; __eventObserver: PerformanceObserver };
    w.__eventObserver.disconnect();
    return Math.max(0, ...w.__events);
  });
  if (slaMeasurable(testInfo)) {
    expectWithinSla(testInfo, { what: 'the longest keydown in the open monitor', requirement: '055 SC-003', elapsedMs: longest, budgetMs: 50 });
  } else {
    noteSlaNotMeasured(testInfo, { what: 'the longest keydown in the open monitor', requirement: '055 SC-003', observed: `${longest} ms` });
  }
  await pressEscapeToClose(mon);
  await expect.poll(() => monitorWindowPage(h.app), { timeout: 15_000 }).toBeNull();
});

/** The OS-level facts about the monitor window, read in UI main — the only place that knows them. */
async function monitorOsState(app: OpenApp['app']): Promise<{ onTop: boolean; bounds: { x: number; y: number; width: number; height: number }; mainBounds: { x: number; y: number; width: number; height: number } } | null> {
  return app.evaluate(({ BrowserWindow }) => {
    const all = BrowserWindow.getAllWindows();
    const monitor = all.find((w) => w.webContents.getURL().includes('monitor'));
    const main = all.find((w) => !w.webContents.getURL().includes('monitor') && !w.webContents.getURL().includes('prefs') && !w.webContents.getURL().includes('about') && !w.webContents.getURL().includes('sw='));
    if (!monitor || !main) return null;
    return { onTop: monitor.isAlwaysOnTop(), bounds: monitor.getBounds(), mainBounds: main.getBounds() };
  });
}

// eslint-disable-next-line no-empty-pattern
test('the monitor is a window beside throng: the terminal takes typing while it is open, it is above throng, Minimise closes it, and it reopens where it was left', { tag: ['@extended', '@window', '@reserve:window'] }, async ({}, testInfo) => {
  const { app, win } = h;
  test.setTimeout(120_000);

  const monitor = await openMonitorWindow(app, () => win.keyboard.press(MONITOR_CHORD));

  // Throng is not blocked behind it (FR-082): a click lands in the main window and the terminal echoes
  // what is typed, with the monitor still up.
  await term(win).click();
  await runTypedCommand(win, term(win), ...arithmetic('6*7'));
  expect(await monitorWindowPage(app), 'the monitor is still open').not.toBeNull();

  // Above throng's own window, while throng has focus (FR-083).
  await win.bringToFront();
  await expect.poll(async () => (await monitorOsState(app))?.onTop, { timeout: 10_000, message: 'the monitor was not held above throng' }).toBe(true);

  // Move it somewhere recognisable, so "where it was left" is not simply "where it opens by default".
  const moved = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('monitor'));
    if (!w) return null;
    const b = w.getBounds();
    w.setBounds({ x: b.x + 17, y: b.y + 13, width: b.width - 41, height: b.height - 29 });
    return w.getBounds();
  });
  expect(moved).not.toBeNull();

  // Minimise is Close with a destination (FR-085): it shrinks into the status bar and the window goes. On macOS
  // throng draws no Minimise and the yellow light is it (070 FR-026, `routeMonitorMinimise`): that light is the
  // window's own `minimize()`, which only a window left minimisable can offer.
  if (NATIVE_WINDOW_CONTROLS) {
    await expect(monitor.getByTestId('title-bar')).toHaveClass(/\btitle-bar--traffic-lights\b/);
    await expect(monitor.getByTestId('window-controls')).toHaveCount(0);
    expect(
      await app.evaluate(({ BrowserWindow }, url) => {
        const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL() === url);
        if (!w) throw new Error(`no window is showing ${url}`);
        const live = w.isMinimizable();
        if (live) w.minimize();
        return live;
      }, monitor.url()),
      'the monitor’s yellow light is live',
    ).toBe(true);
  } else {
    await monitor.getByTestId('window-min').click();
  }
  await expect.poll(() => monitorWindowPage(app), { timeout: 15_000, message: 'Minimise did not close the monitor' }).toBeNull();

  // Reopened at the bounds it was left at (FR-087) — and shown, loading state and all, within a second
  // of the click (SC-002 as amended for the window). Bringing an open one forward is a synchronous
  // `focus()` in main (`resource-monitor-window.test.ts`), so only the cold open is timed here.
  //
  // Timed by the app's own clocks, not the test's: from the click event in throng's window to the monitor page's
  // first contentful paint. The test-side gap also counted Playwright's click round trip, its wait for the new
  // window and its visibility polling — 1140 ms on a hosted macOS runner for a window the user saw sooner.
  await win.evaluate(() => {
    document.addEventListener(
      'click',
      (e) => {
        (window as unknown as { __monitorClickAt?: number }).__monitorClickAt = performance.timeOrigin + e.timeStamp;
      },
      { capture: true, once: true },
    );
  });
  const reopenedPage = await openMonitorWindow(app, () => win.getByTestId('status-resources').click(), { ready: false });
  const clickAt = await win.evaluate(() => (window as unknown as { __monitorClickAt?: number }).__monitorClickAt);
  const shownAt = await reopenedPage.evaluate(() => {
    const paint =
      performance.getEntriesByName('first-contentful-paint')[0] ?? performance.getEntriesByType('paint')[0];
    return performance.timeOrigin + (paint?.startTime ?? performance.now());
  });
  expect(clickAt, 'the click on the status-bar resources reached throng’s window').toBeDefined();
  // A wall-clock budget: enforced on reference hardware, recorded elsewhere (helpers/sla.ts).
  expectWithinSla(testInfo, {
    what: 'the monitor window cold open, from the click to its first paint',
    requirement: '055 SC-002',
    elapsedMs: shownAt - clickAt!,
    budgetMs: 1_000,
  });
  await expect(reopenedPage.getByTestId('monitor-window')).toHaveAttribute('data-state', 'ready', { timeout: 15_000 });
  const reopened = await monitorOsState(app);
  expect(reopened?.bounds).toEqual(moved);

  await closeMonitorWindow(app);
});

/**
 * Activate (FR-110, US2 scenario 30). E2E because the claim is about real windows: the window holding the
 * panel comes FORWARD, its tab is selected, the panel's terminal has the KEYBOARD — and the monitor, a
 * separate always-on-top window, is still open above it. The route's payload, the receiving window's
 * switch-then-select and the menu row are pinned below (`resources-ipc.contract.test.ts`,
 * `action-route.test.ts`, `node-actions.test.ts`); none of them can see a window come forward or focus land.
 */
test('Activate on a panel in another tab brings its window forward with that panel focused, and the monitor stays open', { tag: ['@extended', '@window', '@reserve:window'] }, async () => {
  const { app, win } = h;
  test.setTimeout(120_000);

  // Put the terminal's tab behind a new one, so going to its panel must select the tab, not only focus it.
  const terminalTab = (await win.locator('.tab-chip--active').getAttribute('data-testid'))!.replace(/^tab-/, '');
  await win.getByTestId('tab-add').click();
  await expect(win.getByTestId(`tab-${terminalTab}`)).not.toHaveClass(/tab-chip--active/);
  await expect(term(win)).toBeHidden();

  const mon = await openMonitorWindow(app, () => win.keyboard.press(MONITOR_CHORD));
  // The view is held between openings (FR-087): an earlier test left text in the filter.
  await mon.getByTestId('monitor-filter').fill('');
  await openProjectsList(mon);
  await drillInto(mon, 'p:', 't:', 'Monitor');
  await mon.getByTestId(`breakdown-row-t:${terminalTab}`).dblclick();
  await mon.getByTestId(`breakdown-row-n:${panelId}`).click();
  await expect(mon.getByTestId('detail-action-activate')).toHaveAttribute('title', 'Go to panel');

  await mon.getByTestId('detail-action-activate').click();

  // The tab is selected and the terminal has the keyboard, in the main window — now the focused one.
  await expect(win.getByTestId(`tab-${terminalTab}`)).toHaveClass(/tab-chip--active/, { timeout: 10_000 });
  await expect(term(win)).toBeVisible();
  await expect(term(win).locator('textarea')).toBeFocused({ timeout: 10_000 });
  await expect
    .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.webContents.getURL().includes('monitor') ?? null), {
      timeout: 10_000,
      message: 'the main window was not brought forward',
    })
    .toBe(false);
  // The monitor is still open, and still above throng (FR-083).
  expect(await monitorWindowPage(app), 'Activate closed the monitor').not.toBeNull();
  await expect.poll(async () => (await monitorOsState(app))?.onTop, { timeout: 10_000 }).toBe(true);

  await closeMonitorWindow(app);
});
