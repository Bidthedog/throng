import {
  DEFAULT_APP_SETTINGS,
  ATTENTION_SIGNAL_NAMES,
  createAttentionScan,
  logCaught,
  type AttentionKind,
  type AttentionLedgerEntry,
  type AttentionProducerConfig,
  type AttentionScanner,
  type AttentionSignal,
  type AttentionSignalName,
} from '@throng/core';
import type { TerminalEvents } from './terminal-events.js';

/**
 * At most one `terminal.attention` per panel per signal in this window (R3). The first signal goes out at
 * once, so a mark is never late; what follows inside the window is coalesced.
 */
export const ATTENTION_RATE_WINDOW_MS = 250;

/** The panel a signal is about, as the session knows it. */
export interface AttentionSubject {
  panelId: string;
  projectId: string;
}

export interface TerminalAttentionOptions {
  /**
   * #692, 057 FR-091a — where the ledger is kept so it outlives the daemon: read once when the daemon starts, written
   * whole after every change. Absent keeps it in memory only (a test that is about something else).
   */
  ledgerStore?: { load(): AttentionLedgerEntry[]; save(entries: readonly AttentionLedgerEntry[]): void };
  /** The names a notification and tooltip carry (FR-015, FR-033); absent leaves "Terminal" and no project name. */
  /**
   * `liveTitle` is the terminal's current window title (FR-116), so the panel is named as its header names
   * it rather than by the flavour label a saved layout alone gives.
   */
  resolveNames?: (
    panelId: string,
    projectId: string,
    liveTitle: string | null,
  ) => { panelTitle: string; projectName: string; tabTitle?: string };
  /** FR-116: the subject's terminal's current window title, or null when it has none. */
  liveTitle?: (subject: AttentionSubject) => string | null;
  /** FR-102: what the subject's terminal is doing right now; read when a signal is raised. */
  describeDoing?: (subject: AttentionSubject) => string | null;
  /**
   * #541 — the panels a saved layout still holds, or null when that is not known. A ledger entry for any
   * other panel was stranded by a destroy, and is forgotten rather than restored by a reconnecting main.
   */
  livePanels?: () => ReadonlySet<string> | null;
  /**
   * 076 FR-021, research R3 — the panel's OWN `notifications`, read from the saved layout: `true` or
   * `false` when it holds one, `undefined` when it holds none or cannot be found (it then takes
   * `notifyByDefault`). Read at publish, once per signal that would go out, never per raise.
   */
  storedNotifications?: (subject: AttentionSubject) => boolean | undefined;
  /** Test seam: the scanner a session gets. */
  createScanner?: () => AttentionScanner;
}

/** A signal before its names are resolved (they are looked up only when it is published). */
type RawSignal = Omit<AttentionSignal, 'panelTitle' | 'projectName' | 'tabTitle'>;

interface Limiter {
  last: RawSignal;
  pending: RawSignal | null;
  /** An identical signal arrived inside the window. */
  repeated: boolean;
  timer: ReturnType<typeof setTimeout>;
}

/** R4: output after at least this long a silence is "unseen output". */
export const UNSEEN_OUTPUT_GAP_MS = 1000;

interface Activity {
  /** On the monotonic clock: only ever compared with another reading of it (082 FR-041). */
  lastAt: number;
  /** When the burst the quiet timer is armed for began. */
  burstStartedAt: number;
  quietTimer: ReturnType<typeof setTimeout> | null;
}

/** FR-091: the ledger never holds more than this many entries; the oldest go first. */
export const ATTENTION_LEDGER_MAX = 1000;

function readEntry(raw: unknown): AttentionLedgerEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const e = raw as Record<string, unknown>;
  const reason = e.reason as { signal?: unknown; detail?: unknown } | null | undefined;
  if (typeof e.panelId !== 'string' || typeof e.projectId !== 'string') return null;
  if (e.kind !== 'attention' && e.kind !== 'failed') return null;
  if (typeof reason !== 'object' || reason === null || !ATTENTION_SIGNAL_NAMES.includes(reason.signal as AttentionSignalName)) {
    return null;
  }
  return {
    panelId: e.panelId,
    projectId: e.projectId,
    kind: e.kind,
    reason: { signal: reason.signal as AttentionSignalName, detail: typeof reason.detail === 'string' ? reason.detail : null },
    raisedAt: typeof e.raisedAt === 'number' ? e.raisedAt : 0,
    ...(typeof e.panelTitle === 'string' ? { panelTitle: e.panelTitle } : {}),
    ...(typeof e.projectName === 'string' ? { projectName: e.projectName } : {}),
    ...(typeof e.tabTitle === 'string' ? { tabTitle: e.tabTitle } : {}),
    ...(typeof e.doing === 'string' ? { doing: e.doing } : {}),
    whileDetached: false,
  };
}

