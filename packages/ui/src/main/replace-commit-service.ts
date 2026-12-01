/**
 * ReplaceCommitService — the one operation in 043 that writes (T086, data-model §6,
 * contracts/file-search-ipc.md `throng:fileSearch:commit`, research R7/R8/R9).
 *
 * ══ WHY THE WHOLE OPERATION IS ONE MAIN-SIDE TURN ══
 *
 * The renderer cannot answer "does this file have an open editor" without a race, and it cannot
 * answer it at all for a file in a BACKGROUND tab: only the active tab's panels are mounted, so
 * that document has an authority and no view and no replica (R7). A commit driven from the renderer
 * would skip such a file's buffer edit and also decline its disk write — because `isOpen()`
 * correctly reports it open — leaving it untouched with no error anywhere. That is a data-shaped
 * defect invisible to any test that opens one tab.
 *
 * So the partition, the pre-write re-check and the write all happen here, in one turn, and the
 * buffer half goes through {@link EditorCoordinator.bulkReplace} rather than through any view.
 *
 * ══ THE THREE RULES THAT LOOK LIKE BELT AND BRACES AND ARE NOT ══
 *
 * 1. **`isOpen` is re-checked immediately before each `writeBytes`** (R8). Nothing makes
 *    ask-then-write atomic: a `load()` can register a path between the partition and the write, and
 *    every `await` in this file is a window. `EditorCoordinator.save` already re-runs `openOrFocus`
 *    before a Save-As write for this same hazard, and this follows it.
 * 2. **Every match is re-verified against CURRENT content immediately before its write** (FR-054),
 *    unconditionally — not only for files a scan marked stale. Staleness marking informs the user;
 *    this is what protects the file, and it runs regardless of what the marking says.
 * 3. **The direct write is `decode` → replace → `encode`** with the same `{encoding, hasBom,
 *    lineEnding}` the decode reported (R9). A plain read/write would rewrite every CRLF as LF and
 *    drop the BOM — silently, in files the user never opened.
 */
import { Text } from '@codemirror/state';
import {
  MAX_COMMIT_SNIPPET_CHARS,
  applyReplacements,
  logCaught,
  postCommitSnippets,
  resolveSaveConfinement,
  toAbsPath,
  textFingerprint,
  verifyEdits,
  type OwnCommit,
  type AppSettings,
  type EncodingId,
  type IFileSystem,
  type Match,
  type MatchModes,
  type SnippetView,
} from '@throng/core';
import { realRoots } from './real-roots.js';
import { rewriteFailureFor, textFileRewrite, type RewriteFailure } from './text-file-rewrite.js';

/** One file's worth of intended writes, as the panel listed them (data-model §6). */
export interface CommitTarget {
  readonly relPath: string;
  /** Offsets as SCANNED. Re-verified against current content before anything is written. */
  readonly edits: readonly Match[];
  /** 082 FR-141 — the fingerprint of the file's text at the scan the rows came from. */
  readonly fingerprint?: string;
}

export interface CommitRequest {
  /**
   * WHICH panel is committing (FR-083c).
   *
   * Sent by the renderer since the channel existed, and read only now, because only now does
   * anything depend on it: a file this panel's own commit changed must not be marked stale in this
   * panel's own results, and must still go stale in any other panel's. "The project" is not a fine
   * enough answer — two panels can be searching one project — so the writer is named.
   */
  readonly panelId: string;
  readonly projectRoot: string;
  readonly term: string;
  readonly modes: MatchModes;
  /** May be empty — a valid deletion (FR-046a), with no branch of its own anywhere below. */
  readonly replacement: string;
  readonly targets: readonly CommitTarget[];
  /** FR-057b — the user has read the file count and agreed. */
  readonly confirmedIrreversible: boolean;
  /**
   * 082 FR-141 — which scan the rows came from (the panel's results generation). A commit from another scan starts
   * an empty ledger: a fresh scan's offsets already reflect every earlier commit, so no earlier shift applies to them.
   */
  readonly scan?: number;
}

/** FR-054a — the match could no longer be found, so nothing was written at that position. */
export interface RefusedCommit {
  readonly relPath: string;
  readonly reason: 'matchGone';
  /** 082 FR-143 — each refused row, by the offsets the caller asked with. */
  readonly offsets: readonly Match[];
  /** 082 FR-143 — the same file also had rows written: it is changed in part, not refused. */
  readonly partly: boolean;
}

