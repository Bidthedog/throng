import { resolveIpcAddress, sensitive } from '@throng/core';
import { randomBytes } from 'node:crypto';
import { connect, type Socket } from 'node:net';
import process from 'node:process';
import {
  logAt,
  TERMINAL_END_TIMEOUT_MS,
  logExpected,
  type LogLevel,
  type ChildProcess,
  type IPtyHost,
  type ProcessSurvivor,
  type PtyExit,
  type PtyExitFailure,
  terminalExitFailureText,
  type PtyHandle,
  type PtyStartOptions,
  type PtyRosterEntry,
} from '@throng/core';
import { encodeLine, type AgentCommand, type AgentEvent } from './pty-agent-protocol.js';

/**
 * Time budgets for the de-elevated agent handshake (Principle X — injected, never read
 * from the environment in here; the daemon's composition root binds them from
 * `IDaemonSettings`). The two are **separate** (019 C7): a slow connect must not consume
 * the readiness allowance.
 */
export interface AgentBudgets {
  /** Time from construction for the agent to connect back on the pipe (019 FR-012). */
  readonly connectMs: number;
  /** Time from CONNECT for a started terminal to ack `started` (019 FR-013). */
  readonly readyMs: number;
}

/** The host's log when none is injected: the console, which the daemon's file log has attached. */
export const logToConsole = logAt;

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Documented defaults, used when a caller constructs the host without budgets. */
export const DEFAULT_AGENT_BUDGETS: AgentBudgets = { connectMs: 15_000, readyMs: 15_000 };

/** Pause between connect attempts while the agent's pipe is not yet listening. */
const CONNECT_RETRY_MS = 200;

/**
 * Daemon-side proxy `IPtyHost` (FR-025c) that hosts terminals in the **de-elevated
 * PTY agent** instead of in-process. It creates the named-pipe server, launches the
 * agent (via the injected `launch` — a normal spawn in tests, the OS de-elevated
 * launcher in production), and forwards start/write/resize/kill/child-pids to it,
 * relaying output/exit back. Terminals are keyed by a synthetic integer (the
 * `PtyHandle.pid` handed to `TerminalService`); the OS pid never crosses the seam.
 *
 * `IPtyHost.start` is synchronous but the agent is async, so `start()` returns a
 * handle immediately and queues the command until the agent connects (then flushes).
 */