/** The shipped defaults, used until main pushes its settings (contracts/daemon-attention.md). */
export function defaultAttentionConfig(): AttentionProducerConfig {
  const base = DEFAULT_APP_SETTINGS.terminals.attention;
  return {
    enabled: base.enabled,
    signals: { ...base.signals },
    quietMs: base.quietMs,
    notifyByDefault: DEFAULT_APP_SETTINGS.terminals.defaultNotifications,
  };
}

/** Read a pushed config tolerantly: a malformed leaf keeps the value already held. */
export function mergeAttentionConfig(current: AttentionProducerConfig, raw: unknown): AttentionProducerConfig {
  if (typeof raw !== 'object' || raw === null) return current;
  const r = raw as Record<string, unknown>;
  const signals = { ...current.signals };
  if (typeof r.signals === 'object' && r.signals !== null) {
    const incoming = r.signals as Record<string, unknown>;
    for (const name of ATTENTION_SIGNAL_NAMES) {
      if (typeof incoming[name] === 'boolean') signals[name] = incoming[name];
    }
  }
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : current.enabled,
    signals,
    quietMs: typeof r.quietMs === 'number' && Number.isFinite(r.quietMs) && r.quietMs > 0 ? r.quietMs : current.quietMs,
    notifyByDefault: typeof r.notifyByDefault === 'boolean' ? r.notifyByDefault : current.notifyByDefault,
  };
}

/**
 * 057 — the daemon's side of panel attention: recognises signals in a session's output, applies the producer
 * settings main pushed, rate-limits, and publishes `terminal.attention`.
 *
 * Kept out of `TerminalService` so the service only says what happened (output, exit, command) and this says
 * what it means. Nothing here touches the bytes a view sees (FR-067).
 */
export class TerminalAttention {
  private config = defaultAttentionConfig();
  private readonly scanners = new Map<string, AttentionScanner>();
  private readonly limiters = new Map<string, Map<AttentionSignalName, Limiter>>();
  private readonly activity = new Map<string, Activity>();
  /** Insertion order is age: the oldest entry is the first key. */
  private readonly ledger = new Map<string, AttentionLedgerEntry>();

  constructor(
    private readonly events: TerminalEvents,
    private readonly options: TerminalAttentionOptions = {},
    private readonly now: () => number = Date.now,
    /** The clock intervals are measured on (082 FR-041): one the system time does not move. `now` is only for stamps. */
    private readonly monotonic: () => number = () => performance.now(),
  ) {}

  /** #692 — the stored ledger has been read into memory (lazily: the daemon migrates its store after composing this). */
  private loaded = false;

