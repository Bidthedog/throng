/**
 * FilesService — the UI-main file-explorer operations behind the `files.*`
 * preload bridge (004, T014/T046, contracts/files-bridge.md). Operates on
 * ROOT-RELATIVE paths, resolves them against the active project root, and
 * enforces project-root confinement on RESOLVED REAL paths (no symlink escape,
 * FR-022/FR-037) using the pure core rules. The renderer is sandboxed and reaches
 * the filesystem only through this service. All failures are returned as
 * `{ error }` (non-fatal, FR-025), never thrown across the bridge.
 */
import { NoIgnoreOracle, logCaught, logExpected, nameProblem, pathCompareKey, trashTerm, type IgnoreOracle } from '@throng/core';
import { basename, dirname, join } from 'node:path';
import {
  dedupeName,
  isDropAllowed,
  isWithinRoot,
  joinRel,
  classifyFailure,
  causeMessage,
  type DirEntry,
  type FailureCause,
  type FailureOperation,
  type Holder,
  type IFileSystem,
  type IShellIntegration,
  type ShellActionResult,
} from '@throng/core';

/**
 * A failure, as it crosses the bridge (029, FR-018).
 *
 * ══ WHY THE CAUSE TRAVELS AND IS NOT RE-DERIVED ══
 *
 * `error` is the sentence the user reads, already spoken — classification happens HERE because this
 * is where the errno exists and where the holder can be looked up. But a spoken sentence is a
 * one-way door: `EBUSY` is gone from it, and with it the causeKey that decides whether a cascade of
 * failures is one notice or five, and the raw text a bug report needs.
 *
 * Sending the cause alongside is what keeps all three facts — the sentence, the key and the raw —
 * without asking the renderer to reverse-engineer any of them out of prose. Absent when the failure
 * matched none of the five kinds (FR-011b), in which case `error` is the untouched original.
 */
export interface FailureEnvelope {
  readonly error: string;
  readonly cause?: FailureCause;
}

export type OkOrError = { ok: true } | FailureEnvelope;
/** A delete in which some items failed: the root-relative paths that were removed and that failed (082 FR-086). */
export type DeleteResult = { ok: true } | (FailureEnvelope & { readonly removed?: string[]; readonly failed?: string[] });
/** One completed move — both paths ABSOLUTE, as the OS spelled them (019, FR-001). */
export interface MovePair {
  readonly from: string;
  readonly to: string;
}
export type ListResult = { entries: DirEntry[] } | FailureEnvelope;
export type NewFolderResult = { relPath: string } | FailureEnvelope;
export type DeleteMode = 'recycle' | 'permanent';

const NO_ROOT = 'No active project.';

/** A root-relative path that cannot leave the root: not empty, not absolute, no `..` segment under either separator. */
function staysInRoot(relPath: string): boolean {
  if (relPath === '' || relPath.startsWith('/') || relPath.startsWith('\\') || /^[A-Za-z]:/.test(relPath)) return false;
  return !relPath.split(/[\\/]/).includes('..');
}
const OUTSIDE = 'Target is outside the project root.';
const UNKNOWN_PROJECT = 'Unknown project.';

export class FilesService {
  private root: string | null = null;

  /**
   * The tail of the move QUEUE — one bracket at a time (019, FR-004).
   *
   * `beginMove` opens the bracket on the docs a move names; `markMoved` closes it on every open doc,
   * which is exact only while one bracket is open at a time. Nothing made that true: `move` and
   * `rename` are plain `ipcMain.handle`s (files-ipc.ts), and each item of a multi-file drag is its
   * own awaited `fs.move` — so a rename landing mid-batch closed the BATCH's bracket, and the next
   * `fs.move` in it let the folder watch reach `markDeleted`. A buffer nobody edited went dirty, a
   * recovery snapshot was written for it, and #87's symptom was back by a path its own fix left open.
   *
   * The two operations that own a bracket therefore run one at a time. This is not a lock against
   * concurrent filesystem access (the OS owns that) — it is what makes "the bracket is open" a fact
   * with one meaning. And it is a QUEUE, not a timeout: it holds for exactly as long as the move
   * takes and not a millisecond more, because FR-004/FR-011 want an ordering, never a clock.
   */
  private moveQueue: Promise<unknown> = Promise.resolve();

  private onDeleted?: (absPaths: string[]) => void;
  /** 024 US3 (#85): a deleted file came back, so an editor left dirty by the delete can recover. */
  private onRestored?: (absPaths: string[]) => void;

