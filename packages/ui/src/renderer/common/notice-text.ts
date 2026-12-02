import { isValidElement, type ReactElement, type ReactNode } from 'react';
import {
  formatPlace,
  formatSubject,
  groupAffected,
  originOfSubject,
  placeOfSubject,
  ungroupedAffected,
  type AffectedRow,
  type AffectedTabGroup,
  type NoticeOrigin,
  type NoticePlace,
  type NoticeSubject,
} from '@throng/core';

import type { Notice } from './notification.js';

/**
 * 030 US5 (#238) — WHAT A NOTICE SAYS, AS TEXT.
 *
 * ══ THE DEFECT THIS MODULE EXISTS TO CLOSE ══
 *
 * `noticeToText` used to be an ENUMERATION OF KNOWN FIELDS, over a `Pick<>` that named four of
 * them: `heading + message + details + copyDetail`. `Notice.body` was added afterwards, carrying the
 * editor notice's structured file list, and the copy text silently stopped being the notice — the
 * user copied a heading and a sentence, and the list the notice was actually about stayed on screen.
 *
 * Nothing failed, and nothing COULD fail: a field list agrees with itself by construction, and the
 * `Pick<>` did not even accept the field it was dropping. Rewriting one field list as a longer field
 * list reproduces the defect the day the next part is added.
 *
 * ══ THE RULE (FR-049) ══
 *
 * {@link noticeParts} is the notice's rendered content — every part, in the order it is rendered —
 * and it has exactly two consumers, which is the whole design:
 *
 *   • `notification.tsx` RENDERS from it, so a part that is not in this list cannot be on screen;
 *   • {@link noticeToText} SERIALISES from it, so a part that is on screen is in the copy.
 *
 * The E2E guard (`failure-copy.e2e.ts`) compares the copied text against the notice's own rendered
 * DOM, in order, which is what catches the remaining hole: markup added to the card directly rather
 * than through a part. Omission fails a test instead of shipping.
 *
 * ══ THE TWO PARTS THAT ARE COPIED AND NEVER RENDERED ══
 *
 * `Notice.copyDetail` (the raw system error, FR-034) and each affected row's own `detail`
 * (FR-048a). A DOM comparison is structurally incapable of noticing either going missing — there is
 * nothing on screen to compare against — so they are asserted individually in
 * `tests/unit/notice-text.test.ts`. This is the one place the derive-from-rendered rule cannot
 * protect itself, and it is deliberately small.
 *
 * ══ ORDER: RENDER ORDER, WHICH IS NOT THE CONTRACT'S ILLUSTRATION ══
 *
 * `contracts/notice-api.md` illustrates the affected list ABOVE the body. The card renders `body`
 * first (`notification.tsx`), and the contract's own rule — "in the order it renders it" — wins over
 * its illustration, which is explicitly marked as one. No notice carries both today, so the two read
 * identically; when one does, the copy will match the screen rather than the sketch.
 */

/** One rendered part of a notice. The union IS the render order's alphabet. */
export type NoticePart =
  | { kind: 'heading'; text: string }
  | { kind: 'message'; text: string }
  /** 068 FR-061 — `Project › Tab › Panel`, where the notice relates to a panel or a project. */
  | { kind: 'place'; text: string }
  /** Arbitrary rendered content — today the editor notice's structured file list. */
  | { kind: 'body'; node: ReactNode }
  /**
   * The casualties one cause defeated, already grouped and formatted by `@throng/core`.
   *
   * `groups` are the rows that have a PANEL, under their tab headings. `ungrouped` are the rows that
   * do not (041 FR-013: a refused open creates none), which have no tab to sit under and render as
   * one section after every group. Both travel in ONE part so the drawn list and the copied list
   * cannot diverge — the reason grouping moved out of the component in the first place.
   */
  | { kind: 'affected'; groups: readonly AffectedTabGroup[]; ungrouped: readonly AffectedRow[] }
  | { kind: 'details'; items: readonly string[] };

/**
 * A notice as this module reads it — the stored shape, minus the id nothing here needs.
 *
 * Deliberately NOT a `Pick<>` of the fields this file happens to use: that is precisely what made
 * the previous implementation incapable of seeing `body`, because a field it did not name was a
 * field it could not receive.
 */
export type NoticeContent = Omit<Notice, 'id'>;

