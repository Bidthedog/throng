import type { TerminalOutputRoutes } from './terminal-output-routes.js';
import { homedir } from 'node:os';
import { ipcMain, type WebContents } from 'electron';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import {
  hyperlinkAdvertisementEnv,
  logCaught,
  logExpected,
  resolveLaunchSpec,
  resolveShellHistorySuppression,
  resolveShellKeys,
  shellHistoryOff,
  resolveStartDirectory,
  fallbackToReport,
  inRootSpelling,
  requestedStartDirectory,
  isTransportFailure,
  submitsCommand,
  TERMINAL_END_TIMEOUT_MS,
  type IClipboard,
  type IForegroundHandoff,
  type IExternalProgramResolver,
  shellProgramId,
  terminalRefusalMessage,
  withDirectoryToken,
  isAbsoluteProgramPath,
  NOT_ABSOLUTE_FILE_MESSAGE,
  type FailureCause,
  type TerminalSettings,
} from '@throng/core';
import type {
  TerminalAttachResult,
  TerminalCloseIdleParams,
  TerminalKillAllParams,
} from '@throng/ipc-contract';
import { RpcTimeoutError, type DaemonClient } from './daemon-client.js';
import type { ShellDetectionService } from './shell-detection-service.js';
import { createSerializer } from './attach-serializer.js';
import { writeToTerminal } from './terminal-write.js';

/** What the renderer sends to (re)attach a Terminal Panel. */
interface AttachRequest {
  panelId: string;
  projectId: string;
  projectRoot: string | null;
  /** The view (one window's presentation of this panel) attaching (008 FR-009). */
  viewId?: string;
  /**
   * The user EXPLICITLY re-typed this panel to a different terminal (008 FR-002/FR-007).
   * An explicit re-type is a user-initiated destroy-then-create: any running session for
   * this panel is terminated and the new flavour is cold-started. Absent/false ⇒ an
   * IMPLICIT attach (a mirror, a re-render, a reconnect), which always reuses a running
   * session whatever launch identity it computes — that reuse is what prevents the data
   * loss, so intent is stated by the caller, never inferred from a key comparison.
   */
  explicit?: boolean;
  /** Sub-workspace-owned Panel (no project): launch at the user's home dir (FR-028). */
  rootless?: boolean;
  /** Launch elevated (only honoured in an elevated daemon, FR-025). */
  runAsAdmin?: boolean;
  flavourId: string;
  shellArguments: string;
  /** 025 FR-001: the command the shell should run on cold start. */
  startupCommand?: string;
  /** 025 FR-028: the directory this panel last worked in, if any. */
  rememberedCwd?: string;
  /** 033 FR-033: where this panel was CREATED to start — the folder right-clicked in the tree.
   *  Used only when nothing has been remembered yet, and resolved by the same rules. */
  startDirectory?: string;
  cols: number;
  rows: number;
  /** Display labels for the app-close warning (flavourLabel is filled in here). */
  meta?: { projectName?: string; tabName?: string; panelName?: string };
}

type AttachEnvelope =
  | ({
      ok: true;
      /**
       * The remembered directory that no longer exists, when the terminal fell back to the project
       * root because of it (029 FR-005b). Absent on every ordinary start.
       */
      cwdFallback?: string;
      /** 082 FR-008: the token this terminal's shell integration puts ahead of a directory report. */
      directoryToken?: string;
    } & TerminalAttachResult)
  | {
      ok: false;
      stillStarting?: boolean;
      error: { code: number | null; message: string };
      /** The classified reason, where the daemon could derive one (029, FR-003/FR-011). */
      cause?: FailureCause;
      /** 082 FR-014z: the program whose refusal this is, so the panel's one notice carries its cog. */
      program?: { id: string; settingKey?: string };
    };

/**
 * Narrow the RPC error's opaque `data` slot to a cause.
 *
 * It crosses a process boundary as JSON, so it arrives as `unknown` and is checked rather than cast:
 * a malformed payload must degrade to "no cause" — which means today's behaviour — and never crash
 * the attach path it is trying to describe.
 */