  private onMoveStarted?: (absPaths: readonly string[]) => void;

  private onMoved?: (moves: readonly MovePair[]) => void;

  constructor(
    private readonly fs: IFileSystem,
    private readonly shell: IShellIntegration,
    /** 081 US8 — which listed entries git ignores. Absent, nothing is (FR-073). */
    private readonly ignoreOracle: IgnoreOracle = NoIgnoreOracle,
  ) {}

  /**
   * Resolve who is holding an absolute path (029, FR-013).
   *
   * Injected rather than imported so this service stays ignorant of terminals and windows, and so
   * the not-yet-implemented third-party lookup and the non-Windows build take the SAME branch —
   * returning nothing — which is what stops either rotting unnoticed (FR-012, FR-014).
   */
  private resolveHolder:
    | ((absPath: string, reportingWindowId?: number) => Promise<Holder | undefined>)
    | null = null;

  setHolderResolver(
    resolve: (absPath: string, reportingWindowId?: number) => Promise<Holder | undefined>,
  ): void {
    this.resolveHolder = resolve;
  }

  /**
   * Where the RAW error text goes when a classified message replaces it (029, FR-018).
   *
   * FR-018 asks for the raw text in BOTH places, and the two are not redundant: Copy serves the user
   * writing a bug report right now, the log serves everyone after the notice has been dismissed —
   * which is the state a support conversation actually starts in.
   *
   * Injected rather than importing the log, for the same reason the holder resolver is: this service
   * knows about a filesystem and nothing else. It is also what makes the behaviour testable without
   * an Electron process.
   *
   * NOT relied upon implicitly. Both the UI main process and the daemon call `attachConsole()`, so a
   * bare `console.warn` here would in fact reach the log file today — and would silently stop the day
   * someone removed that call, taking a stated MUST with it and telling nobody.
   */
  private logRaw: ((message: string) => void) | null = null;

  setDiagnosticLog(log: (message: string) => void): void {
    this.logRaw = log;
  }

  /**
   * Is some Panel, in some window, showing this absolute path? The bound on {@link revealDocument}.
   *
   * Injected rather than imported, so this service stays ignorant of editors and windows — the same
   * seam, for the same reason, as {@link setHolderResolver}.
   */
  private isDocumentOpen: ((absPath: string) => boolean) | null = null;

  setOpenDocumentCheck(isOpen: (absPath: string) => boolean): void {
    this.isDocumentOpen = isOpen;
  }

  /**
   * A project's absolute root folder, by id, or null for an unknown project — the bound on
   * {@link revealProjectRoot} (#681). Injected for the reason the two seams above are: this service
   * knows about a filesystem, not about the daemon's project list.
   */
  private projectRootOf: ((projectId: string) => Promise<string | null>) | null = null;

  setProjectRootResolver(resolve: (projectId: string) => Promise<string | null>): void {
    this.projectRootOf = resolve;
  }

  /**
   * Classify a failure, and record the raw text it replaced.
   *
   * Only when a cause was found. An UNCLASSIFIED failure is reported verbatim (FR-011b), so its raw
   * text is already in front of the user and logging it would add a line saying what the notice says.
   */
  /**
   * 070 FR-025: the folders the OS withholds until the user allows throng (`PlatformServices.privacyProtectedRoots`).
   * Empty off macOS, so every failure there classifies exactly as before.
   */
  private privacyProtectedRoots: readonly string[] = [];

  setPrivacyProtectedRoots(roots: readonly string[]): void {
    this.privacyProtectedRoots = roots;
  }

  private failed(e: unknown, operation: FailureOperation = 'access', holder?: Holder): FailureEnvelope {
    const envelope = failure(e, operation, holder, this.privacyProtectedRoots);
    if (envelope.cause) this.logRaw?.(`[files] ${envelope.cause.raw}`);
    else logCaught(`files-service: ${operation}`, e);
    return envelope;
  }

  /**
   * Who is holding the item at `relPath`, best effort. Never throws — this is a failure path.
   *
   * `reportingWindowId` is the window that will SHOW the answer, which decides whether a holder in
   * another window gets that window named (FR-013a). Absent when the caller has no window — every
   * panel then reads as "here", which is the same answer a single-window session gives.
   */
  private async holderForRel(relPath: string, reportingWindowId?: number): Promise<Holder | undefined> {
    if (!this.root) return undefined;
    return this.holderFor(this.absOf(relPath), reportingWindowId);
  }

