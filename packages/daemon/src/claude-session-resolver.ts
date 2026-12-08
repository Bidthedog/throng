import { access, readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  isClaudeCodeProcess,
  logExpected,
  splitWindowsCommandLine,
  type ClaudeSessionMiss,
  type ClaudeSessionProcess,
  type IClaudeSessionResolver,
  type IProcessIdentity,
  type OsName,
} from '@throng/core';

/** How far Claude Code's own recorded start (epoch ms) may sit from the process table's where the OS has no tick marker (Windows): generous for Claude's startup, far below a pid-reuse gap. */
const START_TOLERANCE_MS = 15_000;

/** Identities are cached per pid and start time; a long-lived daemon sees many processes, so the cache is bounded. */
const MAX_CACHED_IDENTITIES = 256;

/** Claude Code's session ids are UUIDs; anything else is never put into a command line. */
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** A background job's short id, as Claude Code writes it in `parkedJobId` and `jobId`. */
const JOB_ID = /^[0-9a-f]{8,}$/i;

/** A process record's file name; the `<pid>.<hash>.key` files beside them are never opened. */
const RECORD_FILE = /^\d+\.json$/;

export interface ClaudeSessionResolverDeps {
  /** Claude Code's config dir: `CLAUDE_CONFIG_DIR`, else the home folder's `.claude`. */
  readonly configDir: string;
  readonly os: OsName;
  readonly identity: IProcessIdentity;
  /** Bound on one whole `resolve` call. */
  readonly timeoutMs: number;
  readonly readFile?: (path: string) => Promise<string>;
  readonly readDir?: (path: string) => Promise<readonly string[]>;
  /** Whether a file exists; used for a session's transcript, which is never opened. */
  readonly exists?: (path: string) => Promise<boolean>;
}

type Identity = { marker: string | undefined };
type Outcome = { sessionId: string; argv: readonly string[] } | { none: ClaudeSessionMiss };

/** The config dir Claude Code uses for this process environment (068 FR-049). */
export function claudeConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  const set = env.CLAUDE_CONFIG_DIR;
  return set !== undefined && set !== '' ? set : join(homedir(), '.claude');
}

/**
 * Finds the running Claude Code session behind a terminal's foreground process (068 FR-043).
 *
 * Reads only `sessions/<pid>.json`'s `pid`, `sessionId` and `procStart` (FR-049), plus
 * `parkedJobId` and, when that is set, the `kind`, `jobId` and `sessionId` of the other records in
 * `sessions/` to follow a background fork or an agent view's session (#826) — never a `.key` file,
 * never a conversation. The process's start marker is cached by pid and start time because it cannot
 * change; its argv and the record are read afresh each call because Claude Code rewrites both in
 * place (FR-044, #826). It only reads, so a terminal that is
 * still running is never touched (Principle III).
 */
export class ClaudeSessionResolver implements IClaudeSessionResolver {
  private readonly identities = new Map<string, Promise<Identity>>();
  private readonly read: (path: string) => Promise<string>;
  private readonly list: (path: string) => Promise<readonly string[]>;
  private readonly exists: (path: string) => Promise<boolean>;

  /** How many process identities are held (a test seam for the bound). */
  get cachedIdentityCount(): number {
    return this.identities.size;
  }

  constructor(private readonly deps: ClaudeSessionResolverDeps) {
    this.read = deps.readFile ?? ((path) => readFile(path, 'utf8'));
    this.list = deps.readDir ?? ((path) => readdir(path));
    this.exists =
      deps.exists ??
      ((path) =>
        access(path).then(
          () => true,
          () => false,
        ));
  }