export class PtyAgentHost implements IPtyHost {
  /** Held only by this component and the host it starts: the host closes a connection whose hello lacks it (082 FR-030). */
  private readonly launchSecret = randomBytes(16).toString('hex');
  private socket: Socket | null = null;
  /** Commands held until an agent connects; a keyed one belongs to a terminal and goes when that terminal does (082 FR-036). */
  private readonly outbox: { readonly key: number | null; readonly line: string }[] = [];
  private buffer = '';
  private nextKey = 1;
  private disposing = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly dataCbs = new Map<number, Set<(chunk: string) => void>>();
  private readonly exitCbs = new Map<number, Set<(e: PtyExit) => void>>();
  /** 051: the in-flight end per key, so a second request returns the same outcome. */
  private readonly endings = new Map<number, Promise<void>>();
  /** 051: settles an in-flight end — by the agent's `ended`, its own timer, or the key failing. */
  private readonly endWaiters = new Map<number, { key: number; settle: (outcome: Error | null) => void }>();
  private readonly forceEndWaiters = new Map<number, (survivors: ProcessSurvivor[]) => void>();
  private endReqId = 1;
  /** 025: in-flight `childprocs` requests, resolved when the agent answers. */
  private readonly childprocWaiters = new Map<number, (procs: ChildProcess[]) => void>();
  private childprocReqId = 1;
  /** 051 — in-flight `attachedprocs` requests: the answer by key, or the failure. */
  private readonly attachedWaiters = new Map<number, (answer: Record<string, ChildProcess[]> | Error) => void>();
  private readonly cwdWaiters = new Map<number, (answer: Record<string, string>) => void>();
  /** 046: in-flight AWAITED `childpids` requests (reqId ≥ 1; reqId 0 is the fire-and-forget refresh). */
  private readonly childpidWaiters = new Map<number, (answer: number[] | Error) => void>();
  private childpidReqId = 1;
  /** Every key `start`ed and not yet ended — the set a failure must fail (not merely the
   *  keys that happen to have a listener registered yet, which would be a race). */
  private readonly liveKeys = new Set<number>();
  /** 055 R5 — each live key's shell OS pid, from its `started` ack. */
  private readonly osPids = new Map<number, number>();
  private readonly problemCbs: ((problem: { id: string; kind: 'notSet' | 'missing'; path?: string }) => void)[] = [];
  private readonly startedCbs = new Map<number, Set<(osPid: number) => void>>();
  /** 055 T101 — each live key's console host, from the agent's `conhost` event. */
  private readonly conhostPids = new Map<number, number>();
  /** Each live key's shell start, on the clock of its children, from the agent's `childprocs` (`shellStartedAt`). */
  private readonly shellStarts = new Map<number, number>();
  /** 055 R5 — the agent's own pid, from its `ready`; null while no agent is connected. */
  private agentOsPid: number | null = null;
  /** Per-key readiness budget, armed at connect and cleared by the `started` ack (C7). */
  private readonly readyTimers = new Map<number, ReturnType<typeof setTimeout>>();
  /** The last reason the launcher reported, appended to a lapse message (FR-015). Written
   *  ASYNCHRONOUSLY (the launcher reports from the shim's exit, which must `Add-Type`-compile
   *  its C# first), so it is read at every point a lapse is surfaced — never once, up front. */
  private launchReason: string | undefined;
  /** Which launch attempt `launchReason` belongs to. A superseded attempt's late report is a
   *  different process's failure and must not be attributed to the current one. */
  private launchGeneration = 0;
  /** Set when the connect deadline lapses: the agent is never going to arrive, and no retry is
   *  rescheduled (C8). `start()` consults it so a terminal opened at ANY time after the lapse
   *  fails visibly — production constructs this host at daemon BOOT (composition-root.ts,
   *  `main()`) and the user adds a terminal much later, so the lapse itself routinely fires
   *  with no terminal live at all (#94). Cleared by a relaunch, which starts a fresh deadline. */
  private connectLapsed = false;

  /**
   * @param log 066 FR-005 / FR-007 — where every failure this host surfaces to a panel is also recorded,
   *   once per condition (not once per terminal it fails). Injected (Principle X); the daemon binds it to
   *   its own log. Defaults to the console, which the daemon's log has attached.
   */
  constructor(
    private readonly pipeName: string,
    /**
     * Starts the agent. `report` hands back why a launch failed, for the panel; `alreadyLogged` says the
     * launcher recorded it itself (a watched spawn), so the host does not record the same failure twice.
     */
    private readonly launch: (pipeName: string, report: (reason: string, alreadyLogged?: boolean) => void, secret: string) => void,
    private readonly budgets: AgentBudgets = DEFAULT_AGENT_BUDGETS,
    private readonly log: (level: LogLevel, message: string) => void = logToConsole,
  ) {
    // The agent (medium) owns the pipe SERVER; the daemon (possibly elevated)
    // connects DOWN to it. Launch the agent, then connect with retry — it needs a
    // moment to start and listen (and the de-elevated launch is async).
    this.launchAgent();
    this.connectWithRetry(Date.now() + this.budgets.connectMs);
  }