  /**
   * Who is holding the item at an ABSOLUTE path, best effort (050 T013). The transfer engine works
   * on absolute paths across every project root, so it cannot go through the root-relative form.
   * Never throws — this is a failure path.
   */
  async holderFor(absPath: string, reportingWindowId?: number): Promise<Holder | undefined> {
    if (!this.resolveHolder) return undefined;
    try {
      return await this.resolveHolder(absPath, reportingWindowId);
    } catch (error) {
      logExpected('files-service: identify holder', 'the holding process can exit between the failure and the lookup; the holder is reported as not identified', error);
      // Identifying a holder is inherently racy — the process can go between the failure and the
      // lookup. A lookup that fails degrades to "not identified", which is a stated outcome
      // (FR-012), never a second error on top of the first.
      return undefined;
    }
  }

  /** Notified with the absolute paths that a delete removed (FR-099) — the editor
   *  coordinator marks any open editor of a deleted file dirty. */
  setOnRestored(cb: (absPaths: string[]) => void): void {
    this.onRestored = cb;
  }

  setOnDeleted(cb: (absPaths: string[]) => void): void {
    this.onDeleted = cb;
  }

  /**
   * The move BRACKET (019 / #87, contracts/move-signal.md §1).
   *
   * `delete` has always announced itself; `move` announced nothing, so an in-app move reached the
   * editor coordinator only as the absence of a file — which the folder watch reads as a DELETE,
   * force-dirtying a buffer nobody edited and inviting the save that silently undoes the move.
   *
   * `onMoveStarted` fires BEFORE the first `fs.move`, and `onMoved` in a `finally` after the last:
   * the window in which the file is gone but the coordinator has not been told cannot exist, so no
   * clock is needed to outlast it (FR-004 — and FR-011 condemns exactly that shape one story over).
   */
  setOnMoveStarted(cb: (absPaths: readonly string[]) => void): void {
    this.onMoveStarted = cb;
  }

  /** Notified with the pairs that ACTUALLY moved — never the ones that were asked for (FR-001). */
  setOnMoved(cb: (moves: readonly MovePair[]) => void): void {
    this.onMoved = cb;
  }

  /** Point the service at a project's absolute root folder (or null = no project). */
  setRoot(absRoot: string | null): void {
    this.root = absRoot;
  }

  async list(relDir: string): Promise<ListResult> {
    if (!this.root) return { error: NO_ROOT };
    try {
      const abs = this.absOf(relDir);
      if (!(await this.within(abs))) return { error: OUTSIDE };
      return { entries: await this.fs.list(abs) };
    } catch (e) {
      logExpected('files-service: list', 'failed() logs the raw error and the explorer reports the cause', e);
      return this.failed(e);
    }
  }

  /**
   * 081 US8 (FR-070, FR-072a) — which of a listing's entries git ignores, for the explorer to fade. Folders carry a
   * trailing `/`. Asked of the active root only, and only for paths that stay inside it; with no root, or no
   * repository, the answer is empty. The listing never waits on this: the renderer asks after it has drawn.
   */
  async ignored(relPaths: readonly string[]): Promise<{ ignored: string[] }> {
    const root = this.root;
    if (!root) return { ignored: [] };
    const asked = relPaths.filter(staysInRoot);
    if (asked.length === 0) return { ignored: [] };
    return { ignored: [...(await this.ignoreOracle.ignored(root, asked))] };
  }

  async rename(relPath: string, newName: string, reportingWindowId?: number): Promise<OkOrError> {
    return this.exclusive(() => this.renameInBracket(relPath, newName, reportingWindowId));
  }

