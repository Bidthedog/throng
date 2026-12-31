/**
 * Shared E2E harness for the throng Electron app. NOT a test file (no `.e2e.ts`
 * suffix → not collected by Playwright's testMatch). New E2E specs import these
 * helpers instead of duplicating ~90 lines of daemon/app boilerplate.
 */
import { spawn, spawnSync, execFileSync, type ChildProcess } from 'node:child_process';
import { connect } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, _electron as electron } from '@playwright/test';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { openDatabase, runMigrations, type ThrongDatabase } from '@throng/persistence';
import { quiesceSampler } from './quiesce-sampler.js';
/*
 * IMPORTED, not merely re-exported — see the `export { forceKillProcessTree }` below.
 *
 * `export { X } from './y.js'` makes X available to this module's IMPORTERS and does NOT bind it in
 * this module's own scope. `shutdownApp` calls it, so with only the re-export that call was a
 * `ReferenceError` at runtime, and had been for as long as the re-export has existed.
 *
 * It never fired on a developer machine, which is the whole reason it survived: the call sits on
 * the force-kill path, reached only when the graceful shutdown exceeds `SHUTDOWN_GRACE_MS`. A fast
 * box always settles gracefully. A loaded one does not — and then teardown THROWS instead of
 * killing the app, so the Electron process, its daemon and its shells all survive into the next
 * test, which is how one slow shutdown becomes a flake in an unrelated spec several tests later.
 *
 * Reproduced deliberately: 8 of 12 runs of a single spec failed this way under 17 CPU hogs on a
 * 20-core box, and 0 of 10 under 14 hogs. TypeScript could not have told anyone — `packages/ui`'s
 * tsconfig includes only `src/main` and `src/preload`, so nothing under `tests/` is typechecked and
 * an undefined name here is invisible until it runs.
 */
import { forceKillProcessTree, stdioHolders, stdioHoldersAsRoot, stdioIdentities } from './process-tree.js';
import { appLogTails, keepAppLogs, userDataDirOf } from './app-logs.js';
import { resolveIpcAddress } from '@throng/core';
import { shippedPresses, shippedTwoStroke } from '../shared/window-chords.js';
import { startPlatform } from '@throng/platform';
import { seedExternalPrograms } from './support/external-programs-seed.js';

// 062: this process connects to the daemon as well, so it resolves IPC addresses by the same traits the app does.
startPlatform();

const mainEntry = fileURLToPath(new URL('../../dist/main/main.js', import.meta.url));
const daemonEntry = fileURLToPath(new URL('../../../daemon/dist/main.js', import.meta.url));

/**
 * Keep painting a window macOS considers hidden (070). On a hosted Mac a relaunched window can sit behind another, and
 * Chromium then stops producing frames: Playwright's "stable" check needs two, so a click waited its full 30 s on a
 * button that was plainly there. A person looks at the window they use, so this changes what a test sees, not the app.
 */
const MACOS_PAINT_SWITCHES: readonly string[] =
  process.platform === 'darwin'
    ? ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling']
    : [];

/**
 * `process.env` with every CLAUDE_* / ANTHROPIC_* variable removed.
 *
 * A suite driven FROM a Claude Code session inherits its variables, and they reach all the way down
 * into a `claude` running inside a terminal panel under test — which then announces "Transcript
 * saving is off - inherited CLAUDE_CODE_CHILD_SESSION marker" and behaves like a child session:
 * no agents affordance, and no kitty keyboard negotiation. Measured: a test then presses Left into a
 * view that never opens and reports on a state no user is ever in.
 *
 * A test environment must not depend on who launched it, so they are stripped for every run.
 */
function claudeFreeEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    // THRONG_CLAUDE_E2E* are this suite's own switches, not Claude Code's.
    if (/^(CLAUDE|ANTHROPIC)/i.test(key)) delete env[key];
  }
  return env;
}

function startDaemon(
  pipeName: string,
  dataDir: string,
  extraEnv: Record<string, string> = {},
): Promise<ChildProcess> {
  const child = spawn(process.execPath, [daemonEntry], {
    env: {
      // The daemon spawns every terminal, so a program in a panel inherits THIS environment - which
      // is why the Claude Code variables have to be stripped here too, not only at the app.
      ...claudeFreeEnv(),
      THRONG_PIPE_NAME: pipeName,
      THRONG_DATABASE_PATH: join(dataDir, 'throng.db'),
      THRONG_NO_ORPHAN_REAP: '1', // test daemons are short-lived + parallel; each test cleans its own tree
      // #209 — lets a spec give the DAEMON an environment the app will not have, which is an aged
      // daemon in miniature: the two differ, which is the whole of what that bug needs.
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  /*
   * ══ WAITING FOR THE DAEMON, AND SAYING WHAT HAPPENED IF IT NEVER COMES ══
   *
   * This budget was 10 s and threw a bare `daemon not ready`, which is the third fixed
   * daemon-startup timeout this suite has been bitten by on slower hardware — after `daemonRpc`'s
   * 3 s and `daemonPid`'s one-shot read. It is a spawned Node process racing up to five siblings
   * doing the same thing, on a machine two to three times slower than a workstation, so 10 s is a
   * statement about one machine's speed rather than about the daemon.
   *
   * Measured: `hover-suppression.e2e.ts:99` failed on it once and passed on retry, which the strict
   * flaky gate correctly reddened — a test that only passes the second time has not passed.
   *
   * Two changes, and the second matters more than the number.
   *
   * THE BUDGET IS A HANG DETECTOR. 30 s, matching `daemonPid`'s deadline, chosen so that crossing
   * it means something is actually wrong rather than merely busy.
   *
   * THE MEASUREMENT IS ALWAYS PRINTED, not only on failure. A budget you only ever see violated is
   * one you can only ever tune blindly — which is exactly how it came to be 10 s. One line per
   * daemon start makes the distribution visible in any run's log, so the next person changing this
   * number has data instead of a guess.
   *
   * AND THE FAILURE SAYS WHY. `daemon not ready` hid the case where the daemon CRASHED on startup:
   * its stderr went nowhere and the message named a timeout. The tail of both streams now rides on
   * the error.
   */
  // Budget from the module-level DAEMON_READY_TIMEOUT_MS below. A local copy here would be the
  // tenth spelling of one wait, which is the duplication that constant's own docblock exists to end.
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      const tail = (s: string): string => s.trim().split(/\r?\n/).slice(-3).join(' | ') || '(nothing)';
      reject(
        new Error(
          `daemon never printed 'listening' within ${DAEMON_READY_TIMEOUT_MS}ms on ${pipeName} — ` +
            `stdout: ${tail(out)} — stderr: ${tail(err)}`,
        ),
      );
    }, DAEMON_READY_TIMEOUT_MS);
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (c: string) => {
      err += c;
    });
    child.stdout?.on('data', (c: string) => {
      out += c;
      if (c.includes('listening')) {
        clearTimeout(timer);
        console.log(`[daemon] ready in ${Date.now() - startedAt}ms`);
        resolve(child);
      }
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      reject(
        new Error(
          `daemon exited before listening (code=${code}, signal=${signal}) — stderr: ${err.trim() || '(nothing)'}`,
        ),
      );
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

/**
 * Pre-seed the daemon's SQLite store in `dataDir` BEFORE the app/daemon launches.
 * Migrates a fresh DB to the current schema, then lets `mutate` shape it (e.g.
 * simulate a drifted schema or install a failure trigger). The DB is closed
 * before returning so the daemon can open it cleanly. Pass the same `dataDir` to
 * {@link runApp}.
 */
export function seedDatabase(dataDir: string, mutate: (db: ThrongDatabase) => void): void {
  const db = openDatabase({ databasePath: join(dataDir, 'throng.db') });
  try {
    runMigrations(db);
    mutate(db);
  } finally {
    db.close();
  }
}

/** Stub the native folder dialog. Pass a path to simulate a pick, or omit to cancel. */
export async function stubFolderDialog(app: ElectronApplication, pickedPath?: string): Promise<void> {
  await app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = async () =>
      picked ? { canceled: false, filePaths: [picked] } : { canceled: true, filePaths: [] };
  }, pickedPath);
}

/**
 * Reload the renderer to re-fetch persisted state (e.g. after seeding the daemon).
 *
 * Uses a renderer-initiated `location.reload()` rather than Playwright's
 * `page.reload()` (CDP `Page.reload`). Under Electron 40+ the CDP reload of a
 * `file://`-loaded window intermittently aborts and double-commits the
 * navigation, leaving Playwright bound to a dead execution context whose
 * `ipcRenderer.send` is silently dropped — which made every "reload then open a
 * sub-workspace window" test flaky. A renderer-initiated reload is a single,
 * clean navigation and keeps the IPC channel live.
 */
/**
 * Stop the app opening real OS file-manager windows during a test run.
 *
 * `shell.openPath` / `shell.showItemInFolder` launch Explorer. A test that exercises "Open Logs
 * Folder" therefore leaves a real window on the developer's desktop, every run — and on a suite this
 * size that is both a nuisance and a hazard, because a window appearing STEALS FOCUS, and throng
 * closes menus and popups on blur by design. A stray Explorer window can fail an unrelated test that
 * merely had a menu open at the wrong moment.
 *
 * Recorded rather than discarded: `__throngOpenedPaths` in the main process holds what the app asked
 * to open, so a spec can still assert the request was made and where it pointed. `openExternal` is
 * deliberately NOT stubbed here — the link specs install their own counters on it.
 */
export async function stubShellOpen(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ shell }) => {
    const g = globalThis as unknown as { __throngOpenedPaths?: string[] };
    g.__throngOpenedPaths = [];
    shell.openPath = async (target: string) => {
      g.__throngOpenedPaths!.push(target);
      return ''; // '' is Electron's "opened successfully"
    };
    shell.showItemInFolder = (target: string) => {
      g.__throngOpenedPaths!.push(target);
    };
  });
}

/** What the app asked the OS to open, in order. Empty unless something tried. */
export async function openedPaths(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(
    () => (globalThis as unknown as { __throngOpenedPaths?: string[] }).__throngOpenedPaths ?? [],
  );
}

/**
 * Click into a panel's CodeMirror editor and wait until it ACTUALLY has focus.
 *
 * A click resolves as soon as the event is dispatched; CodeMirror adds `.cm-focused` a beat later.
 * Keys sent in that gap go nowhere, so the assertion blames the feature for a keystroke the editor
 * never received. Measured repeatedly across full runs: `editor-find` failed 0/5 this way and
 * `editor-column-select` flaked twice in one run, both passing in isolation.
 *
 * Use this instead of clicking `.cm-content` directly whenever keys follow.
 */
export async function focusEditor(win: Page, panelId: string): Promise<void> {
  const editor = win.getByTestId(`editor-${panelId}`);
  await editor.locator('.cm-content').click();
  await expect(editor.locator('.cm-editor.cm-focused')).toBeVisible({ timeout: 10_000 });
}

export async function reloadWindow(win: Page): Promise<void> {
  await win.evaluate(() => {
    (window as unknown as { __throngBeforeReload?: true }).__throngBeforeReload = true;
    location.reload();
  });
  /*
   * ══ WAIT FOR THE NEW DOCUMENT, NOT THE OLD ONE (#286) ══
   *
   * `location.reload()` only SCHEDULES the navigation, and `waitForLoadState('load')` answers for
   * whatever document is current — which, until the navigation starts, is the OLD one, long since
   * loaded. So this returned in ~1ms with the reload still to come, and the caller asserted against
   * and clicked in a page about to be torn down: theme-flash's "open sub-workspace" click landed on
   * the outgoing document, its request died with it, and no window ever opened (1 run in 80 on a
   * hosted runner, the trace showing the 1ms load wait). The old document is marked, and the wait is
   * for a document WITHOUT the mark; a read that hits the navigation mid-flight throws, and counts as
   * not yet.
   */
  await expect
    .poll(
      () =>
        win
          .evaluate(() => (window as unknown as { __throngBeforeReload?: true }).__throngBeforeReload === true)
          .catch(() => true),
      { timeout: 15_000, message: 'the window never reloaded — the old document was still current' },
    )
    .toBe(false);
  // Bounded (issue #75): a bare waitForLoadState defaults to the whole test timeout, so a reload
  // that never fires `load` hung the full budget as an unnamed timeout. 15s is generous for a
  // renderer reload and turns a genuine stall into a fast, named failure.
  await win.waitForLoadState('load', { timeout: 15_000 });
}

/**
 * Run a test body against a fresh app+daemon. A per-launch userData dir isolates
 * renderer localStorage; the folder dialog is stubbed to cancel by default.
 */
export interface AppOptions {
  /** Extra Chromium switches for the app, such as a forced display scale (061). */
  electronArgs?: string[];
  dataDir?: string;
  userDataDir?: string;
  env?: Record<string, string>;
  /**
   * Skip pre-spawning the daemon so the APP spawns its own via ensureDaemon
   * (exercises the real production startup + host-Node ABI). The app-spawned
   * detached daemon is killed on teardown via its health.ping pid.
   */
  skipDaemon?: boolean;
  /**
   * Extra environment for the DAEMON only, never the app (#209).
   *
   * The daemon outlives the UI and is reused, so in real life its environment is a snapshot of a
   * session that may be days old. Setting a variable here and not on the app reproduces exactly
   * that relationship, in seconds.
   */
  daemonEnv?: Record<string, string>;
  /**
   * Set "Open Markdown files in" to Throng Editor in the config root's `settings.json` before the app starts, for a
   * spec that opens a `.md` from File Explorer or Quick Open to get its EDITOR. Markdown ships Throng Preview since
   * 2026-11-22 (074 FR-016, amended). An app already running uses {@link markdownOpensInEditor}.
   */
  markdownOpensIn?: 'editor';
  /** 080 FR-063 — keep the external-link prompt the app would show; the harness turns it off otherwise. */
  externalLinkPrompt?: boolean;
  /**
   * 082 FR-014b3 — the harness seeds the external programs before every launch so the confirm dialog never opens.
   * `false` leaves the config root as the spec made it, for a spec that proves what the app writes on a first run, then
   * confirms the dialog itself (`external-programs-confirm`).
   */
  seedExternalPrograms?: boolean;
}

/** A running app, plus the teardown that `runApp` would otherwise have done for you. */
export interface OpenApp {
  app: ElectronApplication;
  win: Page;
  pipeName: string;
  userDataDir: string;
  close: () => Promise<void>;
}