  /** #692 — the marks main held when the last daemon ended, read back before the ledger is first used. */
  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const stored = this.options.ledgerStore?.load() ?? [];
      // Anything recorded since this daemon started is newer than what the last one stored.
      const fresh = [...this.ledger];
      this.ledger.clear();
      for (const raw of stored) {
        const entry = readEntry(raw);
        if (entry) this.ledger.set(entry.panelId, { ...entry, whileDetached: raw.whileDetached === true });
      }
      for (const [id, e] of fresh) {
        this.ledger.delete(id);
        this.ledger.set(id, e);
      }
      this.trim();
    } catch (error) {
      logCaught('terminal-attention: read the stored ledger', error); // start from memory, as before #692
    }
  }

  /** #692 — write the ledger through to its store after a change. Never throws: a failed write keeps the memory copy. */
  private persist(): void {
    const store = this.options.ledgerStore;
    if (store === undefined) return;
    try {
      store.save([...this.ledger.values()]);
    } catch (error) {
      logCaught('terminal-attention: store the ledger', error);
    }
  }

  getConfig(): AttentionProducerConfig {
    return this.config;
  }

  setConfig(raw: unknown): void {
    this.config = mergeAttentionConfig(this.config, raw);
    if (!this.scanningWanted()) this.scanners.clear();
  }

  /** Whether any signal that comes from reading output is on (FR-063: with none, the scanner never runs). */
  private scanningWanted(): boolean {
    const c = this.config;
    return c.enabled && (c.signals.bell || c.signals.notification || c.signals.progressEnded);
  }

  /** Read one chunk of a session's output. Called after the chunk has gone to the views. */
  onOutput(subject: AttentionSubject, chunk: string): void {
    this.trackActivity(subject);
    if (!this.scanningWanted()) return;
    let scanner = this.scanners.get(subject.panelId);
    if (!scanner) {
      scanner = (this.options.createScanner ?? createAttentionScan)();
      this.scanners.set(subject.panelId, scanner);
    }
    for (const hit of scanner.scan(chunk)) this.raise(subject, hit.signal, hit.kind, hit.detail);
  }

  /**
   * The two heuristic signals (R4). Unseen output: the first chunk after a gap of at least
   * {@link UNSEEN_OUTPUT_GAP_MS} — never the very first chunk, or every terminal would mark itself as its
   * shell starts. Output went quiet: one timer per panel that, when it fires, raises only if the output
   * really has been silent for `quietMs`, else waits out the remainder; so a burst costs no timer churn.
   */
  private trackActivity(subject: AttentionSubject): void {
    const c = this.config;
    if (!c.enabled || (!c.signals.unseenOutput && !c.signals.outputQuiet)) return;
    const now = this.now();
    const tick = this.monotonic();
    const state = this.activity.get(subject.panelId);
    if (state === undefined) {
      this.activity.set(subject.panelId, { lastAt: tick, burstStartedAt: now, quietTimer: null });
    } else {
      if (c.signals.unseenOutput && tick - state.lastAt >= UNSEEN_OUTPUT_GAP_MS) {
        this.raise(subject, 'unseenOutput', 'attention', null);
      }
      state.lastAt = tick;
    }
    const entry = this.activity.get(subject.panelId)!;
    if (c.signals.outputQuiet && entry.quietTimer === null) {
      entry.burstStartedAt = now; // the burst this timer is for begins with this chunk
      this.armQuiet(subject, entry, c.quietMs);
    }
  }

  private armQuiet(subject: AttentionSubject, entry: Activity, delay: number): void {
    const timer = setTimeout(() => {
      entry.quietTimer = null;
      const c = this.config;
      if (!c.enabled || !c.signals.outputQuiet || this.activity.get(subject.panelId) !== entry) return;
      const remaining = c.quietMs - (this.monotonic() - entry.lastAt);
      if (remaining > 0) {
        this.armQuiet(subject, entry, remaining);
        return;
      }
      this.raise(subject, 'outputQuiet', 'attention', null, false, entry.burstStartedAt);
    }, delay);
    timer.unref?.();
    entry.quietTimer = timer;
  }

  /** Raise one signal for a panel, if attention and that signal are on. */
  raise(
    subject: AttentionSubject,
    signal: AttentionSignalName,
    kind: AttentionKind,
    detail: string | null,
    startup = false,
    activityAt?: number,
  ): void {
    if (!this.config.enabled || !this.config.signals[signal]) return;
    // Names are not resolved here: a storm raises thousands of these and only the published ones need them.
    // What the terminal is doing is read by `limit` for a signal it keeps, and then at once: by the time a
    // rate window publishes it, the terminal may have moved on.
    this.limit(
      { panelId: subject.panelId, projectId: subject.projectId, signal, kind, detail, startup, at: this.now(), ...(activityAt !== undefined ? { activityAt } : {}) },
      () => this.doingOf(subject),
    );
  }

  /** The terminal's process has ended: it can no longer go quiet or produce unseen output. */
  stopActivity(panelId: string): void {
    const activity = this.activity.get(panelId);
    if (activity?.quietTimer) clearTimeout(activity.quietTimer);
    this.activity.delete(panelId);
  }

  /** A panel's terminal has gone or been replaced: forget its scanner and any signal waiting out its window. */
  dropPanel(panelId: string): void {
    this.scanners.delete(panelId);
    this.stopActivity(panelId);
    const byPanel = this.limiters.get(panelId);
    if (byPanel) for (const l of byPanel.values()) clearTimeout(l.timer);
    this.limiters.delete(panelId);
  }

  private namesFor(subject: AttentionSubject): { panelTitle: string; projectName: string; tabTitle: string } {
    try {
      const names = this.options.resolveNames?.(subject.panelId, subject.projectId, this.liveTitleOf(subject));
      if (names) return { ...names, tabTitle: names.tabTitle ?? '' };
    } catch (error) {
      logCaught('terminal-attention: resolve names', error); // a name that cannot be read must not lose the signal
    }
    return { panelTitle: 'Terminal', projectName: '', tabTitle: '' };
  }

  private liveTitleOf(subject: AttentionSubject): string | null {
    try {
      const title = this.options.liveTitle?.(subject) ?? null;
      return title === null || title === '' ? null : title;
    } catch (error) {
      logCaught('terminal-attention: read live title', error);
      return null;
    }
  }

  private doingOf(subject: AttentionSubject): string | null {
    try {
      return this.options.describeDoing?.(subject) ?? null;
    } catch (error) {
      logCaught('terminal-attention: describe doing', error); // never lose the signal over its description
      return null;
    }
  }

  /**
   * First signal out at once; inside the window only a signal that says something new (a worse kind, other
   * text) is kept, last wins with Failed sticky, and goes out when the window closes. Identical repeats — a
   * bell storm — add nothing, and while they keep arriving the window keeps renewing, so a sustained storm
   * is one signal and not one per window.
   */
  private limit(raw: RawSignal, doingNow: () => string | null): void {
    const byPanel = this.limiters.get(raw.panelId) ?? new Map<AttentionSignalName, Limiter>();
    this.limiters.set(raw.panelId, byPanel);
    const state = byPanel.get(raw.signal);
    if (state === undefined) {
      const sig = { ...raw, doing: doingNow() };
      this.publish(sig);
      byPanel.set(sig.signal, this.open(sig.panelId, sig.signal, sig));
      return;
    }
    const reference = state.pending ?? state.last;
    if (raw.kind === reference.kind && raw.detail === reference.detail) {
      state.repeated = true; // a storm is still going: keep the window open rather than publish it again
      return;
    }
    state.pending = {
      ...raw,
      doing: doingNow(),
      kind: raw.kind === 'failed' || reference.kind === 'failed' ? 'failed' : 'attention',
    };
  }

  private open(panelId: string, signal: AttentionSignalName, last: RawSignal): Limiter {
    const limiter: Limiter = {
      last,
      pending: null,
      repeated: false,
      timer: setTimeout(() => this.close(panelId, signal), ATTENTION_RATE_WINDOW_MS),
    };
    limiter.timer.unref?.();
    return limiter;
  }

  private close(panelId: string, signal: AttentionSignalName): void {
    const byPanel = this.limiters.get(panelId);
    const state = byPanel?.get(signal);
    if (!byPanel || !state) return;
    if (state.pending === null) {
      if (state.repeated) {
        // Identical repeats arrived all through the window: a storm. Stay quiet for another window.
        byPanel.set(signal, this.open(panelId, signal, state.last));
        return;
      }
      byPanel.delete(signal);
      if (byPanel.size === 0) this.limiters.delete(panelId);
      return;
    }
    const next = state.pending;
    this.publish(next);
    byPanel.set(signal, this.open(panelId, signal, next));
  }

  /**
   * 076 FR-021 — is this panel ignored now, its notifications off? Its own stored value, else the pushed default. A stored value that
   * cannot be read is logged and resolves by the default: an unreadable layout must not silence a terminal the
   * user never asked to silence, nor lose the trace of why (Principle XIII).
   */
  private isIgnored(subject: AttentionSubject): boolean {
    let own: boolean | undefined;
    try {
      own = this.options.storedNotifications?.(subject);
    } catch (error) {
      logCaught('terminal-attention: read a panel\'s notifications setting', error);
      own = undefined;
    }
    return !(typeof own === 'boolean' ? own : this.config.notifyByDefault);
  }

  /** `terminal.attentionIgnored` (076 research R5): the panels among these that are ignored now. */
  ignoredOf(subjects: readonly AttentionSubject[]): string[] {
    return subjects.filter((s) => this.isIgnored(s)).map((s) => s.panelId);
  }

  /** Resolve the names now, once, for a signal that is really going out. */
  private publish(raw: RawSignal): void {
    if (!this.config.enabled || !this.config.signals[raw.signal]) return;
    // 076 FR-021 — the one choke point: live delivery and the detached ledger alike. A signal waiting in a rate
    // window when its panel became ignored is dropped here too, and is never replayed (FR-023).
    if (this.isIgnored(raw)) return;
    const sig: AttentionSignal = { ...raw, ...this.namesFor(raw) };
    if (this.events.sinkCount === 0) {
      this.recordDetached(sig);
      return;
    }
    this.events.publishAttention(sig);
  }

  // --- The ledger (R9, FR-066, FR-091) ---

  /** A signal that arrived while no window was open: held for main to read on reconnect. */
  private recordDetached(sig: AttentionSignal): void {
    this.ensureLoaded();
    const existing = this.ledger.get(sig.panelId);
    this.ledger.delete(sig.panelId); // re-insert so insertion order stays oldest-first
    this.ledger.set(sig.panelId, {
      panelId: sig.panelId,
      projectId: sig.projectId,
      kind: sig.kind === 'failed' || existing?.kind === 'failed' ? 'failed' : 'attention',
      reason: { signal: sig.signal, detail: sig.detail },
      raisedAt: sig.at,
      panelTitle: sig.panelTitle,
      projectName: sig.projectName,
      tabTitle: sig.tabTitle ?? '',
      doing: sig.doing ?? null,
      whileDetached: true,
    });
    this.trim();
    this.persist();
  }

  private trim(): void {
    while (this.ledger.size > ATTENTION_LEDGER_MAX) {
      const oldest = this.ledger.keys().next();
      if (oldest.done) break;
      this.ledger.delete(oldest.value);
    }
  }

  /** `terminal.attentionLedger`: every entry, clearing `whileDetached` on the ones returned. */
  readLedger(): AttentionLedgerEntry[] {
    this.ensureLoaded();
    let live: ReadonlySet<string> | null = null;
    try {
      live = this.options.livePanels?.() ?? null;
    } catch (error) {
      logCaught('terminal-attention: list live panels', error); // unknown: prune nothing
    }
    if (live !== null) for (const id of [...this.ledger.keys()]) if (!live.has(id)) this.ledger.delete(id);
    // 076 FR-022 — an entry for a panel that is ignored now is withdrawn, not restored.
    for (const [id, e] of [...this.ledger]) if (this.isIgnored(e)) this.ledger.delete(id);
    const out = [...this.ledger.values()].map((e) => ({ ...e }));
    for (const [id, e] of this.ledger) if (e.whileDetached) this.ledger.set(id, { ...e, whileDetached: false });
    this.persist();
    return out;
  }

  /** `terminal.attentionSync`: main's full set replaces the ledger, except detached entries main has not read. */
  syncLedger(raw: unknown): void {
    this.ensureLoaded();
    const incoming = (raw as { entries?: unknown } | null)?.entries;
    const next = new Map<string, AttentionLedgerEntry>();
    if (Array.isArray(incoming)) {
      for (const candidate of incoming) {
        const entry = readEntry(candidate);
        if (entry) next.set(entry.panelId, entry);
      }
    }
    for (const [id, e] of this.ledger) if (e.whileDetached) next.set(id, e);
    this.ledger.clear();
    for (const [id, e] of next) this.ledger.set(id, e);
    this.trim();
    this.persist();
  }

  /** A panel that no longer exists: its mark is not coming back. */
  forgetPanel(panelId: string): void {
    this.ensureLoaded();
    if (this.ledger.delete(panelId)) this.persist();
  }

  forgetProject(projectId: string): void {
    this.ensureLoaded();
    let changed = false;
    for (const [id, e] of this.ledger) if (e.projectId === projectId) changed = this.ledger.delete(id) || changed;
    if (changed) this.persist();
  }
}