  private async renameInBracket(
    relPath: string,
    newName: string,
    reportingWindowId?: number,
  ): Promise<OkOrError> {
    if (!this.root) return { error: NO_ROOT };
    if (relPath === '') return { error: 'That is the project folder itself, so it was not renamed.' };
    const name = newName.trim();
    const problem = nameProblem(name);
    if (problem !== null) return { error: problem };
    // A rename IS a move (FR-006), and it had #87's hole identically: the file leaves the path every
    // open editor of it is pointing at. Same bracket, same callbacks — because it is the same fact,
    // and a second signal for it would be a second thing to keep in step.
    const moved: MovePair[] = [];
    let bracketOpen = false;
    try {
      const abs = this.absOf(relPath);
      // A rename changes the entry, never what a link points at, so the entry is what is confined (#889).
      if (!(await this.entryWithin(abs))) return { error: OUTSIDE };
      // Renaming to the current name is a success no-op — the exists-check would
      // otherwise wrongly report "already exists" (FR-070, belt-and-braces). It moved
      // nothing, so it announces nothing.
      if (name === basename(abs)) return { ok: true };
      const dest = join(dirname(abs), name);
      // 026 / #194 — A CASE-ONLY RENAME IS A RENAME, and it used to be refused as a collision with
      // ITSELF. The guard above is case-SENSITIVE, so `Job specs` → `Job Specs` correctly is not a
      // no-op; `exists(dest)` on the very next line then resolves case-INSENSITIVELY on NTFS, finds
      // this same item, and reports "already exists" about the thing being renamed.
      //
      // Source and destination always share a directory here (`dest` is built from `dirname(abs)`),
      // so they can differ only in the leaf — which makes a case-insensitive leaf match exactly the
      // question "is the destination this item?". Asking it BEFORE the existence probe is the whole
      // fix. A genuinely different sibling still fails the probe below (FR-003).
      //
      // Compared case-insensitively rather than via `realpath` deliberately: no syscall, so it
      // cannot race, and it does not conflate a symlink with its target the way realpath would.
      //
      // NOTE for anyone reading #194's implementation hint: the two-step rename via a temporary name
      // it recommends is NOT needed. Measured on this platform, `fs.rename` performs a case-only
      // rename directly for both files and folders. A temp-name dance would open a window in which
      // the user's file exists under neither name, which is strictly worse (research R1).
      //
      // 070 T067 (FR-020): FULL paths, not leaves. The host's rules are per volume on macOS — a case-sensitive root
      // keeps case below it — and a root can match only an absolute path. Compared as leaves, every Mac volume read as
      // case-insensitive, and a rename onto a differently-cased SIBLING on a case-sensitive volume replaced it.
      const isSelfRename = pathCompareKey(dest) === pathCompareKey(abs);
      if (!isSelfRename && (await this.fs.exists(dest))) {
        return { error: 'A file or folder with this name already exists.' };
      }
      // Inside the try that owns the `finally`, exactly as `move` does it. It sat outside, so a
      // coordinator callback that threw took the bracket's close with it — and every doc it had
      // opened stayed `movePending` for the rest of the session, unable ever again to be dirtied by
      // a genuine external delete (FR-009/AC7, lost in silence).
      bracketOpen = true;
      this.onMoveStarted?.([abs]);
      moved.push({ from: abs, to: await this.fs.rename(abs, name) });
      return { ok: true };
    } catch (e) {
      logExpected('files-service: rename', 'failed() logs the raw error and the explorer reports the cause', e);
      /*
       * The holder is looked up ONLY when the failure can actually name one.
       *
       * `held` is the one kind whose sentence mentions a holder. Asking unconditionally cost a
       * `terminal.list { refreshCwd }` round trip plus a PEB read per running terminal on EVERY
       * rename failure — including `ENOENT` and unrecognised ones, where the answer is discarded.
       * Worse, the `await` sits inside the `catch`, so it also delayed the `finally` that closes the
       * move bracket by that round trip: every open document stayed `movePending` for longer than
       * the operation took, for an answer nobody would read.
       */
      const holder = holdsTheAnswer(e) ? await this.holderForRel(relPath, reportingWindowId) : undefined;
      return this.failed(e, 'lock', holder);
    } finally {
      if (bracketOpen) this.onMoved?.(moved);
    }
  }

  async move(srcRelPaths: readonly string[], destRelDir: string): Promise<OkOrError> {
    return this.exclusive(() => this.moveInBracket(srcRelPaths, destRelDir));
  }