/**
 * Open an app and hand back the handle, leaving teardown to the caller.
 *
 * `runApp` opens one app per call, which for most specs means one Electron launch, one daemon and
 * one shell start PER TEST — measured at ~2s each on CI. The suite was 592 launches before spec 034
 * (`node scripts/count-e2e-launches.mjs --baseline d55054b`); run that script with no arguments for
 * today's figure, and see `launch-sharing.md` for the per-file decision. Where a file's tests do not
 * need distinct pre-launch state, they can share one app through `beforeAll`, which is what this
 * exists for:
 *
 *   let h: OpenApp;
 *   test.describe.configure({ mode: 'serial' });
 *   test.beforeAll(async () => { h = await openApp(); });
 *   test.afterAll(async () => { await h.close(); });
 *
 * Serial mode is not optional. Tests sharing an app share its window, its projects and its database,
 * so they must not interleave — and when one fails, the rest are skipped rather than run against
 * whatever state the failure left behind, which would turn one fault into a page of noise.
 *
 * Prefer `runApp` when a test's claim is ABOUT THE STARTUP PATH, or when it deliberately wants a
 * pristine app; the isolation is worth 2s. This is for the files where that 2s buys nothing.
 *
 * ══ "SEEDS A CONFIG ROOT" IS NOT THE TEST, AND READING IT AS ONE COST ~70 LAUNCHES ══
 *
 * Spec 034's SC-010 recorded that the whole `preferences-*` family was unshareable because "every one
 * of their tests seeds `THRONG_CONFIG_ROOT` BEFORE the app starts". Most of them call
 * `freshCfgRoot()` with NO ARGUMENTS: the isolated root is WRITE ISOLATION so one test's writes do
 * not reach another's, not state the app must find already there. The two are indistinguishable at
 * the call site, which is why a whole family was written off in a success criterion.
 *
 * The question that actually decides it is whether the state could be written THROUGH the running
 * app. It usually can — `helpers/config-write.ts` exists for exactly that, the config store
 * hot-reloads, and `preferences-json.e2e.ts` already rewrote a live app's `settings.json` and watched
 * the open editor follow it. That file went from 16 launches to 5.
 *
 * What genuinely resists is narrow and has one shape: a malformed file that must survive the STARTUP
 * read, a nonexistent active theme at boot, a fresh-install seeding — and anything fixed when the
 * `BrowserWindow` is CONSTRUCTED. `theme-flash.e2e.ts` was converted and had to be reverted for the
 * last of those: sharing made its Light test read a DARK native background while the renderer had
 * correctly gone light.
 *
 * Verify a conversion at `--repeat-each=3`, never on one green pass. Four conversions on this branch
 * passed once and were undone; see `launch-sharing.md`.
 */
/**
 * Set "Open Markdown files in" to Throng Editor, through the same key-scoped write the settings form makes
 * (`config.writePatch`, 032 FR-001), and wait until the window has it. For a spec that opens a `.md` from File
 * Explorer or Quick Open to get its editor: Markdown ships Throng Preview since 2026-11-22 (074 FR-016, amended).
 *
 * Main answering with the new value is not the window having it: the click is routed by the renderer's own settings
 * store, which the change reaches later, and a click before then opened the Preview (macOS, pipeline 45024510134:
 * the editor stayed empty). So the window is reloaded, and reads its settings afresh. Call it before the test opens
 * anything; a spec that launches its own app passes `markdownOpensIn` instead, and needs no reload.
 */
export async function markdownOpensInEditor(win: Page): Promise<void> {
  await win.waitForLoadState('domcontentloaded');
  const result = await win.evaluate(() =>
    window.throng?.config?.writePatch?.({ kind: 'settings' }, [
      { path: ['editor', 'previews', 'providers', 'markdown', 'defaultOpenAction'], value: 'editor' },
    ]),
  );
  expect(result?.ok, `the settings write was refused: ${JSON.stringify(result)}`).toBe(true);
  await expect
    .poll(
      () =>
        win.evaluate(async () => {
          const got = (await window.throng?.config?.get?.()) as
            | { settings?: { editor?: { previews?: { providers?: { markdown?: { defaultOpenAction?: string } } } } } }
            | undefined;
          return got?.settings?.editor?.previews?.providers?.markdown?.defaultOpenAction;
        }),
      { timeout: 5000, message: 'Open Markdown files in never became Throng Editor' },
    )
    .toBe('editor');
  await reloadWindow(win);
}

/** `markdownOpensIn: 'editor'` — the setting merged into the config root's `settings.json`, read at startup. */
function seedMarkdownOpensInEditor(cfgRoot: string): void {
  const file = join(cfgRoot, 'settings.json');
  const settings = (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}) as Record<string, Record<string, unknown>>;
  const editor = (settings.editor ??= {}) as { previews?: { providers?: Record<string, Record<string, unknown>> } };
  const providers = ((editor.previews ??= {}).providers ??= {});
  (providers.markdown ??= {}).defaultOpenAction = 'editor';
  writeFileSync(file, JSON.stringify(settings, null, 2));
}

export async function openApp(opts: AppOptions = {}): Promise<OpenApp> {
  const started = await launchApp(opts);
  return {
    app: started.app,
    win: started.win,
    pipeName: started.pipeName,
    userDataDir: started.userDataDir,
    close: () => started.teardown(),
  };
}

export async function runApp(
  // `userDataDir` is the run's own Electron data directory — where per-user state, including
  // the diagnostics logs (#123), is written. Exposed so a spec can assert on what landed there.
  fn: (app: ElectronApplication, win: Page, ctx: { pipeName: string; userDataDir: string }) => Promise<void>,
  opts: AppOptions = {},
): Promise<void> {
  const started = await launchApp(opts);
  try {
    await fn(started.app, started.win, {
      pipeName: started.pipeName,
      userDataDir: started.userDataDir,
    });
  } catch (error) {
    // The test is failing, but Playwright has not recorded it yet: the teardown below runs first.
    keepLogsOfFailedTest(started.userDataDir, true);
    throw error;
  } finally {
    await started.teardown();
  }
}

/*
 * TRACES, for the failures only CI can produce (#298, #299).
 *
 * `use: { trace: 'retain-on-failure' }` in playwright.config.ts is the obvious implementation and it
 * would be INERT — while looking exactly like it worked. That fixture only covers a context
 * Playwright created itself; this harness calls `electron.launch()`, so the trace fixture never sees
 * the app and every run would produce a config nobody could tell was doing nothing. Tracing has to
 * be started on the ElectronApplication's OWN context, which is what these two do.
 *
 * OFF unless THRONG_E2E_TRACE is set. A trace captures a DOM snapshot per action, which is real
 * overhead across a 500-test suite; the runs that need it are the ones nobody can reproduce, so the
 * release lane sets it (`.github/workflows/release.yml`) and an ordinary local run is untouched.
 *
 * SAVED ONLY ON FAILURE, discarded otherwise — what `retain-on-failure` means. Note what a shared
 * app costs here: files using `openApp()` in `beforeAll` tear down in an `afterAll` hook, where no
 * individual test is current, so their trace is kept when the hook itself reports a failure and
 * covers the whole file rather than one test. That is the best a shared context can do, and it is
 * still the difference between a stack trace and a timeline.
 */
const tracingApps = new WeakSet<ElectronApplication>();
let traceSeq = 0;
/** Traces stopped to a scratch path, awaiting a settled test status to keep or discard them. */
const pendingTraces: string[] = [];
/**
 * Terminal diagnostics captured at teardown, kept or dropped with the trace.
 *
 * A trace shows what the TEST did; for #298 the open question is what THRONG DECIDED — specifically
 * whether `term.buffer.active.type === 'alternate'` held at the moment Ctrl+End was pressed, since
 * a program that negotiates nothing has no other way to own the keyboard
 * (`use-terminal.ts`: `programOwnsKeyboard = kittyKeyboardActive(kitty) || altBuffer`). throng
 * already records that per keypress; nothing was collecting it on a CI failure.
 */
const pendingDiagnostics: { name: string; body: string }[] = [];
/** Set by the afterEach below; the only failure signal a shared-app `afterAll` can still see. */
let workerSawFailure = false;

/**
 * `test.info()` THROWS when nothing is running — a teardown can legitimately reach here from
 * outside a test or hook, and that must not be an error.
 */
function currentTestInfo(): ReturnType<typeof test.info> | undefined {
  try {
    return test.info();
  } catch {
    return undefined;
  }
}

/**
 * Snapshot `__throngTerminalDiagnostics()` while the window still exists.
 *
 * Best-effort in every direction: the page may be gone, the helper may not be installed (it is a
 * renderer global), and neither is a reason to fail a test. Gated with tracing so an ordinary run
 * pays nothing.
 */
async function captureTerminalDiagnostics(app: ElectronApplication): Promise<void> {
  if (process.env.THRONG_E2E_TRACE === undefined) return;
  try {
    const win = app.windows()[0];
    if (win === undefined) return;
    const body = await win.evaluate(() => {
      const fn = (window as unknown as { __throngTerminalDiagnostics?: () => unknown })
        .__throngTerminalDiagnostics;
      return fn === undefined ? null : JSON.stringify(fn(), null, 2);
    });
    if (typeof body === 'string' && body.length > 0) {
      pendingDiagnostics.push({ name: `throng-terminal-diagnostics-${traceSeq}.json`, body });
    }
  } catch {
    // The window is already gone, or the page refused to evaluate. Diagnostics are never a reason
    // to redden a run.
  }
}