/**
 * FR-086 asked for this document to be saved and the save did not happen (FR-058).
 *
 * SEPARATE from {@link FailedCommit}, and that is the whole point of it: the replacement SUCCEEDED —
 * it is in the buffer, it is undoable, and the file is named in `changedInBuffer`. Reporting it as a
 * failed replacement would tell the user their text was not replaced, which is false. What did not
 * happen is the save, so that is what is said, and the document is left in exactly the state FR-053c
 * describes: dirty, with the replacement pending.
 */
export interface UnsavedCommit {
  readonly relPath: string;
  /** `EditorService`'s own `SaveReason`, said in the vocabulary the notice already words. */
  readonly reason: string;
}

export interface FailedCommit {
  readonly relPath: string;
  /**
   * Read through the editor's own detection (059 FR-051): a UTF-16 or Windows-1252 file is rewritten in
   * its own encoding, and the refusals are the editor's — `binary`, `utf32`, `not-decodable` — plus
   * `unrepresentable`, a replacement the file's encoding cannot hold. Nothing is written for any of them.
   */
  readonly reason: RewriteFailure;
  /** The file's encoding, for `not-decodable` and `unrepresentable`, so the report can name it. */
  readonly encoding?: EncodingId;
}

/**
 * What happened, in four arrays — reported ONCE, by whatever owns the operation (FR-058).
 *
 * Four rather than a flat list of per-file results, because the user's question is not "what
 * happened to each file" but "what changed, what did not, and why" — and the answer to the first
 * half divides on a line that matters: `changedOnDisk` is irreversible (FR-057a) and
 * `changedInBuffer` is an ordinary undo away.
 */
export interface CommitOutcome {
  readonly changedInBuffer: readonly string[];
  readonly changedOnDisk: readonly string[];
  readonly refused: readonly RefusedCommit[];
  readonly failed: readonly FailedCommit[];
  /**
   * FR-086 — documents that were clean, were replaced, and could NOT then be saved.
   *
   * A subset of `changedInBuffer` rather than a fifth kind of file: every entry here also appears
   * there, because the replacement landed. Empty on the ordinary path, and empty for every document
   * that was already dirty — FR-086a asks for no save at all in that case, so there is nothing that
   * could fail.
   */
  readonly notSaved: readonly UnsavedCommit[];
  /**
   * FR-086 — documents that were clean, were replaced, and WERE then saved.
   *
   * Also a subset of `changedInBuffer`, and it is not `notSaved` inverted. Absence from `notSaved`
   * means "saved OR no save was owed", which cannot separate a file that is now on disk from one
   * still holding the user's own unsaved work beside the replacement — and that separation is
   * exactly what the summary has to count. Before FR-086 every buffer file was unsaved, so the
   * notice could say so of all of them; now it cannot, and a fact it can add up is the honest fix.
   */
  readonly saved: readonly string[];
  /**
   * WHICH of the requested edits were written, per file, at the offsets the caller asked with (#378).
   *
   * The four arrays above name FILES, and for FR-051's marking that was already a compromise: a file
   * with one refused match left every one of its rows unmarked, because nothing could say which had
   * landed. For #378 it is not a compromise but the defect. A panel replacing a scan's rows one at a
   * time must rebase the rows it has not committed yet past the ones it has, and a file-level answer
   * cannot tell it how far — so it kept naming scanned offsets, and in a file of ADJACENT matches
   * whose replacement contains the term, a stale offset still holds a match: the one the previous
   * replacement inserted. The second commit then wrote over the middle of the first.
   *
   * Empty for a file that wrote nothing. Never a count: two rows naming one match are one write.
   */
  readonly applied: readonly AppliedCommit[];
}

/** One file's worth of writes that landed, in the caller's own coordinates (#378). */
export interface AppliedCommit {
  readonly relPath: string;
  readonly edits: readonly AppliedEdit[];
}

/**
 * One write that landed: the offset the CALLER asked with, and what that line SAYS now (FR-083b).
 *
 * The snippet rides on the edit rather than in a parallel array, because the two must not be able to
 * come apart: a caller reads its row back by `from`, and a snippet list indexed separately would be
 * one filtered array away from labelling every row with its neighbour's text.
 *
 * `undefined` past {@link MAX_COMMIT_SNIPPET_CHARS} — the write still happened, and the panel falls
 * back to the replacement it recorded. That constant states the consequence.
 */