  private async moveInBracket(srcRelPaths: readonly string[], destRelDir: string): Promise<OkOrError> {
    if (!this.root) return { error: NO_ROOT };
    // What ACTUALLY moved, accumulated as each `fs.move` resolves — never the requested list.
    // This method returns on the first disallowed item below, so a half-succeeded batch is the
    // ordinary case, not an edge one: announcing the request would re-point an editor onto a path
    // its file never reached. The lesson `delete` already learnt with `removed[]` (:140-165).
    const moved: MovePair[] = [];
    let bracketOpen = false;
    try {
      const destAbs = this.absOf(destRelDir);
      if (!(await this.within(destAbs))) return { error: OUTSIDE };
      const rootReal = await this.fs.realpath(this.root);
      const destReal = await this.fs.realpath(destAbs);
      // The bracket opens BEFORE the first `fs.move` (FR-004) — the moment after which a watch
      // could see a file gone. It is deliberately opened over every requested source, before the
      // per-item checks below decide which of them actually go: a doc the move never reaches
      // simply has its `movePending` cleared again when the bracket closes, whereas a doc left
      // OUTSIDE the bracket for a move that did happen is #87.
      bracketOpen = true;
      this.onMoveStarted?.(srcRelPaths.filter((rel) => rel !== '').map((rel) => this.absOf(rel)));
      for (const rel of srcRelPaths) {
        if (rel === '') return { error: 'That is the project folder itself, so it was not moved.' };
        const srcAbs = this.absOf(rel);
        // The entry moves, not what a link points at: a link to a folder outside the project, or a dangling one, is an
        // item of the project and moves as the link (#889).
        const srcReal = await entryRealPath(this.fs, srcAbs);
        // Dropping an item onto its OWN current folder is a no-op — never the
        // "already exists" error (FR-080). A drop into a different folder still
        // collision-checks below.
        const srcParentReal = await this.fs.realpath(dirname(srcAbs));
        if (srcParentReal === destReal) continue;
        if (!isDropAllowed(srcReal, destReal, rootReal)) {
          return { error: 'That destination is the item itself, inside it, or outside the project, so nothing was moved.' };
        }
        if (await this.fs.exists(join(destAbs, basename(srcAbs)))) {
          return { error: `"${basename(srcAbs)}" already exists in the destination.` };
        }
        moved.push({ from: srcAbs, to: await this.fs.move(srcAbs, destAbs) });
      }
      return { ok: true };
    } catch (e) {
      logExpected('files-service: move', 'failed() logs the raw error and the explorer reports the cause', e);
      return this.failed(e, 'lock');
    } finally {
      // ALWAYS close a bracket that opened — on success, on the early error return above, and on
      // a throw. One that never closes leaves a document `movePending` for the rest of the
      // session, and it could then never be dirtied again by a genuine external delete: AC7's
      // behaviour, lost silently.
      if (bracketOpen) this.onMoved?.(moved);
    }
  }

  async delete(relPaths: readonly string[], mode: DeleteMode): Promise<DeleteResult> {
    if (!this.root) return { error: NO_ROOT };
    // Delete EVERY item independently: one failure (a locked file, or an item
    // already removed because a selected parent folder was deleted first) must not
    // abort the rest of a mixed files+folders selection. Items already gone are a
    // success (nothing to do); real failures are collected and reported once.
    const failures: string[] = [];
    /** The first system reason a failure carried: the notice says what went wrong, not only which item. */
    let reason: string | null = null;
    const removed: string[] = [];
    const removedRel: string[] = [];
    const failedRel: string[] = [];
    for (const rel of relPaths) {
      if (rel === '') {
        failures.push('the project root');
        failedRel.push(rel);
        continue;
      }
      const abs = this.absOf(rel);
      try {
        // Existence first: an item already removed (a selected parent folder was
        // deleted before it) is a no-op, not a failure — and the confinement check runs
        // realpath on its folder, which would otherwise throw on the now-missing path.
        // The ENTRY is confined, not its target: deleting a link removes the link (#889).
        if (!(await this.fs.exists(abs))) continue;
        if (!(await this.entryWithin(abs))) {
          failures.push(basename(abs));
          failedRel.push(rel);
          continue;
        }
        if (mode === 'recycle') await this.fs.trash(abs);
        else await this.fs.delete(abs);
        removed.push(abs);
        removedRel.push(rel);
      } catch (error) {
        logCaught(`files-service: delete ${abs}`, error);
        failures.push(basename(abs));
        failedRel.push(rel);
        reason ??= error instanceof Error ? error.message : String(error);
      }
    }
    // Let the editor coordinator mark any open editor of a removed file dirty (FR-099).
    if (removed.length > 0) this.onDeleted?.(removed);
    if (failures.length === 0) return { ok: true };
    // `removed` and `failed` let the window record one undo entry for what did reach the bin (082 FR-086).
    return {
      error: `Could not delete ${failures.length} item${failures.length === 1 ? '' : 's'} (${failures.join(', ')}).${reason ? ` ${reason}` : ''}`,
      removed: removedRel,
      failed: failedRel,
    };
  }

  /**
   * Does this root-relative path exist inside the project? (024 US3, #85.)
   *
   * The undo engine has to know whether the world still matches the entry it is about to replay —
   * whether the file is still where it was, and whether something has since taken the name it wants
   * to restore. The renderer is sandboxed and cannot look, so it asks here, and the answer is
   * CONFINED: a path outside the project is "no", not a probe that reveals what lives there.
   */
  async existsInProject(relPath: string): Promise<boolean> {
    if (!this.root) return false;
    try {
      const abs = this.absOf(relPath);
      if (!(await this.fs.exists(abs))) return false;
      // The entry, as the operation being undone saw it: a link inside the project is there wherever it points (#889).
      return await this.entryWithin(abs);
    } catch (error) {
      logExpected('files-service: check exists in project', 'a path removed between the existence check and resolving it reads as absent', error);
      return false;
    }
  }