/**
 * The heading a notice shows above its message (030 FR-020, `contracts/notice-api.md`).
 *
 * WHAT WAS ATTEMPTED, ON WHAT. The two together are the heading; the message below states only what
 * went wrong. That split is the whole of #195's fix on screen — "An error occurred when you tried to
 * rename this item" told the user everything except the part they needed.
 *
 *   title                          → the title, unchanged: it already names its own event
 *   subject ≠ none, action         → `Couldn't {action} {subject}`
 *   subject ≠ none, no action      → the subject alone
 *   subject = none, action, error  → today's derived sentence
 *   otherwise                      → no heading, exactly as today
 *
 * `formatSubject` renders the subject and NOTHING here does: quoting, ordering, elision and the
 * 48-character bound are decided in one place (FR-021), so a heading can never disagree with a
 * banner or a log record about what a panel is called.
 *
 * The derived sentence stays behind `severity === 'error'`: "an error occurred" is a lie over a
 * warning. A subject, by contrast, is a fact at any severity — the panel-rename warning presents one
 * with no action at all.
 *
 * Lives here rather than in `notification.tsx` because the heading is the notice's FIRST RENDERED
 * PART, and the part list is what both the card and the clipboard are built from.
 */
export function noticeHeading(
  n: Pick<Notice, 'title' | 'action' | 'severity' | 'subject'> & Partial<Pick<Notice, 'origin' | 'place'>>,
): string | undefined {
  if (n.title) return n.title;
  // 082 FR-163: a notice that shows its place names it once, there. The heading then carries only the subject's own
  // name (a terminal's shell, the panel in "Couldn't rename X"), never the Project — Tab — Panel the place states.
  const placed = !!n.subject && noticePlaceText({ origin: n.origin, place: n.place, subject: n.subject }) !== '';
  const subject = n.subject ? subjectOwnName(n.subject, placed) : '';
  if (subject) return n.action ? `Couldn't ${n.action} ${subject}` : subject;
  if (n.severity === 'error' && n.action) return `An error occurred when you tried to ${n.action}`;
  return undefined;
}

/** The subject as the heading names it: in full, or just its own name where the notice's place already says the rest. */
function subjectOwnName(subject: NoticeSubject, placed: boolean): string {
  if (!placed) return formatSubject(subject);
  if (subject.kind === 'terminal') {
    return formatSubject(subject, { project: subject.project, tab: subject.tab, panel: subject.panel });
  }
  if (subject.kind === 'panel') return formatSubject(subject, { project: subject.project, tab: subject.tab });
  if (subject.kind === 'tab') return formatSubject(subject, { project: subject.project });
  return formatSubject(subject);
}

/**
 * The names a notice shows for where it belongs, resolved ONCE (068 FR-061): what its raiser stated outright, else
 * what its subject already names. Only a notice that has an origin is placed — a notice about the whole app, or one
 * whose raiser never said what it relates to, names none.
 */
export function noticePlace(n: Pick<Notice, 'origin' | 'place' | 'subject'>): NoticePlace | undefined {
  if (!noticeOrigin(n)) return undefined;
  return n.place ?? placeOfSubject(n.subject);
}

/** What the notice relates to: what its raiser stated, else the ids its panel subject carries (FR-061, FR-063). */
export function noticeOrigin(n: Pick<Notice, 'origin' | 'subject'>): NoticeOrigin | undefined {
  const stated = n.origin;
  if (stated?.panelId || stated?.projectId) return stated;
  return originOfSubject(n.subject);
}

/** The place as it reads, or `''` for a notice with none. */
export function noticePlaceText(n: Pick<Notice, 'origin' | 'place' | 'subject'>): string {
  return formatPlace(noticePlace(n));
}

/**
 * The place REPLACES the heading when the heading is only the subject (no title, no action) and the subject names
 * the same project, tab and panel — otherwise a toast would say `Alpha — Build — Shell` and `Alpha › Build › Shell`
 * one above the other. A heading that says more than the place stays, and the place sits under it.
 */
export function headingIsPlace(n: Pick<Notice, 'origin' | 'place' | 'subject' | 'title' | 'action'>): boolean {
  if (n.title || n.action || n.place !== undefined || !noticePlaceText(n)) return false;
  // The heading is the subject alone, and the place was read off that same subject: they name the same things. A
  // terminal's heading also carries its flavour (030 FR-026), which the place does not, so it stays (B19).
  return n.subject?.kind !== 'terminal' && placeOfSubject(n.subject) !== undefined;
}

/**
 * The project a subject names, for the affected list's context (FR-031b).
 *
 * The heading already states it, so the rows must not — and rather than carry a second field saying
 * what the subject already says, the context is READ OFF the subject. A notice about anything but a
 * project or something inside one has no project to elide, which is the correct answer and not a
 * missing case.
 */
export function projectOf(subject: NoticeSubject | undefined): string | undefined {
  if (!subject) return undefined;
  switch (subject.kind) {
    case 'project':
      return subject.name;
    case 'tab':
    case 'panel':
    case 'terminal':
      return subject.project;
    default:
      return undefined;
  }
}

/**
 * EVERYTHING THE NOTICE RENDERS, IN RENDER ORDER.
 *
 * The single list `notification.tsx` renders from and {@link noticeToText} serialises from. Adding a
 * rendered part means adding it here, once, and both follow.
 */
