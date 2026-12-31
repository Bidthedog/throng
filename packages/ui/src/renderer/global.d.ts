// Ambient typing for the preload contextBridge surface (window.throng). The
// preload exposes a generic JSON-RPC `invoke` plus the 001 daemon-status and
// zoom relays. Kept in the renderer so components can rely on it type-safely.

/** 070 FR-024a — what one Install/Uninstall 'throng' command action came to (`main/command-line-install-ipc.ts`). */
export type CommandLineOutcome =
  | { readonly kind: 'installed'; readonly linkPath: string }
  | { readonly kind: 'uninstalled'; readonly linkPath: string }
  | { readonly kind: 'failed'; readonly action: 'install' | 'uninstall'; readonly reason: string }
  | { readonly kind: 'broken'; readonly linkPath: string; readonly target: string };

/** Why throng could not reach its own background component, as far as main can tell (#880). */
export interface DaemonUnreachable {
  /** A normal launch on Windows, which cannot reach a background component an elevated throng left running. */
  readonly elevatedMayHoldIt: boolean;
}

export interface ThrongRpcEnvelope {
  ok: boolean;
  result?: unknown;
  error?: { code: number | null; message: string };
}

declare global {
  interface Window {
    throng?: {
      /** Host OS family for native-separator path display (FR-101). */
      osName?: 'windows' | 'macos' | 'linux';
      /** 070 FR-011 — main's host traits, whole; checked by `host-traits-from-preload.ts` before use. */
      hostTraits?: unknown;
      /** Cross-window projects-changed sync (create/rename/recolour/delete). */
      projects?: {
        notifyChanged: () => void;
        onChanged: (cb: () => void) => () => void;
      };
      getDaemonStatus?: () => Promise<unknown>;
      /**
       * 030 FR-006 — a notice's record on its way to the diagnostic log. Fire-and-forget: the
       * renderer learns nothing about the write, because a failed diagnostics write must never
       * turn into a second notice.
       */
      notices?: {
        log: (record: import('@throng/core').NoticeLogRecord) => void;
        /**
         * 057 FR-110 — an accepted notice of a type whose OS Notify is on, for main to raise as a
         * Windows notification while no throng window is focused. Fire-and-forget.
         */
        toOs?: (input: { severity: import('@throng/core').NoticeSeverity; title: string; body: string }) => void;
      };
      /** 029 FR-013 — panel id to displayed title, published so main can name a throng holder. */
      panels?: {
        publishIdentities: (
          list: Array<{ panelId: string; panelTitle: string; windowTitle?: string }>,
        ) => void;
      };
      /**
       * 069 — user icon sets (contracts/icon-sets-ipc.md). The renderer names a set and never sends a
       * path. A successful change is followed by a config broadcast carrying the sets.
       */
      iconSets?: {
        create: (name: string, from: string) => Promise<IconSetsResult>;
        override: (set: string, key: string, replace: boolean) => Promise<IconSetsResult>;
        /** Read every set from disk again (069 FR-041). */
        reload: () => Promise<IconSetsResult>;
        rename: (from: string, to: string) => Promise<IconSetsResult>;
        /** The set's folder goes to the OS trash (FR-043). */
        remove: (set: string) => Promise<IconSetsResult>;
        /** The set's <key>.svg goes to the OS trash, so the key draws the default icon (FR-044). */
        resetIcon: (set: string, key: string) => Promise<IconSetsResult>;
        /** Absent `set` opens the icon sets folder itself. */
        openFolder: (set?: string) => Promise<IconSetsResult>;
        /** FR-038 — the upgrade backups present at startup; held by main until `backupsReady`. */
        onBackupsPresent: (cb: (payload: { count: number }) => void) => () => void;
        backupsReady: () => void;
      };
      /**
       * 058 FR-018 — a launch of a different copy reached this running instance. `onDifferentCopy`
       * subscribes; `differentCopyReady` tells main this window is listening, so a launch that
       * arrived before it loaded is delivered rather than dropped.
       */
      instance?: {
        onDifferentCopy: (cb: (notice: import('@throng/core').DifferentCopyNotice) => void) => () => void;
        differentCopyReady: () => void;
        /** 063 FR-010 — the package on disk has moved past this running copy. */
        onInstalledVersion?: (cb: (notice: import('@throng/core').InstalledVersionNotice) => void) => () => void;
        installedVersionReady: () => void;
        restartInstalled: () => void;
      };
      /** 070 FR-024a — the `throng` command's two actions and the outcome each comes to (main shows none itself). */
      commandLine?: {
        install: () => void;
        uninstall: () => void;
        onOutcome: (cb: (outcome: CommandLineOutcome) => void) => () => void;
        /** This window is listening, so an outcome reached before it loaded (the start-up check) is delivered. */
        ready: () => void;
      };
      /** 055 — the resource monitor (contracts/resources-ipc-055.md). Every invoke resolves. */
      resources?: {
        /** The latest cached summary; `null` before the first tick (FR-002, FR-051). */
        summary: () => Promise<import('@throng/ipc-contract').ResourceSummary | null>;
        /** Main window only: one summary per tick. */
        onSummary: (cb: (s: import('@throng/ipc-contract').ResourceSummary) => void) => () => void;
        /** Whether any window has the monitor open; every window reports its panels while it does. */
        detailDemand: () => Promise<boolean>;
        onDetailDemand: (cb: (on: boolean) => void) => () => void;
        /** Turns detail collection on for this window until unsubscribed or the window closes. */
        subscribeDetail: () => Promise<{ subscriptionId: number }>;
        unsubscribeDetail: (subscriptionId: number) => Promise<void>;
        onDetail: (cb: (f: import('@throng/ipc-contract').DetailFrame) => void) => () => void;
        /** Context on change, estimates each tick — only while detail is in demand (R7). Main stamps the renderer's pid. */
        reportPanels: (
          context: import('@throng/ipc-contract').WorkspaceContext | null,
          estimates: readonly import('@throng/ipc-contract').PanelEstimate[],
        ) => void;
        kill: (req: import('@throng/ipc-contract').KillRequest) => Promise<import('@throng/ipc-contract').KillResult>;
        /**
         * Run an action in the window that owns it (R12, R14): Destroy Tab / Destroy Panel in the window
         * holding it, Unload Project in the main window. False when no window can.
         */
        routeAction: (req: import('./resources/route-action.js').RoutedAction) => Promise<boolean>;
        /** This window is asked to run an action for the monitor. */
        onAction: (cb: (req: import('./resources/route-action.js').RoutedAction) => void) => () => void;
        /** Answer main about an Activate it routed here: whether this window got there (FR-086, FR-110). */
        answerAction?: (requestId: number, ok: boolean) => void;
        /** From any window: open the monitor window, or bring it forward (R14, FR-086). */
        open: () => void;
        /** Monitor window: shrink into the status-bar figures and close, or just close (FR-085). */
        minimise: (opts: { reducedMotion: boolean }) => void;
        /** Monitor window: the view it left, held by main until restart (FR-087); `null` the first time. */
        viewState: () => Promise<unknown>;
        saveViewState: (view: unknown) => void;
        /** Main window: answer main's request for the status-bar figures' rectangle, in CSS px (FR-085). */
        onStatusRectRequest: (
          cb: () => { x: number; y: number; width: number; height: number } | null,
        ) => () => void;
      };
      /** 029 / #182 — daemon liveness, pushed rather than pulled. */
      daemon?: {
        state: () => Promise<import('@throng/core').DaemonState>;
        restart: () => Promise<{ ok: boolean; error?: string }>;
        onState: (cb: (s: import('@throng/core').DaemonState) => void) => () => void;
        /** #860 hand test — how well throng can reach its daemon, and whether its process is there and not answering. */
        link?: () => Promise<import('@throng/core').DaemonLinkState>;
        onLink?: (cb: (s: import('@throng/core').DaemonLinkState) => void) => () => void;
        /** #533 — the other development checkout whose daemon serves this build, or null. */
        foreign?: () => Promise<{ checkout: string } | null>;
        onForeign?: (cb: (foreign: { checkout: string } | null) => void) => () => void;
        /** 082 FR-029: throng could not reach its own background component. */
        onUnreachable?: (cb: (detail: DaemonUnreachable) => void) => () => void;
        /** 082 FR-029: the could-not-reach state main holds now (`null` when none), for a window that opened after it was raised. */
        unreachableNow?: () => Promise<DaemonUnreachable | null>;
        /** #533 — replace that daemon with this build's (ends its terminals). */
        replaceForeign?: () => Promise<{ ok: boolean; error?: string }>;
      };
      invoke?: (method: string, params: unknown) => Promise<ThrongRpcEnvelope>;
      pickFolder?: (opts?: { defaultPath?: string | string[] }) => Promise<string | null>;
      setTitle?: (title: string) => void;
      zoomBy?: (steps: number) => void;
      zoomReset?: () => void;
      fullscreenToggle?: () => void;
      // Custom title bar window controls (007): min/max/close for the sender window.
      window?: {
        minimize: () => void;
        maximize: () => void;
        close: () => void;
        isMaximized: () => Promise<boolean>;
        onMaximizeChange: (cb: (maximized: boolean) => void) => () => void;
        /** 075 FR-071 on Linux — a modal window opened over this one (true) or closed (false). */
        onModalBlock?: (cb: (blocked: boolean) => void) => () => void;
      };
      // Cog → preferences (007, main window only) + the prefs window's tab-switch push.
      openPreferences?: (tab: 'settings' | 'keybindings' | 'themes', section?: string) => void;
      /** 082 FR-169, FR-170: under native Wayland main asks the main window to draw Preferences / About itself. */
      onPreferencesPanel?: (cb: (request: { tab: 'settings' | 'keybindings' | 'themes'; section?: string }) => void) => () => void;
      takePreferencesPanelRequest?: () => Promise<{ tab: 'settings' | 'keybindings' | 'themes'; section?: string } | null>;
      onAboutPanel?: (cb: () => void) => () => void;
      onPreferencesTab?: (
        cb: (tab: 'settings' | 'keybindings' | 'themes') => void,
      ) => () => void;
      /** 068 — an open Preferences window is told which Settings section to open and scroll to. */
      onPreferencesSection?: (cb: (section: string) => void) => () => void;
      /** 032 FR-018 — main asks before closing Preferences; an invalid JSON buffer may refuse. */
      onPreferencesCloseRequest?: (cb: (payload: { requestId: number }) => void) => () => void;
      replyPreferencesClose?: (payload: { requestId: number; allow: boolean }) => void;
      // About throng (020, FR-003): version + build id + full licence for the About
      // surface, plus opening the licence link in the user's default browser.
      /** #123 — reveal the logs + crash reports folder in the OS file manager. */
      diagnostics?: {
        openLogs: () => Promise<{ ok: true; path: string } | { ok: false; error: string }>;
        /** #290/#162 — one terminal debug line into main.log (written only at level `debug`). */
        debug?: (message: string) => void;
        /**
         * 066 contract *Preload → main* — one record into main.log under `component`: `fatal` is
         * written whatever the threshold, every other level through it; capped at 8 KB.
         */
        log?: (level: 'fatal' | 'error' | 'warn' | 'info' | 'debug', component: string, message: string) => void;
      };
      /** 066 T026 — dev seam `THRONG_TEST_PANEL_THROW`: every panel body throws. Never true when packaged. */
      testPanelThrow?: boolean;
      /** 080 FR-048 — open a guide URL in the one Help window. */
      openHelp?: (url: string) => void;
      /** 080 FR-051 — the Help window's toolbar. */
      help?: {
        back: () => void;
        forward: () => void;
        openInBrowser: () => void;
        onCover?: (cb: (png: Uint8Array | null) => void) => () => void;
        layout: (top: number) => void;
        ready: () => void;
        onState: (cb: (state: { title: string; canGoBack: boolean; canGoForward: boolean }) => void) => () => void;
        /** 083 — Tab past this document's edge hands the keyboard to the guide; Esc closes the window. */
        focusGuide?: (edge: 'first' | 'last') => void;
        close?: () => void;
        onFocusToolbar?: (cb: (edge: 'first' | 'last') => void) => () => void;
      };
      /** 080 FR-063 — the external-link prompt window's bridge. */
      /** 080 FR-070 — main asks this window to show the external-link prompt inline; it answers with the id. */
      linkPrompt?: {
        onAsk: (
          cb: (request: {
            id: number;
            kind: { id: string; title: string; confirmLabel: string; settingKey: string };
            item: string;
          }) => void,
        ) => () => void;
        answer: (id: number, reply: 'open' | 'cancel' | 'preferences') => void;
      };
      /** 082 FR-178 — the view each preview type last had, kept per user by main. */
      previewViews?: {
        get: () => Promise<import('@throng/core').RememberedViews>;
        set: (providerId: string, view: import('@throng/core').RememberedView) => Promise<boolean>;
      };
      /** 082 — the external-programs state and its confirmation, answered by main. */
      externalPrograms?: {
        state: () => Promise<import('@throng/ipc-contract').ExternalProgramsState>;
        /** Every shown path, `''` for not set, and the ids the user denied (FR-014q). */
        confirm: (input: import('@throng/ipc-contract').ExternalProgramsConfirmInput) => Promise<void>;
        /** "I'll do this later" and Esc: closes the dialog, stores nothing (FR-014m). */
        later?: () => Promise<void>;
        /** Asks the main window to show the dialog with every program (FR-014r). */
        /** Shows the program dialog from any window; with `programId`, scrolled to and focused on that program's entry (FR-014y). */
        open?: (programId?: string) => Promise<void>;
        /** Main asks this window to show the dialog (FR-014r); returns the unsubscribe. */
        onOpenRequested?: (cb: (request: { programId: string | null }) => void) => () => void;
        /** The Preferences window takes the pending dialog request (FR-014ac): `{ programId }` once, or null. */
        takeOpen?: () => Promise<{ programId: string | null } | null>;
        browse?: (current: string) => Promise<string | null>;
        /** Whether main finds a program at this absolute path (FR-014h); green needs `true`. */
        names?: (path: string) => Promise<boolean>;
        /** Shows the first-start dialog again at the next start; changes no setting (FR-014l). */
        showAgainNextStart?: () => Promise<void>;
        /** Puts the dialog's show-at-start flag to `show`, as Preferences' Reset (true) and Revert (what it was) do (FR-166). */
        setShowAtStart?: (show: boolean) => Promise<void>;
        onChanged: (cb: () => void) => () => void;
      };
      about?: {
        open: () => void;
        // US4 (#139) — static identity only; the third-party list is fetched via getThirdParty().
        get: () => Promise<{
          version: string;
          author: string;
          repoUrl: string;
          buildId: string;
          licenseText: string;
        }>;
        getThirdParty: () => Promise<
          Array<{
            name: string;
            version: string;
            license: string;
            licenseUrl: string;
            projectUrl: string;
            licenseText?: string;
          }>
        >;
        openExternal: (url: string) => void;
      };
      // 024 US7 (#159): open an http(s) URL in the system browser (hoisted top-level from `about`).
      openExternal?: (url: string) => void;
      // 080 FR-011: an open the OS refused, reported back to the window that asked.
      onOpenExternalFailed?: (cb: (failure: { url: string; reason: string }) => void) => () => void;
      // A window is told when the app-modal preferences window blurs/unblurs it (US10/FR-035).
      onWindowBlurred?: (cb: (blurred: boolean) => void) => () => void;
      // App-close warning when terminals are running (005 / FR-015).
      onAppCloseBegin?: (cb: () => void) => () => void;
      onAppClosePrompt?: (cb: (info: AppClosePromptInfo) => void) => () => void;
      onAppCloseClosing?: (cb: (info: { message: string }) => void) => () => void;
      /** Closing with Terminate all: every terminal exit from now on is throng's own (005 US3). */
      onAppCloseTerminating?: (cb: () => void) => () => void;
      appCloseChoice?: (choice: 'leave' | 'terminate' | 'cancel') => void;
      // The shutdown drain (019 / FR-010): settle this window's deferred writes and ack.
      // Correlated by `requestId` so a stale ack cannot satisfy a later drain.
      onAppCloseDrain?: (cb: (req: { requestId: string }) => void) => () => void;
      appCloseDrained?: (req: { requestId: string }) => void;
      /** 067 US4 — the closing overlay's live view, pushed on every change (FR-037). */
      onAppCloseProgress?: (cb: (view: import('@throng/core').ShutdownView) => void) => () => void;
      /** 067 US4 — Cancel finished; the overlay closes (FR-040). */
      onAppCloseCancelled?: (cb: () => void) => () => void;
      /** 067 US4 — ignored once past the point of no return. */
      appCloseCancel?: () => void;
      /** 067 US3 — a folder (or a file, or a missing path) the launcher asked throng to open. */
      openFolder?: {
        onRequest: (
          cb: (req: { absPath: string; kind: 'folder' | 'file' | 'missing' }) => void,
        ) => () => void;
        /** Sent once by the main window's renderer; requests queue in main until then. */
        ready: () => void;
        reportOutcome?: (notice: unknown) => void;
      };
      /** 067 US5 — the Properties dialog (contracts/ipc.md). */
      properties?: {
        open: (relPaths: readonly string[]) => Promise<{
          requestId: string;
          items: import('@throng/core').ItemProperties[];
          osProperties: { available: boolean; reason?: string };
        }>;
        onTally: (
          cb: (evt: { requestId: string; tally: import('@throng/core').FolderTally }) => void,
        ) => () => void;
        close: (requestId: string) => void;
        showOsProperties: (absPath: string) => Promise<FilesOkOrError>;
      };
      /** 067 US7 — recent startup commands and shell arguments per terminal type (flavour). */
      formHistory?: {
        get: (flavourId: string) => Promise<{ startupCommand: string[]; shellArguments: string[] }>;
        record: (
          flavourId: string,
          values: { startupCommand?: string; shellArguments?: string },
        ) => void;
        clearField: (flavourId: string, field: 'startupCommand' | 'shellArguments') => void;
        /** 067 FR-133 — forget one value; main then announces it through `onChanged`. */
        removeValue?: (flavourId: string, field: 'startupCommand' | 'shellArguments', value: string) => void;
        clearFlavour: (flavourId: string) => void;
        clearAll: () => void;
        /**
         * Main announces a clear (or a trim) to every window; `flavourId` is absent when every terminal type
         * was affected. Returns the unsubscribe. An open form reads its lists again on it (FR-064b, FR-066).
         */
        onChanged: (cb: (change: { flavourId?: string }) => void) => () => void;
      };
      /** 068 US3 — the Notifications panel's entries, held by main (contracts/ipc.md). */
      notifications?: {
        /** Answers `null` for a payload main refused. */
        add: (entry: import('@throng/core').NotificationEntryInput) => Promise<{ outcome: 'added' | 'repeat'; id: string } | null>;
        list: () => Promise<NotificationsSnapshot | null>;
        dismiss: (id: string) => Promise<NotificationsSnapshot | null>;
        dismissAll: () => Promise<NotificationsSnapshot | null>;
        setOrder: (order: import('@throng/core').NotificationOrder) => Promise<NotificationsSnapshot | null>;
        /** The X on the limit warning: never warn again (FR-031g). */
        dismissLimitWarning: () => void;
        /** The warning's link was followed: it closes and arms again; not a refusal (FR-031g). */
        followLimitWarning: () => void;
        onChanged: (cb: (snapshot: NotificationsSnapshot) => void) => () => void;
        /** Main window only: a repeat of a stored condition — flash that entry. */
        onRepeat: (cb: (repeat: { id: string }) => void) => () => void;
        /** Main window only: the limit was reached and the warning is owed (FR-031f). */
        onLimitReached: (cb: () => void) => () => void;
      };
      /** 067 US3 — the file manager's "open as throng project" item (FR-034). */
      fileManagerItem?: {
        status: () => Promise<import('@throng/core').FileManagerRegistration>;
        setEnabled: (on: boolean) => Promise<import('@throng/core').FileManagerRegistration>;
      };
      dragGhost?: {
        start: (kind: 'panel' | 'tab', title: string) => void;
        move: () => void;
        hint: (text: string, warn?: boolean) => void;
        stop: () => void;
      };
      // Detached sub-workspace windows (US7): open/raise, close, and a
      // cross-window content-change signal so an open window re-reads.
      subWorkspace?: {
        open: (id: string) => void;
        atPoint: () => Promise<string | null>;
        close: (id: string) => void;
        notifyChanged: (id: string) => void;
        onChanged: (cb: (id: string) => void) => () => void;
        /** An open that could not complete (#287). `open` is fire-and-forget, so this is the only
         *  way the renderer learns a request failed rather than leaving an inert button. */
        onOpenFailed?: (cb: (failure: { id: string; reason: string }) => void) => () => void;
      };
      // Cross-window Panel identity sync (003): show the same derived title everywhere.
      panel?: {
        // A name throng moved because it clashed with another panel's (#184/#218).
        notifyRetitled: (id: string, title: string) => void;
        onRetitled: (cb: (id: string, title: string) => void) => () => void;
        notifyDestroyed: (id: string) => void;
        onDestroyed: (cb: (id: string) => void) => () => void;
        notifyDraft: (id: string, draft: unknown) => void;
        onDraft: (cb: (id: string, draft: unknown) => void) => () => void;
        notifyTyped: (id: string, kind: string, config: unknown) => void;
        onTyped: (cb: (id: string, kind: string, config: unknown) => void) => () => void;
      };
      config?: {
        get: () => Promise<{ settings?: unknown; theme?: unknown; keybindings?: unknown } | null>;
        onChange: (
          cb: (payload: { settings?: unknown; theme?: unknown; keybindings?: unknown }) => void,
        ) => () => void;
        // Preferences editor (007): renderer→main write path + theme/font/icon-pack
        // discovery. `write` persists raw JSON (validated + confined in main) and the
        // hot-reload watcher live-applies it (immediate-apply, FR-016/017/042).
        write?: (id: ThrongConfigDocId, json: string) => Promise<ConfigWriteResult>;
        /**
         * The key-scoped write (032, FR-001). `settings` only — any other document kind is refused
         * with `unsupported-doc` rather than quietly accepted.
         */
        writePatch?: (
          id: ThrongConfigDocId,
          changes: readonly import('@throng/core').ConfigChange[],
        ) => Promise<ConfigWriteResult>;
        /** 082 FR-136 — set one action's chords in the key-bindings document as it stands on disk. */
        setBinding?: (action: string, chords: readonly string[]) => Promise<ConfigWriteResult>;
        readRaw?: (id: ThrongConfigDocId) => Promise<string>;
        listThemes?: () => Promise<string[]>;
        renameTheme?: (
          from: string,
          to: string,
        ) => Promise<{ ok: boolean; error?: 'exists' | 'invalid' }>;
        deleteTheme?: (name: string) => Promise<void>;
        // Feature 014 restore controls (010 FR-008 / FR-005 / FR-005a).
        restoreAllThemes?: () => Promise<ConfigResetResult>;
        restoreTheme?: (name: string) => Promise<ConfigResetResult>;
        // Feature 015 granular reset controls (010's reset API, finally reachable).
        resetBinding?: (action: string) => Promise<{ ok: boolean; reason?: string; partWritten?: string }>;
        resetSetting?: (path: string) => Promise<{ ok: boolean; reason?: string; partWritten?: string }>;
        resetPreferences?: () => Promise<ConfigResetResult>;
        resetSettings?: () => Promise<ConfigResetResult>;
        resetKeybindings?: () => Promise<ConfigResetResult>;
        listFonts?: () => Promise<string[]>;
      };
      // Typed panels — Terminal (005 Phase B): the Flavour dropdown's catalogue
      // (machine-detected built-ins ∪ user-defined), served by UI main.
      terminal?: {
        listFlavours: () => Promise<TerminalFlavourDto[]>;
        /**
         * The built-ins this machine HAS, with nothing subtracted (019, C10) — the settings
         * picker's catalogue, so that hiding a built-in is not a one-way door. The panel's Flavour
         * dropdown must never be built from this: it would offer the flavours the user hid.
         */
        listDetectedFlavours?: () => Promise<DetectedFlavourDto[]>;
        /**
         * 039 US3 (#237) — watch for a terminal's missing working directory to come back.
         *
         * `armReconnect` is called only by a panel whose START FAILED on an unresolvable cwd
         * (`shouldWatchForRecovery` decides which failures qualify — FR-035). `disarmReconnect` is
         * called when the terminal starts by any route and on unmount, so a watch never outlives its
         * panel (FR-042). `onPathBack` delivers ONE message naming EVERY released panel, which is
         * what makes "no notice per recovered panel" (FR-033) a property of the contract rather than
         * of the consumer remembering to batch.
         */
        armReconnect?: (panelId: string, projectId: string, target: string) => Promise<void>;
        disarmReconnect?: (panelId: string) => Promise<void>;
        onPathBack?: (cb: (evt: { panelIds: string[] }) => void) => () => void;
        attach: (req: {
          panelId: string;
          projectId: string;
          projectRoot: string | null;
          /** The view (one window's presentation of this panel) attaching (008 FR-009). */
          viewId?: string;
          /** The user explicitly (re-)typed this panel (008 FR-002/FR-007): destroy + create. */
          explicit?: boolean;
          rootless?: boolean;
          runAsAdmin?: boolean;
          flavourId: string;
          shellArguments: string;
          startupCommand?: string;
          rememberedCwd?: string;
          /** 033 FR-033: the folder this panel was created from (Open In → Terminal). */
          startDirectory?: string;
          cols: number;
          rows: number;
          /**
           * Display labels for the app-close warning (FR-015). UI main's `AttachRequest`
           * declares and forwards this to the daemon (terminal-ipc.ts), and the preload
           * bridge passes the request object through as-is — so it travels at runtime; this
           * type merely completes the bridge's declaration of a field it always carried.
           */
          meta?: { projectName?: string; tabName?: string; panelName?: string };
        }) => Promise<TerminalAttachEnvelope>;
        write: (panelId: string, data: string, answerFrom?: string) => Promise<unknown>;
        resize: (panelId: string, cols: number, rows: number, viewId?: string) => Promise<unknown>;
        /** A view is going away (008 FR-007/FR-010) — remove it from the daemon's grid set. */
        detach: (panelId: string, viewId?: string) => Promise<unknown>;
        /**
         * 028 (#162/#163) — force the running program to redraw its whole screen. A rebuilt view
         * (every tab switch unmounts its panels) cannot reconstruct a full-screen program's screen
         * from the replayed byte tail; only the program can, and it redraws only when the window
         * changes. The daemon nudges the grid and restores it.
         */
        repaint?: (panelId: string) => Promise<unknown>;
        kill: (panelId: string) => Promise<unknown>;
        /**
         * `includeBusy` probes each session's child processes (expensive), so only a caller that
         * needs `busy` asks for it. With it, a failure REJECTS rather than listing nothing (046).
         */
        list: (
          projectId?: string,
          opts?: { includeBusy?: boolean },
        ) => Promise<{ sessions: TerminalSessionDto[] }>;
        /**
         * 046 Unload (FR-034, FR-037): close this project's idle shells / end all its terminals,
         * sparing `exceptPanelIds` (panels a sub-workspace window holds) and rootless sessions.
         * Rejects when the daemon call fails.
         */
        closeIdle: (params: { projectId: string; exceptPanelIds?: string[] }) => Promise<{ closed: string[] }>;
        killAll: (params: {
          projectId: string;
          exceptPanelIds?: string[];
        }) => Promise<{ killed: string[]; failed: Array<{ panelId: string; reason: string }> }>;
        // Daemon capabilities (FR-025a): { elevated } gates the "run as admin" control.
        capabilities: () => Promise<{ elevated: boolean }>;
        // OSC 52 clipboard write from a program inside the terminal → OS clipboard.
        writeClipboard: (text: string) => Promise<unknown>;
        onOutput: (cb: (e: import('@throng/ipc-contract').TerminalOutputNotification) => void) => () => void;
        /** The shared grid changed (008 FR-009/FR-013): conform this view's xterm to it. */
        onGrid: (cb: (e: { panelId: string; cols: number; rows: number }) => void) => () => void;
        /** The shell's working directory changed (012): shown in the panel title. */
        onCwd: (cb: (e: { panelId: string; cwd: string }) => void) => () => void;
        /** 025 FR-019: the terminal's current foreground command, or null when idle; 053 `arch` of its program. */
        onCommand?: (
          cb: (e: { panelId: string; command: string | null; arch?: string | null; observedAt?: number; memoryCommand?: string }) => void,
        ) => () => void;
        onExit: (
          cb: (e: { panelId: string; code: number | null; unexpected: boolean; sessionId?: number; failure?: import('@throng/core').PtyExitFailure }) => void,
        ) => () => void;
      };
      /**
       * 057 (contracts/app-attention.md) — terminal attention marks. Main owns the mark set and
       * broadcasts it; a window reports its focus (coalesced per frame) and answers navigation, toast
       * and badge-image requests. The renderer never sees the daemon.
       */
      attention?: {
        onChanged: (cb: (e: { marks: import('@throng/core').AttentionMark[] }) => void) => () => void;
        reportFocus: (report: import('@throng/core').FocusReport) => void;
        onToast: (cb: (e: AttentionToastEvent) => void) => () => void;
        onFocusPanel: (cb: (e: { panelId: string; projectId: string }) => void) => () => void;
        goTo: (panelId: string) => void;
        /** 068 FR-063 — a notice's link: go to the panel with or without a mark; `false` when it no longer exists. */
        goToPanel: (origin: { panelId: string; projectId?: string }) => Promise<boolean>;
        /** The ids, of these panels, that still exist — what decides whether an entry is a link. */
        panelsExist: (panels: { panelId: string; projectId?: string }[]) => Promise<string[]>;
        /** 057 FR-125 — the panel menu's Flag: a mark from the user, reason "Flagged". Fire and forget. */
        flag: (req: {
          panelId: string;
          projectId: string;
          panelTitle: string;
          tabTitle: string;
          projectName: string;
        }) => void;
        /** The title menu's Unflag (v1 review): clear the panel's mark. Fire and forget. */
        unflag?: (panelId: string) => void;
        /** 057 FR-007 (#541) — panels a route ended for good: their marks and stored flags go too. */
        panelsDestroyed?: (panelIds: string[]) => void;
        /** 076 FR-022 — this panel's own notifications turned off and that was saved. */
        panelIgnored?: (panelId: string) => void;
        /** The current mark set, for a window that attaches after marks were raised (057 T068). */
        getMarks?: () => Promise<{ marks: import('@throng/core').AttentionMark[] }>;
        /** The callback returns the PNG data URL; the preload correlates the reply. */
        onBadgeRequest: (
          cb: (req: { count: number; kind: 'attention' | 'failed' }) => string | Promise<string>,
        ) => () => void;
      };
      // File Explorer tree (004): directory reads + file operations, confined to
      // the active project root by the main process; `onChange` is the live-sync push.
      files?: {
        setRoot: (root: string | null) => void;
        /** The folders of every loaded project, the whole set each time: main keeps their watches (#922). */
        setLoadedRoots: (roots: string[]) => void;
        list: (
          relDir: string,
        ) => Promise<{ entries: FileTreeEntry[] } | FilesFailure>;
        /**
         * 081 US8 — which of these root-relative paths git ignores (a folder with a trailing `/`), spelt as asked.
         * Empty without git; never rejects.
         */
        ignored?: (relPaths: readonly string[]) => Promise<{ ignored: string[] }>;
        rename: (relPath: string, newName: string) => Promise<FilesOkOrError>;
        move: (srcRelPaths: string[], destRelDir: string) => Promise<FilesOkOrError>;
        delete: (relPaths: string[], mode: 'recycle' | 'permanent') => Promise<FilesOkOrError>;
        newFolder: (destRelDir: string) => Promise<{ relPath: string } | FilesFailure>;
        newFile: (destRelDir: string) => Promise<{ relPath: string } | FilesFailure>;
        reveal: (relPath: string) => Promise<FilesOkOrError>;
        /**
         * #273 — reveal a Panel's own file by ABSOLUTE path. Confined by the open-document
         * registry, not by a project root, because a sub-workspace panel may own a file under
         * another project's root or under no root at all.
         */
        revealDocument?: (absPath: string) => Promise<FilesOkOrError>;
        /**
         * #681 — open a project's ROOT folder in the OS file manager, by project id, whether or not
         * it is the active project. Main resolves the root; the renderer never names the path.
         */
        revealProjectRoot?: (projectId: string) => Promise<FilesOkOrError>;
        /** 067 FR-114 — hand the paths to the OS as a file drag (copy), mid-press, at the window edge. */
        startOsDrag?: (relPaths: readonly string[]) => Promise<{ started: boolean; outside?: string; unresolved?: string; refused?: 'root' | 'noProject' }>;
        /** 024 US3 (#85): does this path exist inside the project? The undo world-check. */
        exists?: (relPath: string) => Promise<boolean>;
        /** 024 US3 (#85): restore a trashed item to its original path. */
        restore?: (relPath: string, deletedAt: number) => Promise<FilesOkOrError>;
        /**
         * Something changed under the root. `relDirs` names every directory it touched (#482); when
         * it is absent the report could not name them, and whatever the reader holds is suspect.
         */
        onChange: (cb: (evt: { relDir: string; relDirs?: string[]; ignoreRulesChanged?: boolean }) => void) => () => void;
        /** 026 / #186 — live sync stopped and could not be restarted (FR-010a). */
        onWatchFailed?: (cb: (evt: { root: string; reason: string }) => void) => () => void;
        /**
         * 044 US7 — throng moved these files or folders in-app (contracts/navigation-history.md §3).
         * Broadcast to every window, after main rewrote its own histories: rewrite `config.history` and a
         * preview's `config.filePath` for panels this layout holds, mounted or not.
         */
        onMoved?: (cb: (evt: { moves: { from: string; to: string }[] }) => void) => () => void;
      };
      /**
       * 044 US7 — per-panel navigation history (contracts/navigation-history.md §2). Main owns every
       * history; this window mirrors `onChanged` into `history-store` and `config.history` and never
       * computes one. Recording and moving happen inside `editor.load` (its `navigation` intent) and
       * `preview.navigate`, so there is no channel for either.
       */
      history?: {
        /**
         * An EDITOR panel's mount: adopt the panel's record, or create it from `persisted` (the layout's
         * `config.history`). Answers the record. A preview never calls this — `preview.attach` adopts in main.
         */
        attach: (req: {
          panelId: string;
          panelKind: 'editor' | 'preview';
          persisted?: import('@throng/core').PersistedHistory;
        }) => Promise<import('@throng/core').NavigationHistory>;
        /** The panel no longer exists — destroyed, closed or type cleared (FR-110). Idempotent. */
        purge: (panelId: string) => void;
        /** A preview's reader position on its CURRENT entry (FR-107). Ignored for editors. */
        setViewState: (panelId: string, viewState: unknown) => void;
        /**
         * After every change to any panel's history, and on every attach, to every window. `history` is
         * `null` once the panel is PURGED — remove `config.history` rather than writing an empty list
         * (§2, amended). Ignore panels this layout does not hold.
         */
        onChanged: (
          cb: (evt: { panelId: string; history: import('@throng/core').NavigationHistory | null }) => void,
        ) => () => void;
      };
      /**
       * 050 R1 — the ONE application File Explorer clipboard, held by main (contracts/transfer-ipc.md §1).
       * `set` takes ROOT-RELATIVE paths of the active project; main resolves them against the active root
       * and project, so a window cannot put a path outside the project it shows on the clipboard. The
       * root (`''`) is refused. `onChange` reaches EVERY window (FR-002).
       */
      fileClipboard?: {
        get: () => Promise<import('@throng/core').FileClipboard>;
        set: (mode: 'cut' | 'copy', relPaths: readonly string[]) => Promise<FilesOkOrError>;
        clear: () => void;
        onChange: (cb: (clipboard: import('@throng/core').FileClipboard) => void) => () => void;
        /** 067 — whether Paste has an OS file list to act on (FR-001). */
        osFiles?: () => Promise<boolean>;
      };
      /**
       * 050 R2 — every paste and drag is a job run by main's transfer engine (contracts/transfer-ipc.md
       * §2). Pushes (`onProgress`, `onClash`, `onCancelChoice`, `onDone`) reach only the window that
       * started the job; `onQuitPrompt` reaches the main window.
       */
      transfer?: {
        /** Snapshot the clipboard and queue a paste into `targetRelDir` of the active project (FR-019d). */
        paste: (targetRelDir: string) => Promise<{ jobId: string } | FilesFailure>;
        /** 067 — main picks the internal clipboard or the OS file list (research D3). Replaces `paste`. */
        pasteAuto?: (targetRelDir: string) => Promise<{ jobId: string } | FilesFailure>;
        /** 067 — a drop of OS files on the tree, as absolute paths (FR-004). */
        dropInbound?: (
          absPaths: readonly string[],
          targetRelDir: string,
          mode: 'cut' | 'copy',
        ) => Promise<import('@throng/core').TransferResult | FilesFailure>;
        /** A drag: no progress, no cancel, still asks about clashes; resolves when the job ends (FR-019e). */
        drop: (
          srcRelPaths: readonly string[],
          targetRelDir: string,
          mode: 'cut' | 'copy',
        ) => Promise<import('@throng/core').TransferResult | FilesFailure>;
        cancel: (jobId: string) => void;
        finishCancel: (jobId: string, choice: 'keep' | 'rollback') => void;
        resolveClash: (requestId: string, answer: import('@throng/core').ClashAnswer) => void;
        /** Apply a cross-project or `paste` undo entry over absolute paths, confined in main (R10). */
        applyUndo: (
          entry: import('@throng/core').FileOpUndoEntry,
          direction: 'undo' | 'redo',
        ) => Promise<{ ok: true; entry?: import('@throng/core').FileOpUndoEntry } | (FilesFailure & { refusal?: import('@throng/core').UndoRefusal })>;
        /** Existence of absolute paths; `false` for any path outside every project root. */
        exists: (absPaths: readonly string[]) => Promise<boolean[]>;
        quitChoice: (choice: import('@throng/core').TransferQuitChoice) => void;
        onProgress: (cb: (progress: import('@throng/core').TransferProgress) => void) => () => void;
        onClash: (cb: (question: import('@throng/core').ClashQuestion) => void) => () => void;
        onCancelChoice: (cb: (evt: { jobId: string }) => void) => () => void;
        onDone: (cb: (result: import('@throng/core').TransferResult) => void) => () => void;
        onQuitPrompt: (cb: (evt: { running: number; queued: number }) => void) => () => void;
      };
      /**
       * 049 R3 — a loaded panel's state handed to another window (contracts/panel-state-handoff.md). The
       * sending window awaits `stash` before it opens or notifies the sub-workspace; the receiving window
       * awaits `claim` before it mounts. `claim` deletes what it returns; ids with none are absent.
       */
      panelState: {
        stash: (snapshots: readonly import('@throng/core').PanelSnapshot[]) => Promise<void>;
        claim: (panelIds: readonly string[]) => Promise<Record<string, import('@throng/core').PanelSnapshot>>;
      };
      /**
       * 033 US1 — the project file index behind Quick Open (contracts/file-index.md §3).
       *
       * Its only renderer-side consumer is `navigate/use-file-index.ts` (R1). `subscribe` answers
       * `building` with no paths while the walk is in flight and `ready` with the whole set once it
       * finishes; every later change arrives on `onUpdate` as `added`/`removed` against the set
       * this window was last sent (I2), and `onUpdate` returns an unsubscriber (I3).
       */
      fileIndex?: {
        /**
         * `includeHidden` is part of the subscription KEY (033 FR-069), not a filter applied after
         * the fact: main walks with or without the project's exclusions accordingly, so the two
         * indices genuinely differ rather than one being a subset the renderer trims.
         */
        subscribe: (
          root: string,
          includeHidden?: boolean,
        ) => Promise<{ status: 'building' | 'ready'; paths?: string[] }>;
        unsubscribe: (root: string, includeHidden?: boolean) => void;
        onUpdate: (
          cb: (evt: {
            root: string;
            includeHidden: boolean;
            status: 'building' | 'ready';
            paths?: string[];
            added?: string[];
            removed?: string[];
          }) => void,
        ) => () => void;
      };
      // 043 US3 — the Find in Files scan (contracts/file-search-ipc.md). Starting IS subscribing,
      // and a second start for the same panel supersedes the first rather than compounding it.
      fileSearch?: {
        start: (req: {
          panelId: string;
          projectRoot: string;
          scopeSubPath: string | null;
          term: string;
          modes: import('@throng/core').MatchModes;
          /** 060 #532 (FR-027) — the panel's exclusions toggle. */
          useExcludeGlobs: boolean;
          /** 060 #532 (FR-029) — the panel box's globs, already parsed. */
          extraExcludes: string[];
        }) => Promise<
          | { started: true }
          | { started: false; reason: 'emptyTerm' | 'noProject' | 'scopeMissing' }
        >;
        /**
         * FR-078 — this window is displaying the panel; join the run and be sent what it holds.
         *
         * Idempotent, and the only way a window that did not START a scan can see one: a panel
         * synced into a sub-workspace is the same panel, and it showed an empty list until this
         * existed (#380).
         */
        attach: (panelId: string) => void;
        cancel: (panelId: string) => void;
        /**
         * This window is no longer displaying the panel — leave the run's viewer set.
         *
         * The run, its held stamps and its staleness are released on the LAST detach (data-model
         * §R2). FR-023 is unaffected: closing a panel unmounts it in every window, so every window
         * drops and the set empties.
         */
        drop: (panelId: string) => void;
        /**
         * 043 FR-091a — empty the panel's run for EVERY window watching it: they are each told it
         * has not been run. The panel stays, which is what separates this from `drop`; the rows go
         * everywhere, which is what separates it from `cancel`.
         */
        clear: (panelId: string) => void;
        /** The one call that writes; the partition and the re-check happen in the main handler. */
        commit: (req: unknown) => Promise<unknown>;
        onUpdate: (
          cb: (evt: {
            panelId: string;
            /** Mandatory: the renderer drops any update from a superseded run. */
            generation: number;
            status: import('@throng/core').ScanStatus;
            /**
             * FR-078a — the run's whole retained state, sent once to a window that has attached.
             *
             * `rows` REPLACES rather than appends, and the totals are authoritative. It is the one
             * update the batch bound does not apply to.
             */
            snapshot?: true;
            /** A batch, at most `MAX_ROWS_PER_BATCH` rows, appended in arrival order. */
            rows?: import('@throng/core').ResultRow[];
            totalMatches?: number;
            filesScanned?: number;
            /** FR-045f — one count for the whole scan, never a marker per file. */
            skipped?: number;
            /** FR-045a — the whole stale set, cumulative; see `FileSearchUpdateEvent`. */
            staleFiles?: string[];
            /**
             * FR-078b — the query these rows came from, sent only to a window that is FOLLOWING.
             *
             * Absent for the window driving the search, and that absence is the contract: presence
             * alone tells a window it is showing somebody else's results and must describe them
             * with somebody else's query.
             */
            adoptQuery?: {
              term: string;
              modes: import('@throng/core').MatchModes;
              /** 060 #532 — the run's exclusions are part of the query a follower adopts. */
              useExcludeGlobs: boolean;
              extraExcludes: string[];
            };
            /** 060 — the run's own scope, root-relative POSIX; see `FileSearchUpdateEvent`. */
            scopeRel?: string;
          }) => void,
        ) => () => void;
      };
      // The OS clipboard (016, FR-013a) — behind the seam, in UI main.
      clipboard?: {
        write: (entry: { text: string; mode: import('@throng/core').ClipboardMode }) => Promise<void>;
        /** A preview panel's rich copy (044 FR-035a) — plain text and sanitised HTML in one write. */
        writeRich: (entry: { text: string; html: string }) => Promise<void>;
        /** 054 — Copy Diagram as Image: a PNG data URI (`rasteriseSvg`). Optional: absent, the row does nothing. */
        writeImage?: (entry: { dataUri: string }) => Promise<void>;
        paste: () => Promise<{ text: string; mode: import('@throng/core').ClipboardMode }>;
      };
      // 075 (contracts/print.md §IPC) — Print Preview.
      print?: {
        /** From a preview: open Print Preview for `request`. `opened: false` when one was already open (it is focused). */
        /** `cause`: main refused the request and says why (075 FR-080); absent with `opened: false`, it focused the open one. */
        open: (request: import('@throng/core').PrintJobRequest) => Promise<{ opened: boolean; cause?: string }>;
        /** From Print Preview: what it was opened for, or `null` for a job that has gone. */
        job: (jobId: string) => Promise<import('@throng/core').PrintJobView | null>;
        /** Lay the pages out with `settings`: their count, and the PDF Print Preview draws them from (FR-068a). */
        render: (jobId: string, settings: import('@throng/core').PrintSettings) => Promise<import('@throng/core').PrintRenderResult>;
        /** 2026-11-20 — the OS's printers now; `null` once the job has closed. */
        printers: (jobId: string) => Promise<import('@throng/core').PrintJobView['printers'] | null>;
        /** Print `sheet` — the pages shown, drawn — with `settings`, with no OS dialog. On success the window closes. */
        print: (
          jobId: string,
          settings: import('@throng/core').PrintSettings,
          sheet: import('@throng/core').PrintSheet,
        ) => Promise<import('@throng/core').PrintSendResult>;
        /** Save `settings` and close. */
        close: (jobId: string, settings: import('@throng/core').PrintSettings) => Promise<void>;
        /** 075 FR-070 — the settings as they stand, so a close main is not told about still saves them. */
        remember: (jobId: string, settings: import('@throng/core').PrintSettings) => Promise<void>;
        /** 075 FR-082 — save the pages shown as a PDF, through the OS's Save dialog. */
        savePdf: (jobId: string, settings: import('@throng/core').PrintSettings) => Promise<import('@throng/core').PrintSaveResult>;
        /** 075 FR-082 — open a PDF saved from Print Preview in the OS's default program. */
        openSaved: (path: string) => Promise<{ ok: true } | { ok: false; osReason: string }>;
        /** 075 FR-082 — told where a PDF this window asked for was saved. */
        onSaved: (cb: (saved: { path: string }) => void) => () => void;
      };
      // 045 — file links (#394). Every call carries the link TEXT and the panel it was seen in, and
      // never a resolved path: main re-resolves, derives the owning project from `panelId`, and
      // re-checks that the target still exists before acting (FR-037, I1/I2).
      links?: {
        resolve: (
          req: import('@throng/core').LinkResolutionRequest,
        ) => Promise<import('@throng/core').LinkResolution>;
        /** FR-035 / FR-035a: a file is selected in its folder, a folder is opened. */
        reveal: (
          req: import('@throng/core').LinkResolutionRequest,
        ) => Promise<import('@throng/core').LinkActionOutcome>;
        /** FR-036: the OS's own application for the type. The only route that can run an executable. */
        open: (
          req: import('@throng/core').LinkResolutionRequest,
        ) => Promise<import('@throng/core').LinkActionOutcome>;
        /**
         * 045 round four (data-model §16.18): a Ctrl+click, the chord and Open Link — ONE request, one
         * bounded pass; main performs any reveal itself and answers what is left for the renderer to do.
         */
        follow: (
          req: import('@throng/core').LinkResolutionRequest,
        ) => Promise<import('@throng/core').LinkFollowOutcome>;
      };
      // 045 round four — web, loopback and allowlisted protocol links leave by `throng:linkUri:*`
      // (plan twelfth pass). Main applies the link policy on every request.
      linkUri?: {
        /** `throng:linkUri:openExternal` — the OS handler for the URI's scheme, behind main's policy. */
        openExternal: (url: string) => void;
        /** `throng:linkUri:refusedSchemes` — the platform's refused schemes, lower-case, no colon. */
        refusedSchemes: () => Promise<string[]>;
      };
      // 044 — file previews (contracts/preview-ipc.md). Main's PreviewService owns every open preview;
      // this window is a viewer, identified as the sender of each call.
      preview?: {
        /** `focused` with `panelId: null` is a reservation only: already being placed, nothing to look up. */
        open: (
          req: import('@throng/core').PreviewOpenRequest,
        ) => Promise<import('@throng/core').PreviewOpenResponse>;
        /**
         * Become a viewer of the panel's run, adopting it if another window attached first (FR-022).
         * `no-provider` / `disabled` / `outside-project` clear the panel (FR-067); `failed` keeps it.
         */
        attach: (
          req: import('@throng/core').PreviewAttachRequest,
        ) => Promise<import('@throng/core').PreviewAttachResponse>;
        /** This window stops viewing the run; the run lives until `destroyed`. */
        detach: (panelId: string) => void;
        /** The panel no longer exists (FR-042, FR-110). Never prompts, never touches the document. */
        destroyed: (panelId: string) => void;
        /** 074 FR-072a — register the safe sources the panel's HTML frame (`throng-html-<panelId>`) may load from; [] forgets. */
        setFrameSources: (panelId: string, origins: string[]) => void;
        navigate: (
          req: import('@throng/core').PreviewNavigateRequest,
        ) => Promise<import('@throng/core').PreviewNavigateResponse>;
        /** FR-028 — re-read the source now, ignoring the update delay. */
        refresh: (panelId: string) => Promise<import('@throng/core').PreviewRefreshResponse>;
        isOpen: (absPath: string) => Promise<boolean>;
        /** Every path with an open preview, in compare form — the window's open-set seed (§1, FR-012/FR-014). */
        openPaths: () => Promise<string[]>;
        /**
         * 047 R12 (contracts/preview-ipc-047.md §3) — which `[[wikilink]]` targets name a real file,
         * resolved from THIS panel's own document folder and project root (never one the caller names —
         * Principle I). At most 500 per call; a longer list needs a second call for the remainder.
         */
        resolveWikiTargets: (
          panelId: string,
          targets: { path: string; rooted: boolean }[],
        ) => Promise<{ resolved: (string | null)[] }>;
        /**
         * 054 — the text of each Mermaid file THIS panel's document embeds (`![[x.mmd]]`, `![alt](x.mmd)`),
         * resolved and confined by main against the panel's own document and project. At most 50 per call.
         */
        readEmbeds?: (panelId: string, refs: string[]) => Promise<{ results: import('@throng/core').PreviewEmbedRead[] }>;
        /** 073 R7, 074 R4 — a binary provider's source bytes (a workbook, PDF.js, Copy Image), confined as the protocol confines them. */
        readSource?: (
          panelId: string,
          asset?: string,
        ) => Promise<{ ok: true; bytes: Uint8Array; mime: string } | { ok: false; status: number }>;
        /**
         * 054 FR-022 – FR-029 (contracts/preview-ipc-054.md) — toggle a task-list checkbox in the source.
         * Main locates the marker in the CURRENT text and edits one character; the preview never writes.
         */
        toggleTask: (
          request: import('@throng/core').TaskToggleRequest,
        ) => Promise<import('@throng/core').TaskToggleResponse>;
        /**
         * 073 (contracts/preview-ipc-073.md) — a CSV Preview Editor's grid operation, resolved by main against
         * the document's current text and applied as one undo step. Optional: an older preload has none.
         */
        gridEdit?: (request: {
          panelId: string;
          filePath: string;
          operation: import('@throng/core').CsvGridOperation;
          /** 082 FR-065 — the fingerprint of the text the grid shows; main refuses an edit against any other. */
          textFingerprint?: string;
        }) => Promise<
          | { ok: true; dirty: boolean }
          | { ok: false; reason: 'changed' | 'invalid' | 'unavailable' | 'stale' }
          | { ok: false; reason: 'malformed'; line: number }
        >;
        gridUndo?: (panelId: string) => Promise<{ ok: boolean }>;
        gridRedo?: (panelId: string) => Promise<{ ok: boolean }>;
        gridSave?: (panelId: string, absPath?: string) => Promise<{ ok: true } | { ok: false; reason: string; error: string; partWritten?: true }>;
        /** FR-031 — an editor panel's display title, forwarded as its previews' `parent.title`. */
        publishEditorTitle: (panelId: string, title: string) => void;
        /** FR-010 — this window's layout does not hold the parent a `place` named. */
        placeDeclined: (requestId: string) => void;
        /** FR-091 — open a preview link's `http:`/`https:`/`mailto:` URL; main re-checks the scheme. */
        openExternal: (url: string) => void;
        onUpdate: (cb: (update: import('@throng/core').PreviewUpdate) => void) => () => void;
        /** 074 R6 — a Ctrl+clicked link in a preview's sandboxed page, by the panel it was clicked in. */
        onFrameLink?: (cb: (link: { panelId: string; href: string }) => void) => () => void;
        onOpenChanged: (cb: (evt: import('@throng/core').PreviewOpenChanged) => void) => () => void;
        onPathChanged: (cb: (evt: import('@throng/core').PreviewPathChanged) => void) => () => void;
        onFocus: (cb: (evt: import('@throng/core').PreviewFocusMessage) => void) => () => void;
        onPlace: (cb: (evt: import('@throng/core').PreviewPlaceMessage) => void) => () => void;
      };
      // Editor panels (006): UI-main-owned editor coordination (peer of files.*).
      editor?: {
        /**
         * 044 US7 — besides the document fields, the request may carry `navigation: { kind: 'history';
         * index; filePath }` (Back/Forward) and `history: PersistedHistory` — the layout's
         * `config.history`, read at the same moment as `absPath`, which a restoring load must send so main
         * adopts it before recording (contracts/navigation-history.md §3, §6). Malformed ones are dropped.
         */
        load: (req: unknown) => Promise<EditorLoadResult>;
        /** The OS path of a dragged-in File. '' for a File the renderer synthesised (018 / US9). */
        getPathForFile: (file: File) => string;
        /** Ask MAIN whether a dropped path may be opened here — never decided renderer-side. */
        resolveDrop: (req: {
          panelId: string;
          ownerKind: 'project' | 'subworkspace';
          ownerProjectId?: string;
          ownerRoot: string | null;
          allProjectRoots: string[];
          tabId: string | null;
          absPath: string;
        }) => Promise<EditorDropResult>;
        register: (meta: unknown) => void;
        /** Send an edit this view has already applied locally, to the document's authority. */
        dispatch: (req: import('@throng/core').DispatchChangeMsg & Record<string, unknown>) => void;
        /** Ask the authority to undo/redo — the stack belongs to the document (FR-026c). */
        undo: (req: { panelId: string; viewId: string }) => void;
        redo: (req: { panelId: string; viewId: string }) => void;
        setWordWrap: (panelId: string, on: boolean) => void;
        /** 082 FR-102 — tell the authority the document's language override changed (`null`: cleared). */
        setLanguage: (panelId: string, languageId: string | null) => void;
        wordWrap: (panelId: string, seedDefault: boolean) => Promise<boolean>;
        /**
         * 047 R3 (contracts/preview-ipc-047.md §5) — fold state, beside word wrap. `panelId` names an
         * editor OR a preview; main resolves which document key it shares (an editor / parented preview
         * → `file:<path>`; a standalone preview → `panel:<id>`).
         */
        setFoldState: (panelId: string, state: import('@throng/core').FoldState) => void;
        foldState: (
          panelId: string,
          seed: 'expanded' | 'collapsed',
        ) => Promise<import('@throng/core').FoldState>;
        revert: (panelId: string) => Promise<boolean>;
        /** Re-read the document's path from disk (027 / #161). */
        reload: (
          panelId: string,
        ) => Promise<{ ok: true } | { ok: false; reason: string; error: string }>;
        /** A remount asking whether the document's path still reads (027 / #161). */
        verifyPath?: (panelId: string) => void;
        resync: (panelId: string) => Promise<import('@throng/core').ResetDocumentMsg | null>;
        /**
         * Restore crash-recovered content into the authority, dirty vs the disk file (FR-102). `format` is the
         * snapshot's own (059 FR-015) — pass it through untouched; main validates it.
         */
        restoreRecovered: (panelId: string, text: string, history?: unknown, format?: unknown) => Promise<void>;
        /** THIS panel's crash snapshot — never the whole recovery directory (FR-027b). */
        recoverOne: (
          panelId: string,
        ) => Promise<{ text: string; version: number; history?: unknown; format?: unknown } | null>;
        /** 059 FR-068 — dismiss the document's read notice, in every view of it. */
        dismissReadNotice: (req: { panelId: string }) => Promise<void>;
        /** 059 FR-024 — re-read the file in `encoding`. Ask about unsaved changes BEFORE calling (FR-025). */
        reopenWithEncoding: (req: {
          panelId: string;
          encoding: import('@throng/core').EncodingId;
        }) => Promise<
          | { ok: true }
          | {
              ok: false;
              reason: 'not-decodable' | 'no-file' | 'io';
              encoding?: import('@throng/core').EncodingId;
              error: string;
            }
        >;
        /** 059 FR-055 — Change Encoding: dirty, one undo step, nothing written; `changed: false` when it already was. */
        changeEncoding: (req: {
          panelId: string;
          encoding: import('@throng/core').EncodingId;
          hasBom: boolean;
        }) => Promise<{ ok: true; changed: boolean }>;
        /** 059 FR-035, FR-057 — Convert to LF / CR / CRLF; `changed: false` when it already was (FR-038). */
        convertLineEndings: (req: {
          panelId: string;
          target: 'lf' | 'cr' | 'crlf';
        }) => Promise<{ ok: true; changed: boolean }>;
        getContent: (
          panelId: string,
        ) => Promise<{
          text: string;
          dirty: boolean;
          /** The authority's version — where a mounting replica starts counting from. */
          version: number;
          absPath: string | null;
          fileMissing: boolean;
          /** The path could not be read when this document was adopted (027 / #161). */
          unloadable?: boolean;
          /** 050 FR-035 — the document is moved out of its project (a remount shows the moved notice). */
          movedOut?: boolean;
          /** 052 FR-012 — a Replace landed on this dirty document's path; a remount shows the replaced notice. */
          replaced?: boolean;
          /** The FILE's own encoding, learnt from its bytes — never the app defaults (FR-023). */
          encoding: import('@throng/core').EncodingId;
          hasBom: boolean;
          lineEnding: import('@throng/core').LineEndingId;
          /** 059 FR-028 — the user chose `encoding` (display/restore copy). */
          encodingChosen?: boolean;
          /** 059 — the document mixes line endings; `lineEnding` is the dominant one. */
          mixed?: boolean;
          /** 059 FR-022 — the document's save is refused (a remount shows the notice from this). */
          saveRefused?: import('@throng/core').Unrepresentable | null;
          /** 059 FR-068 — how the document was read (a remount shows the notice from this). */
          readNotice?: {
            kind: 'suspect' | 'reopened';
            readAs: import('@throng/core').EncodingId;
            likely?: import('@throng/core').CodePageId | null;
            fallbackHelps?: boolean;
          } | null;
          /** 082 FR-102 — the language override any view set on the document; a view that mounts adopts it. */
          languageOverride?: string | null;
          /** 082 FR-103 — the indentation the authority read once from the document; a view adopts it. */
          indent?: import('@throng/core').InferredIndent;
        } | null>;
        /**
         * 052 R7 — re-link a restored linked panel to its owner's document. Resolves the owner's state (this
         * panel then adopts it), or `null` when the owner is not open — drop `linkedTo` and load `filePath`.
         */
        link: (panelId: string, ownerId: string, tabId?: string) => Promise<import('@throng/core').ResetDocumentMsg | null>;
        /**
         * 052 FR-012 — drop a replaced document's buffer and recovery temp. Main links the panel to the path's
         * owner (`linkedTo` = that panel, the relay carries it) or loads the path itself (`linkedTo` = null).
         */
        discardReplaced: (
          panelId: string,
        ) => Promise<{ ok: true; linkedTo: string | null } | { ok: false; error: string }>;
        chooseSavePath: (req: {
          defaultDir?: string;
          defaultName?: string;
        }) => Promise<string | null>;
        save: (req: unknown) => Promise<EditorSaveResult>;
        saveAll: (req: unknown) => Promise<EditorSaveAllResult>;
        /**
         * 041 FR-013 (#327) — `refuse` is the third answer, and declaring it here is what enforces
         * FR-013a's "every entry point". A caller that does not handle it fails to COMPILE, which is
         * worth more than a convention: the one path that skipped the check (`openFileInNewEditor`,
         * which never asks this question) is exactly where the defect was reported from.
         */
        openInto: (req: {
          absPath: string;
          /** 041 — WHICH document, never the confinement rules themselves (018 US9). */
          ownerKind?: 'project' | 'subworkspace';
          ownerProjectId?: string;
          /** Answer only: main raises nothing on `focus`. For a menu deciding its rows (#719), never an open. */
          ask?: boolean;
        }) => Promise<
          | { action: 'focus'; panelId: string; windowId: string }
          | { action: 'open' }
          | {
              action: 'refuse';
              reason: string;
              encoding?: import('@throng/core').EncodingId;
              /** 077 FR-014 — a too-large file's bytes and the limit it is over. */
              size?: number;
              limit?: number;
            }
        >;
        isOpen: (absPath: string) => Promise<boolean>;
        list: () => Promise<
          Array<{
            panelId: string;
            absPath: string | null;
            dirty: boolean;
            ownerKind: string;
          }>
        >;
        recover: () => Promise<
          Array<{ panelId: string; text: string; version: number; history?: unknown; format?: unknown }>
        >;
        subWorkspaceFiles: () => Promise<Array<{ filePath: string }>>;
        destroy: (panelId: string) => void;
        /** The authority's ordered stream for a document shown in this window (FR-028f). */
        onSync: (
          cb: (msg: {
            panelId: string;
            change?: import('@throng/core').CanonicalChangeMsg;
            reset?: import('@throng/core').ResetDocumentMsg;
            dirty?: boolean;
            deleted?: boolean;
            /** 082 FR-102 — the document's language override changed in another view (`null`: detection again). */
            language?: { languageId: string | null; from: string };
            /** 059 FR-034 — the document's format changed; render the indicators from these. */
            encoding?: import('@throng/core').EncodingId;
            hasBom?: boolean;
            encodingChosen?: boolean;
            lineFormat?: import('@throng/core').WireLineFormat;
            /**
             * 059 FR-022 — the save was refused for this character (re-sent on a repeat: flash), or `null` once
             * a save succeeds or the character is gone.
             */
            saveRefused?: import('@throng/core').Unrepresentable | null;
            /** 059 FR-068 — how the document was read, or `null` once that no longer applies. */
            readNotice?: {
            kind: 'suspect' | 'reopened';
            readAs: import('@throng/core').EncodingId;
            likely?: import('@throng/core').CodePageId | null;
            fallbackHelps?: boolean;
          } | null;
            /** The path became unreadable (true) or readable again (false) — 027 / #161. */
            unloadable?: boolean;
            externalChange?: boolean;
            wordWrap?: boolean;
            /** throng moved the file: the document's new absolute path (019, FR-002). */
            movedTo?: string;
            /**
             * 050 FR-035 (R18) — rides with `movedTo`. `true`: the move took the file out of this panel's
             * project — the document is detached (read-only, Save refused, Save As only into the project
             * holding `movedTo`). `false`: an undo/redo brought it back and it is an ordinary editor again.
             * Absent on a move that changes neither.
             */
            movedOut?: boolean;
            /**
             * 052 R7 — this panel now shows that OWNER panel's document (a Replace landed its file on this
             * panel's path), or `null` when it no longer does. `undefined`: this message does not speak of it.
             */
            linkedTo?: string | null;
            /**
             * 052 FR-012 — a Replace landed on this DIRTY document's path: it keeps its buffer, owns no path
             * (`true`), until Save As, its path coming back unclaimed or a discard make it ordinary (`false`).
             */
            replaced?: boolean;
            /** 047 R3 — a document or standalone preview's fold state changed; `key`, not `panelId`, names it. */
            foldState?: { key: string; state: import('@throng/core').FoldState };
            /**
             * The `verifyPath` this view asked for on mount has ANSWERED (#369).
             *
             * Carries no state — a verdict that changed something arrives as `unloadable` above.
             * This is the acknowledgement, and it exists because verification is SILENT when
             * nothing is wrong: without it a mounting view cannot tell "the path is fine" from
             * "the check has not come back", and `EditorUiState.openPending` would never clear on
             * a healthy restore.
             */
            verified?: boolean;
          }) => void,
        ) => () => void;
        onFocus: (cb: (msg: { panelId: string }) => void) => () => void;
      };
    };
  }
}