export interface AppliedEdit extends Match {
  readonly snippet?: SnippetView;
}

export type CommitResult =
  | { committed: false; reason: 'needsConfirmation'; unopenedFileCount: number }
  | { committed: true; outcome: CommitOutcome };

/**
 * What this service needs from the editor side, and nothing more.
 *
 * A narrow interface rather than the concrete `EditorCoordinator`, so the dependency is stated as
 * two questions — "is it open" and "apply this edit through its authority" — rather than as a class
 * with sixty methods. `EditorCoordinator` satisfies it structurally.
 */
export interface BulkEditTarget {
  isOpen(absPath: string): boolean;
  /**
   * Apply a commit's edits to an OPEN document through its authority (FR-052, FR-057).
   *
   * Returns `null` when no open document holds the path — which the caller treats as "it closed
   * under us", not as a failure.
   */
  bulkReplace(req: {
    absPath: string;
    term: string;
    modes: MatchModes;
    replacement: string;
    edits: readonly Match[];
    /** 082 FR-141 — this panel's own earlier commits in the file, the only movement a row may follow. */
    ownCommits?: readonly OwnCommit[];
    /** 082 FR-141 — the fingerprint the document's text must have, else every row is refused. */
    expectedFingerprint?: string;
  }): {
    applied: readonly Match[];
    /**
     * Where those writes landed in the text as it was BEFORE the edit — `EditVerification`'s own
     * array, paired index-for-index with `applied` (FR-083b).
     *
     * Reported alongside `applied` rather than folded into it because the two are in different
     * coordinate systems and the re-derivation needs both: `applied` names the row, `applicable`
     * names the position, and `after` is the text that position moved in.
     */
    applicable: readonly Match[];
    refused: number;
    /** 082 FR-143 — the refused rows, at the offsets the caller gave. */
    gone: readonly Match[];
    /** The document AFTER the dispatch — the one new text FR-083b's snippets are derived from. */
    after: Text;
    /** WHICH document, so {@link BulkEditTarget.save} can name it rather than re-resolve the path. */
    documentId: string;
    /** Was it clean immediately BEFORE this edit (FR-086)? Sampled by the authority; see its note. */
    wasClean: boolean;
  } | null;
  /**
   * Save one document through the authority (FR-086) — the SAME `EditorCoordinator.save` a Ctrl+S
   * goes through, and deliberately nothing narrower.
   *
   * Keeping the authority the only writer is the requirement rather than an implementation taste:
   * this is the path that marks the document saved, drops its recovery temp, records its own write
   * against the disk-changed notice, and mirrors `dirty: false` to EVERY window showing the document
   * — a save is an operation on the document, not on a view (Constitution XI). A `writeBytes` here
   * would do none of those, and would be the second original that rule forbids.
   */
  save(payload: { panelId: string }): Promise<
    { ok: true } | { ok: false; reason: string; error: string }
  >;
}

/**
 * The one thing the commit owes the SCAN side: that it wrote this file, and which panel did (FR-083c).
 *
 * A narrow interface rather than `FileSearchService`, following {@link BulkEditTarget}'s precedent
 * and for the same reason — the dependency is one sentence, not a class with a walk and a watcher in
 * it. `FileSearchService` satisfies it structurally.
 *
 * Optional on the constructor because a commit is still a commit with nothing listening: a unit-level
 * caller, or a commit for a panel whose run has been released, has no staleness to correct.
 */
export interface OwnWriteWitness {
  /** Before the write: a watcher report from here on is this commit's until it says otherwise. */
  expectOwnWrite(panelId: string, relPath: string): void;
  /** After the write landed: re-stamp it, so it is not stale to this panel. */
  noteOwnWrite(panelId: string, relPath: string): Promise<void>;
  /** The announced write did not happen: re-check the file instead. */
  abandonOwnWrite(panelId: string, relPath: string): Promise<void>;
}

