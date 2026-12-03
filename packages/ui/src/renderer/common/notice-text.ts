import { isValidElement, type ReactElement, type ReactNode } from 'react';
import {
  formatPlace,
  formatSubject,
  groupAffected,
  normalisePlace,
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

/** The date and time a notice was raised, short, in the user's locale (068 FR-080). The panel shows it; Copy writes it. */
export const RAISED_AT = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });

/**
 * #782 — THE ONE LAYOUT EVERY COPIED NOTICE TAKES, whatever drew it: a toast, a Notifications panel entry or a panel
 * banner. A pasted report is read later and elsewhere, so it states each fact on its own labelled line:
 *
 *   Timestamp: 12/3/26, 5:52 AM
 *   Component: UPPER TEST > File Explorer
 *   Message: Could not list the contents of 'worktrees — test/'. It could not be found. …
 *   Exception: ENOENT: no such file or directory, realpath '…'
 *
 * Timestamp is when the notice was raised (for a banner, when it was last raised); Component is where in throng, project
 * first; Message is what could not be done and why; Exception is the raw system error, which no notice shows. A line
 * with nothing to say is left out, never written empty. Lines a notice needs beyond these (the panels it lists, a
 * structured body) follow, in `more`. What a notice SHOWS is not built here and does not change.
 */
export interface CopiedNotice {
  raisedAt?: number;
  component?: string;
  message: string;
  exception?: string;
  more?: readonly string[];
}

/** The text of one {@link CopiedNotice}. Every Copy control in throng writes through this. */
export function copiedNoticeText(c: CopiedNotice): string {
  const lines: string[] = [];
  if (c.raisedAt !== undefined) lines.push(`Timestamp: ${RAISED_AT.format(c.raisedAt)}`);
  if (c.component) lines.push(`Component: ${c.component}`);
  lines.push(`Message: ${c.message}`);
  if (c.exception?.trim()) lines.push(`Exception: ${c.exception.trim()}`);
  for (const line of c.more ?? []) if (line.trim()) lines.push(line);
  return lines.join('\n');
}

/**
 * A copied text stored without its time (a Notifications panel entry keeps its `raisedAt` beside it), given that time
 * as the layout's first line.
 */
export function withRaisedAt(text: string, raisedAt: number | undefined): string {
  return raisedAt === undefined ? text : `Timestamp: ${RAISED_AT.format(raisedAt)}\n${text}`;
}

/**
 * #783 — what a panel says when it cannot show its file, whether the file is gone or cannot be read: editors and
 * previews alike, with the path on the line under it.
 */
export const FILE_UNAVAILABLE = 'The file could not be read or does not exist:';

/** What joins a copied Component's parts. */
export const COMPONENT_SEPARATOR = ' > ';

/**
 * Where in throng, as a copied Component reads (#784): project first, joined by ` > `, every part in quotes so a name
 * reads as one name whatever it contains.
 */
export function componentText(place: NoticePlace | undefined): string {
  const normal = normalisePlace(place);
  if (!normal) return '';
  return [normal.project, normal.tab, normal.panel]
    .filter((p): p is string => p !== undefined)
    .map((p) => `'${p}'`)
    .join(COMPONENT_SEPARATOR);
}

/** A subject no place can name, as one quoted Component; nothing for a subject that names nothing. */
function quotedSubject(subject: NoticeSubject): string | undefined {
  const name = formatSubject(subject);
  return name ? `'${name}'` : undefined;
}

/** The panel a banner sits in, as a Component; a terminal's shell after it (030 FR-026). */
function bannerComponent(subject: NoticeSubject): string | undefined {
  const where = componentText(placeOfSubject(subject));
  if (!where) return quotedSubject(subject);
  return subject.kind === 'terminal' && subject.flavour ? `${where} (${subject.flavour})` : where;
}

/** A copied sentence ends in a stop, so the parts of a Message read as sentences when joined. */
function sentence(text: string): string {
  const t = text.trim();
  return /[.!?:…]$/.test(t) ? t : `${t}.`;
}