  /** Launch the agent, capturing any failure the launcher can report (FR-015). The
   *  launch itself stays fire-and-forget; only its failure becomes observable. */
  private launchAgent(carryReason = false): void {
    // A fresh attempt after a CRASH starts with no reason of its own: the previous attempt's
    // failure explains the previous agent, which did connect, and quoting it here would explain
    // this lapse confidently and wrongly. The generation makes that hold for a report that arrives
    // late, too.
    //
    // A retry after a LAPSE carries it (#556): the previous launch never produced an agent, so its
    // reason is still the best account of why the agent is missing, until this launch reports one
    // of its own. Dropping it would hide a systemic launcher failure behind every retry (FR-015).
    const generation = ++this.launchGeneration;
    if (!carryReason) this.launchReason = undefined;
    this.connectLapsed = false;
    this.launch(this.pipeName, (reason, alreadyLogged) => {
      if (generation !== this.launchGeneration) return; // a superseded launch's reason
      this.launchReason = reason;
      // Recorded when it ARRIVES, not only when a lapse quotes it: the report often lands after the
      // lapse, with no terminal open, and would then reach nobody (066 FR-007). Unless the launcher
      // already recorded it — one condition, one record.
      if (!alreadyLogged) this.log('error', `PTY agent launch failed: ${reason}`);
    }, this.launchSecret);
  }

  /** True once the daemon has closed this host on purpose: an agent exit after it was asked for (FR-008). */
  get disposed(): boolean {
    return this.disposing;
  }

  /** The connect lapse, composed at the moment it is surfaced so that a launch reason arriving
   *  AFTER the lapse still reaches the user (FR-015) rather than being dropped. */
  private lapseFailure(): PtyExitFailure {
    return this.launchReason
      ? { kind: 'agent-never-started', detail: this.launchReason }
      : { kind: 'agent-never-started' };
  }

  /**
   * The user opened a terminal after the connect budget lapsed (#556): that is the deliberate retry
   * 019 C8 leaves them, so it gets a fresh budget. The agent may have arrived late — a cold first
   * launch can outlast the budget — so the existing pipe is tried first, and only if nothing is
   * listening is the agent launched again. One relaunch per retry, never a loop: a lapse on its own
   * still relaunches nothing.
   */
  private retryAfterLapse(): void {
    this.connectLapsed = false;
    this.connectWithRetry(Date.now() + this.budgets.connectMs, () => this.launchAgent(true));
  }

  private connectWithRetry(deadline: number, onFirstMiss?: () => void): void {
    if (this.disposing) return;
    const sock = connect(resolveIpcAddress(this.pipeName));
    let connected = false;
    sock.setEncoding('utf8');
    sock.on('connect', () => {
      connected = true;
      this.socket = sock;
      // 082 FR-038: whatever the previous host left unfinished is not part of this one's first message.
      this.buffer = '';
      // First frame: hand the agent our pid so it self-terminates (reaping its
      // terminals) if we die without a clean pipe close (T134).
      sock.write(encodeLine({ op: 'hello', daemonPid: process.pid, secret: this.launchSecret }));
      if (this.programPaths) sock.write(encodeLine({ op: 'programs', paths: this.programPaths }));
      for (const queued of this.outbox) sock.write(queued.line);
      this.outbox.length = 0;
      // Only now is there an agent that could ack: start each pending key's readiness
      // budget FROM CONNECT (C7), never from start().
      for (const key of this.liveKeys) this.armReadyTimer(key);
    });
    sock.on('data', (chunk: string) => this.ingest(chunk));
    sock.on('close', () => {
      if (this.socket === sock) this.socket = null;
      this.buffer = '';
      if (this.disposing || !connected) return;
      // An ESTABLISHED agent connection dropped: the agent process died (crash /
      // external kill) while the daemon lives. Its ConPTYs are gone, so surface an
      // unexpected exit for every still-live terminal — otherwise those sessions
      // hang 'running' forever, the UI never reverts (FR-017/020) and the project
      // root lock is never released. Then relaunch the agent so future de-elevated
      // terminals can start rather than queueing into the outbox indefinitely.
      // A crashed agent's exit code is genuinely unknown: `null` ("exited (code —)") is
      // the honest render, so this caller keeps it (C28).
      this.logFailure('fatal', { kind: 'agent-stopped' });
      this.failAllLive({ kind: 'agent-stopped' }, null);
      this.launchAgent();
      this.connectWithRetry(Date.now() + this.budgets.connectMs);
    });
    sock.on('error', () => {
      // Agent not listening yet (ENOENT) or gone — retry until the deadline. A drop
      // of an already-connected socket is handled by 'close' above, not here.
      if (this.disposing || connected || this.socket) return;
      // A retry after a lapse found nobody on the pipe: only now launch again (#556).
      if (onFirstMiss) onFirstMiss();
      if (Date.now() < deadline) {
        // Never sleep past the deadline: the last attempt lands on it, so a lapse is reported at
        // its budget rather than up to one retry interval late (#723).
        const pause = Math.max(0, Math.min(CONNECT_RETRY_MS, deadline - Date.now()));
        this.retryTimer = setTimeout(() => this.connectWithRetry(deadline), pause);
        return;
      }
      // The budget has lapsed: the agent is never going to arrive (a de-elevated launch
      // that silently failed is the common cause — #94). Do NOT relaunch (C8): a launch
      // that never produced an agent indicates the shim, and retrying it just buries the
      // error in a loop. Instead surface it the way an agent-side start failure is
      // surfaced — output + a NON-ZERO exit — so the panel reverts with a visible message
      // (005 FR-019/FR-020) rather than believing it is running forever. The user's next
      // terminal is the deliberate retry, and gets a fresh launch (`retryAfterLapse`, #556).
      //
      // Recording the lapse is load-bearing, not bookkeeping: this host is constructed at
      // daemon BOOT, so the lapse usually fires when NO terminal exists — `failAllLive`
      // iterates nothing — and the terminal that suffers is the one opened a minute later.
      // `start()` reads this flag and retries for that terminal (#94, #556).
      this.connectLapsed = true;
      const lapse = this.lapseFailure();
      this.logFailure('fatal', lapse, `no connection within ${this.budgets.connectMs} ms`);
      this.failAllLive(lapse, 1);
    });
  }

