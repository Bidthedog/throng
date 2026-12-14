/**
 * TransferService — the ONE engine every paste and every drag runs through (050, research R2, R4, R7).
 *
 * ══ WHY A SECOND SERVICE BESIDE FilesService ══
 *
 * `FilesService` resolves everything against ONE root, so a source in another project is unreachable
 * through it by construction. A cross-project paste needs sources from any root and a target in the
 * active one, both checked on real paths (FR-010) — and progress, cancel, queueing, clash prompts and
 * roll back all need state that outlives one IPC call. So a paste is a JOB over ABSOLUTE paths, held
 * here, and run inside `FilesService.exclusive` so file operations stay one queue (FR-019e).
 *
 * ══ THE JOURNAL ══
 *
 * Every change a job makes is written down as it happens — copies placed, items moved, items replaced.
 * The result (`placed`), the undo entry, the move bracket's close and roll back are all built from it,
 * never from the request: a half-finished job reports what it DID (FR-023, 019 FR-001).
 */
import { createHash, randomUUID } from 'node:crypto';
import { basename, dirname, join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  PROGRESS_MIN_BYTES,
  PROGRESS_WORK_MS,
  clashKind,
  classifyTopLevel,
  isWithinRoot,
  keepBothName,
  landingPlan,
  logCaught,
  logExpected,
  newerOf,
  parseFileOpStack,
  trashTerm,
  plannedMoves,
  validateFileOp,
  type FailureCause,
  type ClashChoice,
  type ClashSide,
  type ClashAnswer,
  type ClashQuestion,
  type ClipboardItem,
  type FileClipboard,
  type FileOpUndoEntry,
  type PlacedItem,
  type UndoRefusal,
  type Holder,
  type IFileSystem,
  type Landing,
  type TransferFailure,
  type TransferJobState,
  type TransferProgress,
  type TransferResult,
} from '@throng/core';
import { entryRealPath, failure, holdsTheAnswer, type MovePair } from './files-service.js';

export type TransferMode = 'cut' | 'copy';
export type TransferKind = 'paste' | 'drag';

/** What the engine needs from `FilesService` (050 T013): its queue, its bracket, its root, its holders. */
export interface TransferFiles {
  exclusive<T>(op: () => Promise<T>): Promise<T>;
  beginMoveBracket(absPaths: readonly string[]): void;
  endMoveBracket(moves: readonly MovePair[]): void;
  activeRoot(): string | null;
  holderFor(absPath: string, reportingWindowId?: number): Promise<Holder | undefined>;
}

/** Pushes to the window that owns a job (contracts/transfer-ipc §2). */
export interface TransferEvents {
  progress(windowId: number, progress: TransferProgress): void;
  /** False when the owner window is gone, which answers Keep finished (R9). */
  cancelChoice(windowId: number, jobId: string): boolean | void;
  done(windowId: number, result: TransferResult): void;
}

/** Asks the owner window about one clash and waits for the answer (R9). */
export interface ClashAsker {
  ask(windowId: number, question: ClashQuestion): Promise<ClashAnswer>;
}

export interface TransferDeps {
  fs: IFileSystem;
  files: TransferFiles;
  /** Every project, fresh — sources may come from any of their roots (FR-010). */
  projects: () => Promise<readonly { id: string; rootFolder: string }[]>;
  events: TransferEvents;
  clash: ClashAsker;
  /** The application clipboard: a cut paste leaves on it what did not move (R7). */
  clipboard?: { afterRun(snapshot: FileClipboard, notMoved: readonly ClipboardItem[]): void };
  /** `explorer.replaceMode`, read live (FR-018f). Absent = the default, `recycle`. */
  replaceMode?: () => 'recycle' | 'permanent';
  /**
   * The least time between two progress events that only move the bytes (FR-039, R23): a large file
   * reports every chunk, and the window needs a bar, not an event per 64 KB. A state change is never held
   * back. 0 sends every byte report. Default {@link BYTES_TICK_MS}.
   */
  progressTickMs?: number;
  /** How much of its own work a paste spends before its progress shows (FR-031). Default {@link PROGRESS_WORK_MS}; a test shortens it. */
  progressWorkMs?: number;
  now?: () => number;
  newId?: () => string;
}

type JournalOp =
  /** A copy this job created. `undoable: false` = left out of the undo entry. */
  | { op: 'placed'; from: string; to: string; undoable: boolean; items: PlacedItem[] }
  /** An item this job moved. */
  | { op: 'moved'; from: string; to: string; undoable: boolean }
  /** An existing item a Replace disposed of; `trashedAt` null = deleted permanently (FR-018f). */
  | { op: 'replaced'; path: string; trashedAt: number | null; kind: 'file' | 'folder' }
  /** A cut merge's source folder, removed once empty (R4). */
  | { op: 'removedDir'; path: string }
  /** A folder this job created to keep a selection's structure (FR-033, R16). */
  | { op: 'createdDir'; path: string };

/** Cancel, from the progress control or the clash prompt: the run stops before the next change. */
class JobCancelled extends Error {
  constructor() {
    super('The paste was cancelled.');
    this.name = 'AbortError';
  }
}

interface Job {
  id: string;
  kind: TransferKind;
  mode: TransferMode;
  sources: readonly string[];
  targetDir: string;
  /**
   * Where each item lands, from the core rule (FR-033, R16). Provisional until the job runs and knows
   * which items are inside a project — see {@link TransferService.planFor}.
   */
  plan: readonly Landing[];
  ownerWindowId: number;
  snapshot: FileClipboard;
  state: TransferJobState;
  done: number;
  current: string | null;
  controller: AbortController;
  /** "Apply to all remaining clashes" — this job only (Key Entities *Clash decision*). */
  decisionAll?: ClashChoice;
  /** Set while the job waits for Keep finished / Roll back. */
  choose?: (choice: 'keep' | 'rollback') => void;
  /** Set by {@link TransferService.cancelAll}: the cancel choice is already made. */
  presetChoice?: 'keep' | 'rollback';
  journal: JournalOp[];
  failures: TransferFailure[];
  /** Top-level paths something landed at, in order (FR-025b). */
  placedTop: string[];
  /** Top-level sources that left in full (a cut) — what the clipboard lets go of. */
  movedTop: Set<string>;
  sourceProjectId: string;
  targetProjectId: string;
  /** The root the target was confined to when the job started: switching project mid-job changes nothing here. */
  confineRoot?: string;
  /** 067: the sources come from outside every project. */
  external: boolean;
  /** Bytes the items to paste hold, summed once the plan is known (R14) — 0 until then. */
  bytes: number;
  /** Each planned top-level item's bytes and files, from that sizing (R23). */
  sizes: Map<string, Measure>;
  /** Bytes copied (or, for a rename, landed) so far, and the total once sized (FR-039, R23). */
  bytesDone: number;
  bytesTotal: number | null;
  /** Files landed, skipped or failed so far, and the total once sized — "N of M files" (FR-039). */
  filesDone: number;
  filesTotal: number | null;
  /** When the last progress event went, and the held-back bytes-only event, if one is pending. */
  lastEmit: number;
  bytesTimer?: ReturnType<typeof setTimeout>;
  /** Whether progress shows — once true for a job, it stays true (FR-031). */
  display: boolean;
  /** The work clock (R14): ms of the job's own work so far, and when the running stretch began. */
  workMs: number;
  workSince: number | null;
  workTimer?: ReturnType<typeof setTimeout>;
  result: Promise<TransferResult>;
  resolve: (r: TransferResult) => void;
}

/** What a job resolves before it changes anything. */
interface Context {
  roots: { id: string; real: string }[];
  targetReal: string;
}

const NOT_IN_PROJECT = 'is not inside a project.';

/** What an item holds, for progress (R23, FR-039). */
interface Measure {
  bytes: number;
  files: number;
}

const NOTHING: Measure = { bytes: 0, files: 0 };

/** The default least gap between two bytes-only progress events (R23): ten a second fills a bar smoothly. */
export const BYTES_TICK_MS = 100;

export type ApplyUndoResult =
  | { ok: true; entry?: FileOpUndoEntry }
  | { error: string; cause?: FailureCause; refusal?: UndoRefusal };

/** A step an undo or redo took, with the step that reverses it. */
interface TakenStep {
  item: string;
  reverse: () => Promise<void>;
}

