/**
 * EditorRecovery — crash/close survival for open editor documents (006 Phase E,
 * FR-041/042/043; extended by 016 FR-027/FR-027a/FR-027b).
 *
 * Writes each open document's in-progress content to `%APPDATA%\throng\recovery\<panelId>`
 * while it holds unsaved changes (independent of auto-save, and NOT a dirty signal — FR-053),
 * restores it on launch matched by panelId, and removes it once the document is clean again (save,
 * undo back to the saved text, revert, live reload — #881) or its editor closes. Owned by UI
 * main; uses `node:fs` directly (this is a UI-main module, not core).
 *
 * ## The snapshot is STRUCTURED (016, T088)
 *
 * It used to be the document's raw text and nothing else, which left nowhere to put the undo history
 * FR-027a asks to survive a crash. It is now JSON — `{version, text, history?}` — and, crucially,
 * **the history lives inside the snapshot rather than in a file beside it**. That is a safety
 * property, not tidiness: the history holds text the user CUT or DELETED (an API key removed from a
 * config file lives on in the stack after the file is clean), so it must never outlive the snapshot.
 * One file is one lifetime — whatever removes the snapshot removes the history with it, and there is
 * no second file anyone can forget to delete (FR-027b).
 *
 * A snapshot written by an OLDER BUILD is plain text and does not parse as one of these. It is read
 * as `{text: <the raw file>}` rather than discarded — an in-flight snapshot is, by definition, work
 * the user has not saved, and losing it on upgrade would be losing exactly the thing this module
 * exists to protect.
 */
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  boundHistory,
  isCodePageId,
  isEncodingId,
  type EncodingId,
  type LineEndingId,
  type LineFormat,
  type SerialisedHistory,
  logCaught,
  logExpected,
} from '@throng/core';

/** What a recovery snapshot remembers of a document's format (059 FR-015). */
export interface RecoveredFormat {
  encoding: EncodingId;
  hasBom: boolean;
  encodingChosen: boolean;
  lineFormat: LineFormat;
}

const isEnding = (x: unknown): x is LineEndingId => x === 'lf' || x === 'crlf' || x === 'cr';

/**
 * Validate a snapshot's format. Anything malformed is dropped — the restore then keeps the file's own
 * format, which is what a pre-059 snapshot does — rather than trusted into a save.
 */
export function parseFormat(raw: unknown): RecoveredFormat | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const f = raw as Record<string, unknown>;
  const line = f.lineFormat as Record<string, unknown> | undefined;
  if (!isEncodingId(f.encoding) || typeof f.hasBom !== 'boolean' || !line || !isEnding(line.lineEnding)) {
    return undefined;
  }
  const mixed = Array.isArray(line.mixedLineEndings) && line.mixedLineEndings.every(isEnding)
    ? (line.mixedLineEndings as LineEndingId[])
    : undefined;
  return {
    encoding: f.encoding,
    hasBom: isCodePageId(f.encoding) ? false : f.hasBom,
    encodingChosen: f.encodingChosen === true,
    lineFormat: mixed && mixed.length > 0 ? { lineEnding: line.lineEnding, mixedLineEndings: mixed } : { lineEnding: line.lineEnding },
  };
}

/** Encode a panelId into a safe flat filename (panelIds are opaque tokens). */
function safeName(panelId: string): string {
  return encodeURIComponent(panelId);
}

function decodeName(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch (error) {
    logExpected('editor-recovery: decode snapshot name', 'a file in the recovery folder that throng did not write need not be an encoded panel id', error);
    return name;
  }
}

