import { basename } from 'node:path';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { test, expect, _electron as electron } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { resolveIpcAddress } from '@throng/core';
import { skipIfElevated } from './admin.js';
import { APP_CLOSE_TIMEOUT_MS, TERMINAL_OUTPUT_TIMEOUT_MS, cleanupTemp, TEST_SHELL, requestAppClose } from './harness.js';
import { seededConfigRoot } from './support/external-programs-seed.js';

/**
 * Poll the persisted layout for `needle` rather than sleeping and hoping the autosave landed
 * (034 FR-019/FR-015b, and the exact defect class behind #246: sleeping past a WRITE and then
 * being unable to read it). Mirrors the query `terminal-command-memory.e2e.ts` and
 * `terminal-persistence.e2e.ts` already use directly against the daemon's SQLite store.
 */
async function expectLayoutContains(dataDir: string, project: string, needle: string): Promise<void> {
  await expect
    .poll(
      () => {
        let db: InstanceType<typeof Database> | undefined;
        try {
          db = new Database(join(dataDir, 'throng.db'), { readonly: true });
          const row = db
            .prepare(
              `SELECT w.layout_json AS json FROM workspace_layout w
                 JOIN projects p ON p.id = w.project_id WHERE p.name = ?`,
            )
            .get(project) as { json?: string } | undefined;
          return row?.json?.includes(needle) ?? false;
        } catch {
          return false;
        } finally {
          db?.close();
        }
      },
      { timeout: 20_000, message: `the layout for "${project}" never persisted ${JSON.stringify(needle)}` },
    )
    .toBe(true);
}

// US3 (T067/T069, partial): a terminal opened in one session is kept alive by the
// detached daemon across an app restart, reattaches on relaunch, and — crucially —
// is still counted so closing again shows the app-close warning. This is the
// "pre-existing terminal" path (one persistent daemon, two app launches).

const mainEntry = fileURLToPath(new URL('../../dist/main/main.js', import.meta.url));
const daemonEntry = fileURLToPath(new URL('../../../daemon/dist/main.js', import.meta.url));

/** Direct terminal.list count over the pipe (out-of-band daemon assertion). */
function daemonSessionCount(pipe: string): Promise<number> {
  return new Promise((resolve) => {
    // The name as the daemon resolved it: a named pipe on Windows, a socket path elsewhere.
    const s = connect(resolveIpcAddress(pipe));
    let buf = '';
    const done = (n: number): void => { s.removeAllListeners(); s.destroy(); resolve(n); };
    const t = setTimeout(() => done(-1), 3000);
    s.setEncoding('utf8');
    s.on('connect', () => s.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'terminal.list', params: {} }) + '\n'));
    s.on('data', (c: string) => { buf += c; const nl = buf.indexOf('\n'); if (nl < 0) return; clearTimeout(t); try { done(JSON.parse(buf.slice(0, nl)).result.sessions.length); } catch { done(-2); } });
    s.on('error', () => { clearTimeout(t); done(-3); });
  });
}

/*
 * A terminal VIEW, not everything whose test id happens to start with "terminal-".
 *
 * `[data-testid^="terminal-"]` also matches the panel-type form's own controls — `terminal-flavour`,
 * `terminal-admin`, `terminal-startup-command` — so once a panel reverts to that form the count is
 * whatever the form contributes, and the assertion is measuring the wrong thing. A terminal view's
 * id is `terminal-<panel uuid>`, so match that shape.
 */
const TERMINAL_VIEW = /^terminal-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