/** 068 — what every window renders of the Notifications panel (contracts/ipc.md); main's `NotificationsSnapshot`. */
export interface NotificationsSnapshot {
  entries: import('@throng/core').NotificationEntry[];
  order: import('@throng/core').NotificationOrder;
  pendingCount: number;
  pendingSeverity: import('@throng/core').EntrySeverity | null;
  limit: number;
  /** The limit warning is outstanding: shown, and neither dismissed nor followed (FR-031f). */
  limitWarningActive?: boolean;
}

/** 057 — one `throng:attention:toast` push (contracts/app-attention.md): a toast per mark, raised in one window. */
export interface AttentionToastEvent {
  op: 'raise' | 'update' | 'dismiss';
  panelId: string;
  kind?: 'attention' | 'failed';
  title?: string;
  projectName?: string;
  /** FR-120: the tab holding the panel; empty when not known. */
  tabTitle?: string;
  reason?: string;
}

/** Result of `window.throng.editor.load`. */
export type EditorLoadResult =
  | {
      ok: true;
      text: string;
      encoding: import('@throng/core').EncodingId;
      hasBom: boolean;
      lineEnding: 'lf' | 'crlf' | 'cr';
      /** 059 — the file mixes line endings (present on the main-process answer; `lineEnding` is dominant). */
      mixedLineEndings?: readonly ('lf' | 'crlf' | 'cr')[];
      /** 059 — a linked load's answer carries the holder's format flat. */
      mixed?: boolean;
      relativeFolder: string | null;
      /**
       * 052 R1 — the path was already held by another live panel's document, so this panel is now a view of
       * THAT document (the id is its owner's) rather than a second one. Absent on an ordinary load.
       */
      linkedTo?: string;
    }
  // 018 / US9 — the reasons a load can be REFUSED, kept distinct from the reasons it can FAIL.
  // `out-of-tree` is a file that exists and is not permitted here; `folder` is not a file at all;
  // `not-found` is a genuine absence. They used to collapse into `io`, which is how an ownership
  // refusal came to be announced as a missing file and then suppressed by a preference about missing
  // files — a rejection that says nothing at all (FR-061).
  | {
      ok: false;
      reason: 'binary' | 'io' | 'out-of-tree' | 'folder' | 'not-found' | 'utf32';
      error: string;
    }
  // 077 FR-014 — over `editor.maxOpenFileBytes`: the file's bytes and the limit, so the notice quotes both.
  | { ok: false; reason: 'too-large'; error: string; size: number; limit: number }
  // 059 FR-014 — not lossless in the encoding it claims or was reopened in.
  | { ok: false; reason: 'not-decodable'; encoding: import('@throng/core').EncodingId; error: string };

