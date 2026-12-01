// Terminal daemon RPC + streaming notifications (005 Phase C,
// contracts/terminal-rpc.md). Commands are request/response; output/exit are
// JSON-RPC *notifications* (no id) pushed over a long-lived subscribed socket.

import type {
  AttentionLedgerEntry,
  AttentionProducerConfig,
  AttentionSignal,
  KittyKeyboardState,
  PtyExitFailure,
} from '@throng/core';

// --- Command methods (request → response) ---
export const TERMINAL_ATTACH_METHOD = 'terminal.attach';
export const TERMINAL_WRITE_METHOD = 'terminal.write';
export const TERMINAL_RESIZE_METHOD = 'terminal.resize';
/**
 * A view of a panel is going away (window/panel-view closed). Removes that view from
 * the session so the daemon recomputes the shared grid across the *remaining* views
 * (008 FR-009/FR-010). Terminating the session is a *lifecycle* decision the daemon
 * makes only for the last view of a sub-workspace-owned panel (FR-007) — a detach is
 * NOT a kill.
 */
export const TERMINAL_DETACH_METHOD = 'terminal.detach';
/**
 * Force the program running in a terminal to redraw its whole screen (028 #162/#163).
 *
 * A tab switch unmounts every panel, so a returning tab rebuilds its terminal from the session's
 * replayed byte tail — a reconstruction that cannot be right for a full-screen program, which paints
 * absolutely and is the only authority for what its screen says. Such a program redraws when the
 * window changes and at no other time, which is why a divider drag cures the corruption and
 * repainting xterm's buffer never does.
 *
 * So a repaint is a grid NUDGE: resize away and back. The session's grid is unchanged on return, no
 * grid notification is published (no view's size moved), and nothing is written to the pty — a
 * redraw is never a keystroke.
 */
export const TERMINAL_REPAINT_METHOD = 'terminal.repaint';
export const TERMINAL_KILL_METHOD = 'terminal.kill';
export const TERMINAL_LIST_METHOD = 'terminal.list';
/** Report daemon capabilities to the UI — currently just its elevation (FR-025a). */
export const TERMINAL_CAPABILITIES_METHOD = 'terminal.capabilities';
/** Close idle (no running command) sessions — busy ones keep running (FR-015b). */
export const TERMINAL_CLOSE_IDLE_METHOD = 'terminal.closeIdle';
/** Kill all sessions (the app-close "terminate all" choice, FR-015e). */
export const TERMINAL_KILL_ALL_METHOD = 'terminal.killAll';
/** Sent by a UI events socket to receive notifications (marks the socket). */
export const TERMINAL_SUBSCRIBE_METHOD = 'terminal.subscribe';

// --- Notification methods (daemon → UI, no id) ---
export const TERMINAL_OUTPUT_NOTIFICATION = 'terminal.output';
export const TERMINAL_EXIT_NOTIFICATION = 'terminal.exit';
/*
 * `terminal.flavourMissing` used to sit here (#279). It was declared, published by
 * `TerminalEvents.publishFlavourMissing`, and forwarded by the main process to a renderer channel
 * that nothing subscribed to — and it had NO producer either: `publishFlavourMissing` was never
 * called, from its introduction to its removal. An entire notification path, inert at both ends.
 *
 * It is gone rather than connected because the condition it described already has a report. A
 * launch failure that cannot be classified — a missing flavour is the worked example — reverts the
 * panel (see `terminal-service.ts`, asserted by `terminal-persistence.e2e.ts`). Giving it a second
 * notice would breach "one condition, one notice"; the fix for a message nobody hears is to stop
 * sending it, not to find it an audience.
 */
/**
 * The shared character grid for a panel changed (008 FR-009/FR-013). The daemon sizes
 * one PTY to the minimum across every attached view; every view MUST render its xterm at
 * exactly this grid, or a full-screen (alternate-screen) program — which paints text
 * absolutely for the PTY's grid and is NOT reflowed by xterm — appears offset/wrapped in
 * any view larger than the minimum. Broadcast to all views so each conforms its xterm.
 */
export const TERMINAL_GRID_NOTIFICATION = 'terminal.grid';
/** A terminal's shell working directory changed (012 revision) — shown in the panel title. */
export const TERMINAL_CWD_NOTIFICATION = 'terminal.cwd';

/**
 * 025 FR-019 — which command currently holds a terminal, published per panel as it changes.
 * The twin of {@link TERMINAL_CWD_NOTIFICATION}: same producer (the daemon's shared observation),
 * same forwarding path, same per-panel shape.
 */