function isFailureCause(value: unknown): value is FailureCause {
  if (typeof value !== 'object' || value === null) return false;
  const c = value as Partial<FailureCause>;
  return typeof c.kind === 'string' && typeof c.subject === 'string' && typeof c.raw === 'string';
}

/**
 * 046 — the budget for Unload's three daemon calls (`list {includeBusy}`, `closeIdle`, `killAll`).
 *
 * The default per-call budget is the health ping's 2 s, and each of these takes a process snapshot:
 * measured at 0.55–0.7 s a snapshot on a quiet machine (`Get-CimInstance Win32_Process`, five cold
 * runs), and the daemon caps one at 5 s before it gives up and counts the terminal busy. The daemon
 * shares one snapshot across a call's terminals, so a call costs one snapshot, not one per terminal.
 *
 * 051: `killAll` now resolves only once every end has SETTLED — an end, and for app-close Terminate
 * all a forced end after it, each bounded by `TERMINAL_END_TIMEOUT_MS`, plus the de-elevated agent's
 * one-second answer margin on each. The budget clears that with room to spare; a call that exceeds
 * even this is a daemon that is not answering, which the caller reports rather than waits on.
 */
export const UNLOAD_RPC_TIMEOUT_MS = 2 * (TERMINAL_END_TIMEOUT_MS + 1000) + 3000;

/**
 * 046 — the params a renderer may send to `closeIdle` / `killAll`, or a throw (which the renderer
 * receives as a rejection).
 *
 * The daemon reads a missing or empty `projectId` as EVERY session. That is app close, which main
 * sends itself; from the renderer it can only be a mistake, and it would end terminals in every
 * project. An `exceptPanelIds` that is not a list of strings is refused rather than dropped, since
 * dropping it would end the sub-workspace terminals it names (FR-037).
 */
function projectScopedParams(method: string, params: unknown): TerminalCloseIdleParams & TerminalKillAllParams {
  const p = (typeof params === 'object' && params !== null ? params : {}) as Record<string, unknown>;
  if (typeof p.projectId !== 'string' || p.projectId.length === 0) {
    throw new Error(`terminal.${method} from the renderer needs a projectId`);
  }
  const except = p.exceptPanelIds;
  if (except !== undefined && !(Array.isArray(except) && except.every((id) => typeof id === 'string'))) {
    throw new Error(`terminal.${method}: exceptPanelIds must be a list of panel ids`);
  }
  return except === undefined ? { projectId: p.projectId } : { projectId: p.projectId, exceptPanelIds: except };
}

/**
 * Terminal command bridge (005 Phase C). The sandboxed renderer reaches terminals
 * only through these channels. UI main resolves the `LaunchSpec` here — looking up
 * the flavour's executable/args (never exposed to the renderer) and combining them
 * with the user's params + the project root — then forwards to the daemon. A
 * missing flavour or null root surfaces as a tagged error (FR-019).
 */