/** Result of `window.throng.editor.resolveDrop` — may this dropped path be opened here? (018 / US9.) */
export type EditorDropResult =
  | { ok: true; absPath: string }
  | {
      ok: false;
      reason: 'out-of-tree' | 'folder' | 'too-large' | 'io' | 'not-found';
      error: string;
    };

/** Result of `window.throng.editor.save`. */
export type EditorSaveResult =
  | { ok: true; absPath: string; encoding: import('@throng/core').EncodingId; lineEnding: 'lf' | 'crlf' | 'cr' }
  // `partWritten`: the file now holds only part of the text.
  | { ok: false; reason: 'out-of-tree' | 'no-location' | 'io' | 'replaced'; error: string; partWritten?: true }
  // 059 FR-021 — nothing was written; the relay carries the same detail as `saveRefused`.
  | {
      ok: false;
      reason: 'unrepresentable';
      error: string;
      unrepresentable: import('@throng/core').Unrepresentable;
    };

/** Result of `window.throng.editor.saveAll`. */
export interface EditorSaveAllResult {
  saved: string[];
  skippedUnpathed: string[];
  /** `partWritten`: the file now holds only part of the text. */
  failed: { panelId: string; reason: string; partWritten?: true }[];
  /** The name each reported editor goes by: its file, else "Untitled" (082 FR-108). */
  names?: Record<string, string>;
}

