/**
 * The vocabulary of a file link (045, FR-003 – FR-006, FR-020 – FR-026, FR-039a).
 *
 * Everything here is data. The rules that produce it — detection, resolution, membership, the link
 * targets, the default action and the menu — are the sibling modules in this folder, and every one
 * of them is a pure function. Nothing under `core/src/links/` may name an operating system, an
 * extension or a drive mapping (FR-026, FR-039a); `links-no-os-names.test.ts` fails the build on
 * one. The OS facts arrive through `IPathForms` and `IExecutableExtensions`.
 */

/** A half-open range of offsets into the line or document text that was scanned. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/** FR-004. 1-based, as every position form writes it. `column` is absent for `path:line`. */
export interface LinkPosition {
  readonly line: number;
  readonly column?: number;
}

/** A span of text that LOOKS like a path. It is not a link until it resolves (FR-006). */
export interface LinkCandidate {
  /**
   * The path as written, with position and trailing punctuation already stripped (FR-004, FR-005), and a shell's
   * escaped spaces unescaped (`a\ b` names `a b`).
   */
  readonly text: string;
  /** Offsets into the scanned line; what gets underlined: the path as printed, escapes and position included. */
  readonly start: number;
  readonly end: number;
  /** FR-004. Absent when the span carried none. The position is never part of `text`. */
  readonly position?: LinkPosition;
  /** How the position was written, verbatim — FR-032 copies it back in this form. */
  readonly positionText?: string;
}

/** Everything main needs to resolve a candidate, and nothing it should take on trust (FR-037). */
export interface LinkResolutionRequest {
  /** FR-003's text, or a `file:` URI from an OSC 8 target (FR-011), or a path throng already holds (`exactPath`). */
  readonly text: string;
  /**
   * `detectedPath`: text a surface detected, re-detected by main with the same grammar (FR-178a). `fileHyperlink`: an
   * OSC 8 target. `exactPath` (#789): an absolute path throng itself holds, such as a File Explorer row's; like a
   * hyperlink it is read exactly as sent, never re-detected, so a name with `. ` or spaces is not cut into spans.
   */
  readonly kind: 'detectedPath' | 'fileHyperlink' | 'exactPath';
  /** FR-022 / FR-023: the editor's own folder, or the terminal's live cwd. Absent when unknown. */
  readonly baseDirectory?: string;
  /** The panel the link was seen in. Identifies the asker; carries no authority of its own. */
  readonly panelId: string;
  /**
   * FR-021 / I2. The project the panel belongs to (`Panel.originProjectId`), as an **ID**.
   *
   * The renderer names the id and **main derives the ROOT from it** — the `authoritative()`
   * precedent (`ui/src/main/editor-ipc.ts:71-83`), where a renderer's `ownerProjectId` is accepted
   * and its `ownerRoot` is replaced by main's own. The distinction is the whole confinement: an id
   * is a claim main can check against its project cache, while a root would be a claim main could
   * only take on trust, and a renderer that could name a root could name `C:\`.
   *
   * Absent for a panel with no owning project, which judges every target outside one (M3).
   */
  readonly originProjectId?: string;
  /**
   * FR-151 / I7. Set by a terminal whose flavour the platform identifies as WSL, so main skips Git
   * Bash's mount table and the platform reading. It can only NARROW what a text resolves to, never
   * widen it, which is why main takes it without verification (unlike a root, I2).
   */
  readonly wslFlavour?: true;
  /**
   * 082 FR-001a, FR-001b. On an Open in OS Default Program request: `explicit` is the user's own command (the menu
   * items), which hands the file over without asking; anything else is an implicit route (a double-click, Enter,
   * Quick Open, a drop, a followed link), which main asks about first. Absent means implicit.
   */
  readonly route?: 'explicit' | 'implicit';
  /** 082 FR-005. On a follow: the user confirmed the prompt for a location on another machine. */
  readonly confirmed?: true;
}