export const TERMINAL_COMMAND_NOTIFICATION = 'terminal.command';

/** Payload of {@link TERMINAL_COMMAND_NOTIFICATION}. `null` means nothing is running. */
export interface TerminalCommandNotification {
  panelId: string;
  command: string | null;
  /**
   * 053 `{arch}` — `x64`, `x86` or `arm64` for the process `command` names; null or absent when idle
   * or unreadable. A change of `arch` alone is published like a change of `command`.
   */
  arch?: string | null;
  /** 025 FR-019d — epoch ms of the observation `command` came from; absent when the daemon did not stamp it. */
  observedAt?: number;
  /**
   * 068 FR-041 — present only when the foreground process is Claude Code with an identified session:
   * `claude --resume <sessionId> <kept args>`. The renderer persists `memoryCommand ?? command`; the
   * title and every other reader keep `command`.
   */
  memoryCommand?: string;
}

/** Resolved at (re)start; never persisted. cwd = project root. */
export interface LaunchSpecDto {
  file: string;
  args: string[];
  cwd: string;
  /**
   * #387 — spawn the process here instead of in `cwd`; the shell enters `cwd` itself. Set for a
   * flavour whose launcher never leaves its launch directory. Such a session's process cwd is not
   * the terminal's, so the daemon does not poll it.
   */
  spawnCwd?: string;
  /**
   * 025 FR-012 — the universal Startup Command fallback, for a flavour that declares no argv
   * recipe. The daemon writes it into the PTY once the shell has produced output.
   *
   * Only ever present on a COLD START, because a launch spec is only resolved when one happens.
   * That is what stops a startup command being re-run against a session that is already working
   * (FR-008): re-attach never carries one.
   */
  writeOnReady?: string;
  /**
   * 057 R8 — a Startup Command is part of this launch, whether it travels as `writeOnReady` or inside
   * `args` / `commandLine` through a flavour's command recipe. The daemon tags the first command that
   * finishes after such a launch as a startup command (FR-065a), so no notification is raised for it.
   * `writeOnReady` alone implies it; a recipe launch has no other tell, so the sender sets this.
   */
  startupCommand?: boolean;
  /** 025 follow-up: verbatim command line for a shell that does not un-escape argv (cmd). */
  commandLine?: string;
  /**
   * The environment the shell is BUILT FROM, sent by UI main (#209).
   *
   * It crosses the RPC because the daemon cannot obtain it any other way: it is spawned detached
   * to outlive the UI and REUSED whenever its build id still matches, so its own `process.env` is
   * a snapshot of whichever session first started it — measured at 22 hours old, its launching
   * console long gone, passing `CLAUDE_CODE_CHILD_SESSION=1` into every terminal it spawned. A
   * process cannot re-read its parent's environment after the fact, so the current one has to be
   * carried to it.
   *
   * Absent (an older UI) leaves the daemon's own environment in use, exactly as before.
   */
  baseEnv?: Record<string, string>;
  /** 025 follow-up: environment asking a shell to report its working directory. */
  env?: Record<string, string>;
}

/** Display metadata for a session, shown in the app-close warning (FR-015). */
export interface TerminalMeta {
  projectName?: string;
  tabName?: string;
  panelName?: string;
  flavourLabel?: string;
}

export interface TerminalAttachParams {
  panelId: string;
  projectId: string;
  launch: LaunchSpecDto;
  /**
   * Identity of the *view* (one on-screen presentation of the panel inside one window)
   * making this attach (008 FR-009). The daemon tracks each view's dimensions and sizes
   * the shared PTY to the minimum across all attached views. OPTIONAL for backward
   * compatibility: when absent the daemon treats the panel as having a single implicit
   * view, so a one-window panel is sized to its own dimensions as before.
   */
  viewId?: string;
  /**
   * The caller's INTENT (008 FR-002/FR-007). `false`/absent ⇒ an IMPLICIT attach — a
   * mirror, a re-render, a reconnect — which MUST reuse a running session for this panel
   * whatever launch identity it computes; this is what prevents the data loss, and the
   * daemon never reaps on an implicit attach. `true` ⇒ an EXPLICIT user re-type: a
   * user-initiated destroy-then-create that terminates any running session and cold-starts
   * the requested launch. Intent is stated by the caller, NEVER inferred from a launch-key
   * comparison — inferring it from the key is exactly the bug that lost running programs.
   */
  explicit?: boolean;
  /**
   * The token the shell's integration is built to print ahead of a directory report (082 FR-008). Kept with the session when
   * it is spawned and ignored when one is reused: the answer carries the session's own.
   */
  directoryToken?: string;
  cols: number;
  rows: number;
  /**
   * A sub-workspace-owned terminal with no owning project (FR-028): its cwd is the
   * user's home directory and it takes NO project-root lock (locking home would be
   * wrong). `projectId` is the sub-workspace's synthetic id.
   */
  rootless?: boolean;
  /** Launch this terminal elevated (only honoured in an elevated daemon, FR-025). */
  runAsAdmin?: boolean;
  /** Human-readable labels for the close-warning details (updated on reattach). */
  meta?: TerminalMeta;
}

