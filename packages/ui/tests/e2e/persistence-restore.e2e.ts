import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { test, expect, _electron as electron } from '@playwright/test';
import { tmpDir, registerTempCleanup } from './temp-file-helpers.js';

registerTempCleanup();
import type { ElectronApplication, Page } from '@playwright/test';
import { cleanupTemp, shutdownApp, DAEMON_READY_TIMEOUT_MS, splitPanelViaMenu, stubFolderDialog } from './harness.js';
import { seededConfigRoot } from './support/external-programs-seed.js';

const mainEntry = fileURLToPath(new URL('../../dist/main/main.js', import.meta.url));
const daemonEntry = fileURLToPath(new URL('../../../daemon/dist/main.js', import.meta.url));

interface Harness {
  daemon: ChildProcess;
  dataDir: string;
  pipeName: string;
}

function dbPath(dataDir: string): string {
  return join(dataDir, 'throng.db');
}

function startDaemon(pipeName: string, dataDir: string): Promise<ChildProcess> {
  const child = spawn(process.execPath, [daemonEntry], {
    env: { ...process.env, THRONG_PIPE_NAME: pipeName, THRONG_DATABASE_PATH: dbPath(dataDir) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('daemon not ready')), DAEMON_READY_TIMEOUT_MS);
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (c: string) => {
      if (c.includes('listening')) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

function stopDaemon(daemon: ChildProcess): Promise<void> {
  return new Promise<void>((resolve) => {
    daemon.once('exit', () => resolve());
    daemon.kill();
    setTimeout(resolve, 3000);
  });
}

async function startHarness(): Promise<Harness> {
  const dataDir = mkdtempSync(join(tmpdir(), 'throng-e2e-persist-'));
  const pipeName = `\\\\.\\pipe\\throng-e2e-persist-${process.pid}-${Date.now()}`;
  const daemon = await startDaemon(pipeName, dataDir);
  return { daemon, dataDir, pipeName };
}

async function launchApp(pipeName: string): Promise<ElectronApplication> {
  const userData = tmpDir('throng-ud-');
  const app = await electron.launch({
    // 062 FR-003: Playwright adds --no-sandbox on Linux unless told not to.
    chromiumSandbox: true,
    args: [mainEntry, `--user-data-dir=${userData}`],
    env: {
      ...process.env,
      THRONG_PIPE_NAME: pipeName,
      THRONG_CONFIG_ROOT: seededConfigRoot(tmpDir('throng-cfg-')),
      THRONG_TEST_SHELL_HISTORY: 'off',
    },
  });
  // New project opens the OS folder picker on mount; never let it reach the desktop (the harness launcher does the same).
  await stubFolderDialog(app);
  return app;
}

async function createProject(win: Page, name: string): Promise<void> {
  await win.getByTestId('project-new').click();
  await win.getByTestId('project-name-input').fill(name);
  await win.getByTestId('project-root-input').fill(`C:/code/${name}`);
  await win.getByTestId('project-save').click();
  await expect(win.locator('.project-item', { hasText: name })).toBeVisible();
}

const projectItem = (win: Page, name: string) => win.locator('.project-item', { hasText: name });

async function panelIds(win: Page): Promise<string[]> {
  return win.locator('.panel-box').evaluateAll((els) =>
    els.map((el) => (el as HTMLElement).dataset.panelId ?? ''),
  );
}

/**
 * Wait until the project's layout has ACTUALLY been persisted to the daemon's store,
 * in the shape we expect (017 FR-013a, race class (c)).
 *
 * This replaces `await win.waitForTimeout(SAVE_WAIT)` — an unconditional 800ms sleep
 * standing in for "the debounced save (400ms) plus its IPC round-trip has landed". A
 * sleep *asserts that 800ms is always enough*; under six-worker contention it is not,
 * and the app was then closed mid-save — so the restart these tests are ABOUT restored a
 * layout that had never been written, and the failure surfaced far from its cause.
 *
 * The condition is real and observable: the row is in SQLite. So poll for it. This is
 * strictly stronger than the sleep — it fails with "layout was never persisted" instead
 * of silently proceeding with a stale store.
 */
async function expectLayoutSaved(
  dataDir: string,
  projectName: string,
  predicate: (layoutJson: string) => boolean,
): Promise<void> {
  await expect
    .poll(
      () => {
        let db: InstanceType<typeof Database> | undefined;
        try {
          db = new Database(dbPath(dataDir), { readonly: true });
          const row = db
            .prepare(
              `SELECT w.layout_json AS json
                 FROM workspace_layout w
                 JOIN projects p ON p.id = w.project_id
                WHERE p.name = ?`,
            )
            .get(projectName) as { json?: string } | undefined;
          return row?.json !== undefined && predicate(row.json);
        } catch {
          return false; // not written yet, or a transient read of a mid-write DB
        } finally {
          db?.close();
        }
      },
      { timeout: 15_000, message: `the layout for "${projectName}" was never persisted` },
    )
    .toBe(true);
}

/** Panels in a persisted layout, counted shape-agnostically from its JSON. */
const savedPanels = (json: string): number => (json.match(/"type":"panel"/g) ?? []).length;
/** Tabs in a persisted layout. */
const savedTabs = (json: string): number =>
  ((JSON.parse(json) as { tabs?: unknown[] }).tabs ?? []).length;

test('restores each project’s own layout after a restart (SC-006)', { tag: ['@core', '@window', '@reserve:window'] }, async () => {
  const h = await startHarness();
  let app: ElectronApplication | undefined;
  try {
    app = await launchApp(h.pipeName);
    let win = await app.firstWindow();

    // Alpha: created → opens. Give it two Tabs.
    await createProject(win, 'Alpha');
    await expect(projectItem(win, 'Alpha')).toHaveAttribute('data-active', 'true');
    await win.getByTestId('tab-add').click();
    await expect(win.locator('.tab-chip')).toHaveCount(2);
    await expectLayoutSaved(h.dataDir, 'Alpha', (json) => savedTabs(json) === 2);

    // Beta: created → opens with one Tab. Split it into two Panels.
    await createProject(win, 'Beta');
    await expect(projectItem(win, 'Beta')).toHaveAttribute('data-active', 'true');
    await expect(win.locator('.tab-chip')).toHaveCount(1);
    const first = (await panelIds(win))[0];
    await splitPanelViaMenu(win, first);
    await expect(win.locator('.panel-box')).toHaveCount(2);
    await expectLayoutSaved(h.dataDir, 'Beta', (json) => savedPanels(json) === 2);

    await app.close();
    app = undefined;

    // Restart daemon against the same DB, relaunch the app.
    await stopDaemon(h.daemon);
    h.daemon = await startDaemon(h.pipeName, h.dataDir);
    app = await launchApp(h.pipeName);
    win = await app.firstWindow();

    // Lazy loading: nothing opens at startup, even though Beta was last active.
    await expect(win.getByTestId('workspace-no-project')).toBeVisible();

    // Open Beta → its two-Panel split is restored.
    await projectItem(win, 'Beta').locator('[data-testid^="project-switch-"]').click();
    await expect(win.locator('.panel-box')).toHaveCount(2);

    // Open Alpha → its two Tabs are restored, no contamination.
    await projectItem(win, 'Alpha').locator('[data-testid^="project-switch-"]').click();
    await expect(win.locator('.tab-chip')).toHaveCount(2);
    await expect(win.locator('.panel-box')).toHaveCount(1);
  } finally {
    if (app) await shutdownApp(app);
    await stopDaemon(h.daemon);
    cleanupTemp(h.dataDir);
  }
});

/*
 * DELETED (test-suite audit) — "falls back to the default workspace and notifies on a corrupt layout
 * (SC-011)". The repository half (a corrupt document yields a default layout and reason `corrupt`) is
 * `packages/persistence/tests/integration/workspace-persistence.integration.test.ts`; the renderer half
 * (`restore-notice` beside one Tab and one Panel) is
 * `component/workspace-restore-corrupt-notice.test.ts`.
 */