/** The notice's Component: its place, else the subject it is about. */
function noticeComponent(n: NoticeContent): string | undefined {
  const place = noticePlace(n);
  if (place) {
    const where = componentText(place);
    // A terminal's shell is the one thing a place never says (030 FR-026).
    const shell = n.subject?.kind === 'terminal' && n.subject.flavour ? ` (${n.subject.flavour})` : '';
    return where ? `${where}${shell}` : undefined;
  }
  if (!n.subject || n.subject.kind === 'none') return undefined;
  return componentText(placeOfSubject(n.subject)) || quotedSubject(n.subject);
}

/**
 * What was attempted, on what, as a copied sentence: `Could not list the contents of 'worktrees — test/'`. The name is
 * the subject's own, in quotes, a folder's with its trailing `/`; the Component line already says where it is.
 */
function copiedHeading(n: NoticeContent): string | undefined {
  if (n.title) return n.title;
  const placed = noticePlaceText(n) !== '';
  if (n.subject && n.subject.kind !== 'none' && n.action) {
    const name = subjectOwnName(n.subject, placed) + (n.subject.kind === 'folder' ? '/' : '');
    return `Could not ${n.action} '${name}'`;
  }
  if (n.severity === 'error' && n.action) return `An error occurred when you tried to ${n.action}`;
  return undefined;
}

/** The panels a notice lists, one `Tab > Panel` line each under `Affected:`, with the reason the list never shows. */
function affectedLines(part: Extract<NoticePart, { kind: 'affected' }>): string[] {
  const row = (label: string | undefined, r: AffectedRow): string =>
    `  ${[label, r.label].filter((x): x is string => !!x).map((x) => `'${x}'`).join(COMPONENT_SEPARATOR)}${r.detail ? ` — ${r.detail}` : ''}`;
  const lines = [
    ...part.groups.flatMap((group) => group.rows.map((r) => row(group.label, r))),
    ...part.ungrouped.map((r) => row(undefined, r)),
  ];
  return lines.length > 0 ? ['Affected:', ...lines] : [];
}

/**
 * A notice as PLAIN TEXT, for the clipboard (#782's layout; FR-048/FR-049): Component, Message, Exception, then the
 * notice's structured body, the items it shows and the panels it lists. The time is added where the notice's
 * `raisedAt` is known ({@link withRaisedAt}), since a Notifications panel entry stores this text and its time apart.
 */
export function noticeToText(n: NoticeContent): string {
  const parts = noticeParts(n);
  const message = [copiedHeading(n), n.message]
    .filter((t): t is string => !!t && t.trim().length > 0)
    .map(sentence)
    .join(' ');
  return copiedNoticeText({ component: noticeComponent(n), message, exception: n.copyDetail, more: moreLines(parts) });
}

/** The `more` lines in part order: a structured body's text, `Details:` over the items a notice lists, the panels. */
function moreLines(parts: readonly NoticePart[]): string[] {
  return parts.flatMap((part) => {
    if (part.kind === 'body') return partText(part).split('\n');
    if (part.kind === 'details') return ['Details:', ...part.items.map((item) => `  ${item}`)];
    if (part.kind === 'affected') return affectedLines(part);
    return [];
  });
}

/** What a panel banner copies (#782's layout). */
export interface PanelFailureCopy {
  /** The banner's own headline, in its panel type's words (FR-040). */
  headline: string;
  /** What the banner is about, in FULL: there is no surrounding context to elide it against. */
  subject: NoticeSubject;
  /** `path` is shown; `systemError` never is (FR-034). */
  detail?: { path?: string; systemError?: string };
  /** The per-type second sentence the banner draws under the path (026 P3). */
  note?: string;
  /** When the banner was last raised: mounted, or flashed because its condition came back. */
  raisedAt?: number;
}

/**
 * THE BANNER's copy text (#782), which must work with no notice on screen (030 FR-053). Message is the headline with
 * the path it names, in quotes, then the note; Component is the panel the banner sits in.
 */
export function panelFailureText(copy: PanelFailureCopy): string {
  // A headline that already names the path (a file moved to another project) is not given it twice.
  const head = copy.detail?.path && !copy.headline.includes(copy.detail.path)
    ? `${copy.headline.trim().replace(/[.:]$/, '')}: '${copy.detail.path}'`
    : copy.headline;
  const message = [head, copy.note].filter((t): t is string => !!t && t.trim().length > 0).map(sentence).join(' ');
  return copiedNoticeText({
    raisedAt: copy.raisedAt,
    component: bannerComponent(copy.subject),
    message,
    exception: copy.detail?.systemError,
  });
}