/** A missing recovery folder or snapshot is the ordinary state; any other read failure is not. */
function isAbsent(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

/**
 * Marks a file as one of ours, and says which shape it is in.
 *
 * Without it, "does this parse as JSON?" is the test — and a document whose entire content happens
 * to be `{"text": "..."}` would be read as a snapshot of itself. Unlikely; not impossible; and the
 * failure would be silent data loss in the one component whose whole job is not losing data.
 */
const MARKER = 'throngRecovery';
const FORMAT = 1;

export interface RecoverySnapshot {
  /** The document version this snapshot was taken at. 0 for a legacy plain-text snapshot. */
  version: number;
  text: string;
  /** Absent when `editor.persistUndoHistory` is off, or when the snapshot predates 016. */
  history?: SerialisedHistory;
  /**
   * The format the buffer was being edited in (059 FR-015), so a recovered buffer saves as what the
   * user was editing. Absent on a snapshot written before 059 — restore then keeps the file's own.
   */
  format?: RecoveredFormat;
}

export interface RecoveredDoc extends RecoverySnapshot {
  panelId: string;
}

/**
 * Does this file even CLAIM to be one of ours? Cheap, and it decides how a parse failure is read.
 *
 * A structured snapshot always begins `{"throngRecovery":1`, so a file that starts that way and then
 * fails to parse is a TORN one of ours — not a legacy plain-text document that happens to look like
 * JSON. The distinction is the difference between skipping a corrupt file and pouring it into the
 * user's buffer as if it were their text.
 */
function claimsToBeOurs(raw: string): boolean {
  return raw.trimStart().startsWith(`{"${MARKER}":`);
}

/**
 * Read a snapshot file, tolerating the legacy plain-text form and REFUSING a torn one.
 *
 * Returns null when the file is one of ours but unreadable — which must not be confused with the
 * legacy fallback below.
 *
 * ## The failure this prevents
 *
 * The snapshot is rewritten on a 400 ms debounce on every keystroke, and the process can die
 * mid-write — which is the exact scenario this module exists for. A torn write leaves a JSON PREFIX
 * on disk:
 *
 *     {"throngRecovery":1,"version":42,"text":"import foo\nconst key = \"AK
 *
 * That does not parse. Treating any unparseable file as legacy plain text would hand that string
 * back as the document's CONTENT — the user reopens their file and finds a buffer full of escaped
 * JSON, marked dirty, and the next Ctrl+S writes it over their source. The old plain-text format
 * could only ever lose the TAIL of a torn write; the structured format turns the same truncation
 * into corruption, so it has to be recognised and refused.
 */
function parseSnapshot(raw: string): RecoverySnapshot | null {
  if (claimsToBeOurs(raw)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      logExpected('editor-recovery: parse snapshot', 'a snapshot torn by a crash mid-write is refused rather than recovered', error);
      return null; // …torn. Better no recovery than a corrupt one.
    }
    if (typeof parsed !== 'object' || parsed === null) return null;

    const snap = parsed as Record<string, unknown>;
    // No text field is not "an empty document" — it is a file we cannot read. Returning '' here
    // would blank the user's buffer and mark it dirty.
    if (snap[MARKER] !== FORMAT || typeof snap.text !== 'string') return null;

    const format = parseFormat(snap.format);
    return {
      version: typeof snap.version === 'number' ? snap.version : 0,
      text: snap.text,
      history: (snap.history as SerialisedHistory | undefined) ?? undefined,
      ...(format ? { format } : {}),
    };
  }

  // Not ours, and never claimed to be: a plain-text snapshot from before 016. An in-flight snapshot
  // is by definition work the user has not saved, so it is READ, not discarded.
  return { version: 0, text: raw };
}

export class EditorRecovery {
  constructor(private readonly dir: string) {}

  /**
   * One write at a time PER PANEL (035, found by a full gate run).
   *
   * `write` is atomic by writing a temp and renaming it over the real file, and it used to use a
   * FIXED temp path per panel — `${target}.tmp`. Two writes for the same panel therefore did not
   * queue, they collided: the second `writeFile` truncated the first's temp under it, and then one
   * `rename` hit `EPERM` (the other still held the handle) or `ENOENT` (the other had already
   * renamed it away). The rejection is unhandled — `EditorCoordinator.snapshot` calls this from a
   * debounce timer with no catch — so the snapshot was simply lost, on the path that exists to
   * protect unsaved work, in exactly the case that produces overlapping writes: a user typing.
   *
   * It was seen twice for real during 035, in two integration files that are not about recovery,
   * with the two different error codes. `integration/editor-recovery-concurrent-write.integration.test.ts`
   * reproduces it on demand.
   *
   * Keyed by PANEL rather than globally, which is the same shape `write-config.ts` uses for the
   * other deferred write in this application: one slow document must not make another wait.
   */
  private readonly writeChains = new Map<string, Promise<void>>();

  private async ensureDir(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
  }

  /**
   * Write (overwrite) the recovery temp for a panel's current content and history.
   *
   * The history is bounded HERE rather than by the caller, so the cap cannot be honoured on one code
   * path and forgotten on another — this is the only place a history reaches the disk.
   */
  async write(panelId: string, snapshot: RecoverySnapshot): Promise<void> {
    await this.queue(panelId, () => this.writeOnce(panelId, snapshot));
  }

  /**
   * Run `op` on this panel's snapshot file once every earlier operation on it has settled.
   *
   * Writes, removes and history purges all go through here (#881). A remove that did not wait deleted the file
   * while a write was still in flight, and the write's rename then put the snapshot back after a save.
   */
  private async queue(panelId: string, op: () => Promise<void>): Promise<void> {
    // Queue behind this panel's previous operation, whatever became of it — a failed snapshot must not
    // wedge the next one, so the chain is joined on settle rather than on success.
    const previous = this.writeChains.get(panelId) ?? Promise.resolve();
    const mine = previous
      .catch((error: unknown) => {
        logExpected('editor-recovery: wait for prior snapshot write', 'a prior write that failed has already been reported to its own caller', error);
      })
      .then(op);
    // Held in a local so the cleanup below can recognise it. Comparing against
    // `writeChains.get(panelId)` alone cannot: it returns whatever is stored, which right after
    // this line is always THIS promise, so the old `=== undefined` test never fired and the map
    // grew one entry per panel for the life of the process (#305).
    const settled = mine.catch((error: unknown) => {
      logExpected('editor-recovery: settle snapshot write', 'this write\'s failure is rethrown to its caller by the await below', error);
    });
    this.writeChains.set(panelId, settled);
    try {
      await mine;
    } finally {
      // Drop the chain once this write is the last one in it, so a panel closed long ago does not
      // keep a resolved promise alive for the life of the process. A LATER write for the same
      // panel will have replaced the entry, and that one owns the cleanup instead.
      if (this.writeChains.get(panelId) === settled) this.writeChains.delete(panelId);
    }
  }