export class ReplaceCommitService {
  /**
   * 082 FR-141 — per panel and file, the commits this service has written for it: where each wrote in the scan's
   * coordinates and how much longer the text became. A second commit whose row no longer holds follows ONLY these.
   * It belongs to one scan (its generation, term and modes); a commit for another scan starts a new ledger.
   */
  private readonly ledgers = new Map<string, { search: string; commits: OwnCommit[]; after: string }>();

  /** The fingerprint the file must hold: the one this panel's last commit left, else the scan's. */
  private expectedFingerprint(request: CommitRequest, target: CommitTarget): string | undefined {
    const held = this.ledgers.get(`${request.panelId}\u0000${target.relPath}`);
    return held !== undefined && held.search === JSON.stringify([request.term, request.modes, request.scan ?? null]) ? held.after : target.fingerprint;
  }

  private ledgerFor(request: CommitRequest, relPath: string): readonly OwnCommit[] {
    const held = this.ledgers.get(`${request.panelId}\u0000${relPath}`);
    return held !== undefined && held.search === JSON.stringify([request.term, request.modes, request.scan ?? null]) ? held.commits : [];
  }

  private recordCommits(request: CommitRequest, relPath: string, applied: readonly Match[], afterText: string): void {
    if (applied.length === 0) return;
    const key = `${request.panelId}\u0000${relPath}`;
    const search = JSON.stringify([request.term, request.modes, request.scan ?? null]);
    const held = this.ledgers.get(key);
    const commits = held !== undefined && held.search === search ? held.commits : [];
    for (const m of applied) commits.push({ from: m.from, delta: request.replacement.length - (m.to - m.from) });
    this.ledgers.set(key, { search, commits, after: textFingerprint(afterText) });
  }

  constructor(
    private readonly fs: IFileSystem,
    private readonly editors: BulkEditTarget,
    /**
     * Read at COMMIT time and by name, never captured.
     *
     * `search.inFiles.warnIrreversibleCommit` (FR-057c) is a safety preference: a user who turns it
     * on mid-session must be warned by the very next commit, and one who turns it off must not have
     * to restart to be believed.
     */
    private readonly settings: () => AppSettings,
    /**
     * FR-083c — told after each direct write, so this panel's own commit does not mark its own
     * results stale. Absent for a caller with no scan behind it.
     */
    private readonly ownWrites?: OwnWriteWitness,
    /**
     * FR-083b's size bound, as a parameter with the constant as its default.
     *
     * Injected only so a test can spend it without building a commit large enough to reach
     * {@link MAX_COMMIT_SNIPPET_CHARS} for real — which would be a slow test asserting the same
     * thing. Nothing in the application passes it.
     */
    private readonly snippetBudget: number = MAX_COMMIT_SNIPPET_CHARS,
  ) {}