async function startTracing(app: ElectronApplication): Promise<void> {
  if (process.env.THRONG_E2E_TRACE === undefined) return;
  /*
   * NEVER trace a spec that measures time — you cannot measure frame timing under a profiler.
   *
   * A trace captures a DOM snapshot per action, and `editor-highlight-perf.e2e.ts` asserts that
   * typing drops NO frames. With tracing on it failed 4/4 on the release lane reporting a single
   * 59ms frame, which is the snapshot, not the product. The suite already names these files
   * `*perf*.e2e.ts` (editor-highlight-perf, quick-open-perf, performance), and that convention is
   * what this reads — a perf spec opts out by being named like one.
   */
  const spec = currentTestInfo()?.file ?? '';
  if (/perf/i.test(spec.replace(/^.*[\\/]/, ''))) return;
  try {
    await app.context().tracing.start({ screenshots: true, snapshots: true, sources: true });
    tracingApps.add(app);
  } catch (err) {
    // Diagnostics, never an assertion: a context that will not trace must not redden a run whose
    // every assertion was green. But it MUST say so — a silent catch here is how this seam spent
    // its first revision doing nothing at all while looking perfectly installed.
    console.warn(`[trace] could not start: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/*
 * Stopped to a SCRATCH path, always — the keep/discard decision cannot be made here.
 *
 * This is the part that cost a probe to find, and it is worth stating precisely because every
 * obvious implementation of it silently keeps nothing. `runApp` tears down in a `finally` INSIDE
 * the test body, so at this point the test function has not yet rejected and Playwright has
 * recorded nothing: `testInfo.status` still reads `passed` and `testInfo.errors` is still EMPTY.
 * There is no signal here to branch on. A `status` check discards the trace of every failure it
 * exists to capture, and so does an `errors` check.
 *
 * But the trace must be stopped before the app closes, so stopping cannot wait for the status.
 * Hence: stop to scratch now, decide in the hooks below, where the status is settled.
 */
async function stopTracing(app: ElectronApplication, flushNow = false): Promise<void> {
  if (!tracingApps.has(app)) return;
  tracingApps.delete(app);
  try {
    const scratch = join(tmpdir(), `throng-trace-${process.pid}-${(traceSeq += 1)}.zip`);
    await app.context().tracing.stop({ path: scratch });
    pendingTraces.push(scratch);
    /*
     * A SHARED app flushes here, not in the afterAll hook below, because hook ORDER decided whether
     * it worked at all — and it did not. `openApp()` files close in their own `afterAll`, and the
     * harness's flush hook is registered first (this module is imported before the spec body runs),
     * so it fired BEFORE the app had been torn down and found nothing pending. The result was that
     * traces landed for every `runApp` spec and for none of the shared-app ones — which is exactly
     * the set #298 lives in, so the one test the tracing was built for produced nothing.
     *
     * By this point every `afterEach` has already run, so `workerSawFailure` is settled and the
     * decision needs no hook of its own.
     */
    if (flushNow) {
      const info = currentTestInfo();
      if (info !== undefined) await flushTraces(info, workerSawFailure);
    }
  } catch (err) {
    console.warn(`[trace] could not stop: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Stop tracing an app the test is about to make exit by itself (070). Playwright closes a context whose process
 * exits, and deletes its trace file under a snapshot write still in flight: the write's ENOENT then fails the test,
 * which happened on the hosted Macs after a Quit. Stopped first, the trace is kept as any other is.
 */
export async function stopTracingBeforeExit(app: ElectronApplication): Promise<void> {
  await stopTracing(app);
}

/** Keep the pending traces under the test's own output dir, or delete them. */
async function flushTraces(info: ReturnType<typeof test.info>, keep: boolean): Promise<void> {
  const diags = pendingDiagnostics.splice(0, pendingDiagnostics.length);
  if (keep) {
    for (const d of diags) {
      try {
        writeFileSync(info.outputPath(d.name), d.body);
        console.warn(`[trace] kept ${d.name}`);
      } catch {
        /* best effort */
      }
    }
  }
  const taken = pendingTraces.splice(0, pendingTraces.length);
  for (const scratch of taken) {
    try {
      if (keep) {
        // `outputPath` lands it under test-results/, which the release lane already uploads.
        const kept = info.outputPath(basename(scratch));
        // copy+delete, not rename: %TEMP% and the repo are routinely on different drives here,
        // and rename across them is EXDEV.
        await copyFile(scratch, kept);
        await rm(scratch, { force: true });
        console.warn(`[trace] kept ${kept}`);
      } else {
        await rm(scratch, { force: true });
      }
    } catch (err) {
      console.warn(`[trace] could not flush: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/*
 * Two hooks, because the suite has two app lifetimes.
 *
 * A `runApp` spec tears its app down inside the test, so its trace is pending by the time
 * `afterEach` runs and that hook's `testInfo` carries the settled status — the ordinary case.
 *
 * A shared-app file (`openApp()` in `beforeAll`) tears down in `afterAll`, long after every
 * `afterEach` has fired, and an `afterAll` hook's own status says nothing about the tests that ran
 * under it. So `afterEach` records whether anything in this worker failed, and `afterAll` keeps the
 * file's trace on that. It is coarser — one trace for the file rather than the test — which is the
 * price of sharing one context across a file, and still the difference between a stack trace and a
 * timeline.
 */
/*
 * Registered ONLY when tracing is on, and defensively.
 *
 * `test.afterEach` throws unless it is called while Playwright is collecting a test file, and this
 * module is imported outside that runner: `packages/ui/tests/unit/harness-fence.test.ts` pulls
 * `stayedAbsent` from here under vitest, where a top-level hook registration takes the whole unit
 * project down. Gating on the env var keeps an ordinary vitest run clear of it, and the try/catch
 * covers the case where the variable is set in a shell that then runs something other than
 * Playwright — a diagnostic must never be the reason a suite cannot start.
 */
if (process.env.THRONG_E2E_TRACE !== undefined) {
  try {
    /*
     * `{}` and not a named parameter, with the rule disabled rather than worked around: Playwright
     * VALIDATES the shape of a hook's first argument and rejects anything that is not an object
     * destructuring pattern — "First argument must use the object destructuring pattern" — at
     * COLLECTION time, so renaming it to satisfy no-empty-pattern stops the whole file loading.
     */
    // eslint-disable-next-line no-empty-pattern
    test.afterEach(async ({}, info) => {
      if (info.status !== info.expectedStatus) workerSawFailure = true;
      if (pendingTraces.length > 0) await flushTraces(info, info.status !== info.expectedStatus);
    });
    // eslint-disable-next-line no-empty-pattern
    test.afterAll(async ({}, info) => {
      if (pendingTraces.length > 0) await flushTraces(info, workerSawFailure);
    });
  } catch (err) {
    console.warn(
      `[trace] hooks not registered (not a Playwright run?): ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/** The shared launch + teardown both entry points are built from. */
async function launchApp(opts: AppOptions): Promise<{
  app: ElectronApplication;
  win: Page;
  pipeName: string;
  userDataDir: string;
  teardown: () => Promise<void>;
}> {
  const dataDir = opts.dataDir ?? mkdtempSync(join(tmpdir(), 'throng-e2e-'));
  const pipeName = `\\\\.\\pipe\\throng-e2e-${process.pid}-${Date.now()}`;
  const daemon = opts.skipDaemon ? null : await startDaemon(pipeName, dataDir, opts.daemonEnv ?? {});
  const userData = opts.userDataDir ?? mkdtempSync(join(tmpdir(), 'throng-ud-'));
  // Isolate the user config root to a temp dir by default so the app's first-run
  // file creation never touches the real %USERPROFILE%\.throng (a test may still
  // override THRONG_CONFIG_ROOT via opts.env).
  const ownCfgRoot = opts.env?.THRONG_CONFIG_ROOT === undefined;
  const cfgRoot = opts.env?.THRONG_CONFIG_ROOT ?? mkdtempSync(join(tmpdir(), 'throng-cfg-'));
  if (opts.markdownOpensIn === 'editor') seedMarkdownOpensInEditor(cfgRoot);
  // 082 FR-014b3 — every launch, `openApp()` and `runApp()` alike, starts with the external programs confirmed.
  if (opts.seedExternalPrograms !== false) seedExternalPrograms(cfgRoot);
  let app: ElectronApplication | undefined;
  let endSuddenDeathWatch: () => void = () => {};
  try {
    app = await electron.launch({
    // 062 FR-003: Playwright adds --no-sandbox on Linux unless told not to.
    chromiumSandbox: true,
      args: [...MACOS_PAINT_SWITCHES, mainEntry, `--user-data-dir=${userData}`, ...(opts.electronArgs ?? [])],
      env: {
        ...claudeFreeEnv(),
        THRONG_PIPE_NAME: pipeName,
        THRONG_CONFIG_ROOT: cfgRoot,
        THRONG_NO_ORPHAN_REAP: '1', // an app-spawned test daemon must not sweep sibling test daemons' trees
        // Electron's clipboard DOES NOT WORK under this harness — text written to it reads back
        // empty and `availableFormats()` is empty — so the app under test would have no clipboard
        // at all, and every clipboard assertion would pass only by expecting nothing. Fill the seam
        // in-process instead: the tests then prove the FEATURE, and parallel workers stop fighting
        // over the one global OS clipboard. The shipped path is untouched (016, FR-013a).
        THRONG_E2E_CLIPBOARD: 'memory',
        // #339 — every shell this app launches keeps NO history.
        //
        // The suite types real commands into real PowerShell sessions, and PSReadLine writes each
        // one, as it is typed, into the ONE per-user file the developer's own shells recall from.
        // It caps that file at 4096 entries, so a run does not just add noise: it EVICTS their
        // commands. Measured before this was fixed — 1,853 of 7,398 lines were probes from these
        // very specs (`READYOK`, `SCROLLMARK118`, `LINKFENCE4`).
        //
        // Exactly the reasoning behind THRONG_E2E_CLIPBOARD above, one seam further out: a global
        // OS resource is not the suite's to write. The shipped path is untouched — a real terminal
        // still records history, which is what recall and Ctrl+R are for.
        THRONG_TEST_SHELL_HISTORY: 'off',
        // 080 FR-063 — the external-link prompt is on by default, and every link spec counts the opens it
        // makes. Off for every app unless a spec asks for it (`externalLinkPrompt: true`); the setting itself
        // still governs it in the app, and the shipped default is untouched.
        ...(opts.externalLinkPrompt === true ? {} : { THRONG_E2E_LINK_PROMPT: 'off' }),
        // 056 FR-016 — Preferences sections start FOLDED for a real user, but about 20 specs open
        // Preferences on a fresh profile and drive rows inside sections. This seam makes main add
        // `foldDefault=open` to the Preferences window's URL, so they see every section open, as they
        // did before FR-016, with no per-spec Expand All. The shipped default is proven at the
        // component layer instead (research R10).
        THRONG_PREFS_SECTIONS_OPEN: '1',
        // 068 research D11 — toasts leave after 3 s for a real user (FR-021), but many specs assert a
        // toast after async work that can outlast that on a loaded runner. Main passes this to every
        // window as `?toastMs=`; the shipped duration and its pointer/focus pause are proven at the
        // component layer. A spec that tests expiry itself overrides it through `opts.env`.
        //
        // 10 s, the longest a timed toast stayed before 068: 30 s outlasted a click's retries when a
        // startup notice covered its target (gate run 43340046866).
        THRONG_E2E_TOAST_MS: '10000',
        // …and the POINTER does not hold a toast here: Playwright retries a click by moving the pointer
        // onto its target, so a toast covering the target held itself for the whole retry. Focus still
        // holds. See `toastPointerHoldEnabled` in renderer/common/toast-duration.ts.
        THRONG_E2E_TOAST_HOLD: 'off',
        // When the app spawns its own daemon, point that daemon at this run's DB
        // (the daemon inherits the app's env) so we never touch the real store.
        ...(opts.skipDaemon ? { THRONG_DATABASE_PATH: join(dataDir, 'throng.db') } : {}),
        ...opts.env,
      },
    });
    const win = await app.firstWindow();
    await startTracing(app); // #299: a CI-only failure is undiagnosable without one
    endSuddenDeathWatch = watchForSuddenDeath(app); // #240: say WHY, if this app goes away mid-test
    await stubFolderDialog(app); // cancel by default
    await stubShellOpen(app); // never leave a real Explorer window behind (and never steal focus)
    const launched = app;
    return {
      app: launched,
      win,
      pipeName,
      userDataDir: userData,
      teardown: (flushNow = false) => teardownApp(launched, flushNow),
    };
  } catch (error) {
    // The launch itself failed, so nobody holds a handle to tear down — do it here.
    await teardownApp(app);
    throw error;
  }

  async function teardownApp(
    started: ElectronApplication | undefined,
    flushNow = false,
  ): Promise<void> {
    endSuddenDeathWatch(); // from here on, the app going away is the intent, not a fault (#240)
    if (started) await captureTerminalDiagnostics(started);
    if (started) await stopTracing(started, flushNow);
    // Kill an app-spawned detached daemon BEFORE closing the app, and wait for it to go: Playwright's
    // app.close() waits for every holder of Electron's piped descriptors, the detached daemon (which by
    // design outlives the UI) inherits two of them, and would otherwise hang teardown.
    /*
     * TIMED, because a slow teardown does not fail the test that caused it (#211).
     *
     * Playwright gives a worker 30s to tear down, and everything below happens inside that budget:
     * `shutdownApp` alone allows a 15s graceful grace, and the `taskkill` behind it another 10s. When
     * the budget is blown, the worker dies and Playwright charges it to whichever test was current —
     * which is why #211 reads as "app-shell times out" when app-shell passes 6/6 in isolation at
     * ~1.5s. Nothing in the log said which phase spent the time, so it had to be inferred; now it is
     * reported.
     *
     * Only slow teardowns are printed. A line per teardown across ~640 tests would be noise, and
     * noise is what stops anyone reading the log the one time it matters.
     */
    const phase = async (name: string, run: () => Promise<void>): Promise<void> => {
      const began = Date.now();
      try {
        await run();
      } finally {
        const ms = Date.now() - began;
        if (ms >= SLOW_TEARDOWN_PHASE_MS) console.warn(`[teardown] ${name} took ${ms}ms`);
      }
    };

    const teardownBegan = Date.now();
    keepLogsOfFailedTest(userData);
    if (!daemon) await phase('killAppSpawnedDaemon', () => killAppSpawnedDaemon(pipeName));
    if (started) await phase('shutdownApp', () => shutdownApp(started));
    if (daemon) await phase('stopDaemon', () => stopDaemon(daemon));
    // Clean up every temp dir this run created (Electron holds the userData dir until
    // the app has fully closed, hence the retries). Skip any the caller supplied.
    //
    // BEST-EFFORT, and this matters (017 FR-013a/FR-014). Electron releases its userData
    // dir asynchronously, some time after the process exits; under worker contention it can
    // still hold the lock when the retries run out, and rmSync then throws EPERM. This is
    // housekeeping, not an assertion — the test has already passed by the time we get here —
    // so letting it throw turns a lost race with the OS file lock into a RED TEST, on the
    // first attempt, after every assertion was green. That is the precise non-signal the
    // flake gate must never fire on. `runApp` backs ~40 specs, so an unguarded rmSync here
    // is a flake source for the whole cohort. (The same class was fixed for non-runApp specs
    // in temp-file-helpers.ts; this is the seam it missed.) Nothing leaks: globalTeardown
    // removes the whole per-run throng_e2e_<runhash> folder these dirs live under.
    /*
     * ASYNCHRONOUS, and briefly — #211.
     *
     * This was `rmSync` with 15 retries at 200ms, over three directories: up to NINE SECONDS of
     * synchronous work in a teardown, and worse than it sounds, because `rm`'s retry budget applies
     * PER FAILING ENTRY in a recursive tree and an Electron userData directory holds hundreds of
     * cache files. A blocked event loop stops Playwright's timers with it, so the cost did not land
     * on the test that caused it — it landed on whichever test ran next, as a timeout that had
     * nothing to do with its own work.
     *
     * That is #211's measured signature exactly: `[cleanup] EPERM removing …` immediately before
     * `app-shell.e2e.ts` fails with `Test timeout of 30000ms exceeded`, in a full run, in BOTH tiers,
     * while passing 6/6 in isolation at ~1.5s.
     *
     * `await rm(...)` keeps the loop turning, and the retry budget drops to ~300ms because it was
     * never load-bearing: `globalTeardown` removes the whole per-run `throng_e2e_<runhash>` folder
     * these live under. The retries are a courtesy to keep the temp directory tidy DURING a run; the
     * sweep is what actually guarantees it, and paying seconds of blocked time for a courtesy is how
     * a housekeeping race became a red test.
     */
    const cleanup = { recursive: true, force: true, maxRetries: 3, retryDelay: 100 } as const;
    const rmBestEffort = async (dir: string): Promise<void> => {
      try {
        await rm(dir, cleanup);
      } catch {
        // lost the race with Electron's userData lock; globalTeardown sweeps it.
      }
    };
    await phase('removeTempDirs', async () => {
      if (!opts.dataDir) await rmBestEffort(dataDir);
      if (ownCfgRoot) await rmBestEffort(cfgRoot);
      if (!opts.userDataDir) await rmBestEffort(userData);
    });

    // The phases can each sit under the threshold while their SUM does not — which is the shape that
    // actually blows a 30s worker budget.
    const total = Date.now() - teardownBegan;
    if (total >= SLOW_TEARDOWN_TOTAL_MS) console.warn(`[teardown] TOTAL ${total}ms`);
  }
}

/**
 * Report an Electron app that dies while a test is still using it — issue #240.
 *
 * "Target page, context or browser has been closed" is the least informative failure this suite can
 * produce: it names no component, so there is nothing to grep for and nothing to bisect without
 * catching it again. What is missing is the app's own account of its death, which Playwright
 * discards. Keep the tail of the main process's stderr and print it with the exit code.
 *
 * Two gates keep it silent on a healthy run, and both are load-bearing — measured on a full local
 * suite, where the ungated version cried wolf four times in a row on perfectly ordinary teardowns:
 *
 *   - **Only before teardown.** `shutdownApp` destroys windows and, if that stalls, force-kills the
 *     process tree; Electron reports those as `0xC0000409` or `7`, which look exactly like a crash
 *     and are not one. Once teardown has begun, the app dying IS the point.
 *   - **Only non-zero.** Plenty of specs quit the app from inside the test body (TERMINATE ALL, an
 *     ordinary close that drains and quits), and those exit 0.
 *
 * @returns the callback that closes the first gate; teardown must call it before it starts.
 */
function watchForSuddenDeath(app: ElectronApplication): () => void {
  let tearingDown = false;
  const markTeardown = (): void => {
    tearingDown = true;
  };
  let proc: ReturnType<ElectronApplication['process']>;
  try {
    proc = app.process();
  } catch {
    return markTeardown; // already gone; nothing to observe
  }
  const tail: string[] = [];
  proc.stderr?.on('data', (chunk: Buffer) => {
    tail.push(chunk.toString());
    if (tail.length > 20) tail.shift();
  });
  proc.once('exit', (code, signal) => {
    if (tearingDown || code === 0 || code === null) return;
    const why = tail.join('').trim();
    console.warn(
      `[app] electron main (pid ${proc.pid}) died mid-test: code=${code} signal=${signal ?? 'none'}` +
        (why === ''
          ? ' — and wrote nothing to stderr, so look for something killing it from outside'
          : `\n${why}`),
    );
  });
  return markTeardown;
}

/** How long the graceful shutdown gets before we force-kill the Electron process tree. */
const SHUTDOWN_GRACE_MS = 15_000;

/**
 * How long to allow an Electron app to emit its own `close` event (spec 034, FR-016).
 *
 * MEASURED, not guessed. Closing a throng app is not a quick operation under load — it drains
 * pending layout writes, stops a daemon and reaps real shells — and the teardown reporter in this
 * very file logged `shutdownApp took 14514ms` and `15953ms` during the 034 baseline at six workers.
 * Specs that allowed 10s for it therefore failed on a close that was proceeding perfectly normally:
 * `terminal-reattach` did exactly that, twice, on an app that had 4.5s of closing left to do.
 *
 * The value is DERIVED, not picked. `shutdownApp` in this same file allows a closing app a 15s
 * graceful window and then gives `taskkill` a further 10s — so the harness's own position is that an
 * app may legitimately take up to ~25s to die. Any spec waiting less than that is contradicting its
 * own harness: it declares a failure while the mechanism that would have handled it is still
 * within its allowance. 30s is that 25s plus margin, and it stays inside the 60s test budget so the
 * failure still reads as "the app never closed" rather than as an anonymous test timeout.
 *
 * Measured against, twice. At 20s — already double what most specs allowed — `terminal-reattach`
 * still failed on the "Terminate all" path, which has to reap a real shell before the window goes.
 * The suite previously had 10000, 12000 and 20_000 at different close sites; `terminate-all-drain`,
 * the file that has spent the most time getting app-close right, used the largest. All of them were
 * under the harness's own bound.
 *
 * This is a HANG DETECTOR, not an assertion about how fast throng closes. A spec that means to
 * measure close latency must say so and name the requirement it defends (FR-018); nothing here
 * does, so nothing here should be timing it.
 */
export const APP_CLOSE_TIMEOUT_MS = 30_000;

/**
 * How long a spec-spawned daemon gets to print `listening` before the spec gives up (spec 034).
 *
 * Nine spec files carry a copy-pasted `setTimeout(() => reject(new Error('daemon not ready')),
 * 10_000)` around the daemon's stdout. Ten seconds is a cold Node process start, a pipe bind and a
 * SQLite open — comfortable on an idle box, and NOT comfortable on one already running six Electron
 * apps and their daemons. In the 034 verification runs `persistence-restore` failed twice on exactly
 * this, rejecting "daemon not ready" for a daemon that was merely still starting.
 *
 * 30s is a HANG DETECTOR: it still fails a daemon that never binds, and it fails well inside the 60s
 * test budget so the failure reads as "daemon not ready" rather than as an anonymous test timeout.
 * It asserts nothing about how fast the daemon starts; no requirement here claims that.
 *
 * The duplication itself is the deeper defect — nine copies of one wait, so nine places to get this
 * wrong again. Sharing the BUDGET is the minimum fix; extracting the whole helper is tracked as
 * follow-up rather than done here, because it touches nine files this change has no other reason to
 * disturb.
 */
export const DAEMON_READY_TIMEOUT_MS = 30_000;

/**
 * How long to wait for a real shell's output to reach the terminal (spec 034).
 *
 * The slowest specs here do not merely start a shell, they make it WORK: a 200-iteration `cmd` loop
 * painting 200 lines through a ConPTY, a `ping -n 7` delivering output on its own schedule. On an
 * idle box that lands in a couple of seconds. On one running six Electron apps, six daemons and
 * their shells, it does not, and the 20s these specs allowed was the last budget still failing after
 * the harness-wide ones were right-sized — `terminal-scrollback-nav` failed on it in two of three
 * consecutive verification runs.
 *
 * 30s is a hang detector for "the shell produced nothing", and it sits inside the 60s test budget so
 * the failure still names the text it was waiting for. Nothing here asserts throughput; the specs
 * that mean to measure terminal performance say so and name their requirement (FR-018).
 *
 * If a spec needs MORE than this, the honest answer is usually that it is doing too much work for a
 * parallel worker and the tier mechanism applies to it — not that the number should grow again.
 */
export const TERMINAL_OUTPUT_TIMEOUT_MS = 30_000;
/**
 * How long a SECOND window gets to appear after the click that opens it (spec 035).
 *
 * ══ THE MEASUREMENT ══
 *
 * `theme-flash.e2e.ts:92` failed a full-gate serial tier on
 * `app.waitForEvent('window', { timeout: 15_000 })` — a sub-workspace window that had not opened
 * within fifteen seconds — and passed on retry. Measured afterwards with retries OFF, in isolation:
 * **0 failures in 6 runs at one worker, and 0 in 6 at six workers.** It does not fail on a quiet
 * box at any worker count. It failed once, at the end of a seventeen-minute serial tier, on a
 * machine that had already run the parallel tier.
 *
 * That is the shape `.claude/skills/throng-testing/references/budgets.md` names starvation rather than a defect, and it arrives by a
 * route the five 034 budgets did not cover: not concurrent workers, but a box that has been busy for
 * a quarter of an hour.
 *
 * ══ WHY 15s WAS THE WRONG NUMBER, SPECIFICALLY ══
 *
 * Sixty-eight `waitForEvent('window')` calls in this suite pass no timeout at all and inherit the
 * config's. Eight pass one, and every one of those eight pins **15 seconds** — which makes them
 * STRICTER than the suite's own default and stricter than its 15s assertion budget, for the single
 * most expensive thing a test can ask for: a whole second Electron BrowserWindow, its renderer, its
 * preload and its first paint.
 *
 * There was no reasoning behind the 15; it is a round number copied across eight files. This
 * replaces it with a named budget derived the way `DAEMON_READY_TIMEOUT_MS` is — a cold window on a
 * saturated box — and 30s is the same answer for the same reason.
 *
 * ══ WHAT IT IS AND IS NOT ══
 *
 * A HANG DETECTOR. It still fails a window that never opens, and it fails well inside the 60s test
 * budget, so the failure still reads as "no window appeared" rather than as an anonymous test
 * timeout. It asserts nothing about how fast a window opens; no requirement here claims that, and
 * `theme-flash` is about the COLOUR the window paints, not the speed it paints it.
 *
 * If a spec ever needs more than this, the answer is the tier mechanism rather than a fourth
 * number — the rule `TERMINAL_OUTPUT_TIMEOUT_MS` states above, unchanged.
 *
 * ══ AND IT DID NOT FIX WHAT IT WAS INTRODUCED FOR — SAY SO ══
 *
 * This budget was added in response to `theme-flash.e2e.ts:92` timing out at 15s waiting for a
 * sub-workspace window, on the reading that the cause was cumulative load: the spec measured 12/12
 * clean in isolation at both 1 and 6 workers, so a full-run-only failure looked like a saturated box.
 *
 * **A later full run disproved that reading, and the evidence is unambiguous.** The same test failed
 * at **33.0s** and its immediate retry — same process, same tier, same load, seconds later — passed
 * in **3.4s**. A slow machine does not produce a tenfold difference between two consecutive attempts.
 * Whatever this is, it is a RACE that a fresh app clears, not a duration that needs more room.
 *
 * So the number stays at 30s as a hang detector, which is all it was ever good for, and nobody should
 * raise it again expecting that to help. The mechanism is most likely the one `closeNewest` in
 * `theme-flash.e2e.ts` already documents for issue #75 — a child window's asynchronous teardown
 * racing the next interaction, so a click lands while focus is mid-transfer and no window is ever
 * created — reappearing one step further along, at the sub-workspace open. That is a HYPOTHESIS: it
 * fits the timings and the prior art, and it has not been reproduced on demand.
 */
export const NEW_WINDOW_TIMEOUT_MS = 30_000;


/**
 * How long to wait for a filesystem effect to become observable (spec 034).
 *
 * A drag that moves a folder is not one syscall: it is a renderer gesture, an IPC hop, a real
 * `rename` on a real disk, and a watcher waking up to notice. Polling for the result is the RIGHT
 * pattern — these sites already use `expect.poll` rather than a sleep — but 10s to complete that
 * chain is another budget sized on a quiet machine. `explorer-tree-state` flaked on exactly this in
 * the 034 verification run, waiting for a moved `child.txt` that arrived late rather than never.
 *
 * NOTE the wider problem this only partly addresses: roughly a dozen other spec files poll for a
 * filesystem effect on the same 10s budget. They did not flake in this run, which is not the same as
 * being right. Sweeping them belongs to the wait-and-budget work (FR-015 to FR-022), not here.
 */
export const FILE_OP_TIMEOUT_MS = 30_000;

/**
 * When a teardown phase is worth reporting (#211).
 *
 * 2s is comfortably above a healthy teardown (an app that closes when asked is a few hundred ms) and
 * far below the 15s grace, so anything printed is genuinely slow rather than merely unlucky.
 */
const SLOW_TEARDOWN_PHASE_MS = 2_000;

/** When a close has waited long enough to start recording who holds the app's stdio (#700), and how often after. */
const STALL_SAMPLE_AFTER_MS = 2_000;
const STALL_SAMPLE_EVERY_MS = 1_000;

/**
 * When the WHOLE teardown is worth reporting.
 *
 * Playwright's worker-teardown budget is 30s. Reporting at 10s gives a clear margin: a run that is
 * heading for the cliff says so before it goes over, rather than only when the worker is already
 * dead and the evidence has gone with it.
 */
const SLOW_TEARDOWN_TOTAL_MS = 10_000;

/**
 * Force-kill an OS process and its entire child tree, best-effort and BOUNDED.
 *
 * Lives in `./process-tree.ts` so it can be proved at the integration layer without dragging
 * `@playwright/test` and `@throng/persistence` into a vitest worker (034 FR-045). Re-exported here
 * because this is the name ~a dozen specs and `shutdownApp` already import.
 *
 * Proved by `packages/ui/tests/integration/force-kill-process-tree.integration.test.ts`, which
 * replaced `harness-shutdown.e2e.ts`.
 */
export { forceKillProcessTree };

/**
 * Tear down the Electron app without teardown hangs. Two distinct hazards, both closed here:
 *
 * 1) **The close handshake.** The main window intercepts its `close` event to show the app-close
 *    warning (FR-015) — so a plain `app.close()` (especially with a sub-workspace window also open)
 *    stalls waiting on a prompt Playwright never answers, and the windows "hang around". We
 *    **destroy** every BrowserWindow in the main process (destroy fires no `close` event, bypassing
 *    the handshake), which triggers `window-all-closed → app.quit()`, with a short settle between
 *    the sub-workspace windows and the main window.
 *
 * 2) **A wedged app hanging WORKER teardown (issue #75).** When a test times out, Playwright runs
 *    this teardown against an app that may already be wedged — a stuck renderer that never answers
 *    `evaluate`, an undead child keeping the process alive. An unbounded `app.close()` then rides
 *    out the *worker-teardown* budget and Playwright reports "1 error was not a part of any test" —
 *    a NON-test error that NO retry absorbs and that hard-reds the shard. So the graceful path is
 *    RACED against a deadline; if it does not complete, we force-kill the whole Electron process
 *    tree. Teardown is thereby bounded by construction and can never blow the worker budget.
 */
export async function shutdownApp(app: ElectronApplication): Promise<void> {
  // The app may ALREADY have exited on its own — many specs trigger the app's own quit (TERMINATE
  // ALL / an ordinary close that drains and quits) in the test body. Once the Electron process is
  // gone, Playwright's `app.process()` throws ("Cannot read properties of undefined"), so read the
  // pid defensively: no process ⇒ nothing to force-kill, and the graceful path below no-ops fast.
  let pid: number | undefined;
  let userData: string | undefined;
  try {
    pid = app.process().pid;
    userData = userDataDirOf(app.process().spawnargs);
  } catch {
    pid = undefined;
  }
  // Read now, while the app is alive: once it has gone, nothing says which pipes `close` is waiting on.
  const stdio = pid === undefined ? [] : stdioIdentities(pid);
  // Listened for before anything is asked of the app, so an exit during the destroys below is not missed. Never settles
  // for an app whose process could not be read: the graceful path then rests on `app.close()` alone, as before.
  const processClosed = new Promise<void>((resolve) => {
    try {
      const child = app.process();
      if (child.exitCode !== null || child.signalCode !== null) resolve();
      else child.once('close', () => resolve());
    } catch {
      /* already gone: `app.close()` settles at once */
    }
  });
  // The graceful path: destroy detached sub-workspace windows first (the child windows), settle,
  // then destroy whatever remains (the main window) — mirrors the manual "switch focus, close both
  // windows with a beat between" that avoids the handshake hang — then finalise with app.close().
  // With no child window there is nothing to put a beat between, so most apps skip it: this runs for
  // every launch in the suite, about 300 of them per gate.
  //
  // `steps` records how far the graceful path got, so a stall names its side of the quit: stuck in a
  // destroy, main's event loop was not answering before the quit was asked for; stuck in `app.close()`,
  // the quit was asked for and the process did not end (hosted macOS, 1.0.0-beta1 run 44412213087).
  const began = Date.now();
  const steps: string[] = [];
  const step = (name: string): void => {
    steps.push(`${name} +${Date.now() - began}ms`);
  };
  const graceful = (async () => {
    step('destroy children');
    const children = await app
      .evaluate(({ BrowserWindow }) => {
        const wins = BrowserWindow.getAllWindows();
        // Heuristic: the earliest-created window is the main one; destroy the rest first.
        const [, ...rest] = wins.sort((a, b) => a.id - b.id);
        for (const w of rest) if (!w.isDestroyed()) w.destroy();
        return rest.length;
      })
      .catch(() => 0);
    if (children > 0) await new Promise((r) => setTimeout(r, 200));
    step('destroy main');
    await app
      .evaluate(({ BrowserWindow }) => {
        for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.destroy();
      })
      .catch(() => {});
    await new Promise((r) => setTimeout(r, 50));
    step('app.close');
    // #700: the app's own process ending — exited, and every copy of its stdio closed — IS the graceful close. Playwright's
    // `close()` asks main to quit over the inspector and waits for that call too; when main has already quit on its own
    // (destroying the last window ends it), the call can go unanswered for the whole grace. The Linux lane measured it:
    // main gone, nothing holding its stdio as root at +2 s, and `close()` still pending at 15 s, 13 rounds in 30.
    await Promise.race([app.close().catch(() => {}), processClosed.then(() => step('process closed'))]);
  })();

  /*
   * #700: who holds the app's stdio while `close` waits, and when each lets go. A healthy close is over in about a second,
   * so sampling starts only after STALL_SAMPLE_AFTER_MS; from then a line is added whenever the set of holders changes.
   * A single scan at the end of the grace has twice reported "(nobody)" for a close that was still waiting.
   */
  const timeline: string[] = [];
  let sampler: ReturnType<typeof setInterval> | undefined;
  const sampleStart =
    process.platform === 'linux' && stdio.length > 0
      ? setTimeout(() => {
          let last = '';
          const sample = (): void => {
            const holders = stdioHoldersAsRoot(stdio);
            const now = holders.join('\n') || '(nobody)';
            if (now !== last) timeline.push(`+${Date.now() - began}ms:\n${now}`);
            last = now;
          };
          sample();
          sampler = setInterval(sample, STALL_SAMPLE_EVERY_MS);
        }, STALL_SAMPLE_AFTER_MS)
      : undefined;
  const settledGracefully = await Promise.race([
    graceful.then(() => true),
    new Promise<boolean>((r) => setTimeout(() => r(false), SHUTDOWN_GRACE_MS)),
  ]);
  clearTimeout(sampleStart);
  clearInterval(sampler);
  if (timeline.length > 0) {
    console.warn(`[teardown] the app's stdio holders while its close waited (${settledGracefully ? `closed after ${Date.now() - began}ms` : 'did not close'}):\n${timeline.join('\n')}`);
  }

  if (!settledGracefully && pid !== undefined) {
    // Name what kept the close waiting before it is killed: `app.close()` settles on the process's `close`, which needs
    // the main process gone AND every holder of its stdio closed. The gate's Linux lane has twice waited out the whole
    // grace on its first launch (1.0.0-alpha17), with nothing in the logs to say which.
    if (process.platform !== 'win32') {
      try {
        const group = execFileSync('ps', ['-eo', 'pid=,pgid=,ppid=,stat=,args=', '-ww'], { encoding: 'utf8', timeout: 5000 })
          .split('\n')
          .filter((line) => line.trim().split(/\s+/)[1] === String(pid));
        console.warn(`[teardown] the app (pid ${pid}) did not close within ${SHUTDOWN_GRACE_MS}ms; graceful steps reached: ${steps.join(', ')}; its process group:\n${group.join('\n') || '(empty: the main process and its children have exited)'}`);
        // An empty group is not the end of it: `close` also waits on every OTHER holder of the app's descriptors 1–4,
        // and a process in its own session (a detached daemon) is in no group of the app's. Name them (Linux: /proc).
        if (process.platform === 'linux') {
          const holders = stdioHolders(stdio);
          console.warn(`[teardown] still holding the app's stdio (${stdio.join(' ') || 'unread'}):\n${holders.join('\n') || '(nobody)'}`);
        }
      } catch {
        /* best-effort: the force-kill below still runs */
      }
      // What the app itself last wrote: the group above says only that the process lingered, never on which step.
      if (userData !== undefined) {
        try {
          console.warn(`[teardown] the app's own logs at the stall:\n${appLogTails(userData)}`);
          keepAppLogs(userData, join(test.info().outputDir, 'app-logs', `shutdown-stall-${pid}`));
        } catch {
          /* best-effort: outside a test, or the folder went with the process */
        }
      }
      // macOS: the process group alone cannot say what a live main process is doing. `sample` (shipped with macOS,
      // no privileges for our own child) writes every thread's stack beside the test's other results.
      if (process.platform === 'darwin') {
        try {
          const file = join(test.info().outputDir, `shutdown-stall-${pid}.sample.txt`);
          mkdirSync(dirname(file), { recursive: true });
          // A hosted runner's Electron can refuse `sample` its task port, which `sample` reports on stderr and still
          // exits 0, writing nothing: the 2026-11-28 stall said "thread stacks: <file>" and uploaded no file. Run it as
          // root where sudo needs no password (CI), and keep what it printed beside the stacks either way.
          const args = [String(pid), '2', '-mayDie', '-file', file];
          const run = (cmd: string, argv: string[]): string => {
            const r = spawnSync(cmd, argv, { encoding: 'utf8', timeout: 8_000 });
            return `$ ${cmd} ${argv.join(' ')}\nexit ${r.status ?? r.signal}\n${r.stdout ?? ''}${r.stderr ?? ''}`;
          };
          const printed = process.env.CI ? run('sudo', ['-n', '/usr/bin/sample', ...args]) : run('/usr/bin/sample', args);
          writeFileSync(`${file}.log`, printed);
          console.warn(`[teardown] the stalled app's thread stacks: ${existsSync(file) ? file : `none written; see ${file}.log`}`);
        } catch {
          /* best-effort: outside a test, or the process went while sampling */
        }
      }
    }
    forceKillProcessTree(pid);
    // The process is gone now, so this resolves immediately and lets Playwright observe the exit
    // rather than waiting on its own internal kill timeout.
    await app.close().catch(() => {});
  }
}

/**
 * A failed test's app logs, copied out of its user-data folder before teardown deletes it, into the test's output
 * folder, which the E2E jobs upload as `app-logs-e2e-*`. A passing test keeps nothing. `failing` is for a caller that
 * holds the error before Playwright has recorded it (`runApp`); otherwise the test's status decides, which an
 * `afterEach` sees and an `afterAll` does not. Best-effort: outside a test it does nothing.
 */
function keepLogsOfFailedTest(userData: string, failing = false): void {
  try {
    const info = test.info();
    if (!failing && info.status === info.expectedStatus) return;
    keepAppLogs(userData, join(info.outputDir, 'app-logs', basename(userData)));
  } catch {
    /* not inside a test */
  }
}

/** How long a SIGTERMed app-spawned daemon gets to end its terminals and exit before it is SIGKILLed. */
const DAEMON_EXIT_GRACE_MS = 5_000;

/** True while `pid` is a live process: `kill(pid, 0)` probes without signalling; EPERM still means alive. */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Poll until `pid` has exited or `ms` has passed; true when it has gone. */
async function waitForExit(pid: number, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (isAlive(pid)) {
    if (Date.now() >= deadline) return false;
    await new Promise((r) => setTimeout(r, 50));
  }
  return true;
}

/**
 * Kill a detached daemon the APP spawned — asked for its pid via health.ping — and WAIT FOR IT TO GO.
 *
 * ══ WHY THE WAIT IS THE POINT (1.0.0-beta1, run 44479757262) ══
 *
 * Playwright launches Electron with descriptors 1–4 piped and settles `app.close()` only when every copy of them has
 * closed. Descriptors 3 and 4 are not close-on-exec, so Node's `spawn` hands them to everything the app starts — the
 * detached daemon included, which runs in its own session and so in no process group of the app's. Measured on Linux
 * (`stdioHolders` in `process-tree.ts`): with the app and its whole group gone, the daemon alone still held `fd3`/`fd4`,
 * and `close` waited out the full shutdown grace for it. This used to SIGTERM it and sleep 300 ms, a fixed delay that
 * decided: a daemon slower than that to exit — or one not yet answering, so never signalled — left `shutdownApp` to
 * wait 15 s and be force-killed, which `app-shell`'s "closes cleanly" bound then reported as the APP failing to close.
 *
 * So the exit is awaited, not assumed; a daemon that outlives {@link DAEMON_EXIT_GRACE_MS} is SIGKILLed and said so.
 *
 * `listenMs` keeps asking while nobody is listening yet, for a caller that knows the app spawns a daemon and may close
 * before that daemon is up. Default 0: a daemon a test already killed must not cost every teardown a wait.
 */
export async function killAppSpawnedDaemon(pipeName: string, listenMs = 0): Promise<void> {
  const deadline = Date.now() + listenMs;
  let pong = await pingDaemonPid(pipeName);
  while (!pong?.pid && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
    pong = await pingDaemonPid(pipeName);
  }
  if (!pong?.pid) {
    if (listenMs > 0) console.warn(`[teardown] no daemon answered on ${pipeName} within ${listenMs}ms; nothing was killed`);
    return;
  }
  const pid = pong.pid;
  const began = Date.now();
  try {
    process.kill(pid);
  } catch {
    return; // already gone
  }
  if (await waitForExit(pid, DAEMON_EXIT_GRACE_MS)) return;
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    /* went in between */
  }
  const gone = await waitForExit(pid, 2_000);
  console.warn(`[teardown] the app's daemon (pid ${pid}) ignored SIGTERM for ${DAEMON_EXIT_GRACE_MS}ms; SIGKILLed, ${gone ? 'gone' : 'STILL ALIVE'} after ${Date.now() - began}ms`);
}

/** One health.ping on `pipeName`: the daemon's reply, or null when nobody answered within 2 s. */
function pingDaemonPid(pipeName: string): Promise<{ pid?: number } | null> {
  return new Promise<{ pid?: number } | null>((resolve) => {
    const socket = connect(resolveIpcAddress(pipeName));
    let buffer = '';
    const done = (v: { pid?: number } | null): void => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
      resolve(v);
    };
    const timer = setTimeout(() => done(null), 2000);
    socket.setEncoding('utf8');
    socket.on('connect', () =>
      socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'health.ping', params: {} })}\n`),
    );
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      const nl = buffer.indexOf('\n');
      if (nl < 0) return;
      try {
        done(JSON.parse(buffer.slice(0, nl)).result ?? null);
      } catch {
        done(null);
      }
    });
    socket.on('error', () => done(null));
  });
}

/**
 * How long to pause at each {@link step}, so a run can be WATCHED (`THRONG_E2E_STEP_MS=1500`).
 *
 * Zero by default, which makes every call below a no-op: an E2E suite must not get slower because
 * somebody once needed to see it. An Electron run already puts a real window on screen, so the only
 * thing missing when a defect has to be observed by eye is time between the actions.
 */
export const E2E_STEP_MS = Number(process.env.THRONG_E2E_STEP_MS ?? 0);

/** Pause between steps when observing, and say what is about to happen. */
export async function step(win: Page, label: string): Promise<void> {
  if (E2E_STEP_MS <= 0) return;
  console.log(`[step] ${label}`);
  // sleep-justified: this is the deliberate slow-motion debug knob documented on E2E_STEP_MS above
  // sleep-justified: — opt-in only (THRONG_E2E_STEP_MS), zero by default, and the entire function
  // sleep-justified: returns before this line when it is unset, so a normal run pays nothing for it.
  // sleep-justified: there is no condition to wait on here: the whole point is an artificial pause
  // sleep-justified: for a human to watch, not a race the suite needs to resolve.
  await win.waitForTimeout(E2E_STEP_MS);
}

/** Typing delay: slow enough to read when observing, normal otherwise. */
export const TYPE_DELAY = E2E_STEP_MS > 0 ? 180 : 40;

/** Create a project via the form (folder filled manually; dialog stays stubbed). */
export async function createProject(win: Page, name: string, root: string): Promise<void> {
  // @dnd-kit's pointer sensor swallows every click for 50ms after a drag ends (a capture-phase
  // listener it removes on a timer). On a shared app the previous test's drop can be that recent,
  // so the click is retried until the form shows. Only a lost click is retried: once the form is up
  // nothing clicks New project again.
  //
  // #723: on a fresh shared app this is the first action, and `firstWindow()` resolving is not the
  // renderer being clickable. Wait for the button on its own budget first, then bound each click so
  // `toPass` can actually retry and its final error names why the click failed.
  await expect(win.getByTestId('project-new')).toBeVisible({ timeout: 30_000 });
  await expect(async () => {
    await win.getByTestId('project-new').click({ timeout: 2_000 });
    await expect(win.getByTestId('project-form')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await win.getByTestId('project-root-input').fill(root);
  await win.getByTestId('project-name-input').fill(name);
  // The rows that exist BEFORE the save. On a shared app an earlier test may have created a project of
  // the same name, and that project is usually still the active one when the save lands — so "the
  // active row contains the name" matches the OLD row, its id is read, and the pane (which correctly
  // moves to the new project) is then waited on for an id it will never show. Waiting for an active row
  // that is not one of these is what makes the create unambiguous.
  const before = new Set(
    await win.locator('.project-item').evaluateAll((els) => els.map((el) => el.getAttribute('data-testid'))),
  );
  await win.getByTestId('project-save').click();
  const active = win.locator('.project-item[data-active="true"]');
  await expect
    .poll(async () => {
      const ids = await active.evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
      return ids.length === 1 && !before.has(ids[0] ?? null);
    }, { message: `the new project "${name}" never became the active row` })
    .toBe(true);
  await settleOnActiveProject(win, name);
}

/**
 * Wait until the WORKSPACE is showing the named project — not merely until its sidebar row has gone
 * active. Returns the project's id.
 *
 * ══ WHY THE ROW IS THE WRONG SIGNAL, AND THE PANE IS THE RIGHT ONE (#290) ══
 *
 * Opening a project is optimistic and SYNCHRONOUS on the sidebar's side: `switchProject` in
 * `projects-store.tsx` calls `setOpenedId(id)` before it awaits anything, so `data-active` flips on
 * the click. The workspace's side is neither. `workspace-store.tsx`'s layout effect awaits
 * `client.load(projectId)` — a real round trip — and it deliberately does NOT clear `layout` while
 * that is in flight, because blanking the pane on every switch was a visible flash.
 *
 * So there is a window, one RPC long, in which the sidebar says the new project and the DOM still
 * holds the OLD project's `<TabGroup/>`. A caller that reads a panel id in that window gets a panel
 * belonging to the project it just left. Nothing then recovers: `terminal-<that id>` is an element
 * that can never exist, so the next locator waits out its whole budget and fails with
 * "element(s) not found" — a stale id read a few milliseconds too early, wearing the costume of a
 * slow app.
 *
 * MEASURED, not reasoned about — twice, years apart, from opposite ends.
 *
 * The FIRST measurement is why this wait existed at all: in a full-suite run under six CPU hogs, a
 * stale id read straight after `createProject` accounted for four of six failures, every one a 30s
 * timeout, plus two CI failures on that branch. It was fixed by waiting for `data-active`, which
 * narrowed the window without closing it.
 *
 * The SECOND (#290) closed it. A probe switched between two projects 150 times on an idle machine,
 * reading the pane id and the panel id in a single pass:
 *
 *     workspace-pane still on the outgoing project    3 / 150
 *     firstPanelId returned its panel — data-active    2 / 150
 *     firstPanelId returned its panel — data-project   0 / 150
 *
 * The gap between 3 and 2 is the part worth keeping: on one trip the window was open, but
 * `firstPanelId`'s own round trip was enough for the layout to land. EVERY extra hop between the
 * click and the read shrinks the failure rate without closing anything, which is exactly how this
 * survived as "one gate run in six" rather than presenting as an outright bug.
 *
 * `data-project` on the workspace pane (`app.tsx`) is the honest signal because it is stamped from
 * `layout.projectId` — the very state whose arrival mounts the new panels, in the same commit. When
 * it reads the project we asked for, the panels on screen are that project's by construction.
 *
 * The `data-active` wait is kept as well, and deliberately: it is what makes a failure legible.
 * Without it, a project that never opens at all fails here on the pane attribute, which does not say
 * whether the click landed. Keyed on `data-active` rather than the name because `hasText` is a
 * SUBSTRING match over the row's whole text and can resolve to more than one row in a file that
 * accumulates projects; exactly one project is active, which makes it the unambiguous handle.
 */
export async function settleOnActiveProject(win: Page, name: string): Promise<string> {
  const active = win.locator('.project-item[data-active="true"]');
  await expect(active).toHaveCount(1);
  await expect(active).toContainText(name);
  const id = ((await active.getAttribute('data-testid')) ?? '').replace('project-item-', '');
  if (id === '') {
    throw new Error(`settleOnActiveProject: the active row for "${name}" carries no data-testid`);
  }
  await expect(win.getByTestId('workspace-pane')).toHaveAttribute('data-project', id);
  await columnsStill(win);
  return id;
}

/**
 * Wait until the window's columns have finished sliding to their widths. A side pane that shows or hides moves them for
 * 0.18 s (`theme.css`, `.throng-shell`), and a box measured meanwhile is a few pixels off the one it ends at. Asking for
 * the animations applies pending styles first, so a slide that is due counts as running. A window that draws no frames
 * never ends one, hence the limit.
 */
export async function columnsStill(win: Page): Promise<number> {
  return win.evaluate(async () => {
    const slides = document.getAnimations().filter((a) => a instanceof CSSTransition && a.transitionProperty === 'grid-template-columns');
    const ended = Promise.all(slides.map((slide) => slide.finished.catch(() => undefined)));
    await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 2000))]);
    return slides.length;
  });
}

/**
 * Switch to an already-created project by name and wait for its workspace to be the one on screen.
 *
 * Every caller that clicks a project row and then reads panel state wants this rather than the click
 * alone; see {@link settleOnActiveProject} for the window it closes.
 */
export async function switchProject(win: Page, name: string): Promise<string> {
  await win.locator('.project-item').filter({ hasText: name }).first().click();
  return settleOnActiveProject(win, name);
}

/** Accept however many confirmation steps this panel's close asks for. */
export async function acceptConfirmations(win: Page): Promise<void> {
  const dialog = win.getByTestId('confirm-dialog');
  for (let i = 0; i < 3; i += 1) {
    const appeared = await dialog
      .waitFor({ state: 'visible', timeout: 3000 })
      .then(() => true)
      .catch(() => false);
    if (!appeared) break;
    await win.getByTestId('confirm-accept').click();
    // Wait for THIS dialog to actually close before the next iteration looks for another one —
    // otherwise a not-yet-closed dialog would be mistaken for a fresh, unconfirmed one.
    await dialog.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }
}

export async function firstPanelId(win: Page): Promise<string> {
  // `.evaluate()` auto-waits for the element, so this cannot race the panel into existence — but it
  // CAN return '' if the node lacks the attribute, and an empty id builds testids that match
  // nothing. Fail here, naming the cause, rather than 30s later at an unrelated locator.
  const id = await win
    .locator('.panel-box')
    .first()
    .evaluate((el) => (el as HTMLElement).dataset.panelId ?? '');
  if (id === '') throw new Error('firstPanelId: a .panel-box exists but carries no data-panel-id');
  return id;
}

/**
 * Where to press to drag (or plainly click) a panel by its header: the centre of its TITLE.
 *
 * Not the header's centre. The header is a drag handle that refuses a press landing on one of its
 * controls (#406, `drag-handle.ts`), and on a narrow panel the controls on the right reach the middle —
 * 054 added Enter Focus Mode beside the +, and a quarter-width panel's centre then sat on it, so the drag
 * never started. The title is never interactive, so a press there always reaches the handle.
 */
export function panelGrip(win: Page, panelId: string): Locator {
  return win.getByTestId(`panel-handle-${panelId}`).locator('.panel-box__title').first();
}

export async function panelIds(win: Page): Promise<string[]> {
  /*
   * `evaluateAll` does NOT auto-wait — unlike `evaluate`, it resolves against whatever matches right
   * now, which is `[]` before the workspace renders. Callers index into it (`(await panelIds(win))[0]`)
   * and interpolate `undefined` into a testid, then wait out the whole budget for `panel-add-undefined`.
   */
  await expect(win.locator('.panel-box').first()).toBeAttached();
  return win.locator('.panel-box').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.panelId ?? ''));
}

/** A split direction, as the **+** menu and the Split submenu name it (048). */
export type SplitDirectionName = 'down' | 'up' | 'right' | 'left';

/**
 * Split `panelId` through its **+** button (048 FR-010): click it, choose the item.
 *
 * The **+** no longer adds a panel by itself — it opens a four-way menu, and nothing exists until an item
 * is chosen. Every spec that used to click `panel-add-<id>` and then deal with a rename box goes through
 * here; the new panel takes focus and opens in NO rename mode (FR-002), so there is no box to commit.
 * It does not wait for the new panel: callers assert the count they expect, as they always did.
 *
 * A panel too narrow for its **+** draws none (067 FR-069b) — the default 900 px window halves into panels that are —
 * and the header menu's Split submenu, the same four items, is used instead.
 */
export async function splitPanelViaMenu(
  win: Page,
  panelId: string,
  direction: SplitDirectionName = 'right',
): Promise<void> {
  const label = `Split ${direction.charAt(0).toUpperCase()}${direction.slice(1)}`;
  if (await headerControlDrawn(win, panelId, 'panel-add')) {
    await win.getByTestId(`panel-add-${panelId}`).click();
  } else {
    await win.getByTestId(`panel-handle-${panelId}`).click(TITLE_BAR_MENU);
    await win.getByTestId('menu-item-Split').click();
  }
  await win.getByTestId(`menu-item-${label}`).click();
}

/**
 * Whether the panel header draws one of its width-dependent controls (`panel-add`, `panel-maximise`, `panel-close`,
 * `panel-back`, `panel-forward`) — 067 FR-069b hides them, a whole control at a time, as the header narrows; every
 * one stays on the header menu. Read after the header has been measured: two frames, so the ResizeObserver's
 * width has reached React and the header re-rendered.
 */
export async function headerControlDrawn(win: Page, panelId: string, control: string): Promise<boolean> {
  await expect(win.getByTestId(`panel-handle-${panelId}`)).toBeVisible();
  await win.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  return (await win.getByTestId(`${control}-${panelId}`).count()) > 0;
}

/**
 * Close (destroy) `panelId` through its ✕, or its header menu's row where the header is too narrow to draw the ✕
 * (067 FR-069b). The caller handles any confirmation, as it did for the ✕.
 */
export async function closePanelViaHeader(win: Page, panelId: string): Promise<void> {
  if (await headerControlDrawn(win, panelId, 'panel-close')) {
    await win.getByTestId(`panel-close-${panelId}`).click();
    return;
  }
  await win.getByTestId(`panel-handle-${panelId}`).click(TITLE_BAR_MENU);
  await win.locator('[data-testid="menu-item-Destroy Panel"], [data-testid="menu-item-Close Panel"]').first().click();
}

/**
 * Whether `panelId`'s Back or Forward is enabled — read from the button, or from the header menu's row where the
 * header is too narrow to draw the buttons (067 FR-069b). The menu is closed again before returning.
 */
export async function historyStepEnabled(win: Page, panelId: string, which: 'back' | 'forward'): Promise<boolean> {
  if (await headerControlDrawn(win, panelId, `panel-${which}`)) return win.getByTestId(`panel-${which}-${panelId}`).isEnabled();
  await win.getByTestId(`panel-handle-${panelId}`).click(TITLE_BAR_MENU);
  const row = win.getByTestId(`menu-item-${which === 'back' ? 'Back' : 'Forward'}`);
  await expect(row).toBeVisible();
  const enabled = (await row.getAttribute('aria-disabled')) !== 'true' && !(await row.isDisabled());
  await win.keyboard.press('Escape');
  await expect(row).toHaveCount(0);
  return enabled;
}

/**
 * Add `n` panels to the active tab by splitting the LAST panel to its right each time, so the panels
 * read left to right in creation order (p1 | p2 | p3).
 *
 * **Race — the baseline.** The workspace renders NO panels until its layout has loaded (the
 * tab group returns an empty fragment while `layout` is null), and {@link createProject} returns
 * as soon as the project appears in the sidebar, which is *before* that round-trip lands. Neither
 * `count()` nor `evaluateAll()` auto-waits, so a baseline read inside that window is 0 — the
 * click still works, and every assertion built on the baseline is then off by one. Settle on a
 * rendered workspace before reading anything.
 *
 * The widths are NOT equal thirds any more: each split halves the slot it is made in, so three panels
 * are 25% | 25% | 50%. A spec that needs equal panels asserts that itself rather than through here.
 */
export async function addPanels(win: Page, n: number): Promise<void> {
  await expect(win.locator('.panel-box').first()).toBeVisible();
  for (let i = 0; i < n; i += 1) {
    const before = await win.locator('.panel-box').count();
    const ids = await panelIds(win);
    await splitPanelViaMenu(win, ids[ids.length - 1]!, 'right');
    await expect(win.locator('.panel-box')).toHaveCount(before + 1);
  }
}

/**
 * Close the inline rename a new TAB opens in — and do not return until no rename input is open.
 *
 * `tab-add` opens the new tab in rename mode (`onNewTab={() => setRenamingTabId(ws.addTab())}`), and
 * the input `autoFocus`es a render after the chip appears, so a blind `keyboard.press('Enter')` after
 * the click races the input's mount: it commits nothing, the input then mounts, and it STAYS OPEN. A
 * panel's rename box is gone (048 FR-030); a tab's is not.
 */
export async function commitTabRename(win: Page): Promise<void> {
  const testIdPrefix = 'tab-rename-input-';
  const rename = win.locator(`[data-testid^="${testIdPrefix}"]`);
  const appeared = await rename
    .waitFor({ state: 'visible', timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (appeared) {
    await expect(rename).toBeFocused();
    await win.keyboard.press('Enter');
  }
  await expect(rename).toHaveCount(0);
}

/**
 * Settle on a RENDERED window before reading any raw state (017 FR-013).
 *
 * A test may not measure the interface before the interface exists. The trap this closes is a
 * *negative* opening assertion — `await expect(x).toHaveCount(0)` — which a DOM that has not
 * rendered anything at all satisfies **vacuously**. It passes instantly, proves nothing, and reads
 * to the next author exactly like a wait. Assert something is PRESENT first; assert absence after.
 *
 * The root is a parameter because `.throng-shell` exists only in the main and sub-workspace
 * windows — the Preferences window's root is `.prefs-root`.
 */
export async function settle(win: Page, root = '.throng-shell'): Promise<void> {
  await expect(win.locator(root)).toBeVisible();
}

/**
 * Element geometry, measured only once the element has STOPPED MOVING (017 FR-013a).
 *
 * Two things are wrong with the read this replaces —
 * `page.evaluate(() => document.querySelector(…).getBoundingClientRect())`:
 *
 *   1. It does not wait for the element to exist, so it throws on null or measures an element the
 *      stylesheet has not reached yet.
 *   2. It does not wait for the element to be STILL. The pane layout animates
 *      (`grid-template-columns`, 180ms), so a read taken mid-transition is a real number that
 *      describes a moment nobody cares about — and it differs from run to run purely by timing.
 *
 * `locator.boundingBox()` fixes (1) but NOT (2): it waits for visibility, not for stability. So we
 * poll until two consecutive boxes agree. That is a genuine *condition* — "the element has stopped
 * moving" — and it is why this helper can replace `waitForTimeout(300)` rather than merely hide it.
 * A sleep asserts that 300ms is always enough; this asserts that the thing you are about to measure
 * has actually settled.
 *
 * Throws rather than returning null, so a missing element cannot slide into a `NaN` comparison that
 * silently passes.
 */
export async function geom(
  locator: Locator,
): Promise<{ x: number; y: number; w: number; h: number }> {
  await expect(locator).toBeVisible();

  let previous: { x: number; y: number; width: number; height: number } | null = null;
  let settledBox: { x: number; y: number; width: number; height: number } | null = null;

  await expect
    .poll(
      async () => {
        const current = await locator.boundingBox();
        if (!current) return false;
        const still =
          previous !== null &&
          Math.abs(current.x - previous.x) < 0.5 &&
          Math.abs(current.y - previous.y) < 0.5 &&
          Math.abs(current.width - previous.width) < 0.5 &&
          Math.abs(current.height - previous.height) < 0.5;
        previous = current;
        if (still) settledBox = current;
        return still;
      },
      {
        timeout: 10_000,
        message: `geom(): ${locator.toString()} never stopped moving (still animating?)`,
        intervals: [50, 50, 100, 100, 250],
      },
    )
    .toBe(true);

  if (!settledBox) {
    throw new Error(
      `geom(): element never became visible, so it has no box: ${locator.toString()}. ` +
        'Settle on it first (see settle()).',
    );
  }
  const box: { x: number; y: number; width: number; height: number } = settledBox;
  return { x: box.x, y: box.y, w: box.width, h: box.height };
}

/**
 * The viewport point at the CENTRE of one character of rendered text (045).
 *
 * Written for terminal links, where a test has to put the pointer inside a specific token on a
 * specific row. The obvious arithmetic — a row's width divided by a column count read from some
 * other row's `textContent` — is wrong in a way that passes silently: a blank row reports a length
 * of zero, the cell width comes out roughly double, and the pointer lands well past the token while
 * the test reports only that nothing was underlined. Measured once, on `terminal-links.e2e.ts`.
 *
 * A DOM Range over the actual text node is exact instead, and needs no column count at all. It also
 * FAILS LOUDLY: the row's whole rendered text is in the error, so "the pointer missed" and "the row
 * does not say what the test thinks" are two different messages rather than one silent timeout.
 *
 * `index` is an offset into `token`, so a caller aims a few characters inside a link rather than at
 * its first cell — an edge cell is where a hover is least reliable.
 */
export async function charPoint(
  row: Locator,
  token: string,
  index = 0,
): Promise<{ x: number; y: number }> {
  await expect(row).toBeVisible();
  return row.evaluate(
    (el, [want, into]: [string, number]) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      let text = '';
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        nodes.push(node);
        text += node.textContent ?? '';
      }
      // xterm's DOM renderer may draw a space as a no-break space; the offsets are the same either way.
      const start = text.replace(/\u00a0/g, ' ').indexOf(want);
      if (start < 0) {
        throw new Error(`charPoint: this row does not contain ${want}. It reads: ${JSON.stringify(text)}`);
      }
      const at = start + into;
      let seen = 0;
      for (const node of nodes) {
        const length = (node.textContent ?? '').length;
        if (at < seen + length) {
          const range = document.createRange();
          range.setStart(node, at - seen);
          range.setEnd(node, at - seen + 1);
          const rect = range.getBoundingClientRect();
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        }
        seen += length;
      }
      throw new Error(`charPoint: offset ${at} is past the end of ${JSON.stringify(text)}`);
    },
    [token, index] as [string, number],
  );
}

/**
 * The text of one terminal row that throng's link mark is DRAWN under (045 FR-135 – FR-139).
 *
 * The mark is an xterm decoration (`link-marks.ts`) — an element of its own in the decoration
 * container, positioned over the cells, and not a style on the cells' spans. So "which characters are
 * marked" is geometry: every character of the row whose centre falls inside a `.terminal-link-mark`
 * box on the same row. `hover: true` counts only marks in the hover state
 * (`.terminal-link-mark--hover`), which is what a hovered link draws on every row it occupies.
 *
 * xterm's OWN link visuals (the inline `text-decoration: underline` it writes on hover, and the
 * `xterm-underline-5` class on OSC 8 cells) are switched off inside a terminal panel, so reading
 * those would measure nothing — which is exactly how `terminal-links.e2e.ts` went red the day they
 * were.
 */
export async function linkMarkedText(row: Locator, opts: { hover?: boolean } = {}): Promise<string> {
  await expect(row).toBeVisible();
  return row.evaluate((el, hoverOnly: boolean) => {
    const rowBox = el.getBoundingClientRect();
    const marks = [...(el.closest('.xterm')?.querySelectorAll<HTMLElement>('.terminal-link-mark') ?? [])]
      .filter((m) => !hoverOnly || m.classList.contains('terminal-link-mark--hover'))
      .map((m) => m.getBoundingClientRect())
      .filter(
        (b) =>
          b.width > 0 &&
          b.height > 0 &&
          b.top < rowBox.bottom - rowBox.height / 4 &&
          b.bottom > rowBox.top + rowBox.height / 4,
      );
    let out = '';
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const text = node.textContent ?? '';
      for (let i = 0; i < text.length; i += 1) {
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const c = range.getBoundingClientRect();
        const cx = c.left + c.width / 2;
        if (marks.some((b) => cx > b.left && cx < b.right)) out += text[i];
      }
    }
    return out;
  }, opts.hover === true);
}

/**
 * What throng's own counters say about one terminal panel — attached to a failure so a red on a
 * machine nobody can reach says WHERE the typing stopped: never written (the renderer dropped it),
 * written but not acknowledged (the daemon or the pty), or acknowledged and simply never echoed (the
 * shell). Best-effort: a page that refuses to evaluate yields a note, never a second failure.
 */
export async function terminalEvidence(win: Page, term: Locator): Promise<string> {
  try {
    const panelId = ((await term.getAttribute('data-testid')) ?? '').replace(/^terminal-/, '');
    const snapshot = await win.evaluate((pid) => {
      const fn = (window as unknown as { __throngTerminalDiagnostics?: () => Record<string, unknown> })
        .__throngTerminalDiagnostics;
      const entry = fn?.()[pid] as { input?: unknown; writes?: string[] } | undefined;
      return entry === undefined ? null : { input: entry.input, lastWrites: (entry.writes ?? []).slice(-16) };
    }, panelId);
    const screen = await term.locator('.xterm-screen').boundingBox();
    return JSON.stringify({ panelId, screenWidth: screen?.width ?? null, diagnostics: snapshot });
  } catch (err) {
    return `(no terminal evidence: ${String(err)})`;
  }
}

/** Run `step`, and if it fails, fail with the terminal's own evidence attached. */
async function withTerminalEvidence(win: Page, term: Locator, what: string, step: () => Promise<void>): Promise<void> {
  try {
    await step();
  } catch (cause) {
    throw new Error(`${what}\nterminal evidence: ${await terminalEvidence(win, term)}`, { cause });
  }
}

/**
 * Type a command line at a live shell prompt and run it — in three observed steps, not one gesture.
 *
 *   1. Click the terminal, and type at {@link TYPE_DELAY}: at zero delay keystrokes race the pty and
 *      can arrive scrambled (see `fenceOnEcho` in `terminal-link-once.e2e.ts`).
 *   2. Wait for the shell to ECHO `echoed` BEFORE pressing Enter. That is the proof the keystrokes
 *      reached a shell that was reading them; without it, an Enter sent into a line that never
 *      arrived fails later, on the output wait, with a message that blames the feature under test.
 *   3. Press Enter and wait for `output`.
 *
 * `echoed` must be text the command line contains and nothing on screen already does — otherwise
 * step 2 is satisfied by an earlier line. Each step's failure carries {@link terminalEvidence}.
 */
export async function runTypedCommand(
  win: Page,
  term: Locator,
  command: string,
  expected: { readonly echoed: string; readonly output: string; readonly timeout?: number },
): Promise<void> {
  const timeout = expected.timeout ?? TERMINAL_OUTPUT_TIMEOUT_MS;
  // On Linux a keystroke beaten to the prompt is echoed ahead of it, which readline does not know about, so a line long
  // enough to wrap draws wrongly: the shell still gets every character, but the check below cannot read them (measured with
  // a real ~/.bashrc and a long temp path). CI's bare account answers too fast to show it. A custom prompt just waits this out.
  if (process.platform === 'linux') {
    await expect(term).toContainText(/[$#%>]\s*$/, { timeout: 5000 }).catch(() => {});
  }
  await term.click();
  await win.keyboard.type(command, { delay: TYPE_DELAY });
  await withTerminalEvidence(win, term, `the shell never echoed the typed ${JSON.stringify(expected.echoed)}`, () =>
    expect(term).toContainText(expected.echoed, { timeout }),
  );
  await win.keyboard.press('Enter');
  await withTerminalEvidence(win, term, `${JSON.stringify(command)} never printed ${JSON.stringify(expected.output)}`, () =>
    expect(term).toContainText(expected.output, { timeout }),
  );
}

/**
 * Narrow the window so terminal output wraps, returning only once the terminal has CONFORMED to the
 * new width AND its PowerShell prompt has answered at that width. Resolves to a restore function.
 *
 * ══ WHY NOT JUST RESIZE AND TYPE ══
 *
 * A window resize reaches the shell by a chain of hops — the renderer's ResizeObserver (debounced),
 * the daemon's grid, the pty, and ConPTY's repaint of the viewport, which PSReadLine then redraws its
 * line over. Typing straight after `setContentSize` sends the keystrokes into the middle of that
 * chain. On the gate's Server 2022 runner (build 20348) that sequence lost the whole typed line 3/4
 * — the prompt stayed empty for 25s, the command never even echoed (gate run 35384128802) — while
 * it passed 4/4 on the run before (35381378387) and every time on Windows 11. WHICH hop swallowed
 * the line is a HYPOTHESIS, not a measurement: nothing on that runner recorded throng's input
 * counters, which is why every step here now fails with {@link terminalEvidence} attached. What is
 * known is that the line was typed into a resize in flight, and that is the part this removes.
 * So the wait is on two positive facts, never a duration:
 *   - the xterm's screen got narrower: xterm sizes itself ONLY from the grid the daemon broadcasts
 *     back after resizing the pty (`conformGrid` in `use-terminal.ts`), so this is the pty resized;
 *   - a command typed at the new width is echoed AND executed: `echo ('A'+'B')` prints `AB`, a
 *     string its own command line does not contain, so the wait cannot be met by the echo alone.
 */
export async function narrowTerminalWindow(
  app: ElectronApplication,
  win: Page,
  term: Locator,
  width: number,
  token: string,
): Promise<() => Promise<void>> {
  const screen = term.locator('.xterm-screen');
  const before = (await screen.boundingBox())?.width ?? 0;
  // The MAIN window, found by its page: the order of getAllWindows() promises nothing about which is first.
  const original = await app.evaluate(({ BrowserWindow }, w) => {
    const bw = BrowserWindow.getAllWindows().find(
      (x) => /index\.html/.test(x.webContents.getURL()) && !/[?&](sw|prefs|about|monitor)=/.test(x.webContents.getURL()),
    )!;
    const maximized = bw.isMaximized();
    const fullScreen = bw.isFullScreen();
    // A maximized or full-screen window ignores a resize, and the output would then not wrap at all.
    if (fullScreen) bw.setFullScreen(false);
    if (maximized) bw.unmaximize();
    const size = bw.getContentSize();
    bw.setContentSize(w, size[1]);
    return { maximized, fullScreen, size };
  }, width);
  // macOS animates an unmaximise, and a size set while it runs is overwritten when it ends: apply the width again
  // until the window reports it (or the minimum it allows, which is never wider than asked for here).
  await expect
    .poll(
      () =>
        app.evaluate(({ BrowserWindow }, w) => {
          const bw = BrowserWindow.getAllWindows().find(
              (x) => /index\.html/.test(x.webContents.getURL()) && !/[?&](sw|prefs|about|monitor)=/.test(x.webContents.getURL()),
            )!;
          if (bw.isMaximized() || bw.isFullScreen()) return Number.POSITIVE_INFINITY;
          const [cw, ch] = bw.getContentSize();
          if (cw > w) bw.setContentSize(w, ch);
          return cw;
        }, width),
      { timeout: TERMINAL_OUTPUT_TIMEOUT_MS, message: `the main window never took a ${width}px width` },
    )
    .toBeLessThanOrEqual(width);
  const restore = async (): Promise<void> => {
    await app.evaluate(({ BrowserWindow }, o) => {
      const bw = BrowserWindow.getAllWindows().find(
        (x) => /index\.html/.test(x.webContents.getURL()) && !/[?&](sw|prefs|about|monitor)=/.test(x.webContents.getURL()),
      )!;
      bw.setContentSize(o.size[0], o.size[1]);
      if (o.maximized) bw.maximize();
    }, original);
  };
  try {
    // A window already at most `width` wide (a small display's, such as a hosted macOS runner's) is the narrow
    // window this asks for: nothing shrinks, and the typed command below still proves the pty conformed.
    if (original.maximized || original.fullScreen || original.size[0] > width) {
      await withTerminalEvidence(
        win,
        term,
        `the terminal never conformed to a ${width}px window (was ${original.size.join('x')}, maximized ${original.maximized}, ` +
          `full screen ${original.fullScreen}; the renderer is ${await win.evaluate(() => `${innerWidth}x${innerHeight}`)})`,
        () => {
          // Narrower, or — where the layout hands a narrower window's space back to the terminal, as a small screen's
          // collapsing side panes do on a hosted macOS runner — the renderer at the width and the terminal's own
          // width settled across two reads. Either way the typed command below proves the pty took the size.
          let last = Number.NaN;
          return expect
            .poll(
              async () => {
                const now = (await screen.boundingBox())?.width ?? before;
                const settled = now === last && (await win.evaluate(() => innerWidth)) <= width;
                last = now;
                return now < before || settled;
              },
              { timeout: TERMINAL_OUTPUT_TIMEOUT_MS, intervals: [250] },
            )
            .toBe(true);
        },
      );
    }
    const half = Math.ceil(token.length / 2);
    const [a, b] = [token.slice(0, half), token.slice(half)];
    // Windows callers run PowerShell (`echo ('A'+'B')`); a POSIX shell joins adjacent quoted words (`echo A''B`).
    // Either way the output is the token, which the typed line does not contain.
    const command = process.platform === 'win32' ? `echo ('${a}'+'${b}')` : `echo ${a}''${b}`;
    await runTypedCommand(win, term, command, {
      echoed: process.platform === 'win32' ? `'${b}')` : `''${b}`,
      output: token,
    });
  } catch (err) {
    await restore();
    throw err;
  }
  return restore;
}

/**
 * The rendered text of something that redraws, read once it has STOPPED redrawing (034 FR-019).
 *
 * `geom()` is this idea applied to geometry; this is the same idea applied to text, and it exists
 * because the geometry version could not cover the expensive half of the suite. A terminal running a
 * real TUI reports itself ready and then keeps painting — claude redraws its banner, its status line
 * and its input box for a second or two afterwards, and nothing it emits marks the end of that. The
 * suite's answer was `waitForTimeout(3000)`: eighty seconds of deliberate idling in one spec file,
 * and an assertion that three seconds is always enough on every machine at every worker count. On a
 * loaded box it is not, which is how #251 was diagnosed as starvation rather than a defect.
 *
 * Polling until two consecutive reads agree replaces that guess with a CONDITION — "the surface has
 * stopped changing" — and it is strictly better in both directions: it returns in about 200ms on an
 * idle machine instead of sleeping three seconds, and it keeps waiting on a machine where three
 * seconds would not have been enough.
 *
 * Two properties are deliberate:
 *
 *   - **It throws rather than giving up quietly.** A surface that never goes quiet — a spinner, an
 *     animation, a stream still arriving — is a real finding about the test, not something to paper
 *     over with a fallback sleep. A fallback would make this a `waitForTimeout` wearing a condition's
 *     name, which is the thing FR-015 forbids.
 *   - **It returns the settled text**, so the caller does not take a second read that may already
 *     have moved on. Reading twice is how a "stable" assertion goes flaky.
 *
 * Where a surface genuinely never quiesces, keep the sleep and declare it — see
 * `packages/ui/tests/unit/sleep-declared.test.ts` for the marker the build requires.
 */
export async function quiesced(
  locator: Locator,
  opts: { what?: string; timeout?: number } = {},
): Promise<string> {
  const what = opts.what ?? locator.toString();
  await expect(locator).toBeVisible();

  const sampler = quiesceSampler();

  await expect
    .poll(
      async () => sampler.sample((await locator.textContent()) ?? ''),
      {
        timeout: opts.timeout ?? 15_000,
        message:
          `quiesced(${what}): the surface never stopped changing, so there is no settled state to ` +
          `read. Something is still animating or still streaming — find out what, rather than ` +
          `replacing this with a sleep.`,
        intervals: [100, 100, 150, 150, 250],
      },
    )
    .toBe(true);

  const settledText = sampler.settled();
  if (settledText === null) {
    throw new Error(`quiesced(${what}): polled to completion without capturing a settled read`);
  }
  return settledText;
}

/**
 * The window's inner dimensions.
 *
 * Needed because some assertions measure a control against the WINDOW EDGE (e.g. the pane-collapse
 * button's gap from the right edge = `innerWidth - rect.right`), which a bounding box alone cannot
 * express. Reading `window.innerWidth` touches no element, so it cannot race with one rendering —
 * it is not the unguarded "reach through evaluate and measure an element" read that FR-013a bans.
 *
 * Take `geom()` FIRST (it auto-waits, and so establishes that the layout has settled), then read
 * the viewport. That ordering is what makes the pair consistent.
 */
export async function viewport(win: Page): Promise<{ width: number; height: number }> {
  return win.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
}

/**
 * WHY A ONE-SHOT RPC REPORTS WHY IT FAILED (#369's sibling).
 *
 * `daemonRpc` collapses four different outcomes into `null`: the pipe refused the connection, the
 * daemon did not answer in time, the reply did not parse, and the daemon answered with no result.
 * Callers then invent a reason for the `null` they get — `daemonPid` threw
 * `daemon health.ping returned no pid`, which asserts the FOURTH and is the least likely of the
 * four. Measured on the self-hosted runner: `terminal-reload-mode.e2e.ts:158` failed three times out
 * of three with that message, and it was not possible to tell from the log whether the daemon was
 * slow, absent, or answering strangely — the three need completely different fixes.
 *
 * So the outcome is carried alongside the value. `daemonRpc` keeps its old shape for the callers
 * that only want the value; anything that must EXPLAIN a failure uses this.
 */
export type RpcFailure = 'timeout' | 'socket-error' | 'unparseable' | 'no-result';

export interface RpcOutcome {
  value: unknown;
  /** Absent when the call succeeded. */
  failure?: RpcFailure;
}

/**
 * How long one attempt waits for the daemon to answer.
 *
 * A healthy local named pipe answers in milliseconds; this is a HANG DETECTOR for a single attempt,
 * not a verdict on the daemon's health — `daemonPid` retries until its own deadline, so a daemon
 * that is merely still starting is waited for rather than declared missing.
 */
const RPC_ATTEMPT_TIMEOUT_MS = 5000;

/** JSON-RPC over the daemon pipe (one-shot request/response), with the reason it failed. */
export function daemonRpcOutcome(
  pipeName: string,
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs: number = RPC_ATTEMPT_TIMEOUT_MS,
): Promise<RpcOutcome> {
  return new Promise((resolve) => {
    const socket = connect(resolveIpcAddress(pipeName));
    let buffer = '';
    const done = (o: RpcOutcome): void => {
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
      resolve(o);
    };
    const timer = setTimeout(() => done({ value: null, failure: 'timeout' }), timeoutMs);
    socket.setEncoding('utf8');
    socket.on('connect', () =>
      socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })}\n`),
    );
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      const nl = buffer.indexOf('\n');
      if (nl < 0) return;
      try {
        const result = JSON.parse(buffer.slice(0, nl)).result ?? null;
        done(result === null ? { value: null, failure: 'no-result' } : { value: result });
      } catch {
        done({ value: null, failure: 'unparseable' });
      }
    });
    socket.on('error', () => done({ value: null, failure: 'socket-error' }));
  });
}