  private async writeOnce(panelId: string, snapshot: RecoverySnapshot): Promise<void> {
    await this.ensureDir();
    const payload = {
      [MARKER]: FORMAT,
      version: snapshot.version,
      text: snapshot.text,
      ...(snapshot.history ? { history: boundHistory(snapshot.history) } : {}),
      ...(snapshot.format ? { format: snapshot.format } : {}),
    };

    // ATOMIC: written to a temp file, then RENAMED over the real one.
    //
    // A crash-recovery file that can itself be destroyed by a crash is not much of a recovery file.
    // These writes land on a 400 ms debounce while the user types, so "the process died mid-write"
    // is not an exotic case here — it is the case the whole module exists for. `rename` within one
    // directory is atomic on both NTFS and POSIX, so the reader sees either the previous snapshot or
    // the new one, and never half of either.
    const target = join(this.dir, safeName(panelId));
    // UNIQUE per attempt, belt to the chain's braces. The chain already stops two writes for one
    // panel overlapping; this stops a temp surviving a crash from being adopted by the next write,
    // and makes an orphan traceable to the attempt that left it.
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(payload), 'utf8');
      await rename(temp, target);
    } catch (e) {
      // A failed write leaves nothing behind. `list()` skips `.tmp` already, but an orphan that
      // accumulates once per failure is a directory that grows for as long as the failure lasts.
      await rm(temp, { force: true }).catch((error: unknown) => logCaught('editor-recovery: remove failed snapshot temp', error));
      throw e;
    }
  }

  /** Remove a panel's recovery temp — content AND history, in one act (full save / close). */
  async remove(panelId: string): Promise<void> {
    await this.queue(panelId, () => rm(join(this.dir, safeName(panelId)), { force: true }));
  }

  /**
   * Strip the persisted history from every snapshot on disk, keeping the content (FR-027c).
   *
   * What `editor.persistUndoHistory: false` does the moment it is turned off. Waiting for the next
   * keystroke to overwrite the snapshot would leave the user's deleted text on disk for as long as
   * they left the document alone — which, for someone who has just turned the setting off because
   * they cut a secret into it, is precisely the wrong moment to be lazy.
   */
  async purgeHistories(): Promise<void> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch (error) {
      if (isAbsent(error)) logExpected('editor-recovery: list snapshots to purge', 'the recovery folder does not exist until a document is first edited', error);
      else logCaught('editor-recovery: list snapshots to purge', error);
      return;
    }
    for (const name of names) {
      if (name.endsWith('.tmp')) continue;
      try {
        // Read and rewritten inside the panel's queue, so a save or close that removes the snapshot meanwhile
        // is not undone by this rewrite (#881).
        const panelId = decodeName(name);
        await this.queue(panelId, async () => {
          const snap = parseSnapshot(await readFile(join(this.dir, name), 'utf8'));
          if (snap?.history) await this.writeOnce(panelId, { version: snap.version, text: snap.text });
        });
      } catch (error) {
        if (isAbsent(error)) logExpected('editor-recovery: purge snapshot history', 'a snapshot removed by a save or close after the folder was listed', error);
        else logCaught('editor-recovery: purge snapshot history', error);
      }
    }
  }

  /** All recovery temps currently on disk (launch-time reconciliation). */
  async list(): Promise<RecoveredDoc[]> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch (error) {
      if (isAbsent(error)) logExpected('editor-recovery: list snapshots', 'the recovery folder does not exist until a document is first edited', error);
      else logCaught('editor-recovery: list snapshots', error);
      return [];
    }
    const out: RecoveredDoc[] = [];
    for (const name of names) {
      // A `.tmp` is a write that never completed its rename. It is not a snapshot, and its panelId
      // would decode to nonsense — skip it rather than offering it to a panel.
      if (name.endsWith('.tmp')) continue;
      try {
        const snap = parseSnapshot(await readFile(join(this.dir, name), 'utf8'));
        if (snap) out.push({ panelId: decodeName(name), ...snap });
      } catch (error) {
        if (isAbsent(error)) logExpected('editor-recovery: read listed snapshot', 'a snapshot removed by a save or close after the folder was listed', error);
        else logCaught('editor-recovery: read listed snapshot', error);
      }
    }
    return out;
  }

  /** Read one panel's recovery snapshot — null if absent, or if it is one of ours but torn. */
  async read(panelId: string): Promise<RecoverySnapshot | null> {
    try {
      return parseSnapshot(await readFile(join(this.dir, safeName(panelId)), 'utf8'));
    } catch (error) {
      if (isAbsent(error)) logExpected('editor-recovery: read snapshot', 'a panel with no unsaved edits has no snapshot', error);
      else logCaught('editor-recovery: read snapshot', error);
      return null;
    }
  }
}