  async commit(request: CommitRequest): Promise<CommitResult> {
    const confinement = resolveSaveConfinement(
      { ownerKind: 'project' },
      await realRoots(this.fs, { ownerRoot: request.projectRoot, allProjectRoots: [request.projectRoot] }),
    );

    const changedInBuffer: string[] = [];
    const changedOnDisk: string[] = [];
    const refused: RefusedCommit[] = [];
    const failed: FailedCommit[] = [];
    const notSaved: UnsavedCommit[] = [];
    const saved: string[] = [];
    const applied: AppliedCommit[] = [];

    const planned = request.targets
      .filter((t) => t.edits.length > 0)
      .map((t) => ({ target: t, absPath: toAbsPath(request.projectRoot, t.relPath) }));

    /*
     * FR-057b/c/d — the gate, BEFORE anything is written and computed from the partition rather
     * than from anything the renderer said.
     */
    const inFiles = this.settings().search.inFiles;
    const unopened = planned.filter(({ absPath }) => !this.editors.isOpen(absPath));
    if (!request.confirmedIrreversible && inFiles.warnIrreversibleCommit && unopened.length > 0) {
      return { committed: false, reason: 'needsConfirmation', unopenedFileCount: unopened.length };
    }

    /*
     * ONE budget for the whole commit (FR-083b), spent as the files are written.
     *
     * Per commit rather than per file, because the payload that crosses the process boundary is the
     * commit's, and a per-file bound over a thousand files bounds nothing.
     */
    let budget = this.snippetBudget;

    for (const { target, absPath } of planned) {
      /*
       * Re-asked here rather than reused from the partition above (R8). Between the two there has
       * been at least one `await` per preceding target, and a `load()` in any of those windows makes
       * this file open — at which point a disk write would land behind a live buffer.
       */
      const record = (outcome: PathOutcome): void => {
        if (outcome.kind === 'failed') {
          failed.push({
            relPath: target.relPath,
            reason: outcome.reason,
            ...(outcome.encoding ? { encoding: outcome.encoding } : {}),
          });
          return;
        }
        if (outcome.gone.length > 0) {
          refused.push({ relPath: target.relPath, reason: 'matchGone', offsets: outcome.gone, partly: outcome.applied.length > 0 });
        }
        if (outcome.applied.length > 0) {
          applied.push({ relPath: target.relPath, edits: outcome.applied });
          budget -= snippetChars(outcome.applied);
          (outcome.kind === 'buffer' ? changedInBuffer : changedOnDisk).push(target.relPath);
        }
        // FR-086 — the replacement landed and the save did not. Said here rather than in `failed`,
        // because the replacement did not fail; see {@link UnsavedCommit}.
        if (outcome.kind === 'buffer' && outcome.notSaved !== undefined) {
          notSaved.push({ relPath: target.relPath, reason: outcome.notSaved });
        }
        // FR-086 — and the positive fact, which the summary needs and cannot infer. A buffer file
        // that is NOT here is one the user still has to save: either it was already dirty with work
        // of their own (FR-086a) or its save failed and is in `notSaved` above.
        if (outcome.kind === 'buffer' && outcome.didSave === true) saved.push(target.relPath);
      };

      if (this.editors.isOpen(absPath)) {
        record(await this.applyInBuffer(request, target, absPath, budget));
        continue;
      }

      const outcome = await this.writeDirect(request, target, absPath, confinement.allowed, budget);
      /*
       * Rule 4 of the contract: a file that became OPEN under the commit takes the BUFFER path.
       *
       * `writeDirect`'s last `isOpen` is three awaits after the first one, so this is not a rare
       * branch — it is the ordinary outcome of the user opening the file while the commit runs.
       * Reporting it as an I/O failure told them a perfectly writable file could not be written and
       * left it with neither path taken.
       */
      record(
        outcome.kind === 'becameOpen'
          ? await this.applyInBuffer(request, target, absPath, budget)
          : outcome,
      );
    }

    return {
      committed: true,
      outcome: { changedInBuffer, changedOnDisk, refused, failed, notSaved, saved, applied },
    };
  }