/** JSON-RPC over the daemon pipe (one-shot request/response). */
export function daemonRpc(
  pipeName: string,
  method: string,
  params: Record<string, unknown> = {},
): Promise<unknown> {
  return daemonRpcOutcome(pipeName, method, params).then((o) => o.value);
}

/**
 * Count `throng:terminal:resize` IPC messages the renderer sends to the main
 * process (012, T003). Reused by SC-004 (a focus change must send ZERO terminal
 * resizes) and SC-005 (a per-type zoom recomputes the terminal grid → ≥1 resize).
 *
 * Instruments the main process by wrapping the existing `ipcMain.handle` for the
 * resize channel with a counter that delegates to the original handler, so the
 * real resize path (and its return value) is unchanged — only observed.
 */
export async function installResizeProbe(app: ElectronApplication): Promise<{
  count: () => Promise<number>;
  reset: () => Promise<void>;
}> {
  await app.evaluate(({ ipcMain }) => {
    const g = globalThis as unknown as { __throngResizeCount?: number; __throngResizeProbed?: boolean };
    if (g.__throngResizeProbed) return;
    const channel = 'throng:terminal:resize';
    const store = ipcMain as unknown as {
      _invokeHandlers: Map<string, (...a: unknown[]) => unknown>;
    };
    const original = store._invokeHandlers.get(channel);
    if (!original) return;
    g.__throngResizeCount = 0;
    g.__throngResizeProbed = true;
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      g.__throngResizeCount = (g.__throngResizeCount ?? 0) + 1;
      return (original as (...a: unknown[]) => unknown)(event, ...args);
    });
  });
  return {
    count: () =>
      app.evaluate(() => (globalThis as { __throngResizeCount?: number }).__throngResizeCount ?? 0),
    reset: () =>
      app.evaluate(() => {
        (globalThis as { __throngResizeCount?: number }).__throngResizeCount = 0;
      }),
  };
}