/** Daemon capabilities the UI queries (FR-025a). */
export interface TerminalCapabilitiesResult {
  /** True iff the terminal-hosting daemon runs elevated (gates "run as admin"). */
  elevated: boolean;
}

export interface TerminalAttachResult {
  status: 'running' | 'exited';
  /**
   * Which session this attach landed on — the id every `terminal.exit` of that session carries.
   * A panel id outlives its sessions: a view must only take an exit for the session it attached,
   * never one still ending from before (051 MT-01). Absent from a daemon older than this field.
   */
  sessionId?: number;
  /** The token this session's shell prints ahead of a directory report: set at spawn, the same on every attach (082 FR-008). */
  directoryToken?: string;
  /** Buffered scrollback to replay into the view on (re)attach. */
  scrollback: string;
  /** The session's output position when `scrollback` was taken (061 FR-011). */
  replayEnd: number;
  /**
   * 053 — the window title the running program last set (OSC 0/2), `''` for none. A re-attaching view
   * sets it at once: the replayed tail is bounded, and withheld on the alternate screen, so the sequence
   * may not be in it. Absent from a cold start and from a daemon older than this field.
   */
  windowTitle?: string;
  /**
   * 053 — the command the daemon last observed holding this running session, and its architecture, as
   * `terminal.command` last published them. A re-attaching view takes them at once rather than waiting
   * for a change that may never come. Absent until the first observation, and from a cold start.
   */
  command?: string | null;
  arch?: string | null;
  /** 068 — the resume command beside `command`, as `terminal.command` last published it; absent without one. */
  memoryCommand?: string;
  /**
   * The session's current shared grid (008 FR-009). The attaching view MUST size its
   * xterm to this immediately — so a view JOINING an existing session (whose minimum it
   * may not move, e.g. a larger window mirroring a smaller one) still conforms and does
   * not render a full-screen program offset. Absent only when there is no live session.
   */
  grid?: { cols: number; rows: number };
  /**
   * The daemon already forced the program to redraw as part of this attach (028 follow-up), so the
   * view MUST NOT ask for another one. Every forced redraw is a full-screen repaint the user sees as
   * a flash, and asking twice doubles them for no benefit.
   */
  redrawn?: boolean;
  /**
   * The program owns the ALTERNATE screen (028 follow-up).
   *
   * A rebuilt view used to learn this from the replayed tail, which carried the switch sequence.
   * That replay is now suppressed for exactly this case — it was a visible flash of stale content —
   * so the fact has to travel deliberately instead. Without it the view believes it is on the normal
   * buffer and reclaims keys the program owns: measured as Ctrl+End dying after a tab switch.
   */
  altScreen?: boolean;
  /**
   * What the program has negotiated about the KEYBOARD (#290) — the same fact as `altScreen` above,
   * for the other half of what a rebuilt view must be told rather than left to work out.
   *
   * The view used to reconstruct this from two sources at once: the renderer's own panel store, and
   * the replayed scrollback tail, which still contains the sequences that produced what the store
   * holds. Applying both counts every `CSI > flags u` push twice, and since the protocol is a stack
   * the program's matching pop then only cancels the duplicate — leaving throng convinced a program
   * wants enhanced key reporting after it has said it does not. `programOwnsKeyboard` sticks true,
   * the scrollback chords are surrendered, and Ctrl+Home / PageUp stop scrolling.
   *
   * The daemon reads every byte whether or not a view exists, so it is the one place that can hold
   * this honestly. Absent only when there is no running session to ask.
   */
  keyboard?: KittyKeyboardState;
  /**
   * The DEC mouse-reporting modes the program has enabled (#290, the wheel) — the MOUSE half of
   * `keyboard` above.
   *
   * A rebuilt view of an alternate-screen program is replayed nothing, and the tail was its only
   * source for this. Without it the view restores the alternate screen, believes nobody claimed the
   * mouse, and routes a wheel notch as arrow keys to a program that asked for mouse reports. Absent
   * only when there is no running session to ask.
   */
  mouse?: readonly number[];
  exit?: { code: number | null; signal?: string };
}