  /**
   * The buffer path (FR-052, FR-057) — the file has an open document, so its authority owns the edit.
   *
   * Reached from TWO places, which is the whole reason it is a method: the partition finds the file
   * open, and `writeDirect` finds it open at its last check. The second is not an error case.
   *
   * ══ AND WHY IT IS THE PLACE FR-086'S SAVE LIVES ══
   *
   * `bulkReplace` reports whether the document was CLEAN in the same turn it edited it — the only
   * moment that question has a useful answer, since the edit itself dirties the document. This method
   * is what acts on that answer, because it is the one place that knows both facts at once: that
   * something landed, and that nothing of the user's own was pending before it.
   */
  private async applyInBuffer(
    request: CommitRequest,
    target: CommitTarget,
    absPath: string,
    budget: number,
  ): Promise<PathOutcome> {
    const applied = this.editors.bulkReplace({
      absPath,
      term: request.term,
      modes: request.modes,
      replacement: request.replacement,
      edits: target.edits,
      ownCommits: this.ledgerFor(request, target.relPath),
      expectedFingerprint: this.expectedFingerprint(request, target),
    });
    if (applied === null) {
      // It closed between the check and the call. Nothing was written anywhere, and the honest
      // report is that this file did not change.
      return { kind: 'failed', reason: 'io' };
    }
    this.recordCommits(request, target.relPath, applied.applied, applied.after.toString());
    const outcome: PathOutcome = {
      kind: 'buffer',
      // FR-083b — from the AUTHORITY's text after the dispatch, which is the only place the buffer
      // path's new text exists. Nothing is re-read and nothing is re-searched.
      applied: withSnippets(
        applied.applied,
        applied.applicable,
        applied.after,
        request.replacement.length,
        budget,
      ),
      gone: applied.gone,
    };

    /*
     * FR-086 / FR-086a — the one narrowing of "a commit saves nothing", and its two guards.
     *
     * `applied.length === 0`: nothing landed, so there is nothing of this commit's to write out.
     * Saving anyway would touch the file for a decision the commit did not make — and, through
     * FR-083c, mark it stale in the panel that just decided nothing about it.
     *
     * `!wasClean`: the user had unsaved work of their own in this buffer, and FR-053b stands word for
     * word — a commit never writes it out. That is why the dirty case is EXCLUDED rather than
     * deprioritised: the replacement joins their work in the buffer and both wait for their save.
     */
    if (outcome.applied.length === 0 || !applied.wasClean) return outcome;

    /*
     * FR-083c — this panel's own write, declared to the scan side before the save and settled after it, exactly as
     * `writeDirect` does it. The requirement names this save in as many words: a file changed only by this panel's
     * own commit, "including a save made under FR-086", is not marked stale by that commit. Declared BEFORE the save
     * because the save resolves over IPC, and a watcher report for its write can arrive long before it returns.
     *
     * Before FR-086 the buffer path changed no file and so had nothing to declare. It does now.
     */
    this.ownWrites?.expectOwnWrite(request.panelId, target.relPath);
    const saved = await this.editors.save({ panelId: applied.documentId }).catch(async (error: unknown) => {
      await this.ownWrites?.abandonOwnWrite(request.panelId, target.relPath);
      throw error;
    });
    if (!saved.ok) {
      await this.ownWrites?.abandonOwnWrite(request.panelId, target.relPath);
      // The replacement is still in the buffer and still undoable. What did not happen is the save,
      // so that is what is reported — never as a failed replacement (FR-058, {@link UnsavedCommit}).
      return { ...outcome, notSaved: saved.reason };
    }
    await this.ownWrites?.noteOwnWrite(request.panelId, target.relPath);
    return { ...outcome, didSave: true };
  }

  /**
   * The direct disk write (FR-053, FR-056, R9): `decode` → replace → `encode`, with confinement and
   * one last `isOpen` before the bytes go out.
   */
  private async writeDirect(
    request: CommitRequest,
    target: CommitTarget,
    absPath: string,
    allowed: (candidate: string) => boolean,
    budget: number,
  ): Promise<PathOutcome | { kind: 'becameOpen' }> {
    /*
     * Confinement on the RESOLVED path, the detection refusals (FR-058, 059 FR-051), the file's own
     * encoding, BOM and endings (FR-056), and R8's last `isOpen` with nothing between it and the write —
     * all `textFileRewrite`'s, shared with 054's task toggle.
     *
     * FR-083c — declared before the write can happen, and closed on every path: re-stamped once it landed, re-checked
     * when it did not (a failed write may still have changed the file, and then the panel's results really are
     * stale).
     */
    this.ownWrites?.expectOwnWrite(request.panelId, target.relPath);
    const outcome = await textFileRewrite(
      this.fs,
      absPath,
      { allowed, isOpen: (p) => this.editors.isOpen(p), fallbackEncoding: this.settings().editor.fallbackEncoding },
      (text) => {
        // FR-054, unconditionally, against the text as it is NOW — which is why the bytes are read
        // here and the scan's own metadata was deliberately discarded rather than carried. The
        // replacement is passed for the callers that still read it. A row whose position no longer holds follows only
        // this panel's own earlier commits in the file (082 FR-141), and anything else that moved it is refused.
        const checked = verifyEdits(text, request.term, request.modes, target.edits, request.replacement, this.ledgerFor(request, target.relPath), this.expectedFingerprint(request, target));
        const next =
          checked.applicable.length === 0 ? null : applyReplacements(text, checked.applicable, request.replacement);
        return { next, value: checked };
      },
    ).catch(async (error: unknown) => {
      await this.ownWrites?.abandonOwnWrite(request.panelId, target.relPath);
      throw error;
    });
    if (outcome.kind !== 'written') await this.ownWrites?.abandonOwnWrite(request.panelId, target.relPath);
    if (outcome.kind === 'failed' || outcome.kind === 'becameOpen') return outcome;
    const checked = outcome.value;
    if (outcome.kind === 'unchanged') {
      return { kind: 'disk', applied: [], gone: checked.gone };
    }
    const next = outcome.next;
    try {
      /*
       * FR-083c — settled immediately, with nothing between it and the write it was declared for (above).
       *
       * Here rather than once at the end of the commit, because the thing being raced is a debounced
       * watcher tick: a Replace All over many files would otherwise leave the first file's write
       * unaccounted for while the rest were still being written, and every one of those is a tick's
       * worth of window. Awaited for the same reason.
       *
       * The BUFFER path needs it too, but only since FR-086: a buffer edit changes no file, so no
       * watcher saw it — until a save writes one out. It is declared there for the same reason and in
       * the same place relative to the write, in {@link ReplaceCommitService.applyInBuffer}. It could
       * not be done inside `EditorCoordinator.save` itself: that method knows the document, and
       * FR-083c is a question about which FIND PANEL wrote the file, which only this service knows.
       */
      await this.ownWrites?.noteOwnWrite(request.panelId, target.relPath);
      this.recordCommits(request, target.relPath, checked.applied, next);
      return {
        kind: 'disk',
        // FR-083b — `next` is this file's whole new text, already in hand, so the snippets cost no
        // second read. Derived AFTER the write, so nothing describes text that never reached disk.
        applied: withSnippets(
          checked.applied,
          checked.applicable,
          Text.of(next.split('\n')),
          request.replacement.length,
          budget,
        ),
        gone: checked.gone,
      };
    } catch (e) {
      logCaught('replace-commit-service: write replacements to disk', e);
      return { kind: 'failed', reason: reasonFor(e) };
    }
  }
}

