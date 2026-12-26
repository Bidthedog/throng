/**
 * The shapes that cross the preview bridge (044, contracts/preview-ipc.md §1–§2, data-model §10).
 *
 * In core rather than beside `PreviewService` because three independently compiled halves speak
 * them — main's service and registrar, the preload, and the renderer's stores — and core is the one
 * package all three already import. Types only: no OS, no DOM.
 */
import type { EncodingId, PersistedHistory } from '../workspace/model.js';

/** What a preview shows. `null` on an update means "unchanged since the last revision". */
export type PreviewContent =
  /** Text providers: the source's text at the moment of the snapshot. */
  | { kind: 'text'; text: string }
  /** Binary providers: `throng-preview://source/<previewPanelId>?rev=<n>`. */
  | { kind: 'resource'; url: string };

/**
 * The one inline notice a preview may carry (FR-026, FR-027, FR-090e, FR-106c).
 *
 * `repeat` is set when the same condition is reported again, so the renderer FLASHES the notice it
 * already shows rather than raising another (*one condition, one notice*).
 */
export type PreviewNotice = (
  // `utf32` — 059 FR-006: named, rather than called not text.
  | { kind: 'unreadable' | 'deleted' | 'not-text' | 'utf32' }
  /**
   * 073 FR-062, 074 FR-012 — `size` and `limit` in bytes, when the provider's own Maximum file size decided it (absent
   * for the editor's); 077 FR-015 — `limitKey` names the setting that set `limit`, so the notice quotes it as
   * Preferences shows it.
   */
  | { kind: 'too-large'; size?: number; limit?: number; limitKey?: string }
  // 059 FR-014, FR-053 — the editor's wording, which names the encoding the file claims.
  | { kind: 'not-decodable'; encoding: EncodingId }
  | { kind: 'no-provider' }
  | { kind: 'link-missing-file' | 'link-outside'; target: string }
  /** Raised by the RENDERER, never by main: main does not parse headings. */
  | { kind: 'link-missing-heading'; target: string }
  | { kind: 'history-refused'; target: string; reason: string }
  /**
   * 050 FR-035 (R18) — a move took the run's file out of its project. The run reads and watches nothing;
   * `movedTo` is the file's new absolute path (also the update's `filePath`). Close and Copy only, no Retry.
   */
  | { kind: 'moved-out'; movedTo: string }
) & { repeat?: true };

/** `throng:preview:update` — to the run's viewers only (FR-022, FR-040, Principle I). */
export interface PreviewUpdate {
  panelId: string;
  /** A renderer drops an update whose revision is not above the last it applied. */
  revision: number;
  filePath: string;
  providerId: string;
  content: PreviewContent | null;
  /** FR-040 — always `false` while standalone (FR-043). */
  dirty: boolean;
  /** `null` = standalone (FR-013). */
  parent: { panelId: string; title: string } | null;
  notice: PreviewNotice | null;
  /** Set only on attach and on a history navigate (FR-024, FR-107). */
  viewState?: unknown;
  /**
   * 044 T177 — how many times this run has been NAVIGATED: a link followed to another file, or a history
   * step onto one. Carried on EVERY update, and only a navigation moves it, so a `filePath` that changes
   * while it stands still is a RE-POINT — an in-app rename or move, or a Save As (FR-013c) — and the
   * reader keeps their place rather than being taken to the top (FR-024). Absent (an update built by
   * something older than this field) means every file change is read as a navigation, as it was.
   */
  navigationSeq?: number;
  /**
   * #848 — how many times an image this run's page loaded from the asset route has changed, appeared or gone on
   * disk. A body puts it on its asset URLs, so the browser fetches the image again; the document's own text is not
   * re-read for it. Absent until the first such change (read as 0).
   */
  assetRevision?: number;
  /**
   * 073 data-model §3 — the run follows a document the preview itself opened (a CSV Preview Editor's grid
   * document), and `dirty` is that document's. `parent` is the first editor that joined it, or `null` while none has.
   * Absent = false.
   */
  ownsDocument?: boolean;
}