export interface TerminalWriteParams {
  panelId: string;
  data: string;
  /**
   * 008 FR-006b: this is the terminal answering a program, not the user, and this view sent it. Every view of
   * a mirrored panel answers the same question, so the daemon keeps one view's answer. Absent: always written.
   */
  answerFrom?: string;
}

export interface TerminalResizeParams {
  panelId: string;
  /** The view reporting new dimensions (008 FR-010). Optional: absent ⇒ the single
   *  implicit view (see {@link TerminalAttachParams.viewId}). */
  viewId?: string;
  cols: number;
  rows: number;
}

export interface TerminalKillParams {
  panelId: string;
}

/** Force the running program to redraw (028). No viewId: a repaint is a property of the session. */
export interface TerminalRepaintParams {
  panelId: string;
}

/** A view of a panel is going away; remove it from the session's grid (008 FR-009/FR-010). */
export interface TerminalDetachParams {
  panelId: string;
  /** The view being removed. Absent ⇒ the single implicit view. */
  viewId?: string;
}

export interface TerminalListParams {
  projectId?: string;
  /**
   * Compute the `busy` flag per session. Off by default because it probes each
   * session's child processes (expensive on Windows/ConPTY) — a plain count/list
   * (e.g. the app-close prompt) must not pay that cost. `busy` is `false` when not
   * requested.
   */
  includeBusy?: boolean;
  /**
   * Read every running shell's cwd NOW, instead of serving the last poll (029, FR-013).
   *
   * `cwd` is normally sampled on a 1-second timer, which is right for the panel title it was built
   * for — a title a second stale is invisible. It is wrong for naming a lock holder: measured, a
   * rename attempted within a second of `cd Inner` was told "another program" while the folder was
   * being held by the user's OWN terminal, because the daemon had not yet looked.
   *
   * Off by default and paid for only on a failure path, where the cost is one PEB read per running
   * terminal and the alternative is an answer that is confidently wrong.
   */
  refreshCwd?: boolean;
}

export interface TerminalSessionInfo {
  panelId: string;
  projectId: string;
  status: 'running' | 'exited';
  /** Whether a command is running; only meaningful when listed with includeBusy. */
  busy: boolean;
  /**
   * A sub-workspace-owned terminal with no project root (046). A project-scoped `closeIdle` /
   * `killAll` never touches it, so Unload neither counts nor names it.
   */
  rootless?: boolean;
  /** Display metadata captured at (re)attach, for the app-close warning. */
  meta?: TerminalMeta;
  /**
   * Where this terminal's shell is actually working (029 FR-013).
   *
   * The daemon is the only process that knows, and it already tracks it for FR-027. It is published
   * so throng can name ITSELF as a lock holder: "does a known terminal sit at or under the path that
   * failed to rename?" is a prefix match over state throng already has — no OS call and no native
   * addon, which is why the throng case ships while the third-party one is deferred.
   */
  cwd?: string;
}

export interface TerminalListResult {
  sessions: TerminalSessionInfo[];
}

/**
 * `terminal.closeIdle` / `terminal.killAll` (FR-015b/e; 046 FR-034, FR-037).
 *
 * With no `projectId` the call covers every session — app close sends `killAll {}` and that must stay
 * "every session, no exceptions". With a `projectId` (Unload), the call covers that project's
 * sessions EXCEPT the panels in `exceptPanelIds` (held by a sub-workspace window) and `rootless`
 * sessions (owned by a sub-workspace window, not by the project). `exceptPanelIds` is ignored without
 * a `projectId`.
 */
export interface TerminalCloseIdleParams {
  projectId?: string;
  exceptPanelIds?: string[];
}

export interface TerminalKillAllParams extends TerminalCloseIdleParams {
  /**
   * 051 FR-015a — escalate an end that fails or times out to a forced end of the whole process tree,
   * and list only what survives that in `failed`. App-close "Terminate all" sends it: nothing may be
   * left behind. Unload does not: a failed end there leaves the terminal running, to reattach.
   */
  escalate?: boolean;
}

export interface TerminalCloseIdleResult {
  /** The panelIds whose idle shells were closed. */
  closed: string[];
}

/** 051 — one end that did not complete. */
export interface TerminalEndFailure {
  panelId: string;
  /** User-readable, e.g. "did not end within 5 seconds". */
  reason: string;
}