/** Payload for the app-close warning: the running terminals + their labels (FR-015). */
export interface AppCloseTerminal {
  panelId: string;
  meta?: { projectName?: string; tabName?: string; panelName?: string; flavourLabel?: string };
}
export interface AppClosePromptInfo {
  /** Running-terminal count, or null when the count query failed. */
  count: number | null;
  terminals: AppCloseTerminal[];
}

/**
 * One built-in returned by `window.throng.terminal.listDetectedFlavours` (019) — what the machine
 * HAS. It carries neither `source` nor a resolved `defaultShellArguments`: a picker wants neither, and the
 * shape says so.
 */
export interface DetectedFlavourDto {
  id: string;
  label: string;
  file: string;
}

/** One Flavour returned by `window.throng.terminal.listFlavours` (mirrors core TerminalFlavour). */
export interface TerminalFlavourDto {
  id: string;
  label: string;
  file: string;
  args: string[];
  source: 'builtin' | 'user';
  defaultShellArguments: string;
  /** 025 follow-up: can this shell report its working directory as configured? */
  reportsDirectory?: boolean;
  unusable?: string;
}

/** Result of `window.throng.terminal.attach`. */
export type TerminalAttachEnvelope =
  | {
      ok: true;
      status: 'running' | 'exited';
      /** The session this attach landed on; the view takes only that session's exit (051 MT-01). */
      sessionId?: number;
      scrollback: string;
      /** The session's output position when `scrollback` was taken (061 FR-011). */
      replayEnd: number;
      /** 053 — the window title the running program last set, kept by the daemon; absent on a cold start. */
      windowTitle?: string;
      /** 053 — the running command and its architecture, as the daemon last observed them. */
      command?: string | null;
      arch?: string | null;
      /** 068 — the resume command beside `command` for a Claude Code session; absent without one. */
      memoryCommand?: string;
      /** The session's shared grid — the attaching view conforms its xterm to it (008 FR-009). */
      grid?: { cols: number; rows: number };
      /**
       * The daemon already forced the program to redraw as part of this attach (028 follow-up), so
       * this view must NOT ask for another one — every forced redraw is a full-screen repaint the
       * user sees as a flash.
       */
      redrawn?: boolean;
      /** The program owns the alternate screen (028 follow-up) — the view must match, or it
       *  reclaims keys the program owns. */
      altScreen?: boolean;
      /**
       * What the program has negotiated about the keyboard (#290) — the companion to `altScreen`
       * above. A rebuilt view adopts this instead of re-deriving it from the replayed tail, which
       * still contains the sequences that produced it and would count every push a second time.
       */
      keyboard?: import('@throng/core').KittyKeyboardState;
      /** The token this terminal's shell integration puts ahead of a directory report (082 FR-008). */
      directoryToken?: string;
      /**
       * The DEC mouse-reporting modes the program has enabled (#290, the wheel). An alternate-screen
       * program is replayed nothing, so a rebuilt view learns from this alone that the program owns
       * the mouse — without it a wheel notch is typed at the program as arrow keys.
       */
      mouse?: readonly number[];
      exit?: { code: number | null };
      /** A remembered directory that no longer exists; the terminal started at the root (FR-005b). */
      cwdFallback?: string;
    }
  // `stillStarting` marks a non-fatal attach timeout (008 FR-005): the session may still
  // be launching; the view shows a "still starting" state with a retry, not a hard error.
  | {
      ok: false;
      stillStarting?: boolean;
      error: { code: number | null; message: string };
      /**
       * The classified reason, where the daemon could derive one (029, FR-003).
       *
       * Its ABSENCE is meaningful: an unclassifiable start failure — a flavour that no longer
       * resolves, a broken shell path — is a configuration the user must re-choose, and the panel
       * reverts to the type-selection form exactly as it does today.
       */
      cause?: import('@throng/core').FailureCause;
      /** 082 FR-014z: the program a refused start names (its cog opens the program dialog there). */
      program?: { id: string; settingKey?: string };
    };