/**
 * The terminal-hosting daemon's OS pid (via health.ping over its pipe).
 *
 * WAITS FOR AN ANSWER RATHER THAN SAMPLING ONCE. The daemon is a separate process that the app
 * spawns, so "not answering yet" and "not there" look identical at any single instant — and the old
 * one-shot read treated the first as the second. On hardware where the spawn is quick that is
 * invisible; on the self-hosted runner it failed three times out of three, and the message it threw
 * pointed at the daemon's reply rather than at the wait.
 *
 * That is the same shape as #369: a fixed sample point standing in for a verdict. Here the deadline
 * is a HANG DETECTOR — crossing it is a real finding, and the error says which of the four outcomes
 * kept happening, so the next reader is not left to guess between "slow", "absent" and "odd reply".
 */
export async function daemonPid(pipeName: string, timeoutMs = 30_000): Promise<number> {
  const deadline = Date.now() + timeoutMs;
  let last: RpcFailure | 'a reply carrying no pid';
  for (;;) {
    const outcome = await daemonRpcOutcome(pipeName, 'health.ping');
    const pid = (outcome.value as { pid?: number } | null)?.pid;
    if (pid) return pid;
    last = outcome.failure ?? 'a reply carrying no pid';
    if (Date.now() >= deadline) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(
    `daemon health.ping gave no pid within ${timeoutMs}ms on ${pipeName} — last outcome: ${last}`,
  );
}

/**
 * The pids of `conhost.exe` / `OpenConsole.exe` `--headless` hosts owned by `parentPid` — one
 * per live ConPTY. A terminal that has fully released its OS resources leaves none
 * behind, so this is the orphan-leak probe for the no-orphans E2E.
 */
/**
 * The result of ASKING the OS about a process's conhosts — which is not the same thing as the
 * answer.
 *
 * `conhostChildren` used to swallow every failure and return `[]`, so a probe that timed out was
 * indistinguishable from "this process has no conhosts". In {@link expectNoOrphanConhosts} that is
 * the dangerous direction: the assertion that exists to catch leaked OS processes would PASS
 * because it could not look. Under load — which is exactly when a reap is most likely to be slow —
 * the 8-second PowerShell budget is reachable, so this was not theoretical.
 */
export interface ConhostProbe {
  /** False when the query itself failed. `pids` is then meaningless, not empty. */
  ok: boolean;
  pids: number[];
}

/**
 * The flavour a neutral spec opens (062 FR-045): `cmd` on Windows, as these specs have always used, and `bash`, which
 * every Linux machine has, elsewhere. A spec whose SUBJECT is one shell names that shell instead.
 */
/**
 * How to open a panel's title menu: a right-click on the left end of its title bar (`panel-handle-<id>`), where the
 * panel's icon or name is. Never the middle: on a macOS runner's 1024 px window the middle of an editor's title bar is a
 * button, and a button opens no title menu (#847).
 */
export const TITLE_BAR_MENU = { button: 'right', position: { x: 10, y: 10 } } as const;

export const TEST_SHELL = process.platform === 'win32' ? 'cmd' : 'bash';

/** A command that keeps a terminal busy for about 30 seconds, as a real child process of its shell. */
export const LONG_RUNNING_COMMAND = process.platform === 'win32' ? 'ping -n 30 127.0.0.1' : 'sleep 30';

/** This machine, as throng names platforms. */
export const HOST_OS = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux';

/**
 * macOS draws its own window buttons (070): the title bar takes `title-bar--traffic-lights` and renders no
 * `window-min` / `window-max` / `window-close`. A spec about throng's own controls asserts their absence here and
 * drives minimise and maximise through the BrowserWindow instead.
 */
export const NATIVE_WINDOW_CONTROLS = HOST_OS === 'macos';

/**
 * The chord throng ships for `action` on this platform, one Playwright key per stroke — {@link shippedPresses}, which
 * reads the host's own table, so macOS gets its Cmd form and its overrides (070 FR-029). For a two-stroke chord the
 * strokes are only correct pressed through {@link pressAction}, which holds the first stroke's modifiers. Use
 * Playwright's `ControlOrMeta` for plain text-editing chords (copy, cut, undo) that are not throng actions.
 */
export function chordFor(action: string): string[] {
  return shippedPresses(action);
}

/**
 * Ask throng to close as a user ends it on this platform, which starts the shutdown and its running-terminal warning:
 * closing the main window on Windows and Linux, quitting on macOS — where closing the window only hides it and the
 * quit runs the shutdown (070 FR-028).
 */
export async function requestAppClose(app: ElectronApplication): Promise<void> {
  if (HOST_OS === 'macos') {
    await app.evaluate(({ app: electronApp }) => electronApp.quit());
    return;
  }
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      // The main window: the renderer's page, not a sub-workspace, Preferences, About, the monitor or the drag ghost.
      .find((w) => /index\.html/.test(w.webContents.getURL()) && !/[?&](sw|prefs|about|monitor)=/.test(w.webContents.getURL()))
      ?.close(),
  );
}