test('a pre-existing terminal reattaches after restart and still warns on close', { tag: ['@extended', '@terminal', '@reserve:window'] }, async () => {
  skipIfElevated();
  const pipe = `\\\\.\\pipe\\throng-reattach-${process.pid}-${Date.now()}`;
  const dataDir = mkdtempSync(join(tmpdir(), 'reattach-data-'));
  const cfg = mkdtempSync(join(tmpdir(), 'reattach-cfg-'));
  const userData = mkdtempSync(join(tmpdir(), 'reattach-ud-'));
  const root = mkdtempSync(join(tmpdir(), 'reattach-root-'));

  const daemon = spawn(process.execPath, [daemonEntry], {
    env: { ...process.env, THRONG_PIPE_NAME: pipe, THRONG_DATABASE_PATH: join(dataDir, 'throng.db') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise<void>((res) => daemon.stdout!.on('data', (c: string) => c.includes('listening') && res()));

  const launch = (): Promise<ElectronApplication> =>
    electron.launch({
    // 062 FR-003: Playwright adds --no-sandbox on Linux unless told not to.
    chromiumSandbox: true, args: [mainEntry, `--user-data-dir=${userData}`], env: {
      ...process.env,
      THRONG_PIPE_NAME: pipe,
      THRONG_CONFIG_ROOT: seededConfigRoot(cfg),
      THRONG_TEST_SHELL_HISTORY: 'off',
    } });
  const stubDialog = (app: ElectronApplication): Promise<void> =>
    app.evaluate(({ dialog }) => { dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] }); });

  try {
    // ---- Launch 1: open a live terminal, close with "Leave running" ----
    const app1 = await launch();
    const win1 = await app1.firstWindow();
    await stubDialog(app1);
    await win1.getByTestId('project-new').click();
    await win1.getByTestId('project-root-input').fill(root);
    await win1.getByTestId('project-name-input').fill('Persist');
    await win1.getByTestId('project-save').click();
    const pid = await win1.locator('.panel-box').first().evaluate((el) => (el as HTMLElement).dataset.panelId ?? '');
    await win1.getByTestId(`panel-type-select-${pid}`).selectOption('terminal');
    await win1.getByTestId(`panel-type-form-${pid}`).getByTestId('terminal-flavour').selectOption(TEST_SHELL);
    await win1.getByTestId(`panel-type-confirm-${pid}`).click();
    await expect(win1.getByTestId(`terminal-${pid}`)).toContainText(basename(root), { timeout: TERMINAL_OUTPUT_TIMEOUT_MS });
    // That is a wait for a WRITE, not a redraw: poll the persisted layout for the terminal config
    // the autosave writes, rather than sleeping and hoping it landed.
    await expectLayoutContains(dataDir, 'Persist', `"flavourId":"${TEST_SHELL}"`);
    expect(await daemonSessionCount(pipe)).toBe(1);

    await requestAppClose(app1);
    await expect(win1.getByTestId('app-close-dialog')).toBeVisible({ timeout: 8000 });
    // The dialog must NOT auto-dismiss (regression: an autofocused button used to
    // self-activate the instant it appeared) — it is still up after a beat.
    // sleep-justified: would wait for the auto-dismiss to occur, but the claim under test is precisely that no such event ever fires — there is no positive signal for an absence, only elapsed time in which one did not happen.
    await win1.waitForTimeout(800);
    await expect(win1.getByTestId('app-close-dialog')).toBeVisible();
    const closed1 = app1.waitForEvent('close', { timeout: APP_CLOSE_TIMEOUT_MS });
    // "Leave running" quits the app; fire the DOM click directly (Playwright's
    // click() races the synchronous app-close and reports "page closed"). The app's
    // own close event is what we await.
    await win1.getByTestId('app-close-leave').evaluate((el) => (el as HTMLButtonElement).click());
    await closed1;
    expect(await daemonSessionCount(pipe)).toBe(1); // survived the UI close

    // ---- Launch 2: reattach to the pre-existing session ----
    const app2 = await launch();
    const win2 = await app2.firstWindow();
    await stubDialog(app2);
    const projItem = win2.locator('.project-item', { hasText: 'Persist' });
    await projItem.click();
    await expect(win2.getByTestId(TERMINAL_VIEW)).toHaveCount(1, { timeout: 15000 });
    expect(await daemonSessionCount(pipe)).toBe(1); // reattached, not duplicated

    // Closing again MUST warn about the pre-existing terminal — and the reattached
    // session must still carry its display labels (project / flavour) in the details.
    await requestAppClose(app2);
    await expect(win2.getByTestId('app-close-dialog')).toBeVisible({ timeout: 8000 });
    await win2.getByTestId('app-close-details').locator('summary').click();
    await expect(win2.getByTestId('app-close-details')).toContainText('Persist');
    await expect(win2.getByTestId('app-close-details')).toContainText(TEST_SHELL === 'cmd' ? 'Command Prompt' : 'Bash'); // the flavour's label
    const closed2 = app2.waitForEvent('close', { timeout: APP_CLOSE_TIMEOUT_MS });
    await win2.getByTestId('app-close-terminate').click();
    await closed2;
    await expect.poll(() => daemonSessionCount(pipe), { timeout: 8000 }).toBe(0);
  } finally {
    try { daemon.kill(); } catch { /* already gone */ }
    await new Promise((r) => setTimeout(r, 500));
    for (const d of [dataDir, cfg, userData, root]) cleanupTemp(d);
  }
});