  async resolve(foreground: ClaudeSessionProcess, descendants: readonly ClaudeSessionProcess[], title?: string): Promise<Outcome> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<Outcome>((resolve) => {
      timer = setTimeout(() => resolve({ none: 'timeout' }), this.deps.timeoutMs);
      timer.unref();
    });
    try {
      return await Promise.race([this.resolveWithin(foreground, descendants, title), timeout]);
    } catch (error) {
      logExpected('claude-session-resolver: resolve', 'a process can exit mid-read; no session is reported and the plain command is kept', error);
      return { none: 'unreadable' };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async resolveWithin(foreground: ClaudeSessionProcess, descendants: readonly ClaudeSessionProcess[], title: string | undefined): Promise<Outcome> {
    const candidates = [foreground, ...descendants].filter(isClaudeCodeProcess);
    if (candidates.length === 0) return { none: 'not-claude' };
    let firstMiss: ClaudeSessionMiss | undefined;
    for (const candidate of candidates) {
      const outcome = await this.resolveOne(candidate, title);
      if ('sessionId' in outcome) return outcome;
      firstMiss ??= outcome.none;
    }
    return { none: firstMiss ?? 'no-record' };
  }

  private identityOf(proc: ClaudeSessionProcess): Promise<Identity> {
    const key = `${proc.pid}:${proc.startedAt}`;
    let known = this.identities.get(key);
    if (known !== undefined) {
      // Most recently used last, so the oldest entry is the one a full cache gives up.
      this.identities.delete(key);
      this.identities.set(key, known);
    } else {
      known = this.deps.identity.startMarker(proc.pid).then((marker) => ({ marker }));
      this.identities.set(key, known);
      while (this.identities.size > MAX_CACHED_IDENTITIES) {
        const oldest = this.identities.keys().next().value as string;
        this.identities.delete(oldest);
      }
      // A rejected read must not be cached.
      known.catch((error: unknown) => {
        this.identities.delete(key);
        logExpected('claude-session-resolver: read process identity', 'the process may have exited; the caller reports the miss', error);
      });
    }
    return known;
  }

  private async resolveOne(proc: ClaudeSessionProcess, title: string | undefined): Promise<Outcome> {
    // The start marker cannot change for a pid and start time, so it is cached; the argument vector can:
    // Claude Code rewrites its own (`--resume <id>` → `attach <job>` → `agents`), so it is read every time (#826).
    const [identity, liveArgv] = await Promise.all([this.identityOf(proc), this.deps.identity.argv(proc.pid)]);
    const argv = liveArgv ?? (this.deps.os === 'windows' ? splitWindowsCommandLine(proc.commandLine) : undefined);
    if (argv === undefined || argv.length === 0) return { none: 'unreadable' };

    let text: string;
    try {
      text = await this.read(join(this.deps.configDir, 'sessions', `${proc.pid}.json`));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return this.resolveAgentView(argv, title);
      logExpected('claude-session-resolver: read record', 'the record may be unreadable by this user; the plain command is kept', error);
      return { none: 'unreadable' };
    }

    let record: unknown;
    try {
      record = JSON.parse(text);
    } catch (error) {
      logExpected('claude-session-resolver: parse record', 'Claude Code may be mid-rewrite of its record; the plain command is kept', error);
      return { none: 'unreadable' };
    }
    if (typeof record !== 'object' || record === null) return { none: 'unreadable' };
    const { pid, sessionId, procStart, startedAt, parkedJobId, cwd } = record as Record<string, unknown>;
    if (typeof pid !== 'number' || typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) return { none: 'unreadable' };
    // Which field identifies the process depends on how the platform can say when it started: only the one used is required.
    const usesTicks = identity.marker !== undefined;
    if (usesTicks ? typeof procStart !== 'string' : typeof startedAt !== 'number') return { none: 'unreadable' };
    const sameStart = usesTicks ? procStart === identity.marker : Math.abs((startedAt as number) - proc.startedAt) <= START_TOLERANCE_MS;
    if (pid !== proc.pid || !sameStart) return { none: 'mismatch' };
    const forked =
      typeof parkedJobId === 'string' && JOB_ID.test(parkedJobId) ? await this.backgroundSession((r) => r.jobId === parkedJobId) : undefined;
    if (forked !== undefined) return { sessionId: forked, argv };
    // A fresh `claude`, or `claude --resume`'s picker, records a session nothing has been said in: it has no
    // transcript, and resuming it fails with "No conversation found" (#826). A record without a folder is not checked.
    if (typeof cwd === 'string' && !(await this.hasConversation(cwd, sessionId))) return { none: 'no-conversation' };
    return { sessionId, argv };
  }

  /**
   * Whether Claude Code holds a transcript for `sessionId`: `projects/<folder>/<id>.jsonl`, where the
   * folder is the session's working directory with every character but a letter or digit made `-`.
   * Any other project folder is looked in too, in case that naming differs. The file is never opened.
   */
  private async hasConversation(cwd: string, sessionId: string): Promise<boolean> {
    const projects = join(this.deps.configDir, 'projects');
    const file = `${sessionId}.jsonl`;
    if (await this.exists(join(projects, cwd.replace(/[^a-zA-Z0-9]/g, '-'), file))) return true;
    let folders: readonly string[];
    try {
      folders = await this.list(projects);
    } catch (error) {
      logExpected('claude-session-resolver: list projects', 'with no projects folder there is no conversation to resume', error);
      return false;
    }
    for (const folder of folders) if (await this.exists(join(projects, folder, file))) return true;
    return false;
  }

  /**
   * Claude Code's agent view, which writes no record of its own (#826). `claude --resume <id>` of a
   * session a background job is running turns the process into `claude attach <job>`; stepping back
   * to the list turns it into `claude agents`, and opening a session from the list leaves it so. The
   * attached job names its session; on the list, only the terminal title does: the open session's
   * name, or `claude agents` with no session open. The resume command keeps only the executable,
   * since `attach` and `agents` are subcommands `--resume` cannot sit beside.
   */
  private async resolveAgentView(argv: readonly string[], title: string | undefined): Promise<Outcome> {
    const [executable, subcommand, target] = argv;
    if (executable === undefined || (subcommand !== 'attach' && subcommand !== 'agents')) return { none: 'no-record' };
    // The title is where the user is now: an attached view keeps its `attach <job>` command line after
    // the user moves to the list or into another session from it.
    const shown = readAgentViewTitle(title);
    if (shown.list) return { none: 'agent-list' };
    if (shown.name !== undefined) {
      const named = await this.backgroundSession((r) => isNamed(r, shown.name as string));
      if (named !== undefined) return { sessionId: named, argv: [executable] };
    }
    // A title that names no session (a new session shows its prompt until Claude Code names it) is not the list.
    if (subcommand === 'agents') return { none: shown.name === undefined ? 'agent-list' : 'no-record' };
    if (target === undefined || !(JOB_ID.test(target) || SESSION_ID.test(target))) return { none: 'no-record' };
    const attached = await this.backgroundSession((r) => r.jobId === target || r.sessionId === target);
    return attached === undefined ? { none: 'no-record' } : { sessionId: attached, argv: [executable] };
  }

  /**
   * The session of the first background record `matches` accepts (#826). With Claude Code's
   * background sessions, resuming a session forks the conversation into a new one, run by a
   * background process outside the panel's tree. The panel's record keeps the id it was resumed with
   * and names the fork only as `parkedJobId`; the fork's own record carries the same id as `jobId`.
   * Undefined when no record matches, so the caller keeps what it had.
   */
  private async backgroundSession(matches: (record: Record<string, unknown>) => boolean): Promise<string | undefined> {
    const dir = join(this.deps.configDir, 'sessions');
    let names: readonly string[];
    try {
      names = await this.list(dir);
    } catch (error) {
      logExpected('claude-session-resolver: list records', 'the panel session is kept when the records cannot be listed', error);
      return undefined;
    }
    for (const name of names) {
      if (!RECORD_FILE.test(name)) continue;
      let record: unknown;
      try {
        record = JSON.parse(await this.read(join(dir, name)));
      } catch (error) {
        logExpected('claude-session-resolver: read job record', 'a record can vanish or be mid-rewrite; it is skipped', error);
        continue;
      }
      if (typeof record !== 'object' || record === null) continue;
      const fields = record as Record<string, unknown>;
      const { kind, sessionId } = fields;
      if (kind !== 'bg' || typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) continue;
      if (matches(fields)) return sessionId;
    }
    return undefined;
  }
}

/** The agent view's own title, with or without a status before it (`3 awaiting input · claude agents`). */
const AGENT_LIST_TITLE = /(^|·\s*)claude agents$/;

/**
 * Whether a background record goes by `name`. A new session is named after its job id until Claude
 * Code names it, and keeps earlier names in `formerNames`, so a title a moment behind still matches.
 */
function isNamed(record: Record<string, unknown>, name: string): boolean {
  if (record.name === name || record.jobId === name) return true;
  const former = record.formerNames;
  return Array.isArray(former) && former.some((f) => typeof f === 'object' && f !== null && (f as { name?: unknown }).name === name);
}

/**
 * What a Claude Code agent view's title says it shows: the list, a session's name, or nothing (an
 * empty title). A leading status glyph (`✳ name`) is not part of the name.
 */
function readAgentViewTitle(title: string | undefined): { list: boolean; name?: string } {
  const text = title?.trim().replace(/^[^\p{L}\p{N}]+\s+/u, '') ?? '';
  if (text === '') return { list: false };
  return AGENT_LIST_TITLE.test(text) ? { list: true } : { list: false, name: text };
}