/** Press throng's shipped chord for `action` on this platform, holding a two-stroke chord's modifiers throughout. */
export async function pressAction(page: Page, action: string): Promise<void> {
  const presses = shippedPresses(action);
  if (presses.length === 1) {
    await page.keyboard.press(presses[0] as string);
    return;
  }
  const { hold, first, second } = shippedTwoStroke(action);
  for (const key of hold) await page.keyboard.down(key);
  try {
    await page.keyboard.press(first);
    await page.keyboard.press(second);
  } finally {
    for (const key of [...hold].reverse()) await page.keyboard.up(key);
  }
}

function probeShellChildren(parentPid: number): ConhostProbe {
  // `-A -o pid=,ppid=,comm=` is the form GNU and BSD ps both take: macOS's has no `--ppid` (070). Its `comm` is the full
  // path, and a login shell's is `-zsh`, so the shell is read from the basename with the dash dropped.
  try {
    const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,comm='], { encoding: 'utf8', timeout: 8000, maxBuffer: 16 * 1024 * 1024 });
    const pids = out
      .split('\n')
      .map((l) => /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(l))
      .filter((m): m is RegExpExecArray => m !== null && Number(m[2]) === parentPid)
      .filter((m) => /^(bash|zsh|fish|sh|dash)$/.test(basename(m[3] ?? '').replace(/^-/, '')))
      .map((m) => Number(m[1]));
    return { ok: true, pids };
  } catch {
    return { ok: false, pids: [] };
  }
}

