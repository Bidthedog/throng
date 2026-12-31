// Sandboxed preload (CommonJS — emitted as preload.cjs). Runs in the isolated
// world and is the only bridge between the Electron main process and the
// renderer (Principle: clean sandbox boundary). Exposes the daemon health.ping
// outcome to the landing page (US3, T030).
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { TerminalOutputNotification as OutputDelivery } from '@throng/ipc-contract';

/**
 * Theme bootstrap (issue 132) — kill the flash of the default theme.
 *
 * The renderer reads the saved theme asynchronously over config IPC AFTER React
 * mounts, so every window/modal painted its first frame in the built-in default
 * theme and then swapped — a visible flash on the main window, sub-workspace
 * windows, the preferences editor and every modal. The preload runs in the
 * renderer's context BEFORE its scripts and before first paint, so here we pull the
 * active theme SYNCHRONOUSLY from main and apply it to `<html>` — CSS custom
 * properties (allowed by the page CSP's `style-src 'unsafe-inline'`) plus the
 * `data-theme` attribute — so the very first frame is already the saved theme. The
 * renderer's ThemeProvider re-applies the same values on mount (a no-op visually)
 * and keeps handling hot-reload. An inline `<script>` could not do this: the CSP is
 * `script-src 'self'`, which blocks inline scripts — the preload is the only
 * pre-paint hook available.
 */
function applyBootstrapTheme(): boolean {
  let boot:
    | { name?: unknown; vars?: unknown; colorScheme?: unknown; testPanelThrow?: unknown }
    | undefined;
  try {
    boot = ipcRenderer.sendSync('throng:theme:bootstrap') as typeof boot;
  } catch (error) {
    // Main not ready or no handler — the renderer still themes itself on mount; only
    // the pre-paint guard is lost, so we degrade to the old behaviour rather than crash.
    // A sandboxed preload cannot load @throng/core, so this is logExpected's shape by hand; main
    // forwards the renderer's console into main.log (066 FR-007).
    console.debug('[preload] theme bootstrap: expected — main may not be ready yet; the renderer themes itself on mount', error);
    return false;
  }
  if (!boot || typeof boot !== 'object') return false;
  const vars = boot.vars;
  const name = boot.name;
  const colorScheme = boot.colorScheme;

  const paint = (): boolean => {
    const root = document.documentElement;
    if (!root) return false;
    if (vars && typeof vars === 'object') {
      for (const [prop, value] of Object.entries(vars as Record<string, string>)) {
        if (typeof value === 'string') root.style.setProperty(prop, value);
      }
    }
    if (typeof name === 'string') root.dataset.theme = name;
    // The document's colour-scheme, from the SAVED theme's lightness (issue 132). Set inline so it
    // overrides the stylesheet's fallback BEFORE first paint — otherwise Chromium paints its viewport
    // canvas backdrop dark on a light theme (over the native background), which is the flash of black
    // that the token paint + themed native background alone never removed.
    if (colorScheme === 'light' || colorScheme === 'dark') root.style.colorScheme = colorScheme;
    return true;
  };

  // `document.documentElement` exists this early in an Electron renderer, but if the
  // document is somehow not ready yet, apply as soon as it is (still before paint).
  if (!paint()) document.addEventListener('DOMContentLoaded', paint, { once: true });
  return boot.testPanelThrow === true;
}


/** 066 T026 — the panel-throw dev seam, carried by the theme bootstrap reply; false when main cannot be asked. */
const testPanelThrow = applyBootstrapTheme();

// 080 FR-063 — the link prompt's asks, held from the preload's start until the page subscribes (`linkPrompt.onAsk`).
type LinkPromptRequest = {
  id: number;
  kind: { id: string; title: string; confirmLabel: string; settingKey: string };
  item: string;
};
let linkPromptAsker: ((request: LinkPromptRequest) => void) | null = null;
const linkPromptWaiting: LinkPromptRequest[] = [];
ipcRenderer.on('throng:linkPrompt:ask', (_event: unknown, request: LinkPromptRequest) => {
  if (linkPromptAsker) linkPromptAsker(request);
  else linkPromptWaiting.push(request);
});

// The Help window's cover in force (a still, or an empty image for a plain cover), kept from the preload's
// start: main hides the guide when it sends one, and a page that subscribed later would leave its place uncovered.
let helpCover: Uint8Array | null = null;
ipcRenderer.on('throng:help:cover', (_event: unknown, png: Uint8Array | null) => {
  helpCover = png;
});