/** One session row from `window.throng.terminal.list`. */
export interface TerminalSessionDto {
  panelId: string;
  projectId: string;
  status: 'running' | 'exited';
  busy: boolean;
  /** A sub-workspace-owned terminal a project-scoped closeIdle/killAll never touches (046). */
  rootless?: boolean;
  /** Display metadata the daemon holds for the session (`TerminalMeta`), when set. */
  meta?: { projectName?: string; tabName?: string; panelName?: string; flavourLabel?: string };
}

/** One immediate child returned by `window.throng.files.list` (mirrors core DirEntry). */
export interface FileTreeEntry {
  name: string;
  kind: 'file' | 'folder';
  isSymlink: boolean;
  /** #803 — links only: where the link points (core `DirEntry.linkTarget`). */
  linkTarget?: string;
  hasChildren?: boolean;
}

/**
 * A file operation that failed (029, FR-018).
 *
 * `error` is the sentence to show. `cause` is the classification main already made — present only
 * when the failure was one of the five kinds. It carries the raw errno, so a spoken sentence does not
 * cost the bug report its evidence, and it carries the kind and subject, from which the notice layer
 * derives the suppression key that collapses a cascade into one notice.
 */
export interface FilesFailure {
  error: string;
  cause?: import('@throng/core').FailureCause;
}

export type FilesOkOrError = { ok: true } | FilesFailure;

/** Config document identity for the preferences write path (mirrors core ConfigDocId). */
export type ThrongConfigDocId =
  | { kind: 'settings' }
  | { kind: 'keybindings' }
  | { kind: 'theme'; name: string };

/** The reply of every `window.throng.iconSets` call that can fail (contracts/icon-sets-ipc.md). */
export type IconSetsResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'invalid-name' | 'exists' | 'source-unavailable' | 'unknown-set' | 'unknown-key' | 'io';
      message: string;
    };

/** Result of `window.throng.config.write` (FR-016/017/042). */
export type ConfigWriteResult = { ok: true } | { ok: false; error: string; detail?: string; partWritten?: true };

/** What a reset or restore answers. `partWritten` is a file it left holding only part of its text. */
export interface ConfigResetResult {
  ok: boolean;
  failedPath?: string;
  error?: string;
  partWritten?: string;
}

export {};