/**
 * What happened to ONE file, in the vocabulary the four outcome arrays are built from.
 *
 * `buffer` and `disk` are separate kinds rather than a flag because the distinction is the one the
 * user is told about: `changedOnDisk` is irreversible (FR-057a), `changedInBuffer` is one undo away.
 */
type PathOutcome =
  | { kind: 'failed'; reason: FailedCommit['reason']; encoding?: EncodingId }
  /** `applied` empty IS "nothing was written" — one fact, rather than a flag that can disagree. */
  | {
      kind: 'buffer' | 'disk';
      applied: readonly AppliedEdit[];
      gone: readonly Match[];
      /**
       * FR-086 asked for a save here and it did not happen — the reason, or absent.
       *
       * Absent covers BOTH "it saved" and "no save was owed", which is the right grain FOR THIS
       * FIELD: the caller's question here is only ever whether it must tell the user something
       * extra, and there is nothing to tell in either of those cases. Only the buffer path can carry
       * it.
       */
      notSaved?: string;
      /**
       * FR-086 saved this document, positively — and this is NOT `notSaved`'s absence inverted.
       *
       * The two are different questions and the summary needs both. `notSaved` absent means "saved
       * OR nothing was owed", which cannot tell a file that is now on disk from one that is still
       * dirty with the user's own work beside the replacement. The notice has to count exactly that
       * distinction, so it is stated rather than inferred.
       */
      didSave?: true;
    };

/**
 * Attach each write's re-derived snippet to the edit the caller asked with (FR-083b).
 *
 * The pairing is `postCommitSnippets`' contract — its answer is index-for-index with `applicable`,
 * and `applicable` is index-for-index with `applied` — so this is the one place the two coordinate
 * systems are joined, on both paths.
 */
function withSnippets(
  applied: readonly Match[],
  applicable: readonly Match[],
  after: Text,
  replacementLength: number,
  budget: number,
): AppliedEdit[] {
  const snippets = postCommitSnippets(after, applicable, replacementLength, budget);
  return applied.map((edit, i) => {
    const snippet = snippets[i];
    // Spread rather than mutate: `applied` entries come from `verifyEdits`, and the caller's array
    // is not this function's to write into.
    return snippet === undefined ? { from: edit.from, to: edit.to } : { ...edit, snippet };
  });
}

/** How much of the commit's budget one file's answer spent. */
function snippetChars(edits: readonly AppliedEdit[]): number {
  let spent = 0;
  for (const { snippet } of edits) {
    if (snippet) spent += snippet.before.length + snippet.matched.length + snippet.after.length;
  }
  return spent;
}

/** An OS error, said in the vocabulary FR-058 reports (data-model §6). */
const reasonFor: (e: unknown) => FailedCommit['reason'] = rewriteFailureFor;