/** Every path an entry names — each must be inside some project root before it is applied. */
function undoPaths(entry: FileOpUndoEntry): string[] {
  switch (entry.kind) {
    case 'move':
      return [...entry.items.flatMap((i) => [i.from, i.to]), ...(entry.createdDirs ?? [])];
    case 'rename':
      return [entry.from, entry.to];
    case 'paste':
      return [
        ...[...entry.moved, ...entry.copied].flatMap((i) => [i.from, i.to]),
        ...entry.replaced.map((r) => r.path),
        ...(entry.createdDirs ?? []),
      ];
    case 'delete':
      return entry.items.map((i) => i.originalPath);
    case 'notUndoable':
      return [];
  }
}

/** A file of this size or less is compared by content as well as by size and time (082 FR-081). */
const HASH_MAX_BYTES = 1024 * 1024;

/**
 * The most characters an undo entry may take. The daemon refuses a request line over a million, and an entry is
 * saved in more than one stack with the rest of a stack beside it, so one entry stays well under that.
 */
const UNDO_ENTRY_MAX_CHARS = 250_000;

/** A pasted tree of more entries than this is recorded as a count and a digest, not entry by entry (082 FR-081). */
const PLACED_DETAIL_MAX = 100;

function hashOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function errnoOf(e: unknown): string | undefined {
  return e instanceof Error ? (e as NodeJS.ErrnoException).code : undefined;
}

export class TransferService {
  private readonly queue: Job[] = [];

  private idleWaiters: (() => void)[] = [];

  private readonly now: () => number;

  private readonly newId: () => string;

  constructor(private readonly deps: TransferDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? randomUUID;
  }

  /**
   * Paste the clipboard as it is NOW into `targetDir` (absolute). Returns at once with the job id; the
   * result follows on `done` (and on the returned promise). The snapshot is taken here, at the request,
   * not when the job reaches the front of the queue (FR-019d).
   */
  paste(
    ownerWindowId: number,
    targetDir: string,
    snapshot: NonNullable<FileClipboard>,
  ): { jobId: string; result: Promise<TransferResult> } {
    const job = this.enqueue('paste', snapshot.mode, snapshot.items.map((i) => i.absPath), targetDir, ownerWindowId, snapshot);
    return { jobId: job.id, result: job.result };
  }

  /**
   * Files arriving from outside throng (067 FR-002, FR-004): a paste whose sources need belong to no project, and
   * whose copy is undoable too (FR-009). The target is confined as any paste's is (FR-007).
   */
  inbound(
    ownerWindowId: number,
    sources: readonly string[],
    targetDir: string,
    mode: TransferMode,
  ): { jobId: string; result: Promise<TransferResult> } {
    const job = this.enqueue('paste', mode, sources, targetDir, ownerWindowId, null, true);
    return { jobId: job.id, result: job.result };
  }

  /** A drag: the same engine, no progress and no cancel (FR-019e). Resolves when the job ends. */
  drop(ownerWindowId: number, sources: readonly string[], targetDir: string, mode: TransferMode): Promise<TransferResult> {
    return this.enqueue('drag', mode, sources, targetDir, ownerWindowId, null).result;
  }

  private enqueue(
    kind: TransferKind,
    mode: TransferMode,
    sources: readonly string[],
    targetDir: string,
    ownerWindowId: number,
    snapshot: FileClipboard,
    external = false,
  ): Job {
    let resolve!: (r: TransferResult) => void;
    const result = new Promise<TransferResult>((r) => {
      resolve = r;
    });
    const job: Job = {
      id: this.newId(),
      kind,
      mode,
      sources: [...sources],
      targetDir,
      plan: landingPlan(sources, targetDir),
      ownerWindowId,
      snapshot,
      external,
      state: 'queued',
      done: 0,
      current: null,
      controller: new AbortController(),
      journal: [],
      failures: [],
      placedTop: [],
      movedTop: new Set(),
      sourceProjectId: '',
      targetProjectId: '',
      bytes: 0,
      sizes: new Map(),
      bytesDone: 0,
      bytesTotal: null,
      filesDone: 0,
      filesTotal: null,
      lastEmit: 0,
      display: false,
      workMs: 0,
      workSince: null,
      result,
      resolve,
    };
    this.queue.push(job);
    if (this.queue.length > 1) {
      // A queued paste shows at once (FR-019d), and keeps showing once it runs (R14).
      job.display = true;
      this.emitProgress(job);
    }
    void this.deps.files.exclusive(() => this.run(job)).then(
      (r) => {
        if (r) this.finish(job, r);
      },
      (e: unknown) => this.finish(job, this.resultOf(job, [this.jobFailure(job, (e as Error).message)])),
    );
    return job;
  }

  /**
   * Cancel a paste (contracts/transfer-ipc §2). Queued: it is removed and never runs — nothing to keep
   * or roll back, so nothing is asked (FR-019d). Running: the item in progress is aborted at once and
   * the job then waits for Keep finished or Roll back (FR-019a). A drag has no cancel (FR-019e).
   */
  cancel(jobId: string): void {
    const job = this.queue.find((j) => j.id === jobId);
    if (!job || job.kind !== 'paste') return;
    if (job.state === 'queued') {
      job.controller.abort();
      this.finish(job, { ...this.resultOf(job, []), outcome: 'kept' });
      return;
    }
    if (job.state === 'running') job.controller.abort();
  }

  /** The owner window's answer to the cancel choice (FR-019a). */
  finishCancel(jobId: string, choice: 'keep' | 'rollback'): void {
    const job = this.queue.find((j) => j.id === jobId);
    if (job?.state !== 'awaiting-cancel-choice') return;
    job.choose?.(choice);
  }

  /**
   * The owner window is gone: whatever it was being asked, the answer is the one that loses nothing
   * — Keep finished (R9).
   */
  /**
   * Apply a cross-project or `paste` undo entry (R10, contracts/transfer-ipc §2 `applyUndo`).
   *
   * Over absolute paths, each confined to SOME project root before anything changes, inside the one
   * file-operation queue, with every move inside the move bracket — so an editor follows an undone
   * move back across projects (US3 AS1). A stale entry is refused by the core `validate` rule with
   * nothing changed (024 FR-008, FR-021).
   *
   * A `paste` redo recycles the replaced items again, at a new time; the entry returned carries those
   * times, and the caller stores it in place of the old one so the next undo restores the right
   * Recycle Bin record.
   */
  applyUndo(entry: FileOpUndoEntry, direction: 'undo' | 'redo', windowId?: number): Promise<ApplyUndoResult> {
    return this.deps.files.exclusive(() => this.applyUndoNow(entry, direction, windowId));
  }