export interface PreviewOpenRequest {
  absPath: string;
  projectId: string;
  requesterPanelId?: string;
  hasParentLocally: boolean;
  /**
   * 047 (contracts/preview-ipc-047.md §1, FR-010 – FR-016) — where a STANDALONE open should land.
   * Absent behaves exactly as before this spec (every existing caller keeps working). `reusePanelId`
   * naming a panel in another window, or no live run at all, is ignored — never an error.
   */
  target?: { mode: 'lastActive' | 'new'; reusePanelId: string | null };
  /**
   * 047 FR-081 (contracts/preview-ipc-047.md §1) — the open came from File Explorer: show the preview but
   * leave the keyboard where it is. Main echoes it on the `focus` or `place` message the open sends, since
   * the window acts on those as well as on this answer. Absent means the preview takes the keyboard.
   */
  keepFocus?: true;
  /**
   * 073 FR-033b — the reader's answer to the unsaved-on-open prompt, sent on the SECOND request after main answered
   * `unsavedGrid`: `save` saves the panel's grid document and reuses the panel, `discard` drops it and reuses the panel,
   * `new` keeps it where it is and places a new panel. (Cancel sends nothing.) Absent on the first request.
   */
  unsavedChoice?: 'save' | 'discard' | 'new';
  /**
   * 082 FR-184 — where the reader is in the file a Last Active reuse is about to LEAVE, for main to store on that history entry,
   * as a followed link's `leavingViewState` is. Without it, Back after an explorer open lands at the top of the file left.
   */
  leavingViewState?: unknown;
}

export type PreviewOpenResponse =
  /**
   * A preview of this file exists, or is being placed (FR-012, FR-014). With a `panelId`, main focused
   * that panel's window and sent it `focus`. `null` means only a reservation exists: the preview is
   * already being placed, nothing has attached to focus, and main sends nothing.
   */
  | { kind: 'focused'; panelId: string | null }
  | { kind: 'placeLocally'; reservation: string; besidePanelId: string | null }
  | { kind: 'placedElsewhere' }
  /**
   * 047 (contracts/preview-ipc-047.md §1, FR-015) — `target.mode === 'lastActive'` found a live run in
   * `reusePanelId`: main moved it to `absPath` instead of placing a new panel. It may be parented: under 075 FR-093a
   * a file open in an editor reuses it too, and the move pairs it with that editor (044 FR-013). The renderer focuses
   * that panel (it is already in the visible tab, so no tab-to-front is needed).
   */
  | { kind: 'navigated'; panelId: string }
  /**
   * 073 FR-033b — the panel `reusePanelId` names holds unsaved grid edits that only it shows, so reusing it would hide
   * them. Nothing was moved: the renderer asks the reader (the unsaved-on-open prompt) and requests again with
   * `unsavedChoice`.
   */
  | { kind: 'unsavedGrid'; panelId: string }
  | { kind: 'refused'; reason: 'no-provider' | 'disabled' | 'outside-project' | 'no-file' };

export interface PreviewAttachRequest {
  panelId: string;
  projectId: string;
  filePath: string;
  reservation?: string;
  history?: PersistedHistory;
}

export type PreviewAttachResponse =
  | { ok: true; update: PreviewUpdate }
  /** A verdict on the panel: the renderer clears it (FR-067). */
  | { ok: false; reason: 'no-provider' | 'disabled' | 'outside-project' }
  /**
   * Not a verdict: an unexpected error, or an attach overtaken by its panel's `destroyed`. The renderer
   * keeps the panel and shows its failure banner.
   */
  | { ok: false; reason: 'failed' };

export interface PreviewNavigateRequest {
  panelId: string;
  /** For `heading`: the run's current file, and the heading as written. */
  target: { absPath: string; fragment?: string };
  /**
   * `heading` (FR-115, iteration 2026-09-15): the renderer found a heading in the file it already shows and
   * scrolled to it. Main records a jump when `target.absPath` is the run's current file; it reads nothing
   * and answers `shown` with the run's unchanged snapshot either way.
   *
   * 047 (contracts/preview-ipc-047.md §2, FR-011, FR-020) — `open` (Last Active reuse, R8) and `drop`
   * (a file dropped on the panel, R9) behave as `link` does for history (truncate forward entries,
   * append, FR-103) and for parenting (re-bind and un-parent, FR-090a, FR-016).
   */
  intent: { kind: 'link' } | { kind: 'history'; index: number } | { kind: 'heading' } | { kind: 'open' } | { kind: 'drop' };
  /** Stored on the entry being left (FR-107). For `heading`, always sent: the top is `{ line: 0, offsetRatio: 0 }`. */
  leavingViewState?: unknown;
  /** `heading` only: where the jump landed (FR-115). Always sent with it; never `null`. */
  arrivingViewState?: unknown;
}