/** Ask the OS which `--headless` conhosts are children of `parentPid`, reporting probe failure. */
export function probeConhostChildren(parentPid: number): ConhostProbe {
  // 062: Linux has no console host. What a terminal leaves under the daemon is its shell, so that is what is counted.
  if (process.platform !== 'win32') return probeShellChildren(parentPid);
  try {
    const out = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'conhost.exe' -or $_.Name -eq 'OpenConsole.exe') -and $_.ParentProcessId -eq ${parentPid} -and $_.CommandLine -match '--headless' } | ForEach-Object { $_.ProcessId }`,
      ],
      { encoding: 'utf8', timeout: 8000, windowsHide: true },
    );
    return {
      ok: true,
      pids: out
        .split(/\r?\n/)
        .map((l) => Number(l.trim()))
        .filter((n) => Number.isFinite(n) && n > 0),
    };
  } catch {
    return { ok: false, pids: [] };
  }
}

/**
 * As {@link probeConhostChildren}, but flattening a failed probe to "none".
 *
 * Only safe where an empty answer costs nothing — best-effort CLEANUP, where missing a pid means a
 * stray process rather than a false assertion. Never use it to decide whether a reap happened.
 */
export function conhostChildren(parentPid: number): number[] {
  return probeConhostChildren(parentPid).pids;
}

/**
 * Poll until this daemon's conhosts are a subset of `baseline` (orphans reaped), or fail.
 *
 * Scoped to `parentPid` throughout — it asks only about conhosts the DAEMON owns, so another
 * throng, an installed build, or the tooling running the suite cannot make it pass or fail.
 *
 * A probe that FAILS is treated as "not yet known", never as "nothing there". The distinction is
 * the whole point of this assertion: reporting success because the query broke would be the one
 * outcome worse than a false failure.
 */
export async function expectNoOrphanConhosts(
  parentPid: number,
  baseline: number[],
  timeoutMs = 12000,
): Promise<void> {
  const base = new Set(baseline);
  const deadline = Date.now() + timeoutMs;
  let extra: number[] = [];
  let everProbed = false;
  while (Date.now() < deadline) {
    const probe = probeConhostChildren(parentPid);
    if (probe.ok) {
      everProbed = true;
      extra = probe.pids.filter((p) => !base.has(p));
      if (extra.length === 0) return;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  if (!everProbed) {
    throw new Error(
      `could not read the daemon's conhosts (pid ${parentPid}) in ${timeoutMs}ms — every probe ` +
        `failed, so whether anything leaked is UNKNOWN. This is a broken measurement, not a pass.`,
    );
  }
  throw new Error(`orphaned conhost hosts survived termination: ${extra.join(', ')}`);
}