  private async applyUndoNow(entry: FileOpUndoEntry, direction: 'undo' | 'redo', windowId?: number): Promise<ApplyUndoResult> {
    const { fs } = this.deps;
    const valid = parseFileOpStack(JSON.stringify({ undo: [entry], redo: [] })).undo[0];
    if (!valid || (valid.kind !== 'move' && valid.kind !== 'rename' && valid.kind !== 'paste')) {
      return { error: 'This undo entry cannot be applied.' };
    }
    const paths = undoPaths(valid);
    const roots = await this.realRoots();
    // 067 FR-009: an inbound entry's sources are outside every project by definition; what landed is still confined.
    const outsideAllowed =
      valid.kind === 'paste' && valid.external ? new Set([...valid.moved, ...valid.copied].map((pair) => pair.from)) : new Set<string>();
    for (const p of paths) {
      if (outsideAllowed.has(p)) continue;
      if (!(await this.confined(roots, p))) return { error: `"${basename(p)}" ${NOT_IN_PROJECT}` };
    }
    const present = new Map<string, boolean>();
    for (const p of paths) present.set(p, await fs.exists(p));
    const verdict = validateFileOp(valid, direction, (p) => present.get(p) ?? false);
    if (!verdict.ok) return { error: verdict.reason };

    if (valid.kind === 'paste' && direction === 'undo') {
      const refused = await this.checkPasteUndo(valid);
      if (refused) return refused;
    }
    const moves = plannedMoves(valid, direction);
    const moved: MovePair[] = [];
    // Every step taken, with the step that reverses it: a failure part-way puts the world back (082 FR-084).
    const taken: TakenStep[] = [];
    if (moves.length > 0) this.deps.files.beginMoveBracket(moves.map((m) => m.from));
    let current: string | undefined;
    let trashing = false;
    // The folders the paste made to keep structure (R16): redo makes them again, parents first, before
    // anything lands in them; undo removes them last, children first, once empty.
    const createdDirs = valid.kind === 'rename' ? [] : (valid.createdDirs ?? []);
    const remakeDirs = async (): Promise<void> => {
      for (const d of createdDirs) {
        current = d;
        if (!(await fs.exists(d))) {
          await fs.mkdir(d);
          taken.push({ item: d, reverse: async () => void (await this.removeIfEmpty(d)) });
        }
      }
    };
    const removeDirs = async (): Promise<void> => {
      for (const d of [...createdDirs].reverse()) {
        current = d;
        const was = await fs.exists(d);
        // One the user has put something in since stays, and the undo still succeeded (R16).
        await this.removeIfEmpty(d);
        if (was && !(await fs.exists(d))) taken.push({ item: d, reverse: () => fs.mkdir(d) });
      }
    };
    const moveStep = async (m: MovePair): Promise<void> => {
      current = m.from;
      await this.moveBack(m.from, m.to);
      moved.push(m);
      taken.push({
        item: m.to,
        reverse: async () => {
          await this.moveBack(m.to, m.from);
          moved.splice(moved.indexOf(m), 1);
        },
      });
    };
    try {
      if (valid.kind !== 'paste') {
        if (direction === 'redo') await remakeDirs();
        for (const m of moves) await moveStep(m);
        if (direction === 'undo') await removeDirs();
        return { ok: true };
      }
      if (direction === 'undo') {
        for (const m of moves) await moveStep(m);
        // A copy goes to the bin, never to a permanent delete (082 FR-080, FR-082).
        for (const c of valid.copied) {
          current = c.to;
          trashing = true;
          await fs.trash(c.to);
          trashing = false;
          taken.push({ item: c.to, reverse: () => fs.restoreFromTrash(c.to, this.now()) });
        }
        for (const r of valid.replaced) {
          current = r.path;
          await fs.restoreFromTrash(r.path, r.trashedAt);
          taken.push({ item: r.path, reverse: () => fs.trash(r.path) });
        }
        await removeDirs();
        return { ok: true };
      }
      await remakeDirs();
      // Redo: the replaced items make way again, then everything lands as the paste first had it.
      const replaced: { path: string; trashedAt: number }[] = [];
      for (const r of valid.replaced) {
        current = r.path;
        await fs.trash(r.path);
        taken.push({ item: r.path, reverse: () => fs.restoreFromTrash(r.path, this.now()) });
        replaced.push({ path: r.path, trashedAt: this.now() });
      }
      for (const m of moves) await moveStep(m);
      const placed: PlacedItem[] = [];
      for (const c of valid.copied) {
        current = c.from;
        await this.copyOwn(new AbortController().signal, c.from, c.to);
        taken.push({ item: c.to, reverse: () => fs.delete(c.to) });
        placed.push(...(await this.snapshotPlaced(c.to)));
      }
      return { ok: true, entry: { ...valid, replaced, ...(valid.copied.length > 0 ? { placed } : {}) } };
    } catch (e) {
      logCaught('transfer-service: undo', e);
      const notBack = await this.putBack(taken);
      if (notBack.length > 0) {
        const names = notBack.map((n) => `"${n}"`).join(', ');
        return { error: `The ${direction} stopped part-way and could not put back ${names}.` };
      }
      if (trashing && current) {
        const item = basename(current);
        const refusal: UndoRefusal = { reason: 'trashUnavailable', item, dropped: false };
        return { error: `"${item}" could not be moved to the ${trashTerm()}, so nothing was undone.`, refusal };
      }
      const holder = holdsTheAnswer(e) && current ? await this.deps.files.holderFor(current, windowId) : undefined;
      const envelope = failure(e, 'lock', holder);
      return envelope.cause ? { error: envelope.error, cause: envelope.cause } : { error: envelope.error };
    } finally {
      // Closing the bracket is what tells every consumer, the unheld-layout walk included (052 R1).
      if (moves.length > 0) this.closeBracket(moved);
    }
  }

  /**
   * An undo of a paste changes nothing unless every copy is still what the paste placed and every replaced
   * item can still come back (082 FR-081, FR-083). Both refusals drop the entry, as no retry can succeed (FR-083a).
   */
  private async checkPasteUndo(entry: Extract<FileOpUndoEntry, { kind: 'paste' }>): Promise<ApplyUndoResult | null> {
    const refuse = (reason: UndoRefusal['reason'], item: string, error: string): ApplyUndoResult => ({
      error,
      refusal: { reason, item, dropped: true },
    });
    if (entry.copied.length > 0) {
      const legacy = entry.placed === undefined;
      const changed = legacy ? { name: basename(entry.copied[0]!.to), gained: false } : await this.firstChanged(entry.placed ?? []);
      if (changed !== null) {
        const { name } = changed;
        return refuse(
          'changed',
          name,
          legacy
            ? `"${name}" was pasted before throng kept a record of it, so the paste can no longer be undone.`
            : changed.gained
              ? `"${name}" gained an item after the paste, so the paste can no longer be undone.`
              : `"${name}" changed after the paste, so the paste can no longer be undone.`,
        );
      }
    }
    const { fs } = this.deps;
    for (const r of entry.replaced) {
      if (fs.canRestoreFromTrash && !(await fs.canRestoreFromTrash(r.path, r.trashedAt))) {
        const name = basename(r.path);
        return refuse('unrecoverable', name, `"${name}" is no longer in the ${trashTerm()}, so the paste can no longer be undone.`);
      }
    }
    return null;
  }

  /** Reverse every step taken, newest first. The names of the items that would not go back. */
  private async putBack(taken: readonly TakenStep[]): Promise<string[]> {
    const failed: string[] = [];
    for (const step of [...taken].reverse()) {
      try {
        await step.reverse();
      } catch (error) {
        logCaught('transfer-service: put back an undo step', error);
        failed.push(basename(step.item));
      }
    }
    return failed;
  }
  /**
   * Close the move bracket, isolated (FR-020, R27): what moved has moved, so a consumer that throws must
   * never turn a landed undo — or a landed paste — into a reported failure, which would leave the undo
   * stacks behind the disk and make the next undo refuse with "no longer there".
   */
  private closeBracket(moves: readonly MovePair[]): void {
    try {
      this.deps.files.endMoveBracket(moves);
    } catch (err) {
      console.error('[transfer] closing the move bracket threw:', err);
    }
  }

  /** Does each path exist? False for any path outside every project root (contracts/transfer-ipc §2). */
  async exists(absPaths: readonly string[]): Promise<boolean[]> {
    const roots = await this.realRoots();
    const out: boolean[] = [];
    for (const p of absPaths) {
      out.push((await this.deps.fs.exists(p)) && (await this.confined(roots, p)));
    }
    return out;
  }

  private async realRoots(): Promise<string[]> {
    const out: string[] = [];
    for (const p of await this.deps.projects()) {
      try {
        out.push(await this.deps.fs.realpath(p.rootFolder));
      } catch (error) {
        logExpected('transfer-service: resolve project root', 'a project whose root is gone confines nothing', error);
      }
    }
    return out;
  }

  /**
   * Is `path` strictly inside some project root, on real paths (004 FR-037)? A path that does not
   * exist yet is judged by its nearest existing ancestor, which is what it would be created under.
   *
   * The path is an ENTRY, so the walk starts at its folder: a link inside a project is in it wherever it points, and an
   * undo that moves the link back never reads through it (#889).
   */
  private async confined(roots: readonly string[], path: string): Promise<boolean> {
    const parentOf = dirname(path);
    let probe = parentOf === path ? path : parentOf;
    let rest = parentOf === path ? '' : basename(path);
    for (;;) {
      try {
        const real = await this.deps.fs.realpath(probe);
        const full = rest ? join(real, rest) : real;
        return roots.some((r) => isWithinRoot(r, full) && !isWithinRoot(full, r));
      } catch (error) {
        logExpected('transfer-service: confine path', 'a path not created yet is judged by its nearest existing ancestor', error);
        const parent = dirname(probe);
        if (parent === probe) return false;
        rest = rest ? join(basename(probe), rest) : basename(probe);
        probe = parent;
      }
    }
  }

  /** How many pastes and drags are running and waiting — the quit gate's question (FR-019f). */
  busy(): { running: number; queued: number } {
    const queued = this.queue.filter((j) => j.state === 'queued').length;
    return { running: this.queue.length - queued, queued };
  }