export interface ResolvedLink {
  /** FR-020: exactly one absolute location. */
  readonly path: string;
  readonly kind: 'file' | 'folder';
  /** FR-021, decided against the panel's owning project root. */
  readonly inProject: boolean;
  /** 082 FR-003: the OS would run this file, from its name, mode and first bytes. A folder is never executable. */
  readonly executable: boolean;
  /** 082 FR-004: a folder the OS launches as a program (an application bundle). Never opened; revealed. */
  readonly bundle?: true;
  /** FR-030: whether an enabled preview provider accepts this file's type, and whether it is off. */
  readonly preview: 'none' | 'enabled' | 'disabled';
}

/**
 * FR-006 / FR-013: a candidate that resolves to nothing. Not a failure — a non-link.
 *
 * FR-120: `reason: 'unreachable'` when the existence check did not answer within the timeout (an
 * offline share). Still a non-link (P3); absent means "does not exist".
 */
export type LinkResolution =
  | { readonly ok: true; readonly link: ResolvedLink }
  | {
      readonly ok: false;
      readonly reason?: 'unreachable';
      /**
       * 045 FR-170a (data-model §16.13, §16.14): what the Link menu would offer for this link BY
       * EXTENSION, so an unresolved link's applicable items are drawn disabled rather than absent.
       * Main sets both on every unresolved answer; absent only where main refused the request itself.
       */
      readonly executableByExtension?: boolean;
      readonly previewByExtension?: 'enabled' | 'disabled' | 'none';
    };

/** The outcome of an action main performed on a re-resolved link (FR-037, FR-124). */
export type LinkActionOutcome =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason: 'gone' | 'refused' | 'unreachable' | 'notRun';
      readonly path: string;
      /**
       * 045 FR-036, T229 (data-model §16.15): the OS's own words, set only when `reason` is `'refused'`
       * and the OS gave one. The one notice names them.
       */
      readonly osReason?: string;
    };

/**
 * 045 round four (data-model §16.18, §16.21, §16.22) — what `throng:links:follow` answers: ONE bounded
 * pass per Ctrl+click (FR-161), in which main has already performed any reveal itself, so the renderer
 * only ever has to open in throng or raise the one notice.
 *
 * - `openInThrong` — an existing in-project file; the renderer opens it by the click rule (FR-110).
 * - `revealed-not-run` — 082 FR-002, FR-004: an executable or an application bundle was revealed selected in its
 *   parent and not run; the renderer names it in one inline notice.
 * - `needs-confirm` — 082 FR-005: the target is on another machine; nothing was contacted. The renderer asks, then
 *   follows again with `confirmed`.
 * - `declined` — 082 FR-005: the user cancelled the prompt for another machine; nothing was contacted, nothing to show.
 * - `revealed` — OS Explorer was asked: a folder as itself, a file's parent with it selected, or an
 *   out-of-project location that is not there on its parent (FR-158a, FR-158b, FR-160a).
 * - `notFound` — an in-project first reading with nothing behind it (FR-160): one notice, no editor.
 * - `unreachable` — an in-project first reading that did not answer in time (FR-124).
 * - `refused` — the OS declined, in its own words where it gave any (FR-036).
 * - `rejected` — the request failed I1's whitelist or main's `sanitiseLinkTarget` (FR-156). No gesture
 *   can build one, so the renderer raises nothing and logs a diagnostic.
 * - `failed` — the service threw; one failure notice names the path.
 */
export type LinkFollowOutcome =
  | { readonly kind: 'openInThrong'; readonly link: ResolvedLink }
  | { readonly kind: 'revealed' }
  | { readonly kind: 'revealed-not-run'; readonly path: string }
  | { readonly kind: 'declined' }
  | { readonly kind: 'needs-confirm'; readonly host: string; readonly target: string }
  | { readonly kind: 'notFound'; readonly path: string }
  | { readonly kind: 'unreachable'; readonly path: string }
  | { readonly kind: 'refused'; readonly path: string; readonly osReason?: string }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'failed'; readonly path: string; readonly message: string };