contextBridge.exposeInMainWorld('throng', {
  // The host OS family, so the renderer can render paths with native separators
  // (FR-101) — Windows uses '\\', everything else '/'.
  osName: process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux',
  /*
   * 070 FR-011 (research R32) — main's host traits, whole, asked for once and synchronously before any renderer code
   * runs, so the renderer's path rules and bindings are the platform's own (macOS's case-sensitive volumes included).
   * Undefined if main cannot be asked; `configure-host.ts` then falls back on `osName`.
   */
  hostTraits: ((): unknown => {
    try {
      return ipcRenderer.sendSync('throng:host:traits');
    } catch (error) {
      // logExpected's shape by hand, as the theme bootstrap above: a sandboxed preload cannot load @throng/core.
      console.debug('[preload] host traits: expected — main may not answer; configure-host falls back on osName', error);
      return undefined;
    }
  })(),
  getDaemonStatus: () => ipcRenderer.invoke('throng:getDaemonStatus'),
  /*
   * 029 / #182 — daemon liveness, PUSHED.
   *
   * `getDaemonStatus` above is a one-shot pull, and it had no consumer at all: nothing ever asked,
   * so nothing ever noticed. Detection has to arrive without the user doing anything (FR-006), which
   * a pull cannot provide.
   */
  /*
   * 030 FR-006 — every notice reaches the diagnostic log, whatever the user chose to SEE.
   *
   * One-way and fire-and-forget by design (`send`, not `invoke`): there is no reply, no promise and
   * no error handed back. A diagnostics write that failed must never become a user-facing failure,
   * which would be a notice that raises a notice because it could not log the first one.
   *
   * The record arrives already composed by `noticeLogRecord()` in core — the level derived from the
   * severity and the subject formatted — because main applies no policy of its own; it writes what
   * it is given, at a level the threshold is not allowed to filter (FR-006b).
   */
  notices: {
    log: (record: unknown) => ipcRenderer.send('throng:notices:log', record),
    /** 057 FR-110 — a notice accepted in this window; main decides whether it reaches the OS. */
    toOs: (input: unknown) => ipcRenderer.send('throng:notices:toOs', input),
  },
  /**
   * 069 — user icon sets (contracts/icon-sets-ipc.md). The renderer names a set; main resolves every
   * path. The channel strings are `main/icon-sets-ipc.ts`'s, spelled out because a sandboxed preload
   * cannot import it. A successful change is followed by a config broadcast carrying the sets.
   */
  iconSets: {
    create: (name: string, from: string) => ipcRenderer.invoke('throng:iconSets:create', { name, from }),
    override: (set: string, key: string, replace: boolean) =>
      ipcRenderer.invoke('throng:iconSets:override', { set, key, replace }),
    // 069 FR-041: Reload reads every set again; the set is not needed.
    reload: () => ipcRenderer.invoke('throng:iconSets:reload', {}),
    rename: (from: string, to: string) => ipcRenderer.invoke('throng:iconSets:rename', { from, to }),
    remove: (set: string) => ipcRenderer.invoke('throng:iconSets:remove', { set }),
    resetIcon: (set: string, key: string) => ipcRenderer.invoke('throng:iconSets:resetIcon', { set, key }),
    openFolder: (set?: string) => ipcRenderer.invoke('throng:iconSets:openFolder', set === undefined ? {} : { set }),
    // FR-038 — the number of upgrade backups, held by main until this window reports it is listening.
    onBackupsPresent: (cb: (payload: { count: number }) => void) => {
      const h = (_e: unknown, payload: { count: number }): void => cb(payload);
      ipcRenderer.on('throng:iconSets:backupsPresent', h);
      return () => ipcRenderer.removeListener('throng:iconSets:backupsPresent', h);
    },
    backupsReady: () => ipcRenderer.send('throng:iconSets:backupsReady'),
  },
  /** 029 FR-013 — panel id -> what a user calls it, so main can NAME a throng lock holder. */
  panels: {
    publishIdentities: (list: unknown) => ipcRenderer.send('throng:panels:identities', list),
  },
  /*
   * 058 FR-018 — a launch of a different copy reached this running instance. The channel strings are
   * `main/instance-notice-channels.ts`'s, spelled out because a sandboxed preload cannot import it;
   * `instance-channels.test.ts` keeps them equal.
   */
  instance: {
    onDifferentCopy: (cb: (notice: unknown) => void) => {
      const h = (_e: unknown, notice: unknown): void => cb(notice);
      ipcRenderer.on('throng:instance:differentCopy', h);
      return () => ipcRenderer.removeListener('throng:instance:differentCopy', h);
    },
    differentCopyReady: () => ipcRenderer.send('throng:instance:differentCopyReady'),
    // 063 FR-010 — the package on disk has moved past this running copy.
    onInstalledVersion: (cb: (notice: unknown) => void) => {
      const h = (_e: unknown, notice: unknown): void => cb(notice);
      ipcRenderer.on('throng:instance:installedVersion', h);
      return () => ipcRenderer.removeListener('throng:instance:installedVersion', h);
    },
    installedVersionReady: () => ipcRenderer.send('throng:instance:installedVersionReady'),
    restartInstalled: () => ipcRenderer.send('throng:instance:restartInstalled'),
  },
  /**
   * 070 FR-024a — Install and Uninstall 'throng' command, from the key bindings list (the app menu runs them in main),
   * and the one outcome each comes to. Channels are `main/command-line-install-ipc.ts`'s, spelled out because a
   * sandboxed preload cannot import it; `command-line-install-ipc.test.ts` keeps them equal.
   */
  commandLine: {
    install: () => ipcRenderer.send('throng:commandLine:install'),
    uninstall: () => ipcRenderer.send('throng:commandLine:uninstall'),
    onOutcome: (cb: (outcome: unknown) => void) => {
      const h = (_e: unknown, outcome: unknown): void => cb(outcome);
      ipcRenderer.on('throng:commandLine:outcome', h);
      return () => ipcRenderer.removeListener('throng:commandLine:outcome', h);
    },
    ready: () => ipcRenderer.send('throng:commandLine:ready'),
  },
  /** 055 — the resource monitor (contracts/resources-ipc-055.md). Every invoke resolves. */
  resources: {
    summary: () => ipcRenderer.invoke('throng:resources:summary:get'),
    onSummary: (cb: (s: unknown) => void) => {
      const h = (_e: unknown, s: unknown): void => cb(s);
      ipcRenderer.on('throng:resources:summary', h);
      return () => ipcRenderer.removeListener('throng:resources:summary', h);
    },
    /** Whether any window has the monitor open, then every change: report panels while true. */
    detailDemand: () => ipcRenderer.invoke('throng:resources:detail-demand:get'),
    onDetailDemand: (cb: (on: boolean) => void) => {
      const h = (_e: unknown, on: boolean): void => cb(on);
      ipcRenderer.on('throng:resources:detail-demand', h);
      return () => ipcRenderer.removeListener('throng:resources:detail-demand', h);
    },
    subscribeDetail: () => ipcRenderer.invoke('throng:resources:detail:subscribe'),
    unsubscribeDetail: (subscriptionId: number) => ipcRenderer.invoke('throng:resources:detail:unsubscribe', subscriptionId),
    onDetail: (cb: (f: unknown) => void) => {
      const h = (_e: unknown, f: unknown): void => cb(f);
      ipcRenderer.on('throng:resources:detail', h);
      return () => ipcRenderer.removeListener('throng:resources:detail', h);
    },
    reportPanels: (context: unknown, estimates: unknown) =>
      ipcRenderer.send('throng:resources:panels', { context, estimates }),
    kill: (req: unknown) => ipcRenderer.invoke('throng:resources:kill', req),
    /** From any window: open the monitor window, or bring it forward (R14, FR-086). */
    open: () => ipcRenderer.send('throng:resources:open'),
    /** Monitor window: shrink into the status-bar figures and close, or just close (FR-085). */
    minimise: (opts: unknown) => ipcRenderer.send('throng:resources:minimise', opts),
    /** Monitor window: the view it left, held by main until restart (FR-087); `null` the first time. */
    viewState: () => ipcRenderer.invoke('throng:resources:view:get'),
    saveViewState: (view: unknown) => ipcRenderer.send('throng:resources:view:set', view),
    /** Main window: answer main's request for the status-bar figures' rectangle (FR-085). */
    onStatusRectRequest: (cb: () => unknown) => {
      const h = (_e: unknown, requestId: unknown): void => {
        let rect: unknown;
        try {
          rect = cb();
        } catch (error) {
          console.warn('[preload] status-rect request: the callback threw', error);
          rect = null;
        }
        ipcRenderer.send('throng:resources:status-rect:reply', { requestId, rect });
      };
      ipcRenderer.on('throng:resources:status-rect:request', h);
      return () => ipcRenderer.removeListener('throng:resources:status-rect:request', h);
    },
    /** Run Unload Project, Destroy Tab or Destroy Panel in the window that owns it; false when none does. */
    routeAction: (req: unknown) => ipcRenderer.invoke('throng:resources:action:route', req),
    onAction: (cb: (req: unknown) => void) => {
      const h = (_e: unknown, req: unknown): void => cb(req);
      ipcRenderer.on('throng:resources:action', h);
      return () => ipcRenderer.removeListener('throng:resources:action', h);
    },
    /** Tell main whether an Activate it routed here got there (055 FR-086, FR-110). */
    answerAction: (requestId: number, ok: boolean) => ipcRenderer.send('throng:resources:action:result', { requestId, ok }),
  },
  daemon: {
    state: () => ipcRenderer.invoke('throng:daemon:state'),
    restart: () => ipcRenderer.invoke('throng:daemon:restart'),
    // #533 — another development checkout's daemon is serving this build, and the way to replace it.
    foreign: () => ipcRenderer.invoke('throng:daemon:foreign'),
    onForeign: (cb: (foreign: { checkout: string } | null) => void) => {
      const h = (_e: unknown, foreign: { checkout: string } | null): void => cb(foreign);
      ipcRenderer.on('throng:daemon:foreign', h);
      return () => ipcRenderer.removeListener('throng:daemon:foreign', h);
    },
    replaceForeign: () => ipcRenderer.invoke('throng:daemon:replaceForeign'),
    // 082 FR-029 — throng could not reach its own background component: one notice, at once.
    unreachableNow: (): Promise<{ elevatedMayHoldIt: boolean } | null> => ipcRenderer.invoke('throng:daemon:unreachableNow'),
    onUnreachable: (cb: (detail: { elevatedMayHoldIt: boolean }) => void) => {
      const h = (_e: unknown, detail: { elevatedMayHoldIt: boolean }): void => cb(detail);
      ipcRenderer.on('throng:daemon:unreachable', h);
      return () => ipcRenderer.removeListener('throng:daemon:unreachable', h);
    },
    onState: (cb: (s: unknown) => void) => {
      const h = (_e: unknown, s: unknown): void => cb(s);
      ipcRenderer.on('throng:daemon:state', h);
      return () => ipcRenderer.removeListener('throng:daemon:state', h);
    },
    // #860 hand test — how well throng can reach its daemon (green, yellow, red), pushed as it changes.
    link: () => ipcRenderer.invoke('throng:daemon:link'),
    onLink: (cb: (s: unknown) => void) => {
      const h = (_e: unknown, s: unknown): void => cb(s);
      ipcRenderer.on('throng:daemon:link', h);
      return () => ipcRenderer.removeListener('throng:daemon:link', h);
    },
  },
  // Generic JSON-RPC bridge to the daemon (projects.* / workspace.*). Returns a
  // tagged { ok, result } | { ok, error } envelope; the renderer's typed clients
  // unwrap it (002 / research D10).
  invoke: (method: string, params: unknown) => ipcRenderer.invoke('throng:rpc', method, params),
  // Native folder picker for a project's root folder (FR-034). Optionally opens at
  // a requested start folder (011, FR-040/043).
  pickFolder: (opts?: { defaultPath?: string | string[] }) =>
    ipcRenderer.invoke('throng:pickFolder', opts),
  // Set the window title to a workspace summary (FR-040).
  setTitle: (title: string) => ipcRenderer.send('throng:setTitle', title),
  // Window zoom: the renderer can't reach webContents from the sandbox, so the keyboard chords
  // (zoom.in/out/reset) relay through the main process. Ctrl+wheel / Ctrl+middle-click zoom the
  // PANEL under the pointer instead (FR-106, `workspace/mouse-zoom.ts`) and never reach these.
  zoomBy: (steps: number) => ipcRenderer.send('throng:zoomBy', steps),
  zoomReset: () => ipcRenderer.send('throng:zoomReset'),
  // Toggle fullscreen for the sending window (keybinding action, FR-033).
  fullscreenToggle: () => ipcRenderer.send('throng:fullscreenToggle'),
  // App-close with running terminals (005 / FR-015): main asks the renderer to
  // show the three-choice warning; the renderer sends back the chosen action.
  onAppCloseProgress: (cb: (view: unknown) => void) => {
    const handler = (_e: unknown, view: unknown): void => cb(view);
    ipcRenderer.on('throng:appClose:progress', handler);
    return () => ipcRenderer.removeListener('throng:appClose:progress', handler);
  },
  onAppCloseCancelled: (cb: () => void) => {
    const handler = (): void => cb();
    ipcRenderer.on('throng:appClose:cancelled', handler);
    return () => ipcRenderer.removeListener('throng:appClose:cancelled', handler);
  },
  appCloseCancel: () => ipcRenderer.send('throng:appClose:cancel'),
  onAppCloseBegin: (cb: () => void) => {
    const handler = (): void => cb();
    ipcRenderer.on('throng:appClose:begin', handler);
    return () => ipcRenderer.removeListener('throng:appClose:begin', handler);
  },
  onAppClosePrompt: (cb: (info: unknown) => void) => {
    const handler = (_event: unknown, info: unknown): void => cb(info);
    ipcRenderer.on('throng:appClose:prompt', handler);
    return () => ipcRenderer.removeListener('throng:appClose:prompt', handler);
  },
  onAppCloseClosing: (cb: (info: { message: string }) => void) => {
    const handler = (_event: unknown, info: { message: string }): void => cb(info);
    ipcRenderer.on('throng:appClose:closing', handler);
    return () => ipcRenderer.removeListener('throng:appClose:closing', handler);
  },
  // Closing with Terminate all, announced to every window before any terminal is ended (005 US3).
  onAppCloseTerminating: (cb: () => void) => {
    const handler = (): void => cb();
    ipcRenderer.on('throng:appClose:terminating', handler);
    return () => ipcRenderer.removeListener('throng:appClose:terminating', handler);
  },
  appCloseChoice: (choice: 'leave' | 'terminate' | 'cancel') =>
    ipcRenderer.send('throng:appClose:choice', choice),
  // The shutdown drain (019 / FR-010, issue #86): before allowing the close, main asks each
  // window to settle its deferred writes and AWAITS the ack. Correlated by `requestId` so a
  // stale ack cannot satisfy a later drain.
  onAppCloseDrain: (cb: (req: { requestId: string }) => void) => {
    const handler = (_event: unknown, req: { requestId: string }): void => cb(req);
    ipcRenderer.on('throng:appClose:drain', handler);
    // Announce that this window CAN answer, at the only moment that is true: a listener now
    // exists. Main drains the windows that said this and no others — a window with no preload
    // (the drag ghost) or one whose script has not evaluated yet never says it, and so is never
    // waited on. This is what keeps `getAllWindows()` honest without reciting window kinds.
    ipcRenderer.send('throng:appClose:drainReady');
    return () => ipcRenderer.removeListener('throng:appClose:drain', handler);
  },
  appCloseDrained: (req: { requestId: string }) =>
    ipcRenderer.send('throng:appClose:drained', req),
  // Cursor-following drag ghost as an OS window (FR-001): start on drag begin,
  // stop on drop. The main process tracks the cursor and positions the window.
  dragGhost: {
    start: (kind: 'panel' | 'tab', title: string) =>
      ipcRenderer.send('throng:ghost:start', { kind, title }),
    move: () => ipcRenderer.send('throng:ghost:tick'),
    // Show/hide a drop-target hint on the ghost (empty string hides it). `warn`
    // styles it red for an invalid drop (e.g. a sub-workspace-owned panel dragged
    // out of its window — FR-030).
    hint: (text: string, warn = false) => ipcRenderer.send('throng:ghost:hint', { text, warn }),
    stop: () => ipcRenderer.send('throng:ghost:stop'),
  },
  // Detached sub-workspace windows (US7). The main process owns multi-window
  // creation + the focus group; `changed` is a cross-window content-sync signal so
  // an open sub-workspace window re-reads after another window edits it.
  subWorkspace: {
    open: (id: string) => ipcRenderer.send('throng:subworkspace:open', id),
    // Which sub-workspace window (if any) is under the cursor right now — used to
    // resolve a drag that drops onto another window. Returns the id or null.
    atPoint: (): Promise<string | null> => ipcRenderer.invoke('throng:subworkspace:atPoint'),
    // Close the window for a sub-workspace (e.g. when it is deleted).
    close: (id: string) => ipcRenderer.send('throng:subworkspace:close', id),
    // Tell every window a sub-workspace's content changed (added-to / edited).
    notifyChanged: (id: string) => ipcRenderer.send('throng:subworkspace:changed', id),
    // Subscribe to those change pushes; returns an unsubscribe function.
    onChanged: (cb: (id: string) => void) => {
      const handler = (_event: unknown, id: string): void => cb(id);
      ipcRenderer.on('throng:subworkspace:changed:push', handler);
      return () => ipcRenderer.removeListener('throng:subworkspace:changed:push', handler);
    },
    /*
     * An open that could not complete (#287).
     *
     * `open` is fire-and-forget — `send`, not `invoke` — so before this there was no way for the
     * renderer to learn that a request had failed, even in principle. A throw in the main-side path
     * left the user with no window, no error and a button that appeared inert.
     */
    onOpenFailed: (cb: (failure: { id: string; reason: string }) => void) => {
      const handler = (_event: unknown, failure: { id: string; reason: string }): void =>
        cb(failure);
      ipcRenderer.on('throng:subworkspace:openFailed', handler);
      return () => ipcRenderer.removeListener('throng:subworkspace:openFailed', handler);
    },
  },
  // Cross-window projects sync: notify every window a project changed (create /
  // rename / recolour / delete), so their projects lists refresh live.
  projects: {
    notifyChanged: (): void => ipcRenderer.send('throng:projects:changed'),
    onChanged: (cb: () => void) => {
      const handler = (): void => cb();
      ipcRenderer.on('throng:projects:changed:push', handler);
      return () => ipcRenderer.removeListener('throng:projects:changed:push', handler);
    },
  },
  // Cross-window Panel identity sync (003): a Panel's content-derived title is moved in one window and
  // shows the same everywhere it appears — project + sub-workspaces. (048 removed the user-rename channel.)
  panel: {
    // throng moved the name because it clashed with a panel elsewhere in the application (#184/#218).
    notifyRetitled: (id: string, title: string) =>
      ipcRenderer.send('throng:panel:retitle', { id, title }),
    onRetitled: (cb: (id: string, title: string) => void) => {
      const handler = (_event: unknown, p: { id: string; title: string }): void => cb(p.id, p.title);
      ipcRenderer.on('throng:panel:retitled', handler);
      return () => ipcRenderer.removeListener('throng:panel:retitled', handler);
    },
    // A Panel was destroyed in one window; tell every window so the same Panel
    // (by id) is removed everywhere it appears — project + sub-workspaces (FR-026).
    notifyDestroyed: (id: string) => ipcRenderer.send('throng:panel:destroy', { id }),
    onDestroyed: (cb: (id: string) => void) => {
      const handler = (_event: unknown, p: { id: string }): void => cb(p.id);
      ipcRenderer.on('throng:panel:destroyed', handler);
      return () => ipcRenderer.removeListener('throng:panel:destroyed', handler);
    },
    // A Panel's type-selection FORM draft changed (live sync across windows): the
    // same untyped Panel's form mirrors its selected type + inputs everywhere.
    notifyDraft: (id: string, draft: unknown) => ipcRenderer.send('throng:panel:draft', { id, draft }),
    onDraft: (cb: (id: string, draft: unknown) => void) => {
      const handler = (_event: unknown, p: { id: string; draft: unknown }): void => cb(p.id, p.draft);
      ipcRenderer.on('throng:panel:drafted', handler);
      return () => ipcRenderer.removeListener('throng:panel:drafted', handler);
    },
    // A Panel was CONFIRMED as a type in one window; every window applies the same
    // kind+config so its clone leaves the form and shows the typed body.
    notifyTyped: (id: string, kind: string, config: unknown) =>
      ipcRenderer.send('throng:panel:type', { id, kind, config }),
    onTyped: (cb: (id: string, kind: string, config: unknown) => void) => {
      const handler = (_event: unknown, p: { id: string; kind: string; config: unknown }): void =>
        cb(p.id, p.kind, p.config);
      ipcRenderer.on('throng:panel:typed', handler);
      return () => ipcRenderer.removeListener('throng:panel:typed', handler);
    },
    // NB: the active/selected Panel is deliberately NOT relayed (revised
    // 2026-07-02) — selection/focus is window-local.
  },
  // Custom title bar window controls (007): the frameless windows draw their own
  // min/max/close; these relay to the sender's BrowserWindow (FR-002/004).
  window: {
    minimize: () => ipcRenderer.send('throng:window:minimize'),
    maximize: () => ipcRenderer.send('throng:window:maximize'),
    close: () => ipcRenderer.send('throng:window:close'),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke('throng:window:isMaximized'),
    onMaximizeChange: (cb: (maximized: boolean) => void) => {
      const handler = (_event: unknown, maximized: boolean): void => cb(maximized);
      ipcRenderer.on('throng:window:maximizeChanged', handler);
      return () => ipcRenderer.removeListener('throng:window:maximizeChanged', handler);
    },
    // 075 FR-071 on Linux — a modal window opened over this one (true) or closed (false).
    onModalBlock: (cb: (blocked: boolean) => void) => {
      const handler = (_event: unknown, blocked: boolean): void => cb(blocked === true);
      ipcRenderer.on('throng:window:modalBlock', handler);
      return () => ipcRenderer.removeListener('throng:window:modalBlock', handler);
    },
  },
  // Cog → preferences (007, main window only): create-or-focus the single shared
  // preferences window on the chosen tab (FR-005/008/009/010).
  openPreferences: (tab: 'settings' | 'keybindings' | 'themes', section?: string) =>
    ipcRenderer.send('throng:preferences:open', tab, section),
  // 068: an open Preferences window is told which Settings section to open and scroll to.
  onPreferencesSection: (cb: (section: string) => void) => {
    const handler = (_event: unknown, section: string): void => cb(section);
    ipcRenderer.on('throng:preferences:section', handler);
    return () => ipcRenderer.removeListener('throng:preferences:section', handler);
  },
  /*
   * 082 FR-169, FR-170 — under native Wayland Preferences and About draw inside the MAIN window. Main pushes the request
   * to that window (and holds the Preferences one until its host has mounted); the host takes it once.
   */
  onPreferencesPanel: (cb: (request: { tab: 'settings' | 'keybindings' | 'themes'; section?: string }) => void) => {
    const handler = (_event: unknown, request: { tab: 'settings' | 'keybindings' | 'themes'; section?: string }): void => cb(request);
    ipcRenderer.on('throng:preferences:panelRequested', handler);
    return () => ipcRenderer.removeListener('throng:preferences:panelRequested', handler);
  },
  takePreferencesPanelRequest: (): Promise<{ tab: 'settings' | 'keybindings' | 'themes'; section?: string } | null> =>
    ipcRenderer.invoke('throng:preferences:takePanelRequest'),
  onAboutPanel: (cb: () => void) => {
    const handler = (): void => cb();
    ipcRenderer.on('throng:about:panelRequested', handler);
    return () => ipcRenderer.removeListener('throng:about:panelRequested', handler);
  },
  // The preferences renderer subscribes to tab switches when the window is reused.
  onPreferencesTab: (cb: (tab: 'settings' | 'keybindings' | 'themes') => void) => {
    const handler = (_event: unknown, tab: 'settings' | 'keybindings' | 'themes'): void => cb(tab);
    ipcRenderer.on('throng:preferences:tab', handler);
    return () => ipcRenderer.removeListener('throng:preferences:tab', handler);
  },
  /*
   * The close gate (032, FR-018). Main asks before it closes the preferences window; the renderer
   * answers `false` only while the JSON editor holds a document that is not valid, and shows the
   * user why — with a *Discard changes and close* escape, so the window is never a trap.
   *
   * Gated in MAIN rather than on the close button because Alt+F4, the taskbar and every internal
   * teardown path reach `win.close()` without passing through any React handler.
   */
  onPreferencesCloseRequest: (cb: (payload: { requestId: number }) => void) => {
    const handler = (_event: unknown, payload: { requestId: number }): void => cb(payload);
    ipcRenderer.on('throng:preferences:closeRequest', handler);
    return () => ipcRenderer.removeListener('throng:preferences:closeRequest', handler);
  },
  replyPreferencesClose: (payload: { requestId: number; allow: boolean }) =>
    ipcRenderer.send('throng:preferences:closeReply', payload),
  // About throng (020, FR-003/FR-003a): the About surface pulls the product version,
  // build id and full licence text from main (never hardcoded in the renderer), and
  // opens the licence link in the user's default browser.
  // #123 — open the folder holding throng's logs and crash reports in the OS file manager.
  diagnostics: {
    openLogs: (): Promise<{ ok: true; path: string } | { ok: false; error: string }> =>
      ipcRenderer.invoke('throng:diagnostics:openLogs'),
    /** #290/#162 — terminal debug lines into main.log; the renderer sends only at level `debug`. */
    debug: (message: string) => ipcRenderer.send('throng:diagnostics:debug', message),
    /**
     * 066 contract *Preload → main* — one record into main.log: `fatal` whatever the threshold, the
     * rest by it; capped at 8 KB in main. One-way: a failed diagnostics write never reaches the view.
     */
    log: (level: string, component: string, message: string) =>
      ipcRenderer.send('throng:diagnostics:log', { level, component, message }),
  },
  // 066 T026 — the dev seam `THRONG_TEST_PANEL_THROW`, decided by main (always false when packaged).
  testPanelThrow,
  // 080 FR-048 — open a guide URL in the one Help window (main creates it, or brings it forward).
  openHelp: (url: string) => ipcRenderer.send('throng:help:open', url),
  // 080 FR-051 — the Help window's own toolbar: its page's state, and Back, Forward and Open in browser.
  help: {
    back: () => ipcRenderer.send('throng:help:back'),
    forward: () => ipcRenderer.send('throng:help:forward'),
    openInBrowser: () => ipcRenderer.send('throng:help:openInBrowser'),
    // 080 FR-070 — a still of the guide to show while a dialog covers the window (null: the guide is back).
    // A cover can come before the page subscribes, as an ask can (below): a subscriber starts from the one in force.
    onCover: (cb: (png: Uint8Array | null) => void) => {
      const handler = (_event: unknown, png: Uint8Array | null): void => cb(png);
      ipcRenderer.on('throng:help:cover', handler);
      if (helpCover) cb(helpCover);
      return () => ipcRenderer.removeListener('throng:help:cover', handler);
    },
    // 083 — the keyboard's crossings between this toolbar and the guide, and Esc closing the window.
    focusGuide: (edge: 'first' | 'last') => ipcRenderer.send('throng:help:focusGuide', edge),
    close: () => ipcRenderer.send('throng:help:close'),
    onFocusToolbar: (cb: (edge: 'first' | 'last') => void) => {
      const handler = (_event: unknown, edge: 'first' | 'last'): void => cb(edge);
      ipcRenderer.on('throng:help:focusToolbar', handler);
      return () => ipcRenderer.removeListener('throng:help:focusToolbar', handler);
    },
    layout: (top: number) => ipcRenderer.send('throng:help:layout', top),
    ready: () => ipcRenderer.send('throng:help:ready'),
    onState: (cb: (state: { title: string; canGoBack: boolean; canGoForward: boolean }) => void) => {
      const handler = (_event: unknown, state: { title: string; canGoBack: boolean; canGoForward: boolean }): void => cb(state);
      ipcRenderer.on('throng:help:state', handler);
      return () => ipcRenderer.removeListener('throng:help:state', handler);
    },
  },
  // 080 FR-063 — the external-link prompt: the address it asks about, and the user's answer.
  // 080 FR-070 — the external-link prompt, shown inline in the window main asks.
  // An ask can arrive before the page subscribes (the Help window's toolbar page mounts after its guide can take a
  // click), so the preload listens from the start and hands the first subscriber whatever is waiting.
  linkPrompt: {
    onAsk: (cb: (request: LinkPromptRequest) => void) => {
      linkPromptAsker = cb;
      for (const request of linkPromptWaiting.splice(0)) cb(request);
      return () => {
        if (linkPromptAsker === cb) linkPromptAsker = null;
      };
    },
    answer: (id: number, reply: 'open' | 'cancel' | 'preferences') => ipcRenderer.send('throng:linkPrompt:answer', id, reply),
  },
  // 082 FR-178 — the view each preview type last had, kept per user by main.
  previewViews: {
    get: (): Promise<Record<string, unknown>> => ipcRenderer.invoke('throng:previewViews:get'),
    set: (providerId: string, view: unknown): Promise<boolean> => ipcRenderer.invoke('throng:previewViews:set', providerId, view),
  },
  // 082 — the external-programs state and its confirmation, answered by main.
  externalPrograms: {
    state: () => ipcRenderer.invoke('throng:externalPrograms:state'),
    confirm: (input: { paths: Record<string, string>; denied: string[] }) => ipcRenderer.invoke('throng:externalPrograms:confirm', input),
    // "I'll do this later" and Esc (FR-014m): stores nothing. `open` asks main to show the dialog in the Preferences window (FR-014ac).
    later: (): Promise<void> => ipcRenderer.invoke('throng:externalPrograms:later'),
    open: (programId?: string): Promise<void> => ipcRenderer.invoke('throng:externalPrograms:open', programId),
    // The Preferences window takes the dialog request waiting for it (FR-014ac); null when there is none.
    takeOpen: (): Promise<{ programId: string | null } | null> => ipcRenderer.invoke('throng:externalPrograms:takeOpen'),
    onOpenRequested: (cb: (request: { programId: string | null }) => void) => {
      const listener = (_event: unknown, request: { programId: string | null }): void => cb(request ?? { programId: null });
      ipcRenderer.on('throng:externalPrograms:openRequested', listener);
      return () => {
        ipcRenderer.removeListener('throng:externalPrograms:openRequested', listener);
      };
    },
    // The sandboxed preload takes no runtime import from a workspace package, so the two channels below are written as
    // their `@throng/ipc-contract` constants spell them (EXTERNAL_PROGRAMS_NAMES_CHANNEL, ..._SHOW_AGAIN_CHANNEL).
    names: (path: string): Promise<boolean> => ipcRenderer.invoke('throng:externalPrograms:names', path),
    showAgainNextStart: (): Promise<void> => ipcRenderer.invoke('throng:externalPrograms:showAgain'),
    setShowAtStart: (show: boolean): Promise<void> => ipcRenderer.invoke('throng:externalPrograms:setShowAtStart', show),
    browse: (current: string) => ipcRenderer.invoke('throng:externalPrograms:browse', current),
    onChanged: (cb: () => void) => {
      const listener = (): void => cb();
      ipcRenderer.on('throng:externalPrograms:changed', listener);
      return () => {
        ipcRenderer.removeListener('throng:externalPrograms:changed', listener);
      };
    },
  },
  about: {
    // Cog → About throng (020, FR-003): create-or-focus the single shared, app-modal
    // About window. This is the discoverable entry point — throng draws its own title
    // bar (`frame: false`), so the native application menu never renders on screen.
    open: () => ipcRenderer.send('throng:about:open'),
    // US4 (#139): the STATIC identity — fast, paints the dialog immediately. The third-party
    // packages list is fetched separately via getThirdParty() so the dialog never blocks on it.
    get: (): Promise<{
      version: string;
      author: string;
      repoUrl: string;
      buildId: string;
      licenseText: string;
    }> => ipcRenderer.invoke('throng:about:get'),
    getThirdParty: (): Promise<
      Array<{
        name: string;
        version: string;
        license: string;
        licenseUrl: string;
        projectUrl: string;
        /** The full licence text, for packages vendored rather than installed from npm (069 FR-022). */
        licenseText?: string;
      }>
    > => ipcRenderer.invoke('throng:about:getThirdParty'),
    openExternal: (url: string) => ipcRenderer.send('throng:openExternal', url),
  },
  // 024 US7 (#159): open an http(s) URL in the system browser through the OS open-external seam
  // (hoisted from the `about` namespace so a terminal link isn't routed through an About-scoped API).
  // The main process re-validates the scheme; a non-http(s) URL opens nowhere.
  openExternal: (url: string) => ipcRenderer.send('throng:openExternal', url),
  // 080 FR-011 — main reports an open the OS refused, so this window can say so (`main/external-url.ts`).
  onOpenExternalFailed: (cb: (failure: { url: string; reason: string }) => void) => {
    const handler = (_event: unknown, failure: { url: string; reason: string }): void => cb(failure);
    ipcRenderer.on('throng:openExternal:failed', handler);
    return () => ipcRenderer.removeListener('throng:openExternal:failed', handler);
  },
  // A window learns it has been blurred by the app-modal preferences window (US10/FR-035) — the
  // deterministic "a child window took focus" signal the hover-suppression gate needs.
  onWindowBlurred: (cb: (blurred: boolean) => void) => {
    const handler = (_event: unknown, blurred: boolean): void => cb(blurred);
    ipcRenderer.on('throng:window:blurred', handler);
    return () => ipcRenderer.removeListener('throng:window:blurred', handler);
  },
  // User config (settings + active theme): pull on mount, then subscribe to
  // hot-reload pushes when the JSON files change (FR-030/031/033).
  config: {
    get: () => ipcRenderer.invoke('throng:config:get'),
    onChange: (cb: (payload: unknown) => void) => {
      const handler = (_event: unknown, payload: unknown): void => cb(payload);
      ipcRenderer.on('throng:config', handler);
      return () => ipcRenderer.removeListener('throng:config', handler);
    },
    // Preferences editor (007): the renderer→main write path. `write` persists a
    // config document as raw JSON (validated + confined in main); the existing
    // hot-reload watcher then live-applies it (immediate-apply, FR-016/017/042).
    write: (id: unknown, json: string) => ipcRenderer.invoke('throng:config:write', id, json),
    /*
     * The KEY-SCOPED write (032, FR-001). A caller says what changed and never assembles a document,
     * so it cannot assemble a stale one — which is the entire mechanism behind #249 and #260.
     *
     * A second channel rather than a changed one: the whole-document write has legitimate remaining
     * callers (the JSON tab, where replacing the file IS the operation the user asked for), and
     * overloading one channel with two meanings is how the two got confused to begin with.
     */
    writePatch: (id: unknown, changes: unknown) =>
      ipcRenderer.invoke('throng:config:writePatch', id, changes),
    // 082 FR-136 — one action's chords, applied to the key-bindings document as it stands on disk.
    setBinding: (action: string, chords: string[]) => ipcRenderer.invoke('throng:config:setBinding', action, chords),
    // Raw on-disk text of a config document, for the JSON editor (007 US5/FR-043).
    readRaw: (id: unknown): Promise<string> => ipcRenderer.invoke('throng:config:readRaw', id),
    // Theme file management + discovery for the Themes tab (handlers land with the
    // Themes/fonts/icon-pack phases — the surface is exposed here up front).
    listThemes: (): Promise<string[]> => ipcRenderer.invoke('throng:config:listThemes'),
    renameTheme: (from: string, to: string) =>
      ipcRenderer.invoke('throng:config:renameTheme', from, to),
    deleteTheme: (name: string) => ipcRenderer.invoke('throng:config:deleteTheme', name),
    // Feature 014: real "Restore All Themes to Default" (010 FR-008) — resets every edited
    // built-in to shipped values and recreates deleted built-ins, atomically; customs untouched.
    restoreAllThemes: (): Promise<{ ok: boolean; failedPath?: string; error?: string; partWritten?: string }> =>
      ipcRenderer.invoke('throng:config:restoreAllThemes'),
    // Feature 014: restore/recreate a single built-in theme (FR-005/005a).
    restoreTheme: (name: string): Promise<{ ok: boolean; failedPath?: string; error?: string; partWritten?: string }> =>
      ipcRenderer.invoke('throng:config:restoreTheme', name),
    // Feature 015: the granular reset controls. Feature 010 shipped these operations
    // and nothing could reach them — until now they were exposed nowhere.
    resetBinding: (action: string): Promise<{ ok: boolean; reason?: string; partWritten?: string }> =>
      ipcRenderer.invoke('throng:config:resetBinding', action),
    resetSetting: (path: string): Promise<{ ok: boolean; reason?: string; partWritten?: string }> =>
      ipcRenderer.invoke('throng:config:resetSetting', path),
    // Settings + key bindings + every BUILT-IN theme, atomically. Custom themes, projects,
    // window layout and workspace state are never touched — hence "preferences", not
    // "everything" (FR-005b).
    resetPreferences: (): Promise<{ ok: boolean; failedPath?: string; error?: string; partWritten?: string }> =>
      ipcRenderer.invoke('throng:config:resetPreferences'),
    // The per-tab "Reset to Defaults" — one whole editor, restored in main from the record.
    resetSettings: (): Promise<{ ok: boolean; failedPath?: string; error?: string; partWritten?: string }> =>
      ipcRenderer.invoke('throng:config:resetSettings'),
    resetKeybindings: (): Promise<{ ok: boolean; failedPath?: string; error?: string; partWritten?: string }> =>
      ipcRenderer.invoke('throng:config:resetKeybindings'),
    // Installed-font typeahead source (cached; may be empty → curated fallback).
    listFonts: (): Promise<string[]> => ipcRenderer.invoke('throng:config:listFonts'),
  },
  // Typed panels — Terminal (005). Phase B: list the Flavour dropdown's catalogue
  // (machine-detected built-ins ∪ user-defined), owned by UI main (no daemon).
  terminal: {
    listFlavours: () => ipcRenderer.invoke('throng:terminal:listFlavours'),
    // The detected built-ins, with nothing subtracted — the settings picker's catalogue (019).
    listDetectedFlavours: () => ipcRenderer.invoke('throng:terminal:listDetectedFlavours'),
    /*
     * 039 US3 (#237) — reconnect when a missing working directory comes back.
     *
     * `arm` is called by the panel that failed to START on an unresolvable cwd, and only then:
     * `shouldWatchForRecovery` in core decides which failures qualify (FR-035 — never a permission
     * refusal or a bad shell binary). `disarm` is called when the terminal starts by any route, and
     * on unmount, so a watch never outlives the panel that wanted it (FR-042).
     *
     * `onPathBack` delivers ONE message listing EVERY released panel, rather than one per panel.
     * That shape is what makes FR-033 — no notice per recovered panel — achievable rather than a
     * matter of the consumer remembering to batch.
     */
    armReconnect: (panelId: string, projectId: string, target: string) =>
      ipcRenderer.invoke('throng:terminal:armReconnect', panelId, projectId, target),
    disarmReconnect: (panelId: string) =>
      ipcRenderer.invoke('throng:terminal:disarmReconnect', panelId),
    onPathBack: (cb: (evt: { panelIds: string[] }) => void) => {
      const handler = (_e: unknown, evt: { panelIds: string[] }): void => cb(evt);
      ipcRenderer.on('throng:terminal:pathBack', handler);
      return () => ipcRenderer.removeListener('throng:terminal:pathBack', handler);
    },
    // Phase C — session commands (request/response → daemon) and push streams.
    attach: (req: unknown) => ipcRenderer.invoke('throng:terminal:attach', req),
    write: (panelId: string, data: string, answerFrom?: string) =>
      ipcRenderer.invoke('throng:terminal:write', panelId, data, answerFrom),
    resize: (panelId: string, cols: number, rows: number, viewId?: string) =>
      ipcRenderer.invoke('throng:terminal:resize', panelId, cols, rows, viewId),
    // A view is going away (008 FR-007/FR-010): remove it from the daemon's grid set.
    // Not a kill — the daemon terminates only the last view of a sub-workspace panel.
    detach: (panelId: string, viewId?: string) =>
      ipcRenderer.invoke('throng:terminal:detach', panelId, viewId),
    repaint: (panelId: string) => ipcRenderer.invoke('throng:terminal:repaint', panelId),
    kill: (panelId: string) => ipcRenderer.invoke('throng:terminal:kill', panelId),
    list: (projectId?: string, opts?: { includeBusy?: boolean }) =>
      ipcRenderer.invoke('throng:terminal:list', projectId, opts),
    // 046 FR-034, FR-037 — Unload's release step; `exceptPanelIds` spares sub-workspace panels.
    closeIdle: (params: { projectId: string; exceptPanelIds?: string[] }) =>
      ipcRenderer.invoke('throng:terminal:closeIdle', params),
    killAll: (params: { projectId: string; exceptPanelIds?: string[] }) =>
      ipcRenderer.invoke('throng:terminal:killAll', params),
    // Daemon capabilities (FR-025a): { elevated } — gates the "run as admin" control.
    capabilities: () => ipcRenderer.invoke('throng:terminal:capabilities'),
    // OSC 52 clipboard-write from a program running inside the terminal (Claude
    // Code, tmux, vim, …). The sandboxed renderer can't reach the OS clipboard, so
    // it relays the decoded text to the main process (Electron clipboard.writeText).
    writeClipboard: (text: string) => ipcRenderer.invoke('throng:terminal:clipboardWrite', text),
    onOutput: (cb: (e: OutputDelivery) => void) => {
      const handler = (_event: unknown, e: OutputDelivery): void => cb(e);
      ipcRenderer.on('throng:terminal:output', handler);
      return () => ipcRenderer.removeListener('throng:terminal:output', handler);
    },
    // The shared grid changed (008 FR-009/FR-013): each view conforms its xterm to it so
    // a full-screen program renders identically in windows of different sizes.
    onGrid: (cb: (e: { panelId: string; cols: number; rows: number }) => void) => {
      const handler = (_event: unknown, e: { panelId: string; cols: number; rows: number }): void => cb(e);
      ipcRenderer.on('throng:terminal:grid', handler);
      return () => ipcRenderer.removeListener('throng:terminal:grid', handler);
    },
    // A terminal's shell working directory changed (012) — shown in the panel title.
    onCwd: (cb: (e: { panelId: string; cwd: string }) => void) => {
      const handler = (_event: unknown, e: { panelId: string; cwd: string }): void => cb(e);
      ipcRenderer.on('throng:terminal:cwd', handler);
      return () => ipcRenderer.removeListener('throng:terminal:cwd', handler);
    },
    // 025 FR-019: which command currently holds a terminal — the twin of onCwd above — and 053's
    // `arch` of the program it names (null/absent when idle or unreadable), and when the reading began, passed
    // through unchanged.
    onCommand: (
      cb: (e: { panelId: string; command: string | null; arch?: string | null; observedAt?: number; memoryCommand?: string }) => void,
    ) => {
      const handler = (
        _event: unknown,
        e: { panelId: string; command: string | null; arch?: string | null; observedAt?: number; memoryCommand?: string },
      ): void =>
        cb(e);
      ipcRenderer.on('throng:terminal:command', handler);
      return () => ipcRenderer.removeListener('throng:terminal:command', handler);
    },
    onExit: (cb: (e: { panelId: string; code: number | null; unexpected: boolean; sessionId?: number; failure?: import('@throng/core').PtyExitFailure }) => void) => {
      const handler = (
        _event: unknown,
        e: { panelId: string; code: number | null; unexpected: boolean; sessionId?: number; failure?: import('@throng/core').PtyExitFailure },
      ): void => cb(e);
      ipcRenderer.on('throng:terminal:exit', handler);
      return () => ipcRenderer.removeListener('throng:terminal:exit', handler);
    },
  },
  // File Explorer tree (004): read directories + perform file operations,
  // confined to the active project root by the main process. `onChange` pushes a
  // live-sync signal when the watched root changes (external or in-app).
  files: {
    startOsDrag: (relPaths: readonly string[]) => ipcRenderer.invoke('throng:files:startOsDrag', relPaths),
    setRoot: (root: string | null) => ipcRenderer.send('throng:files:setRoot', root),
    setLoadedRoots: (roots: string[]) => ipcRenderer.send('throng:files:loadedRoots', roots),
    list: (relDir: string) => ipcRenderer.invoke('throng:files:list', relDir),
    ignored: (relPaths: readonly string[]) => ipcRenderer.invoke('throng:files:ignored', relPaths),
    rename: (relPath: string, newName: string) =>
      ipcRenderer.invoke('throng:files:rename', relPath, newName),
    move: (srcRelPaths: string[], destRelDir: string) =>
      ipcRenderer.invoke('throng:files:move', srcRelPaths, destRelDir),
    delete: (relPaths: string[], mode: 'recycle' | 'permanent') =>
      ipcRenderer.invoke('throng:files:delete', relPaths, mode),
    newFolder: (destRelDir: string) => ipcRenderer.invoke('throng:files:newFolder', destRelDir),
    newFile: (destRelDir: string) => ipcRenderer.invoke('throng:files:newFile', destRelDir),
    reveal: (relPath: string) => ipcRenderer.invoke('throng:files:reveal', relPath),
    // #273 — a Panel reveals its OWN file, which may be under another project's root or under none.
    revealDocument: (absPath: string) =>
      ipcRenderer.invoke('throng:files:revealDocument', absPath),
    // #681 — the project list opens a project's ROOT folder, by id; main looks the root up.
    revealProjectRoot: (projectId: string) =>
      ipcRenderer.invoke('throng:files:revealProjectRoot', projectId),
    // 024 US3 (#85): the undo engine's world-check — is this path still inside the project?
    exists: (relPath: string): Promise<boolean> =>
      ipcRenderer.invoke('throng:files:exists', relPath),
    // 024 US3 (#85): undo of a delete — restore a trashed item to its original path.
    restore: (relPath: string, deletedAt: number) =>
      ipcRenderer.invoke('throng:files:restore', relPath, deletedAt),
    onChange: (cb: (evt: { relDir: string; relDirs?: string[] }) => void) => {
      const handler = (_event: unknown, evt: { relDir: string; relDirs?: string[] }): void => cb(evt);
      ipcRenderer.on('throng:files:changed', handler);
      return () => ipcRenderer.removeListener('throng:files:changed', handler);
    },
    // 026 / #186 (FR-010a): live sync has stopped and could not be restarted. The peer of
    // `onChange` — the message that says no more of those are coming. Without it the tree simply
    // freezes, which is indistinguishable from a project where nothing is happening.
    onWatchFailed: (cb: (evt: { root: string; reason: string }) => void) => {
      const handler = (_event: unknown, evt: { root: string; reason: string }): void => cb(evt);
      ipcRenderer.on('throng:files:watchFailed', handler);
      return () => ipcRenderer.removeListener('throng:files:watchFailed', handler);
    },
    // 044 US7 (contracts/navigation-history.md §3): throng moved these files or folders, in-app. Sent to
    // EVERY window, after main has rewritten its own histories, so each rewrites `config.history` and a
    // preview's `config.filePath` for the panels its layout holds — mounted or not.
    onMoved: (cb: (evt: { moves: { from: string; to: string }[] }) => void) => {
      const handler = (_event: unknown, evt: { moves: { from: string; to: string }[] }): void => cb(evt);
      ipcRenderer.on('throng:files:moved', handler);
      return () => ipcRenderer.removeListener('throng:files:moved', handler);
    },
  },
  // 044 US7 (contracts/navigation-history.md §2): per-panel Back/Forward history. Main's
  // NavigationHistoryService is the one owner; this window mirrors `onChanged` and never computes a
  // history. Recording and moving have no channel — they happen inside `editor.load` and
  // `preview.navigate`. A preview never calls `attach`: `preview.attach` adopts its record in main.
  history: {
    attach: (req: { panelId: string; panelKind: 'editor' | 'preview'; persisted?: unknown }) =>
      ipcRenderer.invoke('throng:history:attach', req),
    purge: (panelId: string) => ipcRenderer.send('throng:history:purge', { panelId }),
    setViewState: (panelId: string, viewState: unknown) =>
      ipcRenderer.send('throng:history:setViewState', { panelId, viewState }),
    onChanged: (cb: (evt: { panelId: string; history: unknown }) => void) => {
      const handler = (_event: unknown, evt: { panelId: string; history: unknown }): void => cb(evt);
      ipcRenderer.on('throng:history:changed', handler);
      return () => ipcRenderer.removeListener('throng:history:changed', handler);
    },
  },
  // 050 R1 — the ONE application File Explorer clipboard, held by main (contracts/transfer-ipc.md §1).
  properties: {
    open: (relPaths: readonly string[]) => ipcRenderer.invoke('throng:properties:open', relPaths),
    onTally: (cb: (evt: unknown) => void) => {
      const handler = (_e: unknown, evt: unknown): void => cb(evt);
      ipcRenderer.on('throng:properties:tally', handler);
      return () => ipcRenderer.removeListener('throng:properties:tally', handler);
    },
    close: (requestId: string) => ipcRenderer.send('throng:properties:close', requestId),
    showOsProperties: (absPath: string) => ipcRenderer.invoke('throng:properties:showOs', absPath),
  },
  formHistory: {
    get: (flavourId: string) => ipcRenderer.invoke('throng:formHistory:get', flavourId),
    record: (flavourId: string, values: unknown) => ipcRenderer.send('throng:formHistory:record', flavourId, values),
    clearField: (flavourId: string, field: string) => ipcRenderer.send('throng:formHistory:clearField', flavourId, field),
    removeValue: (flavourId: string, field: string, value: string) =>
      ipcRenderer.send('throng:formHistory:removeValue', flavourId, field, value),
    clearFlavour: (flavourId: string) => ipcRenderer.send('throng:formHistory:clearFlavour', flavourId),
    clearAll: () => ipcRenderer.send('throng:formHistory:clearAll'),
    onChanged: (cb: (change: { flavourId?: string }) => void) => {
      const handler = (_event: unknown, change: { flavourId?: string }): void => cb(change);
      ipcRenderer.on('throng:formHistory:changed', handler);
      return () => ipcRenderer.removeListener('throng:formHistory:changed', handler);
    },
  },
  // 068 US3 — the Notifications panel (contracts/ipc.md "Main ↔ renderer: notifications").
  notifications: {
    add: (entry: unknown) => ipcRenderer.invoke('throng:notifications:add', entry),
    list: () => ipcRenderer.invoke('throng:notifications:list'),
    dismiss: (id: string) => ipcRenderer.invoke('throng:notifications:dismiss', { id }),
    dismissAll: () => ipcRenderer.invoke('throng:notifications:dismissAll'),
    setOrder: (order: string) => ipcRenderer.invoke('throng:notifications:setOrder', { order }),
    dismissLimitWarning: () => ipcRenderer.send('throng:notifications:dismissLimitWarning'),
    followLimitWarning: () => ipcRenderer.send('throng:notifications:followLimitWarning'),
    onChanged: (cb: (snapshot: unknown) => void) => {
      const handler = (_event: unknown, snapshot: unknown): void => cb(snapshot);
      ipcRenderer.on('throng:notifications:changed', handler);
      return () => ipcRenderer.removeListener('throng:notifications:changed', handler);
    },
    onRepeat: (cb: (repeat: { id: string }) => void) => {
      const handler = (_event: unknown, repeat: { id: string }): void => cb(repeat);
      ipcRenderer.on('throng:notifications:repeat', handler);
      return () => ipcRenderer.removeListener('throng:notifications:repeat', handler);
    },
    onLimitReached: (cb: () => void) => {
      const handler = (): void => cb();
      ipcRenderer.on('throng:notifications:limitReached', handler);
      return () => ipcRenderer.removeListener('throng:notifications:limitReached', handler);
    },
  },
  fileManagerItem: {
    status: () => ipcRenderer.invoke('throng:fileManagerItem:status'),
    setEnabled: (on: boolean) => ipcRenderer.invoke('throng:fileManagerItem:setEnabled', on),
  },
  openFolder: {
    onRequest: (cb: (request: { absPath: string; kind: 'folder' | 'file' | 'missing' }) => void) => {
      const handler = (_e: unknown, request: { absPath: string; kind: 'folder' | 'file' | 'missing' }): void => cb(request);
      ipcRenderer.on('throng:openFolder:request', handler);
      return () => ipcRenderer.removeListener('throng:openFolder:request', handler);
    },
    ready: () => ipcRenderer.send('throng:openFolder:ready'),
  },
  fileClipboard: {
    get: () => ipcRenderer.invoke('throng:fileClipboard:get'),
    set: (mode: 'cut' | 'copy', relPaths: readonly string[]) =>
      ipcRenderer.invoke('throng:fileClipboard:set', mode, relPaths),
    clear: () => ipcRenderer.send('throng:fileClipboard:clear'),
    osFiles: () => ipcRenderer.invoke('throng:fileClipboard:osFiles'),
    onChange: (cb: (clipboard: unknown) => void) => {
      const handler = (_event: unknown, clipboard: unknown): void => cb(clipboard);
      ipcRenderer.on('throng:fileClipboard:changed', handler);
      return () => ipcRenderer.removeListener('throng:fileClipboard:changed', handler);
    },
  },
  // 050 R2 — every paste and drag is a job run by main's transfer engine (contracts/transfer-ipc.md §2).
  transfer: {
    dropInbound: (absPaths: readonly string[], targetRelDir: string, mode: 'copy' | 'cut') =>
      ipcRenderer.invoke('throng:transfer:dropInbound', absPaths, targetRelDir, mode),
    pasteAuto: (targetRelDir: string) => ipcRenderer.invoke('throng:transfer:pasteAuto', targetRelDir),
    drop: (srcRelPaths: readonly string[], targetRelDir: string, mode: 'cut' | 'copy') =>
      ipcRenderer.invoke('throng:transfer:drop', srcRelPaths, targetRelDir, mode),
    cancel: (jobId: string) => ipcRenderer.send('throng:transfer:cancel', jobId),
    finishCancel: (jobId: string, choice: 'keep' | 'rollback') =>
      ipcRenderer.send('throng:transfer:finishCancel', jobId, choice),
    resolveClash: (requestId: string, answer: unknown) =>
      ipcRenderer.send('throng:transfer:resolveClash', requestId, answer),
    applyUndo: (entry: unknown, direction: 'undo' | 'redo') =>
      ipcRenderer.invoke('throng:transfer:applyUndo', entry, direction),
    exists: (absPaths: readonly string[]) => ipcRenderer.invoke('throng:transfer:exists', absPaths),
    quitChoice: (choice: 'wait' | 'keep' | 'rollback' | 'dismiss') =>
      ipcRenderer.send('throng:transfer:quitChoice', choice),
    onProgress: (cb: (progress: unknown) => void) => {
      const handler = (_event: unknown, progress: unknown): void => cb(progress);
      ipcRenderer.on('throng:transfer:progress', handler);
      return () => ipcRenderer.removeListener('throng:transfer:progress', handler);
    },
    onClash: (cb: (question: unknown) => void) => {
      const handler = (_event: unknown, question: unknown): void => cb(question);
      ipcRenderer.on('throng:transfer:clash', handler);
      return () => ipcRenderer.removeListener('throng:transfer:clash', handler);
    },
    onCancelChoice: (cb: (evt: { jobId: string }) => void) => {
      const handler = (_event: unknown, evt: { jobId: string }): void => cb(evt);
      ipcRenderer.on('throng:transfer:cancelChoice', handler);
      return () => ipcRenderer.removeListener('throng:transfer:cancelChoice', handler);
    },
    onDone: (cb: (result: unknown) => void) => {
      const handler = (_event: unknown, result: unknown): void => cb(result);
      ipcRenderer.on('throng:transfer:done', handler);
      return () => ipcRenderer.removeListener('throng:transfer:done', handler);
    },
    onQuitPrompt: (cb: (evt: { running: number; queued: number }) => void) => {
      const handler = (_event: unknown, evt: { running: number; queued: number }): void => cb(evt);
      ipcRenderer.on('throng:transfer:quitPrompt', handler);
      return () => ipcRenderer.removeListener('throng:transfer:quitPrompt', handler);
    },
  },
  // 049 R3 — a loaded panel's state handed to another window (contracts/panel-state-handoff.md).
  panelState: {
    stash: (snapshots: readonly unknown[]) => ipcRenderer.invoke('throng:panelState:stash', { snapshots }),
    claim: (panelIds: readonly string[]) => ipcRenderer.invoke('throng:panelState:claim', { panelIds }),
  },
  // 033 US1 (contracts/file-index.md §3): the project file index that seeds Quick Open. NEW
  // channels rather than additions to `files.*` — that surface carries ONE process-wide root, and
  // this index is keyed BY root so two windows on two projects never see each other's sets (I4).
  // `subscribe` answers `building` while the walk is in flight and `ready` with the whole set once
  // it is done; everything after that arrives on `onUpdate` as a delta.
  //
  // 033 FR-069 — `includeHidden` is part of the SUBSCRIPTION, not a filter applied afterwards. A
  // root has two indices and this says which one is wanted; every push echoes the flag back so a
  // window holding both can tell them apart.
  fileIndex: {
    subscribe: (root: string, includeHidden = false) =>
      ipcRenderer.invoke('throng:fileIndex:subscribe', { root, includeHidden }),
    unsubscribe: (root: string, includeHidden = false) =>
      ipcRenderer.send('throng:fileIndex:unsubscribe', { root, includeHidden }),
    // Returns an unsubscriber, matching every other push channel's idiom (I3).
    onUpdate: (
      cb: (evt: {
        root: string;
        includeHidden: boolean;
        status: 'building' | 'ready';
        paths?: string[];
        added?: string[];
        removed?: string[];
      }) => void,
    ) => {
      const handler = (
        _event: unknown,
        evt: {
          root: string;
          includeHidden: boolean;
          status: 'building' | 'ready';
          paths?: string[];
          added?: string[];
          removed?: string[];
        },
      ): void => cb(evt);
      ipcRenderer.on('throng:fileIndex:update', handler);
      return () => ipcRenderer.removeListener('throng:fileIndex:update', handler);
    },
  },
  // 043 US3 (contracts/file-search-ipc.md): the Find in Files scan. Starting IS subscribing —
  // a scan has exactly one consumer and no reason to outlive it — and `start` for a panel that
  // already has one SUPERSEDES it rather than compounding (FR-043c), so there is no handshake to
  // get wrong. Results arrive on `onUpdate` in batches of at most 250 rows (FR-041); every update
  // carries the `generation` the renderer drops superseded runs by.
  fileSearch: {
    start: (req: {
      panelId: string;
      projectRoot: string;
      scopeSubPath: string | null;
      term: string;
      modes: { caseSensitive: boolean; wholeWord: boolean };
      // 060 #532 — the panel's exclusions toggle and its box's parsed globs.
      useExcludeGlobs: boolean;
      extraExcludes: string[];
    }) => ipcRenderer.invoke('throng:fileSearch:start', req),
    // 043 FR-078 — this window is displaying the panel too. Starting was the only way to subscribe,
    // so a panel synced into a sub-workspace showed an empty list (#380); attaching joins the run
    // the parent is watching and is answered with a snapshot of whatever it already holds.
    attach: (panelId: string) => ipcRenderer.send('throng:fileSearch:attach', { panelId }),
    cancel: (panelId: string) => ipcRenderer.send('throng:fileSearch:cancel', { panelId }),
    // The panel itself has gone, not just its scan: release the run and everything it held. Cancel
    // keeps a partial result set answerable to the staleness watch; this keeps nothing.
    drop: (panelId: string) => ipcRenderer.send('throng:fileSearch:drop', { panelId }),
    // 043 FR-091a — the panel stays, its query and results do not: every window watching it is told
    // it has not been run. Kept distinct from `drop`, which is for a panel that has gone.
    clear: (panelId: string) => ipcRenderer.send('throng:fileSearch:clear', { panelId }),
    // The one call that writes. Everything about the partition, the re-check and the write happens
    // inside the main-side handler, in one turn — the renderer cannot answer "does this file have
    // an open editor" without a race (research R7).
    commit: (req: unknown) => ipcRenderer.invoke('throng:fileSearch:commit', req),
    onUpdate: (
      cb: (evt: {
        panelId: string;
        generation: number;
        status: 'notRun' | 'running' | 'complete' | 'cancelled' | 'scopeMissing';
        // FR-078a — the run's WHOLE state, sent to a window that has just attached: `rows` replaces
        // rather than appends. Absent on every ordinary batch.
        snapshot?: true;
        rows?: unknown[];
        totalMatches?: number;
        filesScanned?: number;
        skipped?: number;
      }) => void,
    ) => {
      const handler = (_event: unknown, evt: Parameters<typeof cb>[0]): void => cb(evt);
      ipcRenderer.on('throng:fileSearch:update', handler);
      return () => ipcRenderer.removeListener('throng:fileSearch:update', handler);
    },
  },
  // The OS clipboard (016, FR-013a): the sandboxed renderer cannot reach it, so it says WHAT to
  // copy and what SHAPE it is, and UI main writes it and remembers. The shape is app-global — one
  // record — which is what lets a block cut in one file paste as a block in another window.
  clipboard: {
    write: (entry: { text: string; mode: string }) =>
      ipcRenderer.invoke('throng:clipboard:write', entry),
    /** A preview panel's rich copy (044 FR-035a) — plain text and sanitised HTML in one write. */
    writeRich: (entry: { text: string; html: string }) =>
      ipcRenderer.invoke('throng:clipboard:writeRich', entry),
    /** 054 — Copy Diagram as Image: a PNG data URI; main validates it and writes the image. */
    writeImage: (entry: { dataUri: string }) => ipcRenderer.invoke('throng:clipboard:writeImage', entry),
    /** What a paste should insert, and how — decided against the LIVE clipboard, never cached. */
    paste: () => ipcRenderer.invoke('throng:clipboard:paste'),
  },
  // 075 (contracts/print.md §IPC) — Print Preview. `open` comes from a preview's window; the rest from the Print
  // Preview window itself, naming the job it was opened for. Main owns the job, its files and the printer.
  print: {
    open: (request: unknown) => ipcRenderer.invoke('throng:print:open', request),
    job: (jobId: string) => ipcRenderer.invoke('throng:print:job', jobId),
    printers: (jobId: string) => ipcRenderer.invoke('throng:print:printers', jobId),
    render: (jobId: string, settings: unknown) => ipcRenderer.invoke('throng:print:render', jobId, settings),
    print: (jobId: string, settings: unknown, sheet: unknown) => ipcRenderer.invoke('throng:print:print', jobId, settings, sheet),
    close: (jobId: string, settings: unknown) => ipcRenderer.invoke('throng:print:close', jobId, settings),
    remember: (jobId: string, settings: unknown) => ipcRenderer.invoke('throng:print:remember', jobId, settings),
    // 075 FR-082 — Save as PDF, the notice of where it went, and Open on that notice.
    savePdf: (jobId: string, settings: unknown) => ipcRenderer.invoke('throng:print:savePdf', jobId, settings),
    openSaved: (path: string) => ipcRenderer.invoke('throng:print:openSaved', path),
    onSaved: (cb: (saved: { path: string }) => void) => {
      const listener = (_e: unknown, saved: { path: string }): void => cb(saved);
      ipcRenderer.on('throng:print:saved', listener);
      return () => ipcRenderer.removeListener('throng:print:saved', listener);
    },
  },
  // 045 (contracts/settings-and-environment.md §3): file links. Main's FileLinkResolver is the one
  // authority for what a link IS and whether it may be opened, so a renderer sends the link TEXT and
  // never a resolved path — main derives the owning project from `panelId` itself (I1/I2). All three
  // are `invoke`: each answer goes to the window that asked, and nothing here is broadcast (I6).
  links: {
    resolve: (req: unknown) => ipcRenderer.invoke('throng:links:resolve', req),
    reveal: (req: unknown) => ipcRenderer.invoke('throng:links:reveal', req),
    open: (req: unknown) => ipcRenderer.invoke('throng:links:open', req),
    follow: (req: unknown) => ipcRenderer.invoke('throng:links:follow', req),
  },
  // 045 round four (plan twelfth pass): a terminal's and an editor's web, loopback and allowlisted
  // protocol links. Outside `throng:links:*`, whose contract keeps that namespace invoke-only; main
  // applies the link policy (allowlist per request, refused set, never `file:`) — the renderer's own
  // gate is only a first filter.
  linkUri: {
    openExternal: (url: string) => ipcRenderer.send('throng:linkUri:openExternal', url),
    /** The platform's refused URI schemes — asked once per window (research R34, T288). */
    refusedSchemes: () => ipcRenderer.invoke('throng:linkUri:refusedSchemes'),
  },
  // 044 (contracts/preview-ipc.md): file previews. Main's PreviewService is the one authority for open
  // previews; a window asks to open, attaches as a viewer, and applies the updates pushed to it. The
  // viewing window is always the sender — no call names a window.
  preview: {
    open: (req: unknown) => ipcRenderer.invoke('throng:preview:open', req),
    attach: (req: unknown) => ipcRenderer.invoke('throng:preview:attach', req),
    detach: (panelId: string) => ipcRenderer.send('throng:preview:detach', { panelId }),
    /** The panel no longer exists: drops the run and purges its history. Never touches the document. */
    destroyed: (panelId: string) => ipcRenderer.send('throng:preview:destroyed', { panelId }),
    // 074 FR-072a — the safe sources an HTML Preview frame (`throng-html-<panelId>`) may load from; [] forgets them.
    setFrameSources: (panelId: string, origins: string[]) =>
      ipcRenderer.send('throng:preview:setFrameSources', { panelId, origins }),
    navigate: (req: unknown) => ipcRenderer.invoke('throng:preview:navigate', req),
    refresh: (panelId: string) => ipcRenderer.invoke('throng:preview:refresh', { panelId }),
    isOpen: (absPath: string) => ipcRenderer.invoke('throng:preview:isOpen', { absPath }),
    openPaths: () => ipcRenderer.invoke('throng:preview:openPaths'),
    /** 047 R12 (contracts/preview-ipc-047.md §3) — which `[[wikilink]]` targets name a real file. */
    resolveWikiTargets: (panelId: string, targets: { path: string; rooted: boolean }[]) =>
      ipcRenderer.invoke('throng:preview:resolveWikiTargets', { panelId, targets }),
    // 054 — the text of the Mermaid files a preview embeds, confined to its project.
    readEmbeds: (panelId: string, refs: string[]) => ipcRenderer.invoke('throng:preview:readEmbeds', { panelId, refs }),
    // 073 R7, 074 R4 — a binary provider's source bytes, read by main through the preview protocol's own handler.
    readSource: (panelId: string, asset?: string) =>
      ipcRenderer.invoke('throng:preview:readSource', asset === undefined ? { panelId } : { panelId, asset }),
    /** 054 (contracts/preview-ipc-054.md) — toggle a task-list checkbox in the source; main validates. */
    toggleTask: (request: unknown) => ipcRenderer.invoke('throng:preview:toggleTask', request),
    /** 073 (contracts/preview-ipc-073.md) — the CSV Preview Editor's edits, resolved and applied by main. */
    gridEdit: (request: unknown) => ipcRenderer.invoke('throng:preview:gridEdit', request),
    gridUndo: (panelId: string) => ipcRenderer.invoke('throng:preview:gridUndo', { panelId }),
    gridRedo: (panelId: string) => ipcRenderer.invoke('throng:preview:gridRedo', { panelId }),
    gridSave: (panelId: string, absPath?: string) => ipcRenderer.invoke('throng:preview:gridSave', { panelId, absPath }),
    publishEditorTitle: (panelId: string, title: string) =>
      ipcRenderer.send('throng:preview:publishEditorTitle', { panelId, title }),
    placeDeclined: (requestId: string) => ipcRenderer.send('throng:preview:placeDeclined', { requestId }),
    // FR-091 — a preview link's own channel: main opens http(s) AND mailto: here, where the general
    // `openExternal` (About, terminal) stays http(s)-only (024 FR-019). The caller is the channel.
    openExternal: (url: string) => ipcRenderer.send('throng:preview:openExternal', url),
    onUpdate: (cb: (update: unknown) => void) => {
      const handler = (_event: unknown, update: unknown): void => cb(update);
      ipcRenderer.on('throng:preview:update', handler);
      return () => ipcRenderer.removeListener('throng:preview:update', handler);
    },
    // 074 R6 — a Ctrl+clicked link in a sandboxed page (an HTML preview), caught by main's window-open guard.
    onFrameLink: (cb: (link: { panelId: string; href: string }) => void) => {
      const handler = (_event: unknown, link: { panelId: string; href: string }): void => cb(link);
      ipcRenderer.on('throng:preview:frameLink', handler);
      return () => ipcRenderer.removeListener('throng:preview:frameLink', handler);
    },
    onOpenChanged: (cb: (evt: { path: string; open: boolean }) => void) => {
      const handler = (_event: unknown, evt: { path: string; open: boolean }): void => cb(evt);
      ipcRenderer.on('throng:preview:openChanged', handler);
      return () => ipcRenderer.removeListener('throng:preview:openChanged', handler);
    },
    onPathChanged: (cb: (evt: { panelId: string; filePath: string }) => void) => {
      const handler = (_event: unknown, evt: { panelId: string; filePath: string }): void => cb(evt);
      ipcRenderer.on('throng:preview:pathChanged', handler);
      return () => ipcRenderer.removeListener('throng:preview:pathChanged', handler);
    },
    onFocus: (cb: (evt: { panelId: string; fragment?: string }) => void) => {
      const handler = (_event: unknown, evt: { panelId: string; fragment?: string }): void => cb(evt);
      ipcRenderer.on('throng:preview:focus', handler);
      return () => ipcRenderer.removeListener('throng:preview:focus', handler);
    },
    onPlace: (cb: (evt: unknown) => void) => {
      const handler = (_event: unknown, evt: unknown): void => cb(evt);
      ipcRenderer.on('throng:preview:place', handler);
      return () => ipcRenderer.removeListener('throng:preview:place', handler);
    },
  },
  // Editor panels (006): UI-main-owned editor coordination — a peer of files.*,
  // NOT daemon RPC. The renderer reads/saves and reports edits through here; the
  // dirty-file lock, recovery temps, one-buffer registry, and cross-window mirror
  // all live in the main-process coordinator.
  editor: {
    /** Read + decode a file for an editor (registers it in the one-buffer registry). */
    load: (req: unknown) => ipcRenderer.invoke('throng:editor:load', req),
    /**
     * The absolute path of a File the user dragged in from the operating system (018 / US9, FR-066a).
     *
     * THIS IS THE ONE LINE END-TO-END TESTS CANNOT REACH, and it is stated here rather than hidden.
     * Electron 43 removed the non-standard `File.path`, so an OS path can only come from `webUtils`,
     * which is available only in the preload. A File synthesised in the renderer is NOT an OS file and
     * this returns '' for it — so a fabricated drop event cannot exercise the real extraction, and no
     * test in this feature pretends that it does.
     *
     * Everything downstream is a pure, path-taking function. That is why the seam is here: the
     * untestable part is one adapter, not a system.
     */
    getPathForFile: (file: File) => webUtils.getPathForFile(file),
    /**
     * Decide whether a dropped path may be opened into this document (018 / US9).
     *
     * The renderer says "this path was dropped on me". It does NOT get to say whether that is allowed:
     * MAIN resolves the symlinks and applies the confinement rule, because a renderer-side check is a
     * suggestion, not a boundary.
     */
    resolveDrop: (req: unknown) => ipcRenderer.invoke('throng:editor:resolveDrop', req),
    /** Register a new/known document (unpathed new doc, or a restored panel). */
    register: (meta: unknown) => ipcRenderer.send('throng:editor:register', meta),
    /** Dispatch an edit this view has ALREADY shown its user, to the document's authority
     *  (016, FR-028f). Replaces 006's `notifyDirty`, which pushed the whole document. */
    dispatch: (req: unknown) => ipcRenderer.send('throng:editor:dispatch', req),
    /** Undo/redo the document's last change — performed by the authority, because the undo
     *  stack belongs to the DOCUMENT and is shared by every view of it (FR-026c). */
    undo: (req: unknown) => ipcRenderer.send('throng:editor:undo', req),
    redo: (req: unknown) => ipcRenderer.send('throng:editor:redo', req),
    /** Discard unsaved changes back to the content on disk (FR-075). */
    setWordWrap: (panelId: string, on: boolean) =>
      ipcRenderer.send('throng:editor:setWordWrap', { panelId, on }),
    setLanguage: (panelId: string, languageId: string | null) =>
      ipcRenderer.send('throng:editor:setLanguage', { panelId, languageId }),
    wordWrap: (panelId: string, seedDefault: boolean) =>
      ipcRenderer.invoke('throng:editor:wordWrap', { panelId, seedDefault }),
    /**
     * 047 R3 (contracts/preview-ipc-047.md §5) — fold state, beside word wrap. `panelId` names an
     * editor OR a preview; main resolves which document key it shares.
     */
    setFoldState: (panelId: string, state: unknown) =>
      ipcRenderer.send('throng:editor:setFoldState', { panelId, state }),
    foldState: (panelId: string, seed: 'expanded' | 'collapsed') =>
      ipcRenderer.invoke('throng:editor:foldState', { panelId, seed }),
    revert: (panelId: string) => ipcRenderer.invoke('throng:editor:revert', panelId),
    /** Re-READ the path from disk — the operation `revert` deliberately is not (027 / #161). */
    reload: (panelId: string) => ipcRenderer.invoke('throng:editor:reload', panelId),
    /** A remount asking whether the document's path still reads (027 / #161). */
    verifyPath: (panelId: string) => ipcRenderer.send('throng:editor:verifyPath', panelId),
    /** The authority's current text + version, for a view that has fallen out of step. */
    resync: (panelId: string) => ipcRenderer.invoke('throng:editor:resync', panelId),
    /** 052 FR-012 — Discard on a replaced document: show the file now at its path instead. */
    discardReplaced: (panelId: string) => ipcRenderer.invoke('throng:editor:discardReplaced', panelId),
    /** 052 R7 — a restored linked panel re-links to its owner; `null` when the owner is not open. */
    link: (panelId: string, ownerId: string, tabId?: string | null) =>
      ipcRenderer.invoke('throng:editor:link', { panelId, ownerId, tabId }),
    /** Restore crash-recovered content into the authority, dirty vs the disk file (FR-102). */
    restoreRecovered: (panelId: string, text: string, history?: unknown, format?: unknown) =>
      ipcRenderer.invoke('throng:editor:restoreRecovered', { panelId, text, history, format }),
    /** 059 FR-024 — re-read the document's file in a chosen encoding. */
    reopenWithEncoding: (req: unknown) => ipcRenderer.invoke('throng:editor:reopenWithEncoding', req),
    /** 059 FR-068 — dismiss the document's read notice. */
    dismissReadNotice: (req: unknown) => ipcRenderer.invoke('throng:editor:dismissReadNotice', req),
    /** 059 FR-027 — save the document in a chosen encoding. */
    /** 059 FR-035 — Convert to LF / CRLF, one undoable step. */
    changeEncoding: (req: unknown) => ipcRenderer.invoke('throng:editor:changeEncoding', req),
    convertLineEndings: (req: unknown) => ipcRenderer.invoke('throng:editor:convertLineEndings', req),
    /** THIS panel's crash snapshot — never the whole recovery directory (FR-027b). */
    recoverOne: (panelId: string) => ipcRenderer.invoke('throng:editor:recoverOne', panelId),
    /** Current UI-main content for a panel (moved panel / mirror / restore). */
    getContent: (panelId: string) => ipcRenderer.invoke('throng:editor:getContent', panelId),
    /** Native save-location chooser for a new document (constrained by confinement). */
    chooseSavePath: (req: unknown) => ipcRenderer.invoke('throng:editor:chooseSavePath', req),
    /** Save one document (Ctrl+S). `absPath` sets a new location for a new doc. */
    save: (req: unknown) => ipcRenderer.invoke('throng:editor:save', req),
    /** Save-All by scope (FR-023); skips + reports unpathed docs. */
    saveAll: (req: unknown) => ipcRenderer.invoke('throng:editor:saveAll', req),
    /** App-wide one-buffer: focus the existing editor for a path, else open new. */
    openInto: (req: unknown) => ipcRenderer.invoke('throng:editor:openInto', req),
    /** Is the file already open in an editor anywhere? (disables Open-In). */
    isOpen: (absPath: string) => ipcRenderer.invoke('throng:editor:isOpen', absPath),
    /** Open documents summary (indicators / menus). */
    list: () => ipcRenderer.invoke('throng:editor:list'),
    /** Launch-time recovery: in-progress content by panelId (FR-042). */
    recover: () => ipcRenderer.invoke('throng:editor:recover'),
    /** Files open in sub-workspace-owned editors (project-overlap guard, FR-038). */
    subWorkspaceFiles: () => ipcRenderer.invoke('throng:editor:subWsFiles'),
    /** Tear down a document (Panel destroy/close): release lock + clean temp. */
    destroy: (panelId: string) => ipcRenderer.send('throng:editor:destroy', panelId),
    /**
     * The authority's stream for a document shown in this window (016, FR-028f).
     *
     * `change` is one ordered canonical change, which EVERY view applies — including the
     * one that sent it, which needs the acknowledgement to advance its version. `reset`
     * means the document was replaced wholesale. The rest is state no change describes.
     */
    onSync: (
      cb: (msg: {
        panelId: string;
        change?: unknown;
        reset?: unknown;
        dirty?: boolean;
        deleted?: boolean;
        externalChange?: boolean;
        wordWrap?: boolean;
        /** throng moved the file: the document's new absolute path (019, FR-002). */
        movedTo?: string;
        /** 050 FR-035 — with `movedTo`: true = moved out of the panel's project, false = back in it. */
        movedOut?: boolean;
        /** 052 FR-011 — set: this panel shows that panel's document now (with `reset`); null: unlinked. */
        linkedTo?: string | null;
        /** 052 FR-012 — true: a Replace landed on this dirty document's path; false: ordinary again. */
        replaced?: boolean;
        /** 047 R3 — a document or standalone preview's fold state changed. `key` names it, not `panelId`. */
        foldState?: { key: string; state: unknown };
      }) => void,
    ) => {
      const handler = (
        _event: unknown,
        msg: {
          panelId: string;
          change?: unknown;
          reset?: unknown;
          dirty?: boolean;
          deleted?: boolean;
          externalChange?: boolean;
        wordWrap?: boolean;
          movedTo?: string;
          movedOut?: boolean;
          linkedTo?: string | null;
          replaced?: boolean;
          foldState?: { key: string; state: unknown };
        },
      ): void => cb(msg);
      ipcRenderer.on('throng:editor:sync', handler);
      return () => ipcRenderer.removeListener('throng:editor:sync', handler);
    },
    /** UI main asks this window to focus a Panel (already-open file was opened). */
    onFocus: (cb: (msg: { panelId: string }) => void) => {
      const handler = (_event: unknown, msg: { panelId: string }): void => cb(msg);
      ipcRenderer.on('throng:editor:focus', handler);
      return () => ipcRenderer.removeListener('throng:editor:focus', handler);
    },
  },
  /*
   * 057 — panel attention marks (contracts/app-attention.md). The renderer never sees the daemon:
   * main owns the mark state and broadcasts the full set; the renderer reports what has focus and
   * asks main to route a "go to".
   */
  attention: {
    /** The full mark set, on every change (FR-002). Delivered to every window. */
    onChanged: (cb: (msg: { marks: unknown[] }) => void) => {
      const handler = (_event: unknown, msg: { marks: unknown[] }): void => cb(msg);
      ipcRenderer.on('throng:attention:changed', handler);
      return () => ipcRenderer.removeListener('throng:attention:changed', handler);
    },
    /** What this window shows and what has focus — coalesced to one call per frame by the caller. */
    reportFocus: (report: unknown) => ipcRenderer.send('throng:attention:focus', report),
    /** One toast per mark (FR-035), delivered to ONE window: the focused one, else the main window. */
    onToast: (
      cb: (msg: {
        op: 'raise' | 'update' | 'dismiss';
        panelId: string;
        kind?: 'attention' | 'failed';
        title?: string;
        projectName?: string;
        reason?: string;
      }) => void,
    ) => {
      const handler = (
        _event: unknown,
        msg: {
          op: 'raise' | 'update' | 'dismiss';
          panelId: string;
          kind?: 'attention' | 'failed';
          title?: string;
          projectName?: string;
          reason?: string;
        },
      ): void => cb(msg);
      ipcRenderer.on('throng:attention:toast', handler);
      return () => ipcRenderer.removeListener('throng:attention:toast', handler);
    },
    /**
     * The current mark set, pulled when the renderer's store registers: a window that loads after
     * marks were raised missed every broadcast (the push on load is the belt, this is the braces).
     */
    getMarks: (): Promise<{ marks: unknown[] }> => ipcRenderer.invoke('throng:attention:getMarks'),
    /** Main asks THIS window to navigate to and focus a panel (FR-034, FR-080a). */
    onFocusPanel: (cb: (msg: { panelId: string; projectId: string }) => void) => {
      const handler = (_event: unknown, msg: { panelId: string; projectId: string }): void => cb(msg);
      ipcRenderer.on('throng:attention:focusPanel', handler);
      return () => ipcRenderer.removeListener('throng:attention:focusPanel', handler);
    },
    /** A toast link or Go to Next Marked Panel: main routes to the window that hosts the panel. */
    goTo: (panelId: string) => ipcRenderer.send('throng:attention:goTo', { panelId }),
    // 068 FR-063: a notice's link, usable with no mark; and which of its panels still exist.
    goToPanel: (origin: { panelId: string; projectId?: string }) => ipcRenderer.invoke('throng:attention:goToPanel', origin),
    panelsExist: (panels: { panelId: string; projectId?: string }[]) => ipcRenderer.invoke('throng:attention:panelsExist', { panels }),
    /** 057 round 12 (FR-125): the panel menu's Flag — main raises a user mark and stores it. */
    flag: (panel: { panelId: string; projectId: string; panelTitle: string; tabTitle: string; projectName: string }) =>
      ipcRenderer.send('throng:attention:flag', panel),
    /** The title menu's Unflag: clear the panel's mark. Fire and forget. */
    unflag: (panelId: string) => ipcRenderer.send('throng:attention:unflag', { panelId }),
    /**
     * 057 FR-007 (#541): panels a route ended for good — a Tab destroy, Destroy other tabs, or a
     * sub-workspace's own panel — whose marks and stored flags go with them. The project window's
     * panel ✕ reaches main through `panel.notifyDestroyed` instead, which also cascades the destroy.
     */
    panelsDestroyed: (panelIds: string[]) => ipcRenderer.send('throng:attention:panelsDestroyed', { panelIds }),
    /** 076 FR-022: this panel's own notifications turned off and that is saved — main withdraws its terminal mark. */
    panelIgnored: (panelId: string) => ipcRenderer.send('throng:attention:panelIgnored', { panelId }),
    /**
     * Main asks the renderer to draw the taskbar badge (R13, so it uses the theme's colours). The
     * callback returns the PNG data URL; this wrapper correlates the reply by `requestId` on the same
     * channel, so the renderer never handles the id. Main asks a single window (the main window, or
     * a sub-workspace window when it is closed), so there is exactly one answerer per request.
     */
    onBadgeRequest: (
      cb: (req: { count: number; kind: 'attention' | 'failed' }) => string | Promise<string>,
    ) => {
      const handler = (
        _event: unknown,
        req: { requestId: string; count: number; kind: 'attention' | 'failed' },
      ): void => {
        void Promise.resolve()
          .then(() => cb({ count: req.count, kind: req.kind }))
          .then(
            (dataUrl) => ipcRenderer.send('throng:attention:badgeImage', { requestId: req.requestId, dataUrl }),
            () => ipcRenderer.send('throng:attention:badgeImage', { requestId: req.requestId, dataUrl: null }),
          );
      };
      ipcRenderer.on('throng:attention:badgeImage', handler);
      // Announce that this window CAN draw the badge, at the only moment that is true (as the
      // shutdown drain does): main re-requests an image it could not get while no window could.
      ipcRenderer.send('throng:attention:badgeReady');
      return () => ipcRenderer.removeListener('throng:attention:badgeImage', handler);
    },
  },
});