export function noticeParts(n: NoticeContent): readonly NoticePart[] {
  const parts: NoticePart[] = [];
  const heading = noticeHeading(n);
  const place = noticePlaceText(n);
  const placeIsHeading = headingIsPlace(n);
  if (heading && !placeIsHeading) parts.push({ kind: 'heading', text: heading });
  if (place) parts.push({ kind: 'place', text: place });
  // Always present — the card always renders the `<p>`, even for a notice whose message is empty,
  // and a part list that disagreed with the DOM about that would be a part list nobody could trust.
  parts.push({ kind: 'message', text: n.message });
  if (n.body !== undefined && n.body !== null && n.body !== false) {
    parts.push({ kind: 'body', node: n.body });
  }
  if (n.affected?.length) {
    // Grouping, ordering and every rendered name are `@throng/core`'s (`notice/affected.ts`) — pure
    // decisions, made once, so the copied list and the drawn list cannot order or name differently.
    const context = { project: projectOf(n.subject) };
    parts.push({
      kind: 'affected',
      groups: groupAffected(n.affected, context),
      ungrouped: ungroupedAffected(n.affected, context),
    });
  }
  if (n.details?.length) parts.push({ kind: 'details', items: n.details });
  return parts;
}

/** Tags whose content starts a new line when read, matching how a browser reads `innerText`. */
const BLOCK = new Set([
  'address',
  'article',
  'blockquote',
  'br',
  'div',
  'dd',
  'dl',
  'dt',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tr',
  'ul',
]);

/** Walk a node, marking block boundaries with newlines that {@link nodeText} then normalises. */
function walk(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(walk).join('');
  if (isValidElement(node)) {
    const el = node as ReactElement<{ children?: ReactNode }>;
    const inner = walk(el.props?.children);
    /*
     * A COMPONENT's own output is not reachable from here — rendering it needs a renderer, and a
     * hook inside it would throw outside one. Its children (what the caller passed IN) are still
     * read, which covers every `body` in the application today. If a future body is a component that
     * renders text of its own, the E2E's DOM comparison is what will say so, out loud, at the
     * moment it is introduced.
     */
    return typeof el.type === 'string' && BLOCK.has(el.type) ? `\n${inner}\n` : inner;
  }
  return '';
}

/**
 * The text of arbitrary rendered content — what a reader would see, line by line.
 *
 * Block boundaries become line breaks and inline elements do not, which is what a browser's
 * `innerText` does, and therefore what the E2E's DOM comparison is comparing against.
 */
export function nodeText(node: ReactNode): string {
  return walk(node)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

/** One part, as the text it reads as. */
export function partText(part: NoticePart): string {
  switch (part.kind) {
    case 'heading':
    case 'place':
    case 'message':
      return part.text;
    case 'body':
      return nodeText(part.node);
    case 'affected':
      /*
       * EXACTLY WHAT THE LIST DRAWS (050 FR-037): each tab, its rows indented under it, then the
       * rows with no panel after every group — the order `AffectedList` renders them in. A row's own
       * raw error is NOT here: it is never shown (FR-034), so it is copied under `Details`
       * ({@link affectedDetailLines}) rather than beside a row that does not show it.
       */
      return [
        ...part.groups.flatMap((group) => [
          ...(group.label ? [group.label] : []),
          ...group.rows.map((row) => `  ${row.label}`),
        ]),
        ...part.ungrouped.map((row) => row.label),
      ].join('\n');
    case 'details':
      return part.items.join('\n');
  }
}

/**
 * FR-048a — each affected row's own path and reason, which the list never renders.
 *
 * Copied under `Details`, in the order the rows are listed, one `label — detail` line each. Two
 * different unclassified failures in one operation share a notice whose message can state neither,
 * so this is the only route by which a user learns which panel failed for which reason.
 */
function affectedDetailLines(part: Extract<NoticePart, { kind: 'affected' }>): string[] {
  return [...part.groups.flatMap((group) => group.rows), ...part.ungrouped]
    .filter((row) => !!row.detail)
    .map((row) => `${row.label} — ${row.detail}`);
}

/**
 * THE TWO BLOCKS OF A COPY (050 FR-037, R20): every shown line, in the order and words shown; then a
 * blank line, `Details`, and the parts that are never shown. A block with nothing in it adds no
 * `Details` line — a heading over nothing is noise.
 */
function copyBlocks(shown: readonly (string | undefined)[], hidden: readonly (string | undefined)[]): string {
  const present = (lines: readonly (string | undefined)[]): string[] =>
    lines.filter((line): line is string => !!line && line.trim().length > 0);
  const top = present(shown);
  const bottom = present(hidden);
  return bottom.length > 0 ? [...top, '', 'Details', ...bottom].join('\n') : top.join('\n');
}

/**
 * What the subject adds under Details (082 FR-163): only what the shown lines do not already say. The place states the
 * project, tab and panel, and a heading that is the subject says all of it, so neither is written a second time. A
 * terminal's shell is the one part a place never carries, and stays unless the heading names it.
 */
function subjectDetail(n: NoticeContent, parts: readonly NoticePart[]): string | undefined {
  const subject = n.subject;
  if (!subject) return undefined;
  const shown = parts.filter((p) => p.kind === 'heading' || p.kind === 'place').map(partText);
  if (noticePlaceText(n) !== '') {
    if (subject.kind !== 'terminal') return undefined;
    return shown.some((t) => t.includes(subject.flavour)) ? undefined : subject.flavour;
  }
  const full = formatSubject(subject);
  return shown.includes(full) ? undefined : full;
}

/** The date and time a notice was raised, short, in the user's locale (068 FR-080). The panel shows it; Copy writes it. */
export const RAISED_AT = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });

/**
 * #776 — a copied notice opens with when it was raised, in the form the Notifications panel shows. A pasted report is
 * read later and elsewhere, where "when" is the first thing a reader needs to match it to a log or an action.
 */
export function withRaisedAt(text: string, raisedAt: number | undefined): string {
  return raisedAt === undefined ? text : `${RAISED_AT.format(raisedAt)}\n${text}`;
}

/**
 * A notice as PLAIN TEXT, for the clipboard (FR-048/FR-049, ordered by 050 FR-037).
 *
 * Every part the card renders, in render order; then the parts it never renders — the subject in
 * the full form of 030 FR-022, each row's path and reason, the raw system error — under `Details`.
 * A bug report wants the human sentences first and the machine text below, and the machine text is
 * precisely the part a user cannot retype accurately.
 */
export function noticeToText(n: NoticeContent): string {
  const parts = noticeParts(n);
  return copyBlocks(
    parts.map(partText),
    [
      subjectDetail(n, parts),
      ...parts.flatMap((part) => (part.kind === 'affected' ? affectedDetailLines(part) : [])),
      n.copyDetail,
    ],
  );
}

/**
 * Fixed wording of the shared banner (030 FR-040b, FR-041, 044 FR-026), here rather than in the
 * component so the banner RENDERS these and {@link panelFailureText} COPIES them from one place.
 */
export const BANNER_RETRY_FAILED = 'That did not work — the condition is still there.';
/** Copy leads, because it always works; the notification may have been dismissed or silenced. */
export const BANNER_POINTER = 'Copy the details here, or see the notification.';
/** The pointer where no notification exists (044 FR-026). */
export const BANNER_POINTER_COPY_ONLY = 'Copy the details here.';

/** What a failure banner copies (FR-052, ordered by 050 FR-037) — what it shows, then what it never does. */
export interface PanelFailureCopy {
  /** The banner's own headline, in its panel type's words (FR-040). */
  headline: string;
  /** What the banner is about, in FULL: there is no surrounding context to elide it against. */
  subject: NoticeSubject;
  /** `path` is shown; `systemError` never is (FR-034). */
  detail?: { path?: string; systemError?: string };
  /** The per-type second sentence the banner draws under the path (026 P3). */
  note?: string;
  /** The banner is showing that its last retry failed. */
  retryFailed?: boolean;
  /**
   * The pointer sentence the banner draws. Absent means the standard one, which is what every retry
   * banner shows; `copy-only` where no notification was raised; `none` for a Close banner.
   */
  pointer?: 'notified' | 'copy-only' | 'none';
}

/**
 * THE BANNER's copy text (FR-052, 050 FR-037), which must work with no notice on screen (FR-053).
 *
 * The banner is not a notice and has no `noticeToText` to lean on: it is a standing statement about
 * a panel's condition, and it stands whatever the notification preferences say (FR-005a). For a
 * silenced severity this text and the diagnostic log are the ONLY routes by which the system error
 * reaches the user, which is why the pointer sentence leads with Copy rather than with the notice.
 *
 * Shown lines in the banner's own order — headline, path, note, retry-failed, pointer — then
 * `Details`: the subject through `formatSubject` like every other subject in the application
 * (FR-021), and the system error.
 */
export function panelFailureText(copy: PanelFailureCopy): string {
  const pointer =
    copy.pointer === 'none'
      ? undefined
      : copy.pointer === 'copy-only'
        ? BANNER_POINTER_COPY_ONLY
        : BANNER_POINTER;
  return copyBlocks(
    [
      copy.headline,
      copy.detail?.path,
      copy.note,
      copy.retryFailed ? BANNER_RETRY_FAILED : undefined,
      pointer,
    ],
    [formatSubject(copy.subject), copy.detail?.systemError],
  );
}