  /**
   * Put a deleted item back where it came from (024 US3, #85 — undo of a delete).
   *
   * Confined exactly as every other operation is: the path is checked against the project root
   * BEFORE the restore, so an undo entry carrying a path from outside the project — a stale stack, a
   * project whose root has since changed — cannot write anywhere it likes. `deletedAt` disambiguates
   * when the Recycle Bin holds several versions of one path; the closest at-or-before wins.
   *
   * A refusal is a MESSAGE, never a silent no-op: the item may have been purged from the Recycle
   * Bin, or restored by hand already, and a user who pressed undo and saw nothing happen would
   * reasonably conclude undo is broken rather than that the file is gone.
   */
  async restoreDeleted(relPath: string, deletedAt: number): Promise<OkOrError> {
    if (!this.root) return { error: NO_ROOT };
    if (relPath === '') return { error: OUTSIDE };
    const abs = this.absOf(relPath);
    // `within` resolves real paths, and the item does NOT exist yet — so confinement is checked
    // against the containing directory, which does.
    if (!(await this.within(dirname(abs)))) return { error: OUTSIDE };
    try {
      await this.fs.restoreFromTrash(abs, deletedAt);
      // Tell the editor layer the file is back, so an editor the DELETE marked dirty can recover
      // rather than staying dirty over a file that is sitting on disk again.
      this.onRestored?.([abs]);
      return { ok: true };
    } catch (error) {
      logCaught('files-service: restore deleted item', error);
      return {
        error: `Could not restore "${basename(abs)}" — it may no longer be in the ${trashTerm()}. (${(error as Error).message})`,
      };
    }
  }

  async newFolder(destRelDir: string): Promise<NewFolderResult> {
    if (!this.root) return { error: NO_ROOT };
    try {
      const destAbs = this.absOf(destRelDir);
      if (!(await this.within(destAbs))) return { error: OUTSIDE };
      const siblings = (await this.fs.list(destAbs)).map((e) => e.name);
      const name = dedupeName('New folder', siblings, 'numbered');
      await this.fs.mkdir(join(destAbs, name));
      return { relPath: joinRel(destRelDir, name) };
    } catch (e) {
      logExpected('files-service: new folder', 'failed() logs the raw error and the explorer reports the cause', e);
      return this.failed(e);
    }
  }

  /** Create a new empty file under `destRelDir` (a de-duplicated name), then the
   *  caller enters inline rename on it (FR-096). */
  async newFile(destRelDir: string): Promise<NewFolderResult> {
    if (!this.root) return { error: NO_ROOT };
    try {
      const destAbs = this.absOf(destRelDir);
      if (!(await this.within(destAbs))) return { error: OUTSIDE };
      const siblings = (await this.fs.list(destAbs)).map((e) => e.name);
      const name = dedupeName('New file.txt', siblings, 'numbered');
      await this.fs.writeBytes(join(destAbs, name), new Uint8Array());
      return { relPath: joinRel(destRelDir, name) };
    } catch (e) {
      logExpected('files-service: new file', 'failed() logs the raw error and the explorer reports the cause', e);
      return this.failed(e);
    }
  }