export function registerTerminalIpc(deps: {
  daemonClient: DaemonClient;
  shellDetection: ShellDetectionService;
  /** Attach budget (008 FR-004): the terminal.attach RPC uses this, not the ping budget. */
  attachTimeoutMs: number;
  /** The search path as the user's session set it, where throng's own differs (`session-path.ts`). */
  sessionPath?: { readonly PATH?: string };
  /**
   * The OS clipboard, THROUGH THE SEAM (016, FR-013a).
   *
   * These three call sites used Electron's `clipboard` module directly. Leaving them would have
   * made the abstraction a fiction — an "every OS clipboard access goes through IClipboard" claim
   * with three counter-examples in the same process. An ESLint rule now confines that module to
   * `electron-clipboard.ts`, because the drift these three prove is exactly what happens again
   * otherwise.
   */
  clipboard: IClipboard;
  /**
   * #199: the OS seam that lets a window opened by a terminal command raise itself over throng.
   * Injected rather than imported so this bridge stays ignorant of whether the platform has any
   * such concept — on anything but Windows it is the no-op.
   */
  foregroundHandoff: IForegroundHandoff;
  /**
   * 045 FR-080 – FR-080c — the terminal settings, read on EVERY attach.
   *
   * Injected rather than read here, on the same terms `ShellDetectionService` takes its config
   * store. Per attach because a process's environment is fixed when it starts, so FR-080c's "applies
   * to terminals started afterwards, never to one already running" is not a rule to remember — it is
   * what reading here rather than at registration already does.
   *
   * Neither shipped pattern fits. Riding on `TerminalFlavour`, as `terminals.shellIntegration` does,
   * would make hyperlink advertising a property of a SHELL, which it is not. Re-reading in the
   * daemon, as `terminals.commandPollMs` does, would need a daemon restart, which FR-080c forbids.
   */
  readTerminalSettings: () => TerminalSettings;
  /** 061 FR-001 — which windows hear which terminal's output. */
  outputRoutes: Pick<TerminalOutputRoutes, 'add' | 'remove' | 'releaseWindow'>;
  /**
   * 082 FR-014b: resolves once the user has confirmed the external programs. A terminal start waits for it, because the
   * shell is one of them. Absent in tests that exercise attach alone.
   */
  whenProgramsConfirmed?: () => Promise<void>;
  /** 082 FR-014d: the reporting resolver. A built-in shell is asked for here before attach, so a missing one raises its one notice. */
  programs?: IExternalProgramResolver;
  /** Whether a file is there; a custom flavour's absolute file is checked with it. Absent: the real file system. */
  fileExists?: (path: string) => boolean;
  /** 082 FR-014d: a custom flavour whose file is missing raises the one program notice; it is cleared when the file is back. */
  reportCustomProblem?: (problem: { id: string; label: string; path: string }) => void;
  clearCustomProblem?: (id: string) => void;
}): void {
  const {
    daemonClient,
    shellDetection,
    attachTimeoutMs,
    clipboard,
    foregroundHandoff,
    readTerminalSettings,
    outputRoutes,
  } = deps;

  // Window-close detach backstop (008 FR-008a). When a window (a sub-workspace, or the
  // main window) is torn down, its renderer is destroyed WITHOUT running React effect
  // cleanup, so the per-view `terminal.detach` the renderer would normally send never
  // fires. Without a backstop the daemon's grid would stay pinned to a departed view's
  // size, and a sub-workspace-owned panel's session would never terminate. So UI main
  // tracks which views each webContents attached and detaches them when it is destroyed
  // (which also covers a crashed/force-closed renderer). `detach` is idempotent, so a
  // clean unmount that already detached simply no-ops here.
  const viewsByWebContents = new Map<number, Map<string, { panelId: string; viewId?: string }>>();
  const viewKey = (panelId: string, viewId?: string): string => `${panelId}::${viewId ?? ''}`;

  const detachView = (panelId: string, viewId?: string): void => {
    void daemonClient.call('terminal.detach', { panelId, viewId }, undefined, { evenWhenDown: true }).catch((error: unknown) => {
      logCaught('terminal-ipc: detach on window close', error);
      return { ok: false };
    });
  };

  /** One listener for both jobs: a window carries one per watcher, and Electron warns past ten. */
  const watchedWindows = new Set<number>();
  const watchWindow = (wc: WebContents): void => {
    if (watchedWindows.has(wc.id)) return;
    watchedWindows.add(wc.id);
    wc.once('destroyed', () => {
      watchedWindows.delete(wc.id);
      outputRoutes.releaseWindow(wc.id);
      const held = viewsByWebContents.get(wc.id);
      viewsByWebContents.delete(wc.id);
      if (!held) return;
      for (const { panelId: p, viewId: v } of held.values()) detachView(p, v);
    });
  };

  const trackView = (wc: WebContents, panelId: string, viewId?: string): void => {
    let views = viewsByWebContents.get(wc.id);
    if (!views) {
      views = new Map();
      viewsByWebContents.set(wc.id, views);
    }
    views.set(viewKey(panelId, viewId), { panelId, viewId });
  };

  const untrackView = (wc: WebContents, panelId: string, viewId?: string): void => {
    viewsByWebContents.get(wc.id)?.delete(viewKey(panelId, viewId));
  };

  // Attaches are serialized: the daemon cold-starts PTYs one at a time, so firing a
  // project's worth of attaches in parallel would make the later ones race (and blow)
  // the same RPC timeout while the daemon is still busy with the earlier ones. The
  // queue gives each terminal its own timeout window, starting when its load starts.
  const serializeAttach = createSerializer();
  /*
   * #300 — ONE WRITE QUEUE PER PANEL, because nothing else in this path preserves typed order.
   *
   * `DaemonClient.call` opens a short-lived pipe connection PER CALL and writes its payload only
   * once that socket emits `connect`. The renderer fires `void bridge.write(...)` per keystroke
   * (`use-terminal.ts`), so two characters typed in quick succession race two independent
   * connection handshakes and arrive in whichever order those complete. Delivery order was decided
   * by connect latency, which is why it showed up under CI load and almost never on an idle
   * machine: measured, typing "throng" arrived as "hrongt" with one handshake stalled 40ms
   * (`terminal-write-ordering.integration.test.ts`).
   *
   * PER PANEL rather than global: two terminals have no ordering relationship with each other, and
   * a shared queue would make a slow write to one panel hold up every other panel's keystrokes.
   *
   * The added latency is one already-in-flight RPC per keystroke over a local named pipe, and a
   * paste arrives as a single `onData` chunk rather than one call per character, so this does not
   * turn a large paste into a queue of thousands.
   */
  const writeQueues = new Map<string, ReturnType<typeof createSerializer>>();
  const serializeWrite = (panelId: string): ReturnType<typeof createSerializer> => {
    let queue = writeQueues.get(panelId);
    if (queue === undefined) {
      queue = createSerializer();
      writeQueues.set(panelId, queue);
    }
    return queue;
  };

  const doAttach = async (req: AttachRequest): Promise<AttachEnvelope> => {
    try {
      const flavour = (await shellDetection.listFlavours()).find((f) => f.id === req.flavourId);
      if (!flavour) {
        return { ok: false, error: { code: null, message: `Flavour "${req.flavourId}" is not available on this machine` } };
      }
      // 082 FR-014, FR-014d: a terminal starts only from a program the user confirmed and that is still there.
      if (flavour.unusable !== undefined) return { ok: false, error: { code: null, message: `${flavour.label}: ${flavour.unusable}` }, program: { id: `flavour:${flavour.id}`, settingKey: 'terminals.flavours' } };
      if (flavour.source === 'user' && !isAbsoluteProgramPath(flavour.file.trim())) {
        return { ok: false, error: { code: null, message: `${flavour.label}: ${NOT_ABSOLUTE_FILE_MESSAGE}` } };
      }
      if (flavour.source === 'user') {
        if ((deps.fileExists ?? existsSync)(flavour.file)) deps.clearCustomProblem?.(`flavour:${flavour.id}`);
        else {
          deps.reportCustomProblem?.({ id: `flavour:${flavour.id}`, label: flavour.label, path: flavour.file });
          // The program notice names the missing file and links the setting: the panel does not say it a second time.
          return { ok: false, error: { code: null, message: `${flavour.label} did not start. The notice about it says why.` } };
        }
      } else if (flavour.source === 'builtin' && deps.programs) {
        const resolved = deps.programs.resolve(shellProgramId(flavour.id));
        if (resolved.kind !== 'ok') {
          return { ok: false, error: { code: null, message: terminalRefusalMessage(flavour.label, resolved) }, program: { id: shellProgramId(flavour.id) } };
        }
      }
      // A sub-workspace-owned (rootless) Panel has no project root — its terminal
      // launches at the user's home directory (FR-028). Otherwise a null root is an
      // error (no active project to start in).
      const root = req.projectRoot ?? (req.rootless ? homedir() : null);
      if (root === null) {
        return { ok: false, error: { code: null, message: 'No active project root to start the terminal in' } };
      }
      // 025 FR-028/FR-030: reopen where this panel was last working. Resolved HERE rather than in
      // the renderer because it needs the filesystem, and a remembered directory that is gone or
      // has escaped its project falls back to the root — never an error dialog.
      const dirExists = (p: string): boolean => {
        try {
          return statSync(p).isDirectory();
        } catch (error) {
          logExpected('terminal-ipc: probe start folder', 'a remembered folder may be gone; the terminal falls back to the project root', error);
          return false;
        }
      };
      /*
       * 033 FR-032/FR-034 (T078) — ONE value changes here: which directory is REQUESTED.
       *
       * A panel opened from the tree (Open In → Terminal) carries a `startDirectory`; a panel that
       * has been running carries a `rememberedCwd`. Memory wins when both exist, because by then the
       * user has moved the shell themselves and the folder they right-clicked days ago is history.
       *
       * Everything downstream is deliberately UNTOUCHED, and that is the point: the containment
       * check, the existence check, the fallback to the root and the report below already hold for a
       * remembered directory, so a start directory inherits all four by being handed to the same
       * resolver rather than by a second implementation agreeing with the first.
       */
      // A shell reports its directory by its real path (`/private/var/…` for a root under `/var/…` on macOS): it is
      // respelled under the root before the containment check, which compares spellings. Only the root is resolved.
      const realRoot = ((): string | undefined => {
        try {
          return realpathSync.native(root);
        } catch (error) {
          logExpected('terminal-ipc: resolve project root', 'a root that is gone has no real spelling; the launch reports it', error);
          return undefined;
        }
      })();
      const requestedCwd = inRootSpelling(requestedStartDirectory(req.rememberedCwd, req.startDirectory), root, realRoot);
      const cwd = resolveStartDirectory(root, requestedCwd, dirExists);
      /*
       * 029 FR-005b — the fallback is no longer SILENT.
       *
       * 025 chose silence deliberately, and was right that this must never be an error dialog: the
       * terminal starts, nothing is lost, and interrupting the user would be nagging. But silence has
       * its own cost, which #204's cycle exposes — restore a project root while a subfolder stays
       * deleted and the user finds a shell at the root with no explanation, which reads as
       * "remember-my-directory is broken". A quiet line in the panel is the middle the requirement
       * asks for: informative, not modal, and not a failure.
       *
       * Only reported when a directory was actually REMEMBERED and is actually GONE. A cwd that
       * escaped its project also falls back, but that is a boundary throng enforces on purpose and
       * announcing it would be noise.
       */
      const cwdFallback = fallbackToReport(requestedCwd, cwd, dirExists, root);
      // 025 FR-010: the flavour decides HOW a Startup Command is handed to it — `cmd` keeps its
      // session with /K, PowerShell with -NoExit, bash by re-execing itself. A flavour with no
      // recipe falls back to writing the command into the PTY once it is ready (FR-012), which is
      // what `launch.writeOnReady` carries back to the renderer.
      // #339: under test, ask the shell to keep no history. The E2E suite types real commands into
      // real shells, and PSReadLine writes them straight into the ONE per-user history file the
      // developer's own shells recall from — evicting their commands once its 4096-entry cap is
      // passed. Off unless a harness asks for it, so a shipped terminal still records history.
      const historySuppression = resolveShellHistorySuppression(
        flavour.id,
        shellHistoryOff(process.env),
      );
      // 082 FR-008: a candidate token for a shell spawned now. A running session keeps the one it was spawned with (the
      // daemon holds it), so a restarted UI re-attaching is told the token its shell still prints.
      const candidateToken = randomBytes(12).toString('hex');
      const directoryToken = candidateToken;
      const launch = resolveLaunchSpec(
        {
          id: flavour.id,
          file: flavour.file,
          args: flavour.args,
          commandRecipe: flavour.commandRecipe,
          shellIntegration: flavour.shellIntegration === undefined ? undefined : withDirectoryToken(flavour.shellIntegration, directoryToken),
          shellIntegrationEnv:
            flavour.shellIntegrationEnv === undefined
              ? undefined
              : Object.fromEntries(Object.entries(flavour.shellIntegrationEnv).map(([k, v]) => [k, withDirectoryToken(v, directoryToken)])),
          // PowerShell's word and line keys on every platform (083 slice 2 feedback); not gated on shell integration.
          shellKeys: resolveShellKeys(flavour.id),
          historySuppression: historySuppression.snippet,
          historySuppressionEnv: historySuppression.env,
        },
        req.shellArguments,
        cwd,
        req.startupCommand,
      );
      /*
       * 045 FR-080 – FR-080d — tell the programs this shell runs that throng renders OSC 8
       * hyperlinks.
       *
       * Into `launch.env` and deliberately NOT into `baseEnv` below (R11). A de-elevated terminal
       * never receives the base — `daemon/src/pty-agent-host.ts:290` sends only `env` and
       * `pty-agent-entry.ts:172-179` forwards only `env` — so a variable put there would reach an
       * ordinary terminal and miss the elevated one. `launch.env` also layers on top of the base at
       * `platform-windows/src/node-pty-host.ts:135-138`, so it wins in any case.
       *
       * The decision itself is `hyperlinkAdvertisementEnv`, which answers `undefined` whenever the
       * launching environment already carries a `FORCE_HYPERLINK` — in EITHER direction, because a
       * value throng set is a value throng may stop setting, and the user's own is neither. It can
       * return at most one key, which is how FR-080d's refusal to fake `WT_SESSION` or a borrowed
       * `TERM_PROGRAM` is a shape rather than a rule to re-obey.
       */
      const hyperlinkEnv = hyperlinkAdvertisementEnv(
        process.env,
        readTerminalSettings().advertiseHyperlinks,
      );
      // The attach RPC gets the shell-launch budget, NOT the health-check ping budget
      // (008 FR-004): a shell can take seconds to come up, and reusing the ping budget is
      // exactly what surfaced a spurious connection timeout in a fresh sub-workspace.
      const result = await daemonClient.call<TerminalAttachResult>(
        'terminal.attach',
        {
          panelId: req.panelId,
          projectId: req.projectId,
          launch: {
            ...launch,
            // FR-080: throng's one addition, layered over whatever the flavour's own env carries.
            ...(hyperlinkEnv ? { env: { ...launch.env, ...hyperlinkEnv } } : {}),
            // 057 FR-065a, R8: a recipe launch folds the command into args, so only main knows a
            // startup command is in effect; the daemon needs it to tell that command's finish apart.
            ...(req.startupCommand?.trim() ? { startupCommand: true } : {}),
            /*
             * #209 — the environment the shell is built from comes from HERE.
             *
             * This process was launched by the user's current session; the daemon may have been
             * launched by one that ended days ago and is reused whenever its build id still
             * matches. Sending ours at attach time is the only way the daemon can spawn a shell
             * with an environment that is actually current — a process cannot re-read its
             * parent's after the fact.
             */
            baseEnv: { ...process.env, ...deps.sessionPath } as Record<string, string>,
          },
          viewId: req.viewId,
          // Carry the caller's stated intent (008 FR-002/FR-007). An explicit re-type
          // terminates a running session and cold-starts the new flavour; an implicit
          // attach always reuses a running session.
          explicit: req.explicit === true,
          directoryToken: candidateToken,
          rootless: req.rootless === true,
          runAsAdmin: req.runAsAdmin === true,
          cols: req.cols,
          rows: req.rows,
          meta: { ...req.meta, flavourLabel: flavour.label },
        },
        attachTimeoutMs,
      );
      return { ok: true, ...result, directoryToken: result.directoryToken ?? candidateToken, ...(cwdFallback ? { cwdFallback } : {}) };
    } catch (error) {
      // A timeout is NOT a failure (008 FR-005): the daemon may still be launching the
      // shell, and any existing session keeps running. Surface it as a non-fatal
      // "still starting" state so the renderer can offer a retry instead of reverting
      // the panel to the type form or presenting a hard error.
      if (error instanceof RpcTimeoutError) {
        logExpected('terminal-ipc: attach', 'the daemon may still be launching the shell; the panel offers a retry', error);
        return { ok: false, stillStarting: true, error: { code: null, message: 'still starting' } };
      }
      logCaught('terminal-ipc: attach', error);
      /*
       * 029 — carry the CAUSE the daemon classified (contract §4).
       *
       * It cannot be re-derived here: `code` on the wire is a numeric JSON-RPC code, not an errno,
       * and the errno only ever existed where the throw happened. Absent (an unclassifiable launch
       * failure — a missing flavour, a broken shell path) is meaningful, not a gap: the panel then
       * reverts exactly as it does today, which is FR-003's second arm.
       */
      const err = error as { code?: number; message?: string; data?: unknown };
      const message = err.message ?? 'terminal attach failed';
      /*
       * A TRANSPORT failure is the daemon being gone, and it must be said so — FR-001.
       *
       * `DaemonClient` rejects a lost connection with the errno as the entire message (`ENOENT`,
       * `daemon-unreachable`, `invalid-response`) and no `data`, because the throw never reached the
       * daemon's router. Left unclassified, that arrived at the panel as "no cause", which
       * `startFailurePreservesPanelType` correctly reads as "revert" — and the panel's type and
       * config were stripped and persisted. Open throng while its daemon is down and every
       * configured terminal is gone for good.
       *
       * So the classification happens where the knowledge is. The daemon cannot classify a failure
       * it never received; this is the one place that can distinguish a daemon which REFUSED from a
       * daemon which was never reached. `isTransportFailure` is the same rule the renderer uses to
       * decide what to SAY, so the two cannot drift apart.
       */
      const cause = isFailureCause(err.data)
        ? err.data
        : isTransportFailure(message)
          ? ({ kind: 'daemon-stopped', subject: 'throng', raw: message } satisfies FailureCause)
          : undefined;
      return {
        ok: false,
        error: { code: err.code ?? null, message },
        ...(cause ? { cause } : {}),
      };
    }
  };

  ipcMain.handle('throng:terminal:attach', (event, req: AttachRequest): Promise<AttachEnvelope> => {
    const sender = event.sender;
    // Before the RPC: output produced while it is in flight must reach this view's gate (061 FR-012).
    watchWindow(sender);
    outputRoutes.add(sender, req.panelId, req.viewId);
    return serializeAttach(async () => {
      await deps.whenProgramsConfirmed?.();
      return doAttach(req);
    }).then((res) => {
      // Only track a view once its session is actually attached, so the backstop never
      // detaches a view that failed to attach.
      if (res.ok) trackView(sender, req.panelId, req.viewId);
      // Still starting is not a failure: the view stays mounted, and its unmount detaches.
      else if (!res.stillStarting) outputRoutes.remove(sender, req.panelId, req.viewId);
      return res;
    });
  });

  ipcMain.handle('throng:terminal:write', (_e, panelId: string, data: string, answerFrom?: string) => {
    /*
     * #199 — a window opened by the command the user just submitted must be able to come to the
     * FRONT, instead of appearing behind throng with the terminal looking hung.
     *
     * Here, and only here, because this is the one place that satisfies both halves of the Windows
     * rule: the grant may only be made by the process that owns the foreground (this one — it owns
     * the window), and it decays with the user's next input, so it has to be made at the moment
     * the command is submitted rather than at startup.
     *
     * Gated on a SUBMIT rather than every keystroke — `submitsCommand` owns that decision and the
     * reasoning behind it, and is unit-tested without an OS.
     *
     * The result is deliberately ignored. It is a hint to the window manager, not a step in
     * delivering the keystroke — a refused grant must not fail, delay or alter the write.
     */
    if (submitsCommand(data)) foregroundHandoff.allow();
    return serializeWrite(panelId)(() => writeToTerminal(daemonClient, panelId, data, answerFrom));
  });
  ipcMain.handle(
    'throng:terminal:resize',
    (_e, panelId: string, cols: number, rows: number, viewId?: string) =>
      daemonClient.call('terminal.resize', { panelId, viewId, cols, rows }).catch((error: unknown) => {
        logCaught('terminal-ipc: resize', error);
        return { ok: false };
      }),
  );
  // A view is going away (008 FR-007/FR-010). Detach removes it from the daemon's grid
  // set; the daemon terminates the session only for the last view of a sub-workspace-
  // owned panel — a detach is never a kill.
  ipcMain.handle('throng:terminal:detach', (event, panelId: string, viewId?: string) => {
    untrackView(event.sender, panelId, viewId); // a clean unmount handles its own detach
    outputRoutes.remove(event.sender, panelId, viewId);
    return daemonClient.call('terminal.detach', { panelId, viewId }, undefined, { evenWhenDown: true }).catch((error: unknown) => {
      logCaught('terminal-ipc: detach', error);
      return { ok: false };
    });
  });
  // 028 (#162/#163): force the running program to redraw. A tab switch unmounts every panel, so a
  // returning tab rebuilds its terminal from a replayed byte tail — which cannot represent a
  // full-screen program's screen. Only the program can, and it redraws only when the window changes.
  ipcMain.handle('throng:terminal:repaint', (_e, panelId: string) =>
    daemonClient.call('terminal.repaint', { panelId }).catch((error: unknown) => {
      logCaught('terminal-ipc: repaint', error);
      return { ok: false };
    }),
  );
  ipcMain.handle('throng:terminal:kill', (_e, panelId: string) => {
    writeQueues.delete(panelId); // the panel is gone; its queue must not outlive it
    return daemonClient.call('terminal.kill', { panelId }, undefined, { evenWhenDown: true }).catch((error: unknown) => {
      logCaught('terminal-ipc: kill', error);
      return { ok: false };
    });
  });
  ipcMain.handle('throng:terminal:list', (_e, projectId?: string, opts?: { includeBusy?: boolean }) => {
    // 046 FR-034c: Unload counts busy sessions to decide whether to ask before ending anything, so a
    // busy probe that FAILED must not read as "nothing busy" — that would skip the dialog and apply
    // End terminals unasked. It rejects instead. The plain list keeps its empty fallback: every
    // existing caller treats "no sessions" as the safe answer.
    if (opts?.includeBusy === true) {
      return daemonClient.call('terminal.list', { projectId, includeBusy: true }, UNLOAD_RPC_TIMEOUT_MS);
    }
    return daemonClient.call('terminal.list', { projectId }).catch((error: unknown) => {
      logCaught('terminal-ipc: list', error);
      return { sessions: [] };
    });
  });
  /*
   * 046 FR-034, FR-037 — Unload's release step (contracts/unload.md §2 step 6). The params are
   * forwarded exactly, `exceptPanelIds` included: dropping it would end a terminal a sub-workspace
   * window is showing. A daemon failure REJECTS rather than resolving an empty `{closed: []}`, so the
   * caller's `fail` path sees it; an empty success would say "nothing to do" while every terminal kept
   * running.
   */
  ipcMain.handle('throng:terminal:closeIdle', (_e, params: unknown) =>
    daemonClient.call('terminal.closeIdle', projectScopedParams('closeIdle', params), UNLOAD_RPC_TIMEOUT_MS),
  );
  ipcMain.handle('throng:terminal:killAll', (_e, params: unknown) =>
    daemonClient.call('terminal.killAll', projectScopedParams('killAll', params), UNLOAD_RPC_TIMEOUT_MS),
  );

  // Daemon capabilities (FR-025a): whether the terminal-hosting daemon is elevated,
  // gating the "run as admin" checkbox AND the status-bar ADMIN pill (FR-025e).
  // Defaults to not-elevated on any failure so the control stays disabled rather than
  // falsely enabled. Test seam: THRONG_FAKE_ELEVATED=1 forces elevated so the pill /
  // checkbox are verifiable without a real UAC/elevated run (mirrors THRONG_FORCE_PTY_AGENT).
  ipcMain.handle('throng:terminal:capabilities', () =>
    process.env.THRONG_FAKE_ELEVATED === '1'
      ? Promise.resolve({ elevated: true })
      : daemonClient.call('terminal.capabilities', {}).catch((error: unknown) => {
          logCaught('terminal-ipc: capabilities', error);
          return { elevated: false };
        }),
  );

  // The inline terminal's right-click menu is the app's THEMED ContextMenu, built and
  // handled in the renderer (terminal-panel.tsx) — Copy writes the xterm selection to the
  // OS clipboard via `terminal.writeClipboard`, Paste reads `clipboard.paste` and writes it
  // to the shell via `terminal.write`. The former native (Electron) menu was deleted: it
  // ignored the theme, which is the whole of the complaint it answered.

  // OSC 52 clipboard write (a program inside the terminal — Claude Code, tmux, vim —
  // copies to the system clipboard). The sandboxed renderer decodes the sequence and
  // relays the plain text here, the only place that can reach the OS clipboard.
  ipcMain.handle('throng:terminal:clipboardWrite', async (_e, text: string) => {
    if (typeof text === 'string' && text.length > 0) await clipboard.writeText(text);
    return { ok: true };
  });
}