export { mkdtempSync, tmpdir, join };

/**
 * Move a slider the way a HAND does: set the value, then LET GO.
 *
 * The slider commits when the pointer comes up, not on a timer and not on every pixel of travel — so a
 * `fill()` alone is a thumb held down forever, and nothing is written. Releasing is not test ceremony;
 * it is the gesture, and it is the half these tests used to leave out.
 */
export async function setSlider(slider: import('@playwright/test').Locator, value: string): Promise<void> {
  await slider.fill(value);
  await slider.evaluate((el) => el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })));
}

/**
 * Remove a test's temp directory — and never fail the test because Windows would not let go of it.
 *
 * This exists because it was the single most expensive thing in the suite. Measured on CI: 51 tests in
 * the slowest shard failed all four attempts with `EBUSY: resource busy or locked, rmdir`, burning
 * 23.7 of that shard's 36 minutes — two thirds of it — re-running tests whose BODIES had already
 * passed. The assertion succeeded; the `finally` threw on the way out.
 *
 * The lock is real and not a bug in the test: a terminal spec leaves a shell, a ConPTY host and a
 * daemon with the directory as their working directory, and they release it when Windows says so, not
 * when the test ends. Retrying harder does not fix a race with process teardown — the old call sites
 * already retried up to ten times and still lost.
 *
 * So the judgement is: a temp directory that will not unlink is not a product defect and must not be
 * reported as one. It is noise that costs a real signal, because a suite with known-red tests in it
 * teaches everyone to ignore red. The directory is under the runner's TEMP and is wiped with the
 * runner; locally it is a few KB that the next `throng-clear-dev-state` sweeps up.
 *
 * What this deliberately does NOT do is swallow deletions that are part of a test's SUBJECT — a spec
 * that deletes a file to prove the editor notices must still fail loudly when that delete fails. Use
 * this for teardown only; call `rmSync` directly when the removal is the thing under test.
 */
export function cleanupTemp(target: string): void {
  try {
    /*
     * A SMALL retry budget, for #211's reason.
     *
     * This was 10 retries at 250ms — 2.5s of blocked event loop per call, per failing entry, and
     * `cleanupTemp` is called from 180-odd `finally` blocks. Whatever it fails to remove is swept by
     * `globalTeardown` anyway, so the retries buy tidiness during the run and never correctness.
     *
     * Still synchronous, deliberately: the callers are `finally` blocks in specs that do not await
     * it, and changing that signature would be a 180-file edit to fix a budget.
     */
    rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    // ENOENT is already the desired end state. The rest are Windows still holding a handle.
    if (code && !['EBUSY', 'EPERM', 'ENOTEMPTY', 'ENOENT'].includes(code)) {
      console.warn(`[cleanup] unexpected error removing ${target}: ${String(error)}`);
      return;
    }
    console.warn(`[cleanup] ${code ?? 'error'} removing ${target} — left for the temp sweep`);
  }
}

/**
 * Assert something did NOT happen, having first established that it HAD ITS CHANCE (FR-016/FR-017).
 *
 * ══ THE DEFECT THIS EXISTS FOR ══
 *
 * `await expect(thing).toHaveCount(0)` immediately after an action is green whether the behaviour is
 * right or the application is merely slow. It asserts "not yet", and reports it as "never". The
 * usual repair is a sleep long enough to feel safe, which is the same bug with a longer fuse: it is
 * green on a fast machine and red on a loaded one, and 222 such sites were measured across this
 * suite at the 034 baseline.
 *
 * ══ WHAT A FENCE IS ══
 *
 * A POSITIVE observable that can only occur once the opportunity for the absent thing has passed.
 * Not a duration — an event. "The next screen has rendered", "the write has landed", "the shell has
 * echoed the following command". Then, and only then, absence means something.
 *
 * ══ AND WHY IT THROWS ══
 *
 * If the fence itself never occurs, this FAILS rather than proceeding. That is FR-017 and it is the
 * half that is easy to omit: a fence that quietly gives up degrades into the sleep it replaced, and
 * the absence check downstream then passes for the wrong reason — the most expensive kind of green,
 * because it looks like evidence.
 *
 * @param fence      resolves once the opportunity has demonstrably passed; MUST reject or time out
 *                   rather than resolve if it never does.
 * @param count      how many of the forbidden thing exist right now.
 * @param what       named in both failure messages, so a red says which claim broke.
 */
export async function stayedAbsent(
  fence: () => Promise<unknown>,
  count: () => Promise<number>,
  what: string,
): Promise<void> {
  try {
    await fence();
  } catch (cause) {
    // Deliberately NOT falling through to the absence check. An unmet fence means the opportunity
    // cannot be shown to have passed, so the absence below would be unfalsifiable.
    throw new Error(
      `stayedAbsent(${what}): the fence never occurred, so "${what} did not happen" cannot be ` +
        `asserted — this would otherwise pass for the wrong reason`,
      { cause },
    );
  }
  const n = await count();
  if (n !== 0) {
    throw new Error(`stayedAbsent(${what}): expected none after the fence, found ${n}`);
  }
}