  /** One record for one condition, whatever number of terminals it fails (066 FR-005). */
  private logFailure(level: LogLevel, failure: PtyExitFailure, context?: string): void {
    const text = terminalExitFailureText(failure.kind);
    const detail = [context, failure.detail].filter(Boolean).join('; ');
    this.log(level, `PTY agent: ${text}${detail ? ` (${detail})` : ''}`);
  }

  /** Fire an unexpected exit for every live terminal and forget them. */
  private failAllLive(failure: PtyExitFailure, code: number | null): void {
    for (const key of new Set([...this.liveKeys, ...this.dataCbs.keys(), ...this.exitCbs.keys()])) {
      this.failKey(key, failure, code);
    }
  }

  /**
   * Surface a failure on ONE terminal: a message in the terminal + an exit carrying the failure, then
   * forget it. The exit carries it because the panel reverts to its type form on this exit and the
   * terminal text goes with it — the notice is all that is left to say why (#555).
   */
  private failKey(key: number, failure: PtyExitFailure, code: number | null): void {
    const text = terminalExitFailureText(failure.kind);
    const line = failure.detail ? `${text}: ${failure.detail}` : text;
    this.dataCbs.get(key)?.forEach((cb) => cb(`\r\n[throng] ${line}\r\n`));
    this.exitCbs.get(key)?.forEach((cb) => cb({ code, failure }));
    this.forgetKey(key);
  }

  /** Arm a key's readiness budget, if the agent is connected and the key still needs one. */
  private armReadyTimer(key: number): void {
    if (this.disposing || !this.socket) return;
    if (this.readyTimers.has(key) || !this.liveKeys.has(key)) return;
    const timer = setTimeout(() => {
      this.readyTimers.delete(key);
      if (this.disposing || !this.liveKeys.has(key)) return;
      // The agent took the `start` and never acked `{ev:'started'}`. Fail THIS key only —
      // other terminals are unaffected. Readiness is the ack, never first output: a slow
      // shell that has printed nothing is still starting and must not be killed (FR-013).
      this.log('error', `PTY agent: terminal ${key}: ${terminalExitFailureText('terminal-never-started')} (no ack within ${this.budgets.readyMs} ms)`);
      this.failKey(key, { kind: 'terminal-never-started' }, 1);
    }, this.budgets.readyMs);
    this.readyTimers.set(key, timer);
  }