export type PreviewNavigateResponse =
  /**
   * `fragment` is the request's, passed back untouched (§1 `navigate`): main does not parse headings, so
   * a fragment naming no heading is still `shown`, and the renderer raises `link-missing-heading`.
   */
  | { kind: 'shown'; update: PreviewUpdate; fragment?: string }
  | { kind: 'focusedOther'; panelId: string }
  | { kind: 'openedInEditor' }
  /**
   * 054 FR-008 — the target is a file of ANOTHER preview type: nothing moved, and the renderer opens it as
   * any open of that file would (FR-007 reuse, FR-004 focus).
   */
  | { kind: 'reroute' }
  | { kind: 'refused'; notice: PreviewNotice };

/** `throng:preview:refresh`'s answer. `null` when the panel has no run (§1, amended). */
export interface PreviewRefreshResponse {
  update: PreviewUpdate | null;
}

/** `throng:preview:openChanged` — broadcast to every window. A path and nothing else. */
export interface PreviewOpenChanged {
  /**
   * The path in COMPARE form — `normaliseForCompare(path)`: forward slashes, lower-cased, no trailing
   * separator — never the persisted spelling. A renderer store keys by the same function and normalises
   * every lookup through it, or FR-012's greying and FR-014's pressed state never match on Windows.
   */
  path: string;
  /** `false` only when NO run remains for the path — a second preview of it keeps it open. */
  open: boolean;
}

/** `throng:preview:pathChanged` — broadcast (FR-066, FR-013c, FR-090a). */
export interface PreviewPathChanged {
  panelId: string;
  filePath: string;
  /**
   * 050 FR-035 — `true`: the move took `filePath` out of the run's project (write `config.movedOut`);
   * `false`: a later move brought it back (delete it). Absent: neither changed. Broadcast to every window,
   * so a held layout's preview that no window is viewing records it too.
   */
  movedOut?: boolean;
}

/** `throng:preview:focus` — to one window (FR-014, FR-090c). */
export interface PreviewFocusMessage {
  panelId: string;
  fragment?: string;
  /** 047 FR-081 — echoed from the `open` that sent this: bring the panel forward without the keyboard. */
  keepFocus?: true;
}

/** `throng:preview:place` — to one window (FR-010). */
export interface PreviewPlaceMessage {
  requestId: string;
  absPath: string;
  projectId: string;
  /**
   * The parent to place it beside, or `null` — main's last resort when every window that might hold the
   * parent declined: place it standalone, as FR-011 would, rather than not at all (§1, amended).
   */
  besidePanelId: string | null;
  reservation: string;
  /** 047 FR-081 — echoed from the `open` that sent this: place the preview without giving it the keyboard. */
  keepFocus?: true;
}

/** 054 — `throng:preview:toggleTask` (invoke, renderer → main; contracts/preview-ipc-054.md). */
export interface TaskToggleRequest {
  /** The requesting preview panel. */
  panelId: string;
  /** Absolute path the preview shows. */
  filePath: string;
  /** 0-based source line, from `data-task-line`. */
  line: number;
  /** The state the reader saw before clicking. */
  expectChecked: boolean;
  /** The item's text after the marker, trimmed — the relocation fingerprint (FR-027). */
  itemText: string;
  /**
   * Which of the task items sharing `itemText` the clicked one is, in the DRAWN source (`taskOccurrence`).
   * With duplicated text it is what tells the clicked item apart when the source has moved (FR-027).
   */
  occurrence?: { index: number; of: number };
}

/** Why a toggle was refused; the file is left untouched in every case. */
export type TaskToggleRefusal =
  | 'not-found'
  | 'ambiguous'
  | 'changed'
  | 'readOnly'
  | 'locked'
  | 'missing'
  | 'outOfTree'
  | 'binary'
  // 059: UTF-32 (FR-006); not lossless in the encoding it claims (FR-014); a character the file's
  // encoding cannot hold (FR-021).
  | 'utf32'
  | 'not-decodable'
  | 'unrepresentable'
  | 'io';

/** `savedToDisk: false` — applied to a document with unsaved edits, and left unsaved (FR-025). */
/** `encoding` names the file's encoding for `not-decodable` and `unrepresentable` (059 FR-053). */
export type TaskToggleResponse =
  | { ok: true; savedToDisk: boolean }
  | { ok: false; reason: TaskToggleRefusal; encoding?: EncodingId };