  /**
   * Reveal a document by its ABSOLUTE path, confined by what is open rather than by a root (#273).
   *
   * ══ WHY THIS EXISTS BESIDE `reveal` ══
   *
   * Every other operation here is root-relative, and resolves against the one root the main
   * window's explorer last set. That is right for the explorer, which is the only caller that has a
   * relative path and is the only surface mounted in the main window — and wrong for every panel
   * menu, because a Panel's file is not necessarily under that root, or under ANY root:
   *
   *   - A Panel torn out of project B into a sub-workspace window keeps project B's file while the
   *     main window has moved on to project A. A relative path then resolves under A: a wrong
   *     result, silently, and the same relative path may well exist there.
   *   - A Panel CREATED inside a sub-workspace is ROOTLESS — it can open a file from anywhere on the
   *     workstation and belongs to no project at all. There is no root to be relative to, so the
   *     caller could not build a relative path even if it wanted one. "Open in OS Explorer" was
   *     therefore enabled and did NOTHING for such a panel.
   *
   * Both callers already hold the absolute path. Making them destroy it to satisfy a root-relative
   * API is what produced the two defects, so this takes the path they have.
   *
   * ══ WHAT CONFINES IT, SINCE A ROOT CANNOT ══
   *
   * The open-document registry: a path may be revealed exactly while some Panel, in some window, is
   * showing it. That is a tighter bound than a project root rather than a looser one — a root
   * permits every file beneath it including ones nothing has opened, while this permits only files
   * the user is already looking at. It is also the only bound that can express a rootless panel's
   * legitimate reach without permitting the whole filesystem.
   *
   * Injected, for the reason `resolveHolder` is: this service knows about a filesystem and nothing
   * else. Absent (never wired, as in a test that does not care) the answer is NO — a confinement
   * check that fails open is not a confinement check.
   */
  async revealDocument(absPath: string): Promise<OkOrError> {
    if (!absPath) return { error: OUTSIDE };
    if (!this.isDocumentOpen?.(absPath)) return { error: OUTSIDE };
    try {
      const { kind } = await this.fs.stat(absPath);
      if (kind === 'file') await this.revealFile(absPath);
      else await this.shell.openFolder(absPath);
      return { ok: true };
    } catch (e) {
      logExpected('files-service: reveal document', 'failed() logs the raw error and the explorer reports the cause', e);
      return this.failed(e);
    }
  }

  /**
   * Open a project's ROOT folder in the OS file manager, by project id (#681 — the project list's
   * Open in OS Explorer).
   *
   * Not `reveal('')`: that resolves against the root the main window's explorer last set, which is
   * the ACTIVE project's, and the project list offers this on every row, loaded or not. The id is
   * resolved here rather than trusting a path from the renderer, so nothing but a registered project
   * root is reachable. Unresolvable (or no resolver wired) is a refusal — a lookup that fails open
   * would open whatever path it was handed. A root that no longer exists fails through `failed`, the
   * same path the explorer's reveal reports through.
   */
  async revealProjectRoot(projectId: string): Promise<OkOrError> {
    const root = projectId && this.projectRootOf ? await this.projectRootOf(projectId) : null;
    if (!root) return { error: UNKNOWN_PROJECT };
    try {
      await this.fs.stat(root);
      await this.shell.openFolder(root);
      return { ok: true };
    } catch (e) {
      logExpected('files-service: reveal project root', 'failed() logs the raw error and the project list reports the cause', e);
      return this.failed(e);
    }
  }

  /**
   * The seam's reveal, with a refusal raised as the error these methods already report (`failed`).
   * 045 T229 made the seam RESOLVE a refusal with the OS's words instead of throwing; the explorer's
   * two reveals keep the reporting they had.
   */
  private async revealFile(absPath: string): Promise<void> {
    const result: ShellActionResult | undefined = await this.shell.revealInFileManager(absPath);
    // `undefined` is a seam written before T229 (a test double): it did not refuse.
    if (result !== undefined && !result.ok) throw new Error(result.osReason);
  }

  /** Open in OS file explorer: file → reveal-and-select; folder/root → open contents. */
  async reveal(relPath: string): Promise<OkOrError> {
    if (!this.root) return { error: NO_ROOT };
    try {
      const abs = this.absOf(relPath);
      if (!(await this.within(abs))) return { error: OUTSIDE };
      const { kind } = await this.fs.stat(abs);
      if (kind === 'file') await this.revealFile(abs);
      else await this.shell.openFolder(abs);
      return { ok: true };
    } catch (e) {
      logExpected('files-service: reveal', 'failed() logs the raw error and the explorer reports the cause', e);
      return this.failed(e);
    }
  }

  /**
   * Run `op` after every bracket queued before it, and before every one queued after (FR-004).
   *
   * The chain is never broken by a failure: `op` already returns `{ error }` rather than throwing
   * (FR-025), and the `catch` here is the belt-and-braces that guarantees one rejected link cannot
   * wedge every move for the rest of the session.
   *
   * Public since 050 (R2): the transfer engine runs every paste, drag and cross-project undo inside
   * this same queue, so "file operations run one at a time" (FR-019e) is one queue, not two.
   */
  exclusive<T>(op: () => Promise<T>): Promise<T> {
    const run = this.moveQueue.then(op, op);
    this.moveQueue = run.catch((error: unknown) => {
      logExpected('files-service: file-operation queue', 'a rejected operation was reported to its own caller; the queue only waits for it', error);
    });
    return run;
  }