  /** Resolves once no job is running or waiting. */
  whenIdle(): Promise<void> {
    if (this.queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /**
   * Cancel every paste with one choice, made once for all of them — quitting's *Cancel pastes*
   * (FR-019f). Queued ones simply never run; running ones stop and keep or roll back without being
   * asked again. A drag has no cancel and is waited for (FR-019e).
   */
  cancelAll(choice: 'keep' | 'rollback'): void {
    for (const job of [...this.queue]) {
      if (job.kind !== 'paste') continue;
      job.presetChoice = choice;
      if (job.state === 'awaiting-cancel-choice') job.choose?.(choice);
      else this.cancel(job.id);
    }
  }

  ownerGone(windowId: number): void {
    for (const job of this.queue) {
      if (job.ownerWindowId === windowId && job.state === 'awaiting-cancel-choice') job.choose?.('keep');
    }
  }

  /** Returns null for a job cancelled while queued — already finished by {@link cancel}. */
  private async run(job: Job): Promise<TransferResult | null> {
    if (job.state === 'done') return null;
    job.state = 'running';
    this.emitProgress(job);
    const prepared = await this.prepare(job);
    if ('error' in prepared) return this.resultOf(job, [this.jobFailure(job, prepared.error)]);
    const ctx = prepared;
    job.plan = await this.planFor(job, ctx);
    // Only a paste reports progress (FR-019e), so only a paste needs its size (R14, R23) — summed over
    // the PLAN, so an item travelling inside another selected one is counted once. The items selected,
    // before any clash decision: a skipped item's bytes count as done when it is skipped.
    // The same walk counts the files, for "N of M files" (FR-039).
    if (job.kind === 'paste') {
      let files = 0;
      for (const { src } of job.plan) {
        const size = await this.measure(src);
        job.sizes.set(src, size);
        job.bytes += size.bytes;
        files += size.files;
      }
      job.bytesTotal = job.bytes;
      job.filesTotal = files;
    }
    // Only a cut moves anything, so only a cut opens the bracket — over every source, before the first
    // change (019 FR-004); it closes in the `finally` with exactly what moved.
    const bracketOpen = job.mode === 'cut';
    if (bracketOpen) this.deps.files.beginMoveBracket(job.sources);
    let outcome: TransferResult['outcome'] = 'completed';
    let rollbackFailures: TransferFailure[] = [];
    // The work clock starts with the first item (R14).
    this.resumeWork(job);
    try {
      for (const { src, destDir } of job.plan) {
        // SC-008 — Cancel stops before the next item begins.
        if (job.controller.signal.aborted) break;
        job.current = src;
        this.emitProgress(job);
        const before = { bytes: job.bytesDone, files: job.filesDone };
        await this.transferTop(job, ctx, src, destDir);
        // The item is over — landed, skipped or failed — so all of its bytes and files are behind the
        // bar; a cancelled one left nothing (R5), so none of them are (R23).
        const item = job.controller.signal.aborted ? NOTHING : (job.sizes.get(src) ?? NOTHING);
        job.bytesDone = before.bytes + item.bytes;
        job.filesDone = before.files + item.files;
        job.done++;
        job.current = null;
        this.emitProgress(job);
      }
      if (job.controller.signal.aborted) {
        job.current = null;
        if ((await this.askCancelChoice(job)) === 'rollback') {
          job.state = 'rolling-back';
          this.emitProgress(job);
          rollbackFailures = await this.rollback(job);
          outcome = 'rolled-back';
        } else {
          outcome = 'kept';
        }
      }
    } finally {
      this.pauseWork(job);
      // The clipboard first, while its items still carry the paths the snapshot was taken with: the
      // bracket's close re-points pending items to where they went (FR-009), after which a clipboard
      // holding only moved items would no longer equal the snapshot, and `afterRun` would leave the
      // moved files on it, greyed in their new home (FR-006).
      this.clipboardAfter(job);
      if (bracketOpen) {
        this.closeBracket(this.movedPairs(job));
      }
    }
    const result = this.resultOf(job, job.failures);
    if (outcome === 'completed') return result;
    // After a roll back there is nothing to undo (FR-019b), and the run placed only what roll back
    // could not take away — a top-level path some still-standing copy or move landed at or under.
    const standing = job.journal.flatMap((o) => (o.op === 'placed' || o.op === 'moved' ? [o.to] : []));
    const placed = result.placed.filter((p) => standing.some((to) => isWithinRoot(p, to)));
    return outcome === 'kept'
      ? { ...result, outcome }
      : { ...result, outcome, placed, undo: null, rollbackFailures };
  }

  /** Ask the owner window Keep finished or Roll back, and wait (FR-019a). */
  private askCancelChoice(job: Job): Promise<'keep' | 'rollback'> {
    // Time the choice is open is not the job's work (FR-031).
    this.pauseWork(job);
    return new Promise((resolve) => {
      job.state = 'awaiting-cancel-choice';
      job.choose = (choice) => {
        job.choose = undefined;
        job.state = 'running';
        this.resumeWork(job);
        resolve(choice);
      };
      // Quit already chose for every job (FR-019f): asking again per job would be a second question.
      if (job.presetChoice) {
        job.choose(job.presetChoice);
        return;
      }
      this.emitProgress(job);
      // Nobody left to ask: the conservative answer (R9).
      if (this.deps.events.cancelChoice(job.ownerWindowId, job.id) === false) job.choose('keep');
    });
  }

  /**
   * Undo the run from its journal, newest first (R7): placed copies removed, moved items moved back,
   * the source folder of a cut merge recreated, replaced items restored from the Recycle Bin. A step
   * that fails stays in the journal — so the bracket and the clipboard still see it as done — and is
   * named in the run's one notice (edge case *Roll back cannot finish*, SC-007).
   */
  private async rollback(job: Job): Promise<TransferFailure[]> {
    const { fs } = this.deps;
    const failures: TransferFailure[] = [];
    const kept: JournalOp[] = [];
    for (const op of [...job.journal].reverse()) {
      try {
        switch (op.op) {
          case 'placed':
            await fs.delete(op.to);
            break;
          case 'moved':
            await this.moveBack(op.to, op.from);
            break;
          case 'removedDir':
            await fs.mkdir(op.path);
            break;
          case 'createdDir':
            // Newest first, so its contents went before it; one still holding something is the
            // user's now and stays (R16).
            await this.removeIfEmpty(op.path);
            break;
          case 'replaced':
            if (op.trashedAt === null) throw new Error(`"${basename(op.path)}" was deleted permanently and cannot be restored.`);
            await fs.restoreFromTrash(op.path, op.trashedAt);
            break;
        }
      } catch (e) {
        logCaught('transfer-service: roll back journal entry', e);
        kept.unshift(op);
        const path = op.op === 'placed' || op.op === 'moved' ? op.to : op.path;
        failures.push({ name: basename(path), dir: basename(dirname(path)), message: (e as Error).message });
      }
    }
    job.journal = kept;
    // A source counts as moved only while something of its move is still standing.
    for (const src of [...job.movedTop]) {
      const standing = kept.some((o) => (o.op === 'moved' && o.from === src) || (o.op === 'removedDir' && o.path === src));
      if (!standing) job.movedTop.delete(src);
    }
    return failures;
  }

  /** Put a moved item back where it came from — across a volume by copy-then-remove (R4). */
  private async moveBack(from: string, to: string): Promise<void> {
    const { fs } = this.deps;
    if (await fs.exists(to)) throw new Error(`"${basename(to)}" could not be put back: the name is taken again.`);
    if (dirname(from) === dirname(to)) {
      // A rename (or the reverse of one): same folder, new name.
      await fs.rename(from, basename(to));
      return;
    }
    if (basename(from) === basename(to)) {
      try {
        await fs.move(from, dirname(to));
        return;
      } catch (e) {
        if (errnoOf(e) !== 'EXDEV') throw e;
      }
    }
    await this.copyOwn(new AbortController().signal, from, to);
    await this.keepTimes(from, to);
    await fs.delete(from);
  }

  /** A cut paste leaves exactly its items that did not move (FR-006, FR-019c, R7). */
  private clipboardAfter(job: Job): void {
    const { snapshot } = job;
    if (!this.deps.clipboard || snapshot === null || snapshot.mode !== 'cut' || job.movedTop.size === 0) return;
    this.deps.clipboard.afterRun(
      snapshot,
      snapshot.items.filter((it) => !job.movedTop.has(it.absPath)),
    );
  }

  /** Fresh roots, and the target confined to the ACTIVE root (FR-010) — before anything changes. */
  private async prepare(job: Job): Promise<Context | { error: string }> {
    const { fs } = this.deps;
    const roots: Context['roots'] = [];
    for (const p of await this.deps.projects()) {
      try {
        roots.push({ id: p.id, real: await fs.realpath(p.rootFolder) });
      } catch (error) {
        logExpected('transfer-service: resolve project root', 'a project whose root is gone confines nothing', error);
      }
    }
    const active = this.deps.files.activeRoot();
    if (!active) return { error: 'No active project.' };
    let targetReal: string;
    let activeReal: string;
    try {
      activeReal = await fs.realpath(active);
      targetReal = await fs.realpath(job.targetDir);
    } catch (error) {
      logExpected('transfer-service: resolve paste target', 'the folder pasted into can be deleted before the paste starts; the user is told', error);
      return { error: 'The folder to paste into could not be found.' };
    }
    if (!isWithinRoot(activeReal, targetReal)) return { error: 'Target is outside the project root.' };
    job.confineRoot = active;
    job.targetProjectId = roots.find((r) => isWithinRoot(r.real, targetReal))?.id ?? '';
    return { roots, targetReal };
  }

  /**
   * Bytes and files under `path` (R14, R23, FR-039): a file is one file of its size; a folder is its
   * files, not itself; a link is one file of no bytes (it is copied as a link); an unreadable item is
   * nothing.
   */
  private async measure(path: string): Promise<Measure> {
    const { fs } = this.deps;
    try {
      const { kind, isSymlink } = await fs.stat(path);
      if (isSymlink) return { bytes: 0, files: 1 };
      if (kind === 'file') return { bytes: (await fs.modifiedAt(path)).size, files: 1 };
      const total = { bytes: 0, files: 0 };
      for (const child of await fs.list(path)) {
        const m = await this.measure(join(path, child.name));
        total.bytes += m.bytes;
        total.files += m.files;
      }
      return total;
    } catch (error) {
      // The item's own failure is reported when it is placed; its size simply does not count.
      logExpected('transfer-service: measure', 'an unreadable item is reported when it is placed; its size does not count', error);
      return NOTHING;
    }
  }

  /**
   * Start (or restart) the work clock (R14). A paste over {@link PROGRESS_MIN_BYTES} that is not yet
   * showing arms a timer for the rest of its {@link PROGRESS_WORK_MS}; when it fires, progress shows.
   */
  private resumeWork(job: Job): void {
    if (job.workSince !== null) return;
    job.workSince = performance.now();
    if (job.kind !== 'paste' || job.display || job.bytes <= PROGRESS_MIN_BYTES) return;
    job.workTimer = setTimeout(() => {
      job.workTimer = undefined;
      job.display = true;
      this.emitProgress(job);
    }, Math.max(0, (this.deps.progressWorkMs ?? PROGRESS_WORK_MS) - job.workMs));
  }

  /** Stop the work clock: a question is open, or the run is over (FR-031). */
  private pauseWork(job: Job): void {
    if (job.workSince === null) return;
    job.workMs += performance.now() - job.workSince;
    job.workSince = null;
    if (job.workTimer !== undefined) clearTimeout(job.workTimer);
    job.workTimer = undefined;
  }

  /** One selected item: classified, confined, then placed. Its failure never stops the job (FR-013). */
  private async transferTop(job: Job, ctx: Context, src: string, destDir: string): Promise<void> {
    const { fs } = this.deps;
    let created: string[] = [];
    try {
      const srcReal = await this.sourceReal(ctx.roots, src);
      const root = ctx.roots.find((r) => isWithinRoot(r.real, srcReal));
      if (!root && !job.external) {
        this.failNamed(job, src, `"${basename(src)}" ${NOT_IN_PROJECT}`);
        return;
      }
      if (root && !job.sourceProjectId) job.sourceProjectId = root.id;
      // A copy brought in from the OS leaves the project whole, and is judged like any other folder below.
      if (root && isWithinRoot(srcReal, root.real) && !(job.external && job.mode === 'copy')) {
        this.failNamed(job, src, job.mode === 'cut' ? 'That is the project folder itself, so it was not moved.' : 'That is the project folder itself, so it was not pasted.');
        return;
      }
      const parentReal = await fs.realpath(dirname(src));
      // The duplicate and no-op rules are judged at the item's OWN landing folder (R16).
      switch (classifyTopLevel(parentReal, await this.landingReal(job, ctx, destDir), srcReal, job.mode)) {
        case 'same-folder-duplicate': {
          // A cut back into its own folder is a no-op; a copy is a duplicate, never a clash (FR-018c).
          if (job.mode === 'cut') return;
          const siblings = (await fs.list(destDir)).map((e) => e.name);
          const dest = join(destDir, keepBothName(basename(src), siblings));
          await this.copyTree(job, src, dest, true);
          job.placedTop.push(dest);
          return;
        }
        case 'into-own-descendant':
          this.failNamed(job, src, `The destination is inside "${basename(src)}", so it was not pasted.`);
          return;
        case 'ordinary': {
          created = await this.ensureDir(job, src, destDir);
          const { landed, moved } = await this.place(job, src, destDir);
          if (landed) job.placedTop.push(landed);
          else await this.dropCreated(job, created);
          if (moved) {
            job.movedTop.add(src);
            // A selected item inside this one travelled with it (FR-033): it left its source too.
            for (const s of job.sources) if (s !== src && isWithinRoot(src, s)) job.movedTop.add(s);
          }
        }
      }
    } catch (e) {
      logCaught('transfer-service: place item', e);
      // Nothing of this item stands, so neither do the folders made for it.
      await this.dropCreated(job, created).catch((error: unknown) => {
        logCaught('transfer-service: drop folders made for a failed item', error);
      });
      // A cancelled item is not a failed one: its partial copy is already gone (R5, R7).
      if (job.controller.signal.aborted) return;
      await this.fail(job, src, e);
    }
  }

  /**
   * Where each item lands (R16), from the core rule over the items that can be pasted at all. One inside
   * no project fails on its own (FR-010) and must not bend where the others land, so it is left out of
   * the rule and kept in the plan, in its place, to be refused.
   */
  private async planFor(job: Job, ctx: Context): Promise<Landing[]> {
    const confined: string[] = [];
    for (const src of job.sources) {
      try {
        const real = await this.sourceReal(ctx.roots, src);
        if (ctx.roots.some((r) => isWithinRoot(r.real, real))) confined.push(src);
      } catch (error) {
        // Gone: it fails when placed, and has no say in the structure either.
        logExpected('transfer-service: plan landing', 'a source deleted since it was copied fails when placed', error);
      }
    }
    const planned = new Map(landingPlan(confined, job.targetDir).map((l) => [l.src, l]));
    return job.sources.flatMap((src): Landing[] => {
      const hit = planned.get(src);
      if (hit) return [hit];
      // Left out by the rule because it travels inside another selected item.
      if (confined.includes(src)) return [];
      return [{ src, destDir: job.targetDir }];
    });
  }

  /**
   * Where a selected item is, for confinement and the structure rules: the ENTRY, so a link inside a project is an item
   * of that project wherever it points, and is pasted as the link (#889). An item that is no entry of any project (a
   * linked project root, or a link outside every project that points into one) is judged by what it resolves to.
   */
  private async sourceReal(roots: Context['roots'], src: string): Promise<string> {
    const entry = await entryRealPath(this.deps.fs, src);
    if (roots.some((r) => isWithinRoot(r.real, entry) && entry !== r.real)) return entry;
    return this.deps.fs.realpath(src);
  }

  /** The real path an item's landing folder has, or will have once created (R16). */
  private async landingReal(job: Job, ctx: Context, destDir: string): Promise<string> {
    if (destDir === job.targetDir) return ctx.targetReal;
    try {
      return await this.deps.fs.realpath(destDir);
    } catch (error) {
      logExpected('transfer-service: landing real path', 'a landing folder not created yet is resolved under the target', error);
      return join(ctx.targetReal, relative(job.targetDir, destDir));
    }
  }

  /**
   * Create each folder between the target and `destDir` that is missing, journalled as `createdDir`,
   * parents first (R16). An existing folder is merged into (FR-018c); a FILE where a folder is needed
   * fails the item, named (FR-013). Returns the folders created for this item.
   */
  private async ensureDir(job: Job, src: string, destDir: string): Promise<string[]> {
    const { fs } = this.deps;
    const created: string[] = [];
    let cur = job.targetDir;
    for (const seg of relative(job.targetDir, destDir).split(/[\\/]+/).filter((s) => s !== '')) {
      cur = join(cur, seg);
      if (await fs.exists(cur)) {
        const there = await fs.stat(cur);
        if (there.kind === 'file') {
          throw new Error(`"${basename(src)}" could not be placed: "${seg}" is a file, not a folder.`);
        }
        if (there.isSymlink) await this.confineLanding(job, cur, src);
        continue;
      }
      await fs.mkdir(cur);
      job.journal.push({ op: 'createdDir', path: cur });
      created.push(cur);
    }
    return created;
  }

  /**
   * Confirm `dir` resolves inside the root the job was started against, through any link on the way. A landing folder not
   * created yet is judged by its nearest existing ancestor. Throws, naming the item, when it resolves outside.
   */
  private async confineLanding(job: Job, dir: string, src: string): Promise<void> {
    const { fs } = this.deps;
    const root = job.confineRoot ?? null;
    if (root === null) return;
    const rootReal = await fs.realpath(root).catch((error: unknown) => {
      logExpected('transfer-service: resolve active root', 'a root that cannot be resolved confines nothing here; the job check already ran', error);
      return null;
    });
    if (rootReal === null) return;
    let probe = dir;
    let rest = '';
    for (;;) {
      try {
        const real = join(await fs.realpath(probe), rest);
        if (isWithinRoot(rootReal, real)) return;
        throw new Error(`"${basename(src)}" ${NOT_IN_PROJECT}`);
      } catch (error) {
        if (error instanceof Error && error.message.endsWith(NOT_IN_PROJECT)) throw error;
        const parent = dirname(probe);
        if (parent === probe) throw new Error(`"${basename(src)}" ${NOT_IN_PROJECT}`, { cause: error });
        rest = rest ? join(basename(probe), rest) : basename(probe);
        probe = parent;
      }
    }
  }

  /** Remove folders made for an item that did not land, newest first, while they are empty. */
  private async dropCreated(job: Job, created: readonly string[]): Promise<void> {
    for (const dir of [...created].reverse()) {
      if (!(await this.removeIfEmpty(dir))) return;
      job.journal = job.journal.filter((o) => !(o.op === 'createdDir' && o.path === dir));
    }
  }

  /**
   * Remove `dir` if it is there and empty. True when it is gone. A folder that holds something is
   * left, silently: what is in it now is the user's (R16).
   */
  private async removeIfEmpty(dir: string): Promise<boolean> {
    const { fs } = this.deps;
    if (!(await fs.exists(dir))) return true;
    if ((await fs.list(dir)).length > 0) return false;
    await fs.delete(dir);
    return true;
  }

  /**
   * Put `src` into `destDir` under its own name. `landed` is where something landed (null: nothing
   * did); `moved` is true only when a cut's item left its source in full.
   *
   * A name already taken is the user's decision, asked BEFORE anything happens to either item
   * (FR-017, SC-006) — except a folder landing on a folder, which merges and asks about each clashing
   * child at whatever depth it sits (FR-018c, FR-018e).
   */
  private async place(job: Job, src: string, destDir: string): Promise<{ landed: string | null; moved: boolean }> {
    const { fs } = this.deps;
    const dest = join(destDir, basename(src));
    // Every place an item lands is confirmed, not only the folder the user pasted into (082 FR-094).
    await this.confineLanding(job, destDir, src);
    if (!(await fs.exists(dest))) return { landed: dest, moved: await this.land(job, src, dest, true) };

    // An incoming link is one item as well: what it points at is never merged from (082 FR-094).
    const from = await fs.stat(src);
    const incoming = from.isSymlink ? 'file' : from.kind;
    const there = await fs.stat(dest);
    const existing = there.kind;
    // A link is one item: it is never merged into, and Replace disposes of the link itself (082 FR-095).
    if (!there.isSymlink && clashKind(incoming, existing) === 'merge') return this.merge(job, src, dest);

    switch (await this.decide(job, src, dest, incoming, existing, there.isSymlink)) {
      case 'skip':
        // Both items untouched; the source stays on the clipboard (FR-018a).
        return { landed: null, moved: false };
      case 'keep-both': {
        const siblings = (await fs.list(destDir)).map((e) => e.name);
        const named = join(destDir, keepBothName(basename(src), siblings));
        return { landed: named, moved: await this.land(job, src, named, true) };
      }
      case 'replace': {
        // A folder holding the incoming item cannot be replaced by it: disposing of the folder takes the item with it,
        // and under permanent replace nothing would be left of either.
        if (isWithinRoot(dest, src)) {
          throw new Error(`"${basename(src)}" is inside the folder it would replace, so it cannot replace it.`);
        }
        const recycled = await this.dispose(job, dest, existing);
        // A permanently replaced item cannot come back, so its replacement leaves the undo entry
        // out of it too (FR-018f).
        return { landed: dest, moved: await this.land(job, src, dest, recycled) };
      }
    }
  }

  /**
   * A folder onto a folder: every child is placed in turn, clashes asked where they occur. On a cut
   * the source folder goes only once it is empty — a skipped child keeps it, and its path, alive
   * (R4, FR-006).
   */
  private async merge(job: Job, src: string, dest: string): Promise<{ landed: string | null; moved: boolean }> {
    const { fs } = this.deps;
    let landedAny = false;
    for (const child of await fs.list(src)) {
      if (job.controller.signal.aborted) break;
      const { landed } = await this.place(job, join(src, child.name), dest);
      if (landed) landedAny = true;
    }
    let moved = false;
    if (job.mode === 'cut' && !job.controller.signal.aborted && (await fs.list(src)).length === 0) {
      await fs.delete(src);
      job.journal.push({ op: 'removedDir', path: src });
      moved = true;
    }
    return { landed: landedAny ? dest : null, moved };
  }

  /** The answer for one clash: the job's stored "apply to all", or the owner window's (R9). */
  private async decide(
    job: Job,
    src: string,
    dest: string,
    incoming: 'file' | 'folder',
    existing: 'file' | 'folder',
    existingIsLink = false,
  ): Promise<ClashChoice> {
    if (job.decisionAll) return job.decisionAll;
    const [existingSide, incomingSide] = await Promise.all([this.side(dest, existing, existingIsLink), this.side(src, incoming)]);
    const newer = newerOf(existingSide, incomingSide);
    const signal = job.controller.signal;
    // Cancel pressed on the progress notice while a question is open ends the wait too.
    const cancelled = new Promise<ClashAnswer>((resolve) => {
      if (signal.aborted) resolve({ choice: 'cancel' });
      signal.addEventListener('abort', () => resolve({ choice: 'cancel' }), { once: true });
    });
    // Time the question is open is not the job's work (FR-031).
    this.pauseWork(job);
    let answer: ClashAnswer;
    try {
      answer = await Promise.race([cancelled, this.deps.clash.ask(job.ownerWindowId, {
        jobId: job.id,
        requestId: this.newId(),
        name: basename(dest),
        targetDir: dirname(dest),
        existing: { ...existingSide, newer: newer === 'existing' },
        incoming: { ...incomingSide, newer: newer === 'incoming' },
        permanentReplace: this.replaceMode() === 'permanent',
      })]);
    } finally {
      this.resumeWork(job);
    }
    if (answer.choice === 'cancel') {
      // Cancel from the prompt is Cancel (FR-019a): the run stops here, nothing about this item done.
      job.controller.abort();
      throw new JobCancelled();
    }
    if (answer.applyToAll) job.decisionAll = answer.choice;
    return answer.choice;
  }

  /** One side of the prompt: size and time for a file, item count for a folder (FR-018). */
  private async side(path: string, kind: 'file' | 'folder', isLink = false): Promise<Omit<ClashSide, 'newer'>> {
    const { fs } = this.deps;
    // A link counts as one item: what it points at is not listed (082 FR-095).
    if (kind === 'folder' && isLink) return { kind, itemCount: 1 };
    if (kind === 'folder') return { kind, itemCount: (await fs.list(path)).length };
    const { mtimeMs, size } = await fs.modifiedAt(path);
    return { kind, size, modifiedMs: mtimeMs };
  }

  /**
   * Dispose of the item a Replace takes the place of, by `explorer.replaceMode` (FR-018b, FR-018f).
   * Through the filesystem seam directly, not `FilesService.delete`: an open editor on it meets the
   * change as it would any other program's, and keeps unsaved work (R6). True when it can come back.
   */
  private async dispose(job: Job, path: string, kind: 'file' | 'folder'): Promise<boolean> {
    if (this.replaceMode() === 'permanent') {
      await this.deps.fs.delete(path);
      job.journal.push({ op: 'replaced', path, trashedAt: null, kind });
      return false;
    }
    await this.deps.fs.trash(path);
    job.journal.push({ op: 'replaced', path, trashedAt: this.now(), kind });
    return true;
  }

  private replaceMode(): 'recycle' | 'permanent' {
    return this.deps.replaceMode?.() ?? 'recycle';
  }

  /**
   * Move or copy `src` to the free path `dest`. True when a cut's item actually moved. `undoable`
   * false keeps it out of the undo entry (FR-018f).
   */
  private async land(job: Job, src: string, dest: string, undoable: boolean): Promise<boolean> {
    if (job.mode === 'copy') {
      await this.copyTree(job, src, dest, undoable);
      return false;
    }
    if (basename(dest) === basename(src)) {
      // A rename copies nothing: its bytes and files count when it lands (R23). Measured first — after,
      // it is gone.
      const size = job.kind === 'paste' ? (job.sizes.get(src) ?? (await this.measure(src))) : NOTHING;
      try {
        const to = await this.deps.fs.move(src, dirname(dest));
        job.journal.push({ op: 'moved', from: src, to, undoable });
        this.addLanded(job, size);
        return true;
      } catch (e) {
        // A rename cannot cross a volume (FR-014); anything else is a real failure.
        if (errnoOf(e) !== 'EXDEV') throw e;
      }
    }
    return this.copyThenRemove(job, src, dest, undoable);
  }

  /**
   * A move the rename cannot do: copy, then remove the source (R4). Presented exactly as a move —
   * same bracket pair, same undo — once the source is gone (FR-014).
   *
   * When the source cannot be removed the copy STAYS and the source stays (FR-015): the item is a
   * failure naming the source and its holder, and it never becomes a move. The source is first renamed
   * aside, which fails cleanly while anything holds it; a recursive delete straight away would empty a
   * held folder before failing on the folder itself, leaving the source neither moved nor in place.
   */
  private async copyThenRemove(job: Job, src: string, dest: string, undoable: boolean): Promise<boolean> {
    const { fs } = this.deps;
    await this.copyTree(job, src, dest, false);
    await this.keepTimes(src, dest);
    const aside = `${basename(src)}.throng-moving-${job.id}`;
    let asidePath: string;
    try {
      asidePath = await fs.rename(src, aside);
    } catch (e) {
      logCaught('transfer-service: rename source aside', e);
      await this.fail(job, src, e);
      return false;
    }
    try {
      await fs.delete(asidePath);
    } catch (e) {
      logCaught('transfer-service: remove moved source', e);
      await fs.rename(asidePath, basename(src)).catch((error: unknown) => {
        logCaught('transfer-service: restore source name', error);
      });
      await this.fail(job, src, e);
      return false;
    }
    const at = job.journal.findIndex((o) => o.op === 'placed' && o.to === dest);
    job.journal.splice(at, 1, { op: 'moved', from: src, to: dest, undoable });
    return true;
  }

  /**
   * Copy a file or a whole folder to `dest`, file by file through the cancellable seam (R5), keeping
   * the directory structure at every depth (FR-018e). A copy that fails part-way is removed in full,
   * so a failed or cancelled item never leaves half of itself behind.
   */
  private async copyTree(job: Job, src: string, dest: string, undoable: boolean): Promise<void> {
    await this.copyOwn(job.controller.signal, src, dest, job.kind === 'paste' ? job : undefined);
    const items = undoable ? await this.snapshotPlaced(dest) : [];
    job.journal.push({ op: 'placed', from: src, to: dest, undoable, items });
  }

  /** A copy that stands in for a move keeps the modified times of what it copied; a failure to set them is no failure of the move. */
  private async keepTimes(src: string, dest: string): Promise<void> {
    try {
      await this.deps.fs.keepTimes?.(src, dest);
    } catch (error) {
      logCaught('transfer-service: keep modified times', error);
    }
  }

  /** What a copy that just landed holds, so an undo can tell later work from the paste's own (082 FR-081). */
  private async snapshotPlaced(path: string): Promise<PlacedItem[]> {
    const tree = await this.treeDigest(path);
    if (tree.count > PLACED_DETAIL_MAX) return [{ to: path, kind: 'tree', count: tree.count, digest: tree.digest }];
    return this.snapshotDetail(path, []);
  }

  /** Every entry under `path` with its kind, size and modified time, folded into one digest; no file is read. */
  private async treeDigest(path: string): Promise<{ count: number; digest: string }> {
    const { fs } = this.deps;
    const hash = createHash('sha256');
    let count = 0;
    const walk = async (at: string): Promise<void> => {
      const { kind, isSymlink } = await fs.stat(at);
      count += 1;
      if (isSymlink || kind === 'file') {
        const m = isSymlink ? { size: 0, mtimeMs: 0 } : await fs.modifiedAt(at);
        hash.update(`${relative(path, at)}|${isSymlink ? 'link' : 'file'}|${m.size}|${m.mtimeMs}\n`);
        return;
      }
      hash.update(`${relative(path, at)}|folder\n`);
      const names = (await fs.list(at)).map((c) => c.name).sort();
      for (const name of names) await walk(join(at, name));
    };
    await walk(path);
    return { count, digest: hash.digest('hex') };
  }

  private async snapshotDetail(path: string, out: PlacedItem[]): Promise<PlacedItem[]> {
    const { fs } = this.deps;
    const { kind, isSymlink } = await fs.stat(path);
    if (isSymlink) {
      out.push({ to: path, kind: 'link' });
      return out;
    }
    if (kind === 'file') {
      const { size, mtimeMs } = await fs.modifiedAt(path);
      const item: PlacedItem = { to: path, kind: 'file', size, mtimeMs };
      if (size <= HASH_MAX_BYTES) item.hash = hashOf(await fs.readBytes(path));
      out.push(item);
      return out;
    }
    const names = (await fs.list(path)).map((c) => c.name);
    out.push({ to: path, kind: 'folder', children: names });
    for (const name of names) await this.snapshotDetail(join(path, name), out);
    return out;
  }

  /** The first copy that is no longer what the paste placed: its name and the reason, or null when none changed. */
  private async firstChanged(placed: readonly PlacedItem[]): Promise<{ name: string; gained: boolean } | null> {
    const { fs } = this.deps;
    for (const p of placed) {
      if (!(await fs.exists(p.to))) continue;
      const now = await fs.stat(p.to);
      if (p.kind === 'link' ? !now.isSymlink : now.isSymlink || now.kind !== (p.kind === 'tree' ? 'folder' : p.kind)) return { name: basename(p.to), gained: false };
      if (p.kind === 'tree') {
        if ((await this.treeDigest(p.to)).digest !== p.digest) return { name: basename(p.to), gained: false };
      } else if (p.kind === 'file') {
        const m = await fs.modifiedAt(p.to);
        if (m.size !== p.size || m.mtimeMs !== p.mtimeMs) return { name: basename(p.to), gained: false };
        if (p.hash !== undefined && hashOf(await fs.readBytes(p.to)) !== p.hash) return { name: basename(p.to), gained: false };
      } else if (p.kind === 'folder') {
        const known = new Set(p.children ?? []);
        const extra = (await fs.list(p.to)).find((c) => !known.has(c.name));
        if (extra) return { name: basename(p.to), gained: true };
      }
    }
    return null;
  }

  /**
   * Copy `src` to `dest`; when it fails, remove exactly what this copy created, deepest first, and leave anything
   * that was already there or that another program added meanwhile (082 FR-085).
   */
  private async copyOwn(signal: AbortSignal, src: string, dest: string, job?: Job): Promise<void> {
    const created: { path: string; folder: boolean }[] = [];
    try {
      await this.copyWalk(signal, src, dest, job, created);
    } catch (e) {
      for (const c of [...created].reverse()) {
        try {
          if (c.folder) await this.removeIfEmpty(c.path);
          else await this.deps.fs.delete(c.path);
        } catch (error) {
          logCaught('transfer-service: remove what a failed copy created', error);
        }
      }
      throw e;
    }
  }

  /** `job` given: a paste, whose bytes copied advance per chunk and per file (R23). `created` records each entry made. */
  private async copyWalk(
    signal: AbortSignal,
    src: string,
    dest: string,
    job?: Job,
    created?: { path: string; folder: boolean }[],
  ): Promise<void> {
    const { fs } = this.deps;
    const { kind, isSymlink } = await fs.stat(src);
    if (isSymlink) {
      // A link is copied as a link — never followed out of its project (004 FR-037).
      await fs.copy(src, dirname(dest), basename(dest));
      created?.push({ path: dest, folder: false });
      if (job) {
        job.filesDone++;
        this.tickBytes(job);
      }
      return;
    }
    if (kind === 'file') {
      if (!job) {
        await fs.copyFileCancellable(src, dest, signal);
        created?.push({ path: dest, folder: false });
        return;
      }
      const before = job.bytesDone;
      await fs.copyFileCancellable(src, dest, signal, (copied) => {
        job.bytesDone = before + copied;
        this.tickBytes(job);
      });
      created?.push({ path: dest, folder: false });
      // The file is whole: count exactly what landed, whether or not the copy reported chunks.
      const size = await fs.modifiedAt(dest).then((m) => m.size, () => job.bytesDone - before);
      job.bytesDone = before + size;
      job.filesDone++;
      this.tickBytes(job);
      return;
    }
    await fs.mkdir(dest);
    created?.push({ path: dest, folder: true });
    for (const child of await fs.list(src)) {
      signal.throwIfAborted();
      await this.copyWalk(signal, join(src, child.name), join(dest, child.name), job, created);
    }
  }

  /** An item that landed by rename: its bytes and files count at once (R23). */
  private addLanded(job: Job, measure: Measure): void {
    if (job.kind !== 'paste' || (measure.bytes === 0 && measure.files === 0)) return;
    job.bytesDone += measure.bytes;
    job.filesDone += measure.files;
    this.tickBytes(job);
  }

  /**
   * The bytes moved on: send them, at most once per {@link TransferDeps.progressTickMs} — the last
   * report in a burst is held, never dropped, so the bar is never behind for longer than one tick.
   */
  private tickBytes(job: Job): void {
    if (job.kind !== 'paste' || job.state === 'done') return;
    const tick = this.deps.progressTickMs ?? BYTES_TICK_MS;
    if (tick <= 0) {
      this.emitProgress(job);
      return;
    }
    if (job.bytesTimer !== undefined) return;
    const wait = job.lastEmit + tick - performance.now();
    if (wait <= 0) {
      this.emitProgress(job);
      return;
    }
    job.bytesTimer = setTimeout(() => {
      job.bytesTimer = undefined;
      if (job.state !== 'done') this.emitProgress(job);
    }, wait);
  }

  /** The pairs that moved and are still moved — what the bracket closes with (019 FR-001). */
  private movedPairs(job: Job): MovePair[] {
    return job.journal.flatMap((o) => (o.op === 'moved' ? [{ from: o.from, to: o.to }] : []));
  }

  /**
   * The undo entry, from the journal — exactly what the job did (R10, FR-023).
   *
   * - Something went to the Recycle Bin: a `paste` entry, whose undo removes what landed and restores
   *   what was replaced — which makes even a copy undoable (FR-018b).
   * - Otherwise a cut that moved anything: a plain `move`, as a move within a project always was.
   * - Otherwise nothing: a copy is not undoable (FR-022).
   *
   * A fresh `id` on every entry; `projects` only across projects, where the entry lives in both
   * projects' stacks and is matched there by that id (FR-020).
   */
  private buildUndo(job: Job): FileOpUndoEntry | null {
    const pairs = (op: 'moved' | 'placed'): { from: string; to: string }[] =>
      job.journal.flatMap((o) => (o.op === op && o.undoable ? [{ from: o.from, to: o.to }] : []));
    const moved = pairs('moved');
    const replaced = job.journal.flatMap((o) =>
      o.op === 'replaced' && o.trashedAt !== null ? [{ path: o.path, trashedAt: o.trashedAt }] : [],
    );
    const cross =
      job.sourceProjectId && job.targetProjectId && job.sourceProjectId !== job.targetProjectId
        ? { projects: { source: job.sourceProjectId, target: job.targetProjectId } }
        : {};
    // The folders made to keep structure, parents first — the journal's order (R16).
    const dirs = job.journal.flatMap((o) => (o.op === 'createdDir' ? [o.path] : []));
    const createdDirs = dirs.length > 0 ? { createdDirs: dirs } : {};
    // What each copy held when it landed, for the undo to compare against (082 FR-081).
    const placedOf = (copied: readonly { to: string }[]): { placed?: PlacedItem[] } => {
      if (copied.length === 0) return {};
      const at = new Set(copied.map((c) => c.to));
      return { placed: job.journal.flatMap((o) => (o.op === 'placed' && o.undoable && at.has(o.to) ? o.items : [])) };
    };
    if (job.external) {
      const copied = job.mode === 'copy' ? pairs('placed') : [];
      if (moved.length === 0 && copied.length === 0 && replaced.length === 0) return null;
      return { kind: 'paste', id: this.newId(), moved, copied, replaced, external: true, ...placedOf(copied), ...createdDirs, at: this.now() };
    }
    if (replaced.length > 0) {
      const copied = job.mode === 'copy' ? pairs('placed') : [];
      return { kind: 'paste', id: this.newId(), moved, copied, replaced, ...placedOf(copied), ...cross, ...createdDirs, at: this.now() };
    }
    if (job.mode !== 'cut' || moved.length === 0) return null;
    return { kind: 'move', id: this.newId(), items: moved, ...cross, ...createdDirs, at: this.now() };
  }

  /** The run's undo entry, or none and the reason when the entry would be too large to record. */
  private undoOf(job: Job): { undo: FileOpUndoEntry | null; undoSkipped?: 'tooLarge' } {
    const undo = this.buildUndo(job);
    if (undo !== null && JSON.stringify(undo).length > UNDO_ENTRY_MAX_CHARS) return { undo: { kind: 'notUndoable', id: this.newId(), reason: 'tooLarge', at: this.now() }, undoSkipped: 'tooLarge' };
    return { undo };
  }

  private resultOf(job: Job, failures: TransferFailure[]): TransferResult {
    return {
      jobId: job.id,
      kind: job.kind,
      outcome: 'completed',
      placed: [...job.placedTop],
      ...this.undoOf(job),
      failures: [...failures],
      rollbackFailures: [],
      sourceProjectId: job.sourceProjectId,
      targetProjectId: job.targetProjectId,
    };
  }

  /** A failure of the whole job, before any change: named after the folder it would have landed in. */
  private jobFailure(job: Job, message: string): TransferFailure {
    return { name: basename(job.targetDir), message };
  }

  private failNamed(job: Job, path: string, message: string): void {
    job.failures.push({ name: basename(path), dir: basename(dirname(path)), message });
  }

  /** Classify an item's failure by the 029 classes, naming its holder where that is the answer. */
  private async fail(job: Job, path: string, e: unknown): Promise<void> {
    const holder = holdsTheAnswer(e) ? await this.deps.files.holderFor(path, job.ownerWindowId) : undefined;
    const envelope = failure(e, 'lock', holder);
    job.failures.push({
      name: basename(path),
      dir: basename(dirname(path)),
      message: envelope.error,
      ...(envelope.cause ? { cause: envelope.cause } : {}),
    });
  }

  private finish(job: Job, result: TransferResult): void {
    job.state = 'done';
    if (job.bytesTimer !== undefined) clearTimeout(job.bytesTimer);
    job.bytesTimer = undefined;
    const at = this.queue.indexOf(job);
    if (at >= 0) this.queue.splice(at, 1);
    if (job.kind === 'paste') this.deps.events.done(job.ownerWindowId, result);
    job.resolve(result);
    // Every paste still waiting is now one place nearer the front.
    for (const waiting of this.queue) if (waiting.state === 'queued') this.emitProgress(waiting);
    if (this.queue.length === 0) {
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      for (const w of waiters) w();
    }
  }

  private emitProgress(job: Job): void {
    if (job.kind !== 'paste') return;
    job.lastEmit = performance.now();
    if (job.bytesTimer !== undefined) clearTimeout(job.bytesTimer);
    job.bytesTimer = undefined;
    this.deps.events.progress(job.ownerWindowId, {
      jobId: job.id,
      kind: job.kind,
      state: job.state,
      done: job.done,
      total: job.plan.length,
      current: job.current,
      queuedBehind: job.state === 'queued' ? this.queue.indexOf(job) : 0,
      targetDir: job.targetDir,
      display: job.display,
      // A file that grew after it was sized never pushes the bar past full.
      bytesDone: job.bytesTotal === null ? job.bytesDone : Math.min(job.bytesDone, job.bytesTotal),
      bytesTotal: job.bytesTotal,
      filesDone: job.filesTotal === null ? job.filesDone : Math.min(job.filesDone, job.filesTotal),
      filesTotal: job.filesTotal,
    });
  }
}