/**
 * Resolved once every end in scope has SETTLED (051 FR-002, FR-005) — while the daemon keeps serving
 * every other request (FR-001).
 */
export interface TerminalKillAllResult {
  /** The panelIds whose sessions were asked to end. */
  killed: string[];
  /** The ends that did not complete; always a subset of `killed`. */
  failed: TerminalEndFailure[];
}

export interface TerminalOkResult {
  ok: true;
}

// --- Notification payloads ---
export interface TerminalOutputNotification {
  panelId: string;
  /** The session that produced it. A panel id outlives its sessions (051 MT-01). */
  sessionId: number;
  /** Every chunk in this delivery, concatenated. */
  data: string;
  /** The session's output position after the last character of `data` (061 FR-010). Start is `end - data.length`. */
  end: number;
  /** Original chunk lengths, only when a delivery holds more than one. Clear detection is per chunk (061 FR-022). */
  lengths?: number[];
}

/** What a UI events socket sends on every connect (061 FR-005a). */
export interface TerminalSubscribeParams {
  /** Every view UI main is routing output to now. Replaces each session's set of output views. */
  views: { panelId: string; viewId?: string }[];
}

export interface TerminalExitNotification {
  panelId: string;
  code: number | null;
  signal?: string;
  /** True when the process exited without a user-initiated kill (FR-017). */
  unexpected: boolean;
  /** The session that exited — the `sessionId` its attach returned (051 MT-01). */
  sessionId?: number;
  /** Why throng ended a terminal it could not run (#555); absent for a shell's own exit. */
  failure?: PtyExitFailure;
}

export interface TerminalFlavourMissingNotification {
  panelId: string;
  flavourId: string;
}

/** The shared grid changed — every view conforms its xterm to it (008 FR-009/FR-013). */
export interface TerminalGridNotification {
  panelId: string;
  cols: number;
  rows: number;
}

/** The shell's current working directory for a terminal panel (012 revision). */
export interface TerminalCwdNotification {
  panelId: string;
  /** Absolute path of the shell's current working directory. */
  cwd: string;
}

// --- 057 attention (contracts/daemon-attention.md) ---

/**
 * A terminal signal that may raise a panel attention mark. Params are an {@link AttentionSignal}. At most
 * one per `(panelId, signal)` per 250 ms; never while attention is disabled or the signal is off; never
 * while no events sink is attached (the ledger holds it instead).
 */
export const TERMINAL_ATTENTION_NOTIFICATION = 'terminal.attention';
/** Main pushes the producer settings ({@link AttentionProducerConfig}); idempotent. */
export const TERMINAL_ATTENTION_CONFIG_METHOD = 'terminal.attentionConfig';
/** Read the daemon's attention ledger, clearing `whileDetached` on every entry returned. */
export const TERMINAL_ATTENTION_LEDGER_METHOD = 'terminal.attentionLedger';
/** Replace the daemon's attention ledger with the set main holds (debounced by main). */
export const TERMINAL_ATTENTION_SYNC_METHOD = 'terminal.attentionSync';
/**
 * Main pushes the panels it judges attended (FR-004), the whole set, whenever it changes and on connect.
 * The daemon tells each focus-reporting program (DEC 1004) when its panel enters or leaves it (FR-099).
 */
export const TERMINAL_ATTENTION_FOCUS_METHOD = 'terminal.attentionFocus';
/**
 * 076 FR-022 (contracts/attention-ignore.md) — which of these panels are ignored now: each panel's own stored
 * `notifications`, else the pushed `notifyByDefault`. Main asks after the default turns off, for the panels
 * holding a terminal mark, and withdraws each one returned.
 */
export const TERMINAL_ATTENTION_IGNORED_METHOD = 'terminal.attentionIgnored';

export type TerminalAttentionNotification = AttentionSignal;
export type TerminalAttentionConfigParams = AttentionProducerConfig;
export interface TerminalAttentionLedgerResult {
  entries: AttentionLedgerEntry[];
}
export interface TerminalAttentionSyncParams {
  entries: AttentionLedgerEntry[];
}
export interface TerminalAttentionFocusParams {
  attended: string[];
}
export interface TerminalAttentionIgnoredParams {
  panels: { panelId: string; projectId: string }[];
}
export interface TerminalAttentionIgnoredResult {
  ignored: string[];
}

/** A JSON-RPC 2.0 notification frame (no `id`) — the daemon→UI streaming shape. */
export interface JsonRpcNotification<TParams = unknown> {
  jsonrpc: '2.0';
  method: string;
  params: TParams;
}