  /** A program the terminal host needed was not usable (082 FR-014d). */
  onProgramProblem(cb: (problem: { id: string; kind: 'notSet' | 'missing'; path?: string }) => void): void {
    this.problemCbs.push(cb);
  }

  /** Drop all per-terminal state for a key that has ended (avoids leaks + double-fire). */

  onShellStarted(handle: PtyHandle, cb: (osPid: number) => void): () => void {
    const known = this.osPids.get(handle.pid);
    if (known !== undefined) {
      cb(known);
      return () => undefined;
    }
    const set = this.startedCbs.get(handle.pid) ?? new Set();
    set.add(cb);
    this.startedCbs.set(handle.pid, set);
    return () => void set.delete(cb);
  }

  private forgetKey(key: number): void {
    this.startedCbs.delete(key);
    // 082 FR-036: nothing queued for a terminal that has ended, or failed, may reach a host that connects later.
    for (let i = this.outbox.length - 1; i >= 0; i -= 1) if (this.outbox[i]!.key === key) this.outbox.splice(i, 1);
    this.dataCbs.delete(key);
    this.exitCbs.delete(key);
    this.liveKeys.delete(key);
    this.osPids.delete(key);
    this.conhostPids.delete(key);
    this.shellStarts.delete(key);
    // A terminal that is gone has ended, whatever its in-flight end was still waiting for.
    for (const [reqId, waiter] of this.endWaiters) {
      if (waiter.key === key) {
        this.endWaiters.delete(reqId);
        waiter.settle(null);
      }
    }
    const timer = this.readyTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.readyTimers.delete(key);
    }
  }

  /** The confirmed external-program paths the agent starts helpers from (082 FR-015); resent on every connect. */
  private programPaths: Record<string, string | false> | null = null;

  setPrograms(paths: Readonly<Record<string, string | false>>): void {
    this.programPaths = { ...paths };
    if (this.socket) this.socket.write(encodeLine({ op: 'programs', paths: this.programPaths }));
  }

  /**
   * The launch was held back until the paths were known (082): launch now, and start a fresh connect budget if the old
   * one has lapsed. Does nothing while an agent is connected.
   */
  launchHeldAgent(): void {
    if (this.disposing || this.socket) return;
    this.launchAgent(true);
    if (this.connectLapsed) {
      this.connectLapsed = false;
      this.connectWithRetry(Date.now() + this.budgets.connectMs);
    }
  }

  private sendCmd(cmd: AgentCommand): void {
    const line = encodeLine(cmd);
    if (this.socket) {
      this.socket.write(line);
      return;
    }
    const key = 'key' in cmd ? cmd.key : null;
    // 082 FR-036: a keyed command for a terminal that is no longer live is dropped, never queued.
    if (key !== null && cmd.op !== 'start' && !this.liveKeys.has(key)) return;
    this.outbox.push({ key, line });
  }

  private ingest(chunk: string): void {
    this.buffer += chunk;
    let nl: number;
    while ((nl = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, nl);
      this.buffer = this.buffer.slice(nl + 1);
      if (!line) continue;
      try {
        this.onEvent(JSON.parse(line) as AgentEvent);
      } catch (error) {
        // A line the agent sent and the daemon cannot read is a protocol fault, not noise (066 FR-009).
        this.log('warn', `PTY agent: ignored a malformed line (${errorText(error)}): ${sensitive('line', line.slice(0, 200))}`);
      }
    }
  }

  private onEvent(ev: AgentEvent): void {
    switch (ev.ev) {
      case 'data':
        this.dataCbs.get(ev.key)?.forEach((cb) => cb(ev.data));
        break;
      case 'exit':
        this.exitCbs.get(ev.key)?.forEach((cb) => cb({ code: ev.code, signal: ev.signal }));
        this.forgetKey(ev.key); // ended: release its state so a later drop can't re-fire it
        break;
      case 'error':
        // A start failure in the agent — surface it as output + a non-zero exit so
        // the Panel reverts with a visible message (FR-019), never a silent blank.
        this.log('error', `PTY agent: terminal ${ev.key} failed to start: ${ev.message}`);
        this.failKey(ev.key, { kind: 'terminal-failed-to-start', detail: ev.message }, 1);
        break;
      case 'ended': {
        const waiter = this.endWaiters.get(ev.reqId);
        if (waiter) {
          this.endWaiters.delete(ev.reqId);
          waiter.settle(ev.ok ? null : new Error(ev.reason ?? 'the terminal agent could not end it'));
        }
        break;
      }
      case 'forceEnded': {
        const waiter = this.forceEndWaiters.get(ev.reqId);
        if (waiter) {
          this.forceEndWaiters.delete(ev.reqId);
          waiter(ev.survivors);
        }
        break;
      }
      case 'childpids': {
        // A FAILED probe is not "no children" (046): the waiter rejects with it rather than being
        // handed an idle-looking empty list, and the caller counts the terminal busy.
        const waiter = this.childpidWaiters.get(ev.reqId);
        if (waiter) {
          this.childpidWaiters.delete(ev.reqId);
          waiter(ev.failed ? new Error(`the PTY agent could not read child processes for terminal ${ev.key}`) : ev.pids);
        }
        break;
      }
      case 'childprocs': {
        if (ev.shellStartedAt !== undefined && this.liveKeys.has(ev.key)) this.shellStarts.set(ev.key, ev.shellStartedAt);
        const waiter = this.childprocWaiters.get(ev.reqId);
        if (waiter) {
          this.childprocWaiters.delete(ev.reqId);
          waiter(ev.procs);
        }
        break;
      }
      case 'attachedprocs': {
        const waiter = this.attachedWaiters.get(ev.reqId);
        if (waiter) {
          this.attachedWaiters.delete(ev.reqId);
          waiter(ev.failed ? new Error('the PTY agent could not read attached processes') : ev.byKey);
        }
        break;
      }
      case 'cwds': {
        const waiter = this.cwdWaiters.get(ev.reqId);
        if (waiter) {
          this.cwdWaiters.delete(ev.reqId);
          waiter(ev.byKey);
        }
        break;
      }
      case 'programProblem':
        for (const cb of this.problemCbs) cb({ id: ev.id, kind: ev.kind, ...(ev.path !== undefined ? { path: ev.path } : {}) });
        break;
      case 'conhost':
        if (this.liveKeys.has(ev.key) && typeof ev.pid === 'number') this.conhostPids.set(ev.key, ev.pid);
        break;
      case 'started': {
        // The readiness ack (pty-agent-protocol.ts:26): the agent's ConPTY is spawned.
        // Whatever the shell does next — including printing nothing for a long time —
        // is no longer this budget's business.
        if (typeof ev.pid === 'number') {
          this.osPids.set(ev.key, ev.pid);
          for (const cb of this.startedCbs.get(ev.key) ?? []) cb(ev.pid);
        }
        const timer = this.readyTimers.get(ev.key);
        if (timer) {
          clearTimeout(timer);
          this.readyTimers.delete(ev.key);
        }
        break;
      }
      case 'ready':
        this.agentOsPid = typeof ev.pid === 'number' ? ev.pid : null;
        break;
    }
  }

  /** 055 R5 — handles here are keys; the OS pid is known once the agent acks the start. */
  rosterEntries(): PtyRosterEntry[] {
    return [...this.liveKeys].map((key) => ({
      handlePid: key,
      osPid: this.osPids.get(key) ?? null,
      conhostPid: this.conhostPids.get(key) ?? null,
      ...(this.shellStarts.has(key) ? { osStartedAt: this.shellStarts.get(key)! } : {}),
    }));
  }

  /** 055 R5 — the agent process's pid, or null while none is connected. */
  agentPid(): number | null {
    return this.agentOsPid;
  }

  start(opts: PtyStartOptions): PtyHandle {
    const key = this.nextKey++;
    this.liveKeys.add(key);
    // The connect budget already lapsed, so nothing is trying to reach an agent. Queueing this start
    // into the outbox and waiting was the hang (#94); failing it at once made the lapse permanent for
    // the daemon's life (#556), however late the agent arrived. This start is the user retrying
    // deliberately (019 C8), so it gets a fresh connect budget: it is queued below like any other,
    // and if the retry lapses too, the lapse fails it with the same message and non-zero exit —
    // asynchronously, so its caller has registered `onData`/`onExit` by then (terminal-service.ts).
    if (this.connectLapsed) this.retryAfterLapse();
    this.sendCmd({
      op: 'start',
      key,
      file: opts.file,
      args: opts.args,
      ...(opts.commandLine !== undefined ? { commandLine: opts.commandLine } : {}),
      cwd: opts.cwd,
      cols: opts.cols,
      rows: opts.rows,
      env: opts.env,
    });
    // Already connected? Then the agent exists now and the readiness clock starts now.
    // Otherwise 'connect' arms it — before connect there is nothing that could ack (C7).
    this.armReadyTimer(key);
    return { pid: key };
  }

  write(handle: PtyHandle, data: string): void {
    this.sendCmd({ op: 'write', key: handle.pid, data });
  }

  resize(handle: PtyHandle, cols: number, rows: number): void {
    this.sendCmd({ op: 'resize', key: handle.pid, cols, rows });
  }

  /**
   * 051 — the agent ends the terminal with its own host and answers `ended`. Rejects with the
   * agent's reason, or by itself one second past the limit if the agent never answers (the agent's
   * own limit fires first, so a missing answer means the agent is wedged or gone).
   */
  end(handle: PtyHandle, timeoutMs: number): Promise<void> {
    const key = handle.pid;
    if (!this.liveKeys.has(key)) return Promise.resolve();
    const existing = this.endings.get(key);
    if (existing) return existing;
    const reqId = this.endReqId++;
    const ending = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.endWaiters.delete(reqId);
        reject(new Error(`the terminal agent did not answer within ${Math.round((timeoutMs + 1000) / 1000)} seconds`));
      }, timeoutMs + 1000);
      timer.unref?.();
      this.endWaiters.set(reqId, {
        key,
        settle: (outcome) => {
          clearTimeout(timer);
          if (outcome) reject(outcome);
          else resolve();
        },
      });
      this.sendCmd({ op: 'end', key, reqId, timeoutMs });
    });
    this.endings.set(key, ending);
    const clear = (): void => {
      if (this.endings.get(key) === ending) this.endings.delete(key);
    };
    ending.then(clear, clear);
    return ending;
  }

  /** 051 FR-015a — escalation in the agent; no answer in time resolves with no survivors. */
  forceEnd(handle: PtyHandle, timeoutMs: number): Promise<{ survivors: ProcessSurvivor[] }> {
    const reqId = this.endReqId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.forceEndWaiters.delete(reqId);
        console.warn(`[terminal] the terminal agent did not report a forced end of terminal ${handle.pid}`);
        resolve({ survivors: [] });
      }, timeoutMs + 1000);
      timer.unref?.();
      this.forceEndWaiters.set(reqId, (survivors) => {
        clearTimeout(timer);
        resolve({ survivors });
      });
      this.sendCmd({ op: 'forceEnd', key: handle.pid, reqId, timeoutMs });
    });
  }

  onData(handle: PtyHandle, cb: (chunk: string) => void): () => void {
    const set = this.dataCbs.get(handle.pid) ?? new Set();
    set.add(cb);
    this.dataCbs.set(handle.pid, set);
    return () => set.delete(cb);
  }

  onExit(handle: PtyHandle, cb: (e: PtyExit) => void): () => void {
    const set = this.exitCbs.get(handle.pid) ?? new Set();
    set.add(cb);
    this.exitCbs.set(handle.pid, set);
    return () => set.delete(cb);
  }

  /**
   * 046 (Unload): the agent's CURRENT answer, awaited. Rejects when the agent does not answer in
   * time (wedged, gone, or the terminal already ended), and the caller treats that as busy.
   */
  probeChildPids(handle: PtyHandle): Promise<number[]> {
    const reqId = this.childpidReqId++;
    return new Promise<number[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.childpidWaiters.delete(reqId);
        reject(new Error(`the PTY agent did not report child processes for terminal ${handle.pid}`));
      }, TERMINAL_END_TIMEOUT_MS);
      timer.unref?.();
      this.childpidWaiters.set(reqId, (answer) => {
        clearTimeout(timer);
        if (answer instanceof Error) reject(answer);
        else resolve(answer);
      });
      this.sendCmd({ op: 'childpids', key: handle.pid, reqId });
    });
  }

  /**
   * 025 FR-022. Resolves to `[]` if the agent does not answer within the timeout, so a wedged
   * agent leaves the last known command in place rather than clearing it (FR-019e) and never
   * stalls the poll.
   */
  async listChildProcesses(handle: PtyHandle): Promise<ChildProcess[]> {
    const reqId = this.childprocReqId++;
    return new Promise<ChildProcess[]>((resolve) => {
      const done = (procs: ChildProcess[]): void => {
        clearTimeout(timer);
        resolve(procs);
      };
      const timer = setTimeout(() => {
        this.childprocWaiters.delete(reqId);
        resolve([]);
      }, TERMINAL_END_TIMEOUT_MS);
      timer.unref?.();
      this.childprocWaiters.set(reqId, done);
      this.sendCmd({ op: 'childprocs', key: handle.pid, reqId });
    });
  }

  /** What the agent last reported with this terminal's children; `undefined` until then, or from a host that cannot say. */
  shellStartedAt(handle: PtyHandle): Promise<number | undefined> {
    return Promise.resolve(this.shellStarts.get(handle.pid));
  }

  /**
   * 051 FR-040/FR-041 — the agent's terminals in one request. Rejects when the agent reports a
   * failure or does not answer in time: unknown, never "nothing attached" (FR-042).
   */
  listAttachedProcesses(handles: readonly PtyHandle[]): Promise<Map<number, ChildProcess[]>> {
    const reqId = this.childprocReqId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.attachedWaiters.delete(reqId);
        reject(new Error('the PTY agent did not report attached processes'));
      }, TERMINAL_END_TIMEOUT_MS);
      timer.unref?.();
      this.attachedWaiters.set(reqId, (answer) => {
        clearTimeout(timer);
        if (answer instanceof Error) return reject(answer);
        resolve(new Map(Object.entries(answer).map(([key, procs]) => [Number(key), procs])));
      });
      this.sendCmd({ op: 'attachedprocs', keys: handles.map((h) => h.pid), reqId });
    });
  }

  /**
   * 012 / 053 FR-001 — the shells' working directories, which only the agent can read: the daemon knows its
   * terminals by key, not by OS pid. An agent that does not answer in time reads as nothing known, never as an error.
   */
  readCwds(handles: readonly PtyHandle[]): Promise<Map<number, string>> {
    const reqId = this.childprocReqId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.cwdWaiters.delete(reqId);
        resolve(new Map());
      }, TERMINAL_END_TIMEOUT_MS);
      timer.unref?.();
      this.cwdWaiters.set(reqId, (byKey) => {
        clearTimeout(timer);
        resolve(new Map(Object.entries(byKey).map(([key, dir]) => [Number(key), dir])));
      });
      this.sendCmd({ op: 'cwds', keys: handles.map((h) => h.pid), reqId });
    });
  }

  /**
   * Disconnect from the agent (daemon shutdown); the agent ends its terminals — escalating any that
   * resist (051 FR-015a) — and exits on close. The daemon has already ended this host's terminals
   * through `end`, so there is nothing left here to wait for.
   */
  async dispose(): Promise<void> {
    this.disposing = true; // suppress fail-all + relaunch on this deliberate close
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
    for (const timer of this.readyTimers.values()) clearTimeout(timer);
    this.readyTimers.clear();
    try {
      this.socket?.end();
    } catch (error) {
      logExpected('PtyAgentHost.dispose', 'the agent pipe may already be closed when the daemon shuts down', error);
    }
  }
}