  /**
   * Open the move bracket for an operation that runs OUTSIDE this service (050 T013 — the transfer
   * engine). Only valid inside {@link exclusive}: the bracket's close clears every open doc, which is
   * exact only while one bracket is open at a time.
   */
  beginMoveBracket(absPaths: readonly string[]): void {
    this.onMoveStarted?.(absPaths);
  }

  /** Close a bracket opened by {@link beginMoveBracket}, with exactly the pairs that moved. */
  endMoveBracket(moves: readonly MovePair[]): void {
    this.onMoved?.(moves);
  }

  /** The active project's absolute root, or null (050 T013 — the transfer engine's target bound). */
  activeRoot(): string | null {
    return this.root;
  }

  private absOf(rel: string): string {
    return rel ? join(this.root as string, rel) : (this.root as string);
  }

  private async within(abs: string): Promise<boolean> {
    const rootReal = await this.fs.realpath(this.root as string);
    const real = await this.fs.realpath(abs);
    return isWithinRoot(rootReal, real);
  }

  /**
   * Is the ENTRY at `abs` inside the project — for an operation on the entry itself (delete, rename, move), which never
   * reads through it? A link inside the root is an item of the project wherever it points, and a dangling one has no
   * target to resolve at all; resolving `abs` itself judged both by their targets and refused them (#889).
   */
  private async entryWithin(abs: string): Promise<boolean> {
    const rootReal = await this.fs.realpath(this.root as string);
    const real = await entryRealPath(this.fs, abs);
    // The root itself is no entry of the project (`x/..` normalises onto it).
    return real !== rootReal && isWithinRoot(rootReal, real);
  }
}

/**
 * Where the entry at `abs` itself lives: its folder's real path joined with its own name, so the links on the way to it
 * are resolved and the entry, when it is a link, is not followed (#889). A dangling link resolves like any other entry.
 */
export async function entryRealPath(fs: Pick<IFileSystem, 'realpath'>, abs: string): Promise<string> {
  return join(await fs.realpath(dirname(abs)), basename(abs));
}

/**
 * What the user is told when a file operation fails (029, FR-011).
 *
 * ══ WHY THE OPERATION IS A PARAMETER ══
 *
 * This returned `e.message` verbatim, which is #196: `EBUSY: resource busy or locked, rename 'C:\…'`
 * names no cause, and `EPERM: operation not permitted` names the WRONG one — it reads as a
 * permissions problem when the folder is simply open somewhere else.
 *
 * `EPERM` means both on Windows and the errno cannot separate them, so the caller says which kind of
 * operation it attempted. That judgement has to live at the call site because only the call site
 * knows; guessing centrally is how #196's exact harm gets reproduced in a new place.
 *
 * A failure matching none of the five kinds is returned UNCHANGED (FR-011b) — which is what makes
 * this incapable of making anything worse than it already is.
 */
export function failure(
  e: unknown,
  operation: FailureOperation = 'access',
  holder?: Holder,
  privacyProtectedRoots?: readonly string[],
): FailureEnvelope {
  const raw = e instanceof Error ? e.message : String(e);
  // 070 FR-025: the errno's own path, because only where it lies tells a privacy refusal from an ACL one.
  const path = e instanceof Error ? (e as NodeJS.ErrnoException).path : undefined;
  const cause = classifyFailure(e, { subject: subjectOf(raw), operation, holder, path, privacyProtectedRoots });
  return cause ? { error: causeMessage(cause), cause } : { error: raw };
}

/**
 * Would knowing the holder change what this failure SAYS? (029, FR-013.)
 *
 * Only `held` renders a holder — `causeMessage` puts it after "is open in…", and every other kind's
 * sentence has nowhere to put one. On a lock-class operation that is exactly `EBUSY` and `EPERM`,
 * which is why the two are named here rather than the kind being re-derived: this runs BEFORE
 * classification, on the failure path, to decide whether classification needs an expensive answer.
 */
export function holdsTheAnswer(error: unknown): boolean {
  const code = error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined;
  return code === 'EBUSY' || code === 'EPERM';
}

/**
 * The subject a raw errno message is about — the last segment of the first path it quotes.
 *
 * FR-017 asks for prose that NAMES the folder, and in a raw errno the only place that name survives
 * is inside the path. Extracting it is the difference between "a path appears in the string" and
 * "the sentence names the thing".
 */
function subjectOf(raw: string): string {
  const quoted = /'([^']+)'|"([^"]+)"/.exec(raw);
  const path = quoted?.[1] ?? quoted?.[2];
  if (!path) return 'this item';
  const parts = path.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}
