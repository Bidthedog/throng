import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

import {
  affectedDetails,
  causeMessage,
  casualtyKey,
  causeKey,
  formatSubject,
  groupAffected,
  ungroupedAffected,
  isTransportFailure,
  isDaemonTimeout,
  DAEMON_TIMEOUT_CAUSE_KEY,
  DAEMON_TIMEOUT_MESSAGE,
  joinedPanels,
  mergeAffected,
  noticeLogRecord,
  logExpected,
  type NoticeLogRecord,
  DEFAULT_NOTIFICATION_SETTINGS,
  type AffectedCasualty,
  type AffectedPanel,
  type AffectedRow,
  type AffectedTabGroup,
  type EntrySeverity,
  type NotificationActionDescriptor,
  type NotificationEntryInput,
  type FailureCause,
  type NoticeOrigin,
  type NoticePlace,
  type NoticeSeverity,
  type NoticeSubject,
  type NotificationSettings,
  type SeverityNotificationSettings,
} from '@throng/core';
import { useAppSettings } from '../config/config-store.js';
import './notification.css';
import { useAppModalOpen } from './modal-store.js';
import { copyToClipboard } from './clipboard-copy.js';
import { showCopiedFlyout } from './copied-flyout.js';
import { effectiveToastDurationMs, toastPointerHoldEnabled } from './toast-duration.js';
import { IconButton } from './icon-button.js';
import { useHoverIntent } from './use-hover-intent.js';
import { installSettledFocusTracker, settledFocus } from './settled-focus.js';
import {
  headingIsPlace,
  noticeHeading,
  noticeOrigin,
  noticeParts,
  noticePlace,
  noticeToText,
  partText,
  projectOf,
  withRaisedAt,
  type NoticePart,
} from './notice-text.js';
import { PlacePopover } from '../notifications/place-popover.js';
import {
  pruneSilenced,
  rememberSilenced,
  shouldSuppressForCause,
  shouldSuppressSilenced,
  silencedCauseKeys,
  silencedGrowth,
  silencedNoticeKey,
  supersede,
  type SilencedNotices,
} from './notice-suppression.js';

/**
 * THE notification model (018 / US6, FR-048/048b/050; 030 / US1, FR-005/FR-012/FR-016).
 *
 * Being told something failed used to happen in six different ways: an inline strip in the
 * preferences window, four copy-pasted dismissable strips in the main window (each with its own
 * markup AND its own CSS block), a fifth on the themes surface, a non-dismissable restore notice,
 * and a modal message box for editor notices. Six idioms, one job.
 *
 * Two of those strips were hard-coded outright (`#3a1d22` on `#ff9aa6`), and the rest leaned on
 * `--danger` — a CSS variable that was READ in thirteen places and DEFINED NOWHERE, so every one of
 * them silently rendered a literal fallback. The preferences notice was always #e5534b whatever the
 * theme, and the themes error strip fell through to `--accent`, rendering a FAILURE in the SUCCESS
 * colour, directly contradicting the comment sitting above it.
 *
 * ══ THE USER GOVERNS PERSISTENCE, NOT THE SEVERITY (030, #224) ══
 *
 * This model used to decide persistence from the severity alone: `severity !== 'error'` armed a
 * timer for a hardcoded five seconds, so an error waited forever and everything else vanished
 * whether or not it had been read. Both halves were wrong for the same reason — the raiser was
 * deciding how long the reader needs, and a notice that disappeared before it was read is
 * indistinguishable from one that never happened.
 *
 * So each type carries a MODE the user sets (`notifications.<type>` in settings; 068 FR-021a):
 *
 *   never    — nothing is rendered at all. The notice is still ACCEPTED and still written to the
 *              diagnostic log, which is the whole basis on which turning a severity off can be
 *              offered (FR-005/FR-006); silence on screen is never silence in the record.
 *   toast    — rendered as a toast that leaves after the ONE global `toastDurationMs` (068 FR-021).
 *   panel    — a toast, AND an entry in the Notifications panel until the user dismisses it.
 *
 * EVERY toast leaves after the duration, whatever its mode, and is paused while the pointer is over
 * it or keyboard focus is inside it (FR-021, FR-022); leaving restarts the full duration. A `sticky`
 * toast (FR-021e) is the exception: only its close X removes it.
 *
 * The settings are read at RAISE time (FR-016): a change applies to the next notice, and never
 * retroactively to one already on screen, whose dwell the user has already begun.
 *
 * ══ WHAT IS LOGGED, AND WHAT IS NOT ══
 *
 * Every ACCEPTED notice writes exactly one record, whatever its mode. A notice SUPPRESSED — as a
 * duplicate, or by its cause — writes none, because nothing happened: it is the same event the log
 * already carries. That symmetry is the point of the shadow map below.
 */
export interface Notice {
  id: string;
  severity: NoticeSeverity;
  /**
   * A short heading above the message.
   *
   * The editor notice carries one ("File changed on disk"), and its suites read it — a notice that
   * says only "saving will overwrite those changes" without naming WHAT happened makes the reader do
   * the work of inferring the event from the advice.
   */
  title?: string;
  /**
   * What the user was TRYING TO DO — "delete these items", "rename this file".
   *
   * A raw failure string from a daemon or the filesystem says what went wrong and nothing about
   * what the user was doing when it did: "EPERM: operation not permitted, unlink" is an accurate
   * message and a useless one. An error notice made of one composes into "An error occurred when
   * you tried to delete these items" over the failure itself, so the two halves of the story are
   * both present. An explicit {@link title} wins — a notice that already names its event does not
   * need this one derived over the top of it.
   */
  action?: string;
  /**
   * WHAT THIS NOTICE IS ABOUT (030 / US2, FR-019).
   *
   * "An error occurred when you tried to rename this item" is #195: the one fact the notice exists
   * to carry — which thing — is the one it withholds. So the subject is a STRUCTURED field with a
   * single formatter rather than prose at the call site, which means a call site cannot invent its
   * own spelling of `Project — Tab — Panel`, and truncation happens in one place.
   *
   * Optional HERE and required on {@link NoticeInput}. `Notice` is the stored shape — a notice read
   * back from anywhere that predates the field still renders — while a RAISE must state one or say
   * `{ kind: 'none' }`, which is what makes omission inexpressible rather than merely discouraged.
   */
  subject?: NoticeSubject;
  /**
   * WHAT THIS NOTICE RELATES TO, by id (068 FR-061, FR-063).
   *
   * A `panelId` makes the notice name `Project › Tab › Panel` and makes the whole toast, and its entry in the
   * Notifications panel, a link to that panel — clicking it or pressing Enter goes there, as an attention toast does.
   * A `projectId` alone names the project and is no link. Absent, the notice is about the whole app: it names none of
   * them and acts as no link. Names are NOT looked up here: the provider sits above the stores, so a raiser that knows
   * where its panel is states the names as its subject (`usePanelPlace`), or as {@link place}.
   */
  origin?: NoticeOrigin;
  /** The names to show for {@link origin}, where the `subject` is not itself the place. A snapshot, taken at the raise. */
  place?: NoticePlace;
  message: string;
  /** A list carried by the notice — e.g. the files an editor notice is about. */
  details?: readonly string[];
  /**
   * The raw error, for COPY and the log only — never rendered (029 FR-018/FR-018a).
   *
   * FR-018 demotes the raw text; FR-016 forbids it from the visible notice. `details` cannot serve
   * both, because `details` IS rendered — putting the errno there satisfied "still reachable" by
   * breaking "not the headline". This is the demotion with nowhere to leak.
   */
  copyDetail?: string;
  /**
   * What the diagnostic log says INSTEAD of {@link message}, where the message names something the log must not carry
   * (082 FR-151). The screen and Copy keep the message.
   */
  logMessage?: string;
  /**
   * The failed items of a multi-item report, each with its own reason, for the log (082 FR-151). Each name is tokenised
   * whole by the writer. When present they take the place of {@link copyDetail} in the record; Copy still carries
   * `copyDetail` with the real names.
   */
  logItems?: readonly { name: string; detail: string }[];
  /** When the card was raised (ms since the epoch); its Copy opens with it (#776). Set by `notify`. */
  raisedAt?: number;
  /** Preserved verbatim from the surface being folded in (e.g. `project-error`). */
  testId?: string;
  /** The raiser's own name for this notice, so a later notice can {@link displaces} it (#774). */
  noticeKey?: string;
  /**
   * #774 — the {@link noticeKey}s of earlier notices this one replaces, toast and Notifications-panel entry alike: the
   * same condition, seen whole only once this notice's subject went too. See `supersede` in `notice-suppression.ts`.
   */
  displaces?: readonly string[];
  /**
   * The cause this notice reports, as a stable key (029 FR-019).
   *
   * Present only when the failure was CLASSIFIED. While a notice carrying this key is live, further
   * failures sharing it raise nothing — one absent folder is one problem, however many parts of the
   * workspace it breaks. Absent (an unclassified failure, or anything that is not a failure at all)
   * means the ordinary stacking rules apply and nothing is suppressed.
   */
  causeKey?: string;
  /**
   * What decides whether two failures are ONE notice (030 FR-029) — `causeKey` plus the project.
   *
   * Populated by the consolidated raise in US3; declared here because the silenced shadow already
   * has to key on it. `causeKey` alone cannot serve: it drops the project and operation dimensions,
   * so one absent folder would collapse across every project open at once.
   */
  groupKey?: string;
  /**
   * The panels this cause has defeated so far (030 FR-029/FR-030).
   *
   * The list is the whole of what consolidation BUYS. Collapsing a storm of toasts into one is only
   * an improvement if the one that survives says what the storm did — otherwise the user has traded
   * twelve notices they could count for one that hides eleven of them.
   *
   * It GROWS: a panel in a tab that has never been rendered has not failed yet, because nothing has
   * tried. Visiting that tab discovers more casualties of the same cause, and they join this list
   * rather than starting a second notice about the same absent folder (FR-037).
   *
   * Ordering, de-duplication and the rendering of every name live in `@throng/core`'s
   * `notice/affected.ts` — pure, and therefore provable without a browser.
   */
  affected?: readonly AffectedCasualty[];
  /**
   * The message's and dismiss control's identifiers, where a folded-in surface used its own.
   *
   * The editor notice's suites drive `editor-notice-message` and `editor-notice-ok`; five specs
   * depend on them. Preserving the identifiers is what lets the ninth idiom be absorbed without a
   * five-file test migration (FR-053).
   */
  testIds?: { message?: string; dismiss?: string };
  /** Arbitrary content under the message — e.g. the editor notice's structured file list. */
  body?: ReactNode;
  /**
   * Controls of the notice's own, drawn before Copy and Dismiss at the card's top-right and styled as
   * they are (`notice__control`) — e.g. an attention toast's go-to-panel (057 FR-122). Not part of the
   * notice's content, so never in the copied text.
   *
   * EVERY button a notice offers goes here, never in `body` (constitution, toast controls; 069 FR-050):
   * one group, at one place on every card, read right to left as Dismiss, Copy, then the notice's own.
   */
  controls?: ReactNode;
  /**
   * Run when the user activates the card itself: a click anywhere except on one of its buttons (Copy,
   * Dismiss and any `controls`), or Enter / Space while the card has focus (057 FR-124: an attention
   * toast's whole card is its link to the panel). A card with it is a tab stop and wears
   * `notice--activatable`.
   */
  onActivate?: () => void;
  /**
   * Run when the user dismisses this notice.
   *
   * The migrated error strips each render from a STORE's `error` field, and the store must be told
   * the error has been acknowledged. Without this the notice would vanish while the store still held
   * the error — and the next unrelated render would look, to anyone reading the state, as though the
   * failure were still live.
   */
  onDismiss?: () => void;
  /**
   * Run when the toast's timer ends it (068 FR-021) — NOT when the user dismisses it, which runs
   * {@link onDismiss}. A store that is told "the error has been acknowledged" by `onDismiss` must not
   * be told so by a toast that merely ran out of time.
   */
  onExpire?: () => void;
  /**
   * Exempt this toast from the duration timer (068 FR-021e, research D4): a card that is the only
   * control over a live operation (the paste progress card) or that is awaiting a decision (the
   * different-copy and installed-version notices) must not leave on its own. The close X, where the
   * card offers one, still removes it.
   */
  sticky?: boolean;
  /**
   * Serialisable actions the notice's Notifications-panel entry offers (068 data-model "Notice"), where
   * the toast's own `controls` are closures that cannot be stored. A descriptor whose target is gone
   * is hidden by the panel (FR-031a).
   */
  panelActions?: NotificationActionDescriptor[];
  /** The type the panel entry carries when it is not the notice's severity — an attention mark (FR-024). */
  panelSeverity?: EntrySeverity;
  /**
   * The entry's own dedupe key, where the raiser knows one (an attention mark: `attention:<panelId>`),
   * so the entry can be found and removed again when the condition ends (FR-025).
   */
  panelKey?: string;
  /** The project's INTERNAL id where the notice has a project — the notice log names it, never the name (FR-034e). */
  projectId?: string;
  /**
   * THIS notice's own display MODE, instead of its severity's (043 FR-082a; 068: the mode only —
   * every toast shares the global duration).
   *
   * ══ WHY THE CONTRACT NEEDED WIDENING AT ALL ══
   *
   * Everything above this line resolves display from the severity alone, and that is 030's design:
   * the USER decides how long they need to read something, once, per severity, in Preferences. A
   * raiser deciding for them is the exact defect #224 reported.
   *
   * FR-082 needs one notice — Find in Files' replace summary — to answer to a control of its own
   * instead, for all three of its outcomes. That is still the user deciding; what changes is WHICH
   * control they reach for, not whether there is one. The cost is written down rather than left
   * implicit: a user whose global preference is that errors stay until dismissed does not get that
   * behaviour from a failed replace.
   *
   * ══ OPTIONAL, AND ABSENCE MUST KEEP MEANING WHAT IT ALWAYS MEANT ══
   *
   * Every call site that existed before this field omits it, and each one must behave EXACTLY as it
   * did — which is why this is an added optional field rather than a change to how `severity` is
   * read. `notice-display-override.test.ts` asserts both halves, and the half about the notices that
   * carry NO override is the one doing the work: a regression there reaches every failure report in
   * the application.
   *
   * The severity is UNTOUCHED by this. It still decides the colour, the icon, the log level and the
   * announcement — only the display resolution moves.
   */
  display?: SeverityNotificationSettings;
  /**
   * WHICH RUN OF SOMETHING this notice belongs to (050 FR-019d).
   *
   * Two queued pastes read identically — "Paste queued", the same folder — and the duplicate rule
   * above would fold the second into the first, leaving two runs sharing one card and one Cancel. They
   * are two events that merely look alike, so the raiser says so: notices with different instance keys
   * are never duplicates. Absent on every other notice, where the rule is exactly what it was.
   */
  instanceKey?: string;
  /**
   * Whether the card offers a Dismiss control (050 FR-019). Absent means it does, as every notice
   * always has. A paste's live card sets it `false`: while the run is going its Cancel is the only
   * action, because dismissing the card would take the progress and the Cancel with it. Restored
   * (`dismissible: true`) when the card becomes the failure report.
   */
  dismissible?: boolean;
}

/**
 * What a call site must say to raise a notice (030 FR-019/FR-057, `contracts/notice-api.md`).
 *
 * `subject` is REQUIRED — deliberately a breaking change. Every existing call site fails to compile
 * until it states a subject or `{ kind: 'none' }`, and that compile error IS the enforcement: a
 * convention can be forgotten by the next person in a hurry, and a lint rule bolted on afterwards
 * only sees the shapes it was taught. `packages/ui/tests/unit/notice-subject-required.test.ts` runs
 * the compiler over a fixture to prove this requirement is live, because nothing in this repository
 * typechecks a test file.
 */
export type NoticeInput = Omit<Notice, 'id'> & { subject: NoticeSubject };

/**
 * The severity set is `@throng/core`'s, not this module's (030 T031).
 *
 * It was declared here, and the same four words were then needed by the settings shape, by the
 * severity→level mapping and by the log record — three consumers in two processes, and a second copy
 * drifts in exactly one direction: a severity that silently has no configured display mode.
 * Re-exported so the surfaces that already import it from here are unaffected.
 */
export type { NoticeSeverity };

/**
 * The affected-panel row, re-exported so a raise site has one import for the notice model.
 *
 * It is DECLARED in `@throng/core` rather than here, which `data-model.md` did not anticipate: the
 * ordering, de-duplication and per-row formatting rules are pure decisions, and this repository has
 * no jsdom harness — a type declared in the renderer could not have had the unit test T036 asks for.
 */
export type { AffectedCasualty, AffectedPanel };

interface NotifyContextValue {
  /**
   * Raise a notice and return its id (050 / FR-019).
   *
   * The id is what lets a raiser patch the card later with {@link update} — a paste's progress turns
   * into its own failure report rather than a second card appearing. A raise that was merged into a
   * live card (a duplicate, or a consolidated growth) returns THAT card's id; a raise that rendered
   * nothing (suppressed, or the user's mode is `never`) returns `''`, which `update` treats as an id
   * that no longer exists. Existing callers ignore the value.
   */
  notify(notice: NoticeInput): string;
  /**
   * Patch a live notice in place (050 / FR-019): same card, same DOM node.
   *
   * A no-op for an id that is not live — dismissed, never raised, or `''` — and then returns `false`, so
   * a raiser whose card has gone can raise a fresh one rather than lose its message. A severity change files one
   * log record (it is a new event: "pasting" became "failed"); a message-only change files none. The
   * dwell is re-resolved when the severity or `display` is patched, from the patch's own `display`
   * when it states one and the new severity's setting otherwise.
   */
  update(id: string, patch: Partial<NoticeInput>): boolean;
  dismiss(id: string): void;
  /** Clear every notice carrying this test id — how a migrated surface says "the error is over". */
  clear(testId: string): void;
  /**
   * #685 — the CONDITION is over: clear the toast as {@link clear} does, and take down the Notifications-panel entry
   * this window kept for it too. A notice lasts as long as its condition (CLAUDE.md, "One condition, one notice"):
   * left in the panel, it goes on saying something that is no longer true. `clear` alone keeps the entry, for a
   * surface whose error is merely over and whose record the user may still want.
   */
  withdraw(testId: string): void;
}

const NotifyContext = createContext<NotifyContextValue | null>(null);

/**
 * The heading, and the notice AS TEXT, both re-exported from `notice-text.ts` (030 US5, FR-049).
 *
 * They moved because the copy text must be derived from what the notice RENDERS — one ordered list
 * of parts, rendered below and serialised there, so a part cannot exist in one and not the other.
 * The heading is that list's first part, so it belongs beside it. Re-exported because every surface
 * that already imports either of them from here is unaffected by where they now live.
 */
export { noticeHeading, noticeToText } from './notice-text.js';

/**
 * The subject's OWN name — the part a cause's sentence would be restating (FR-023).
 *
 * Not `formatSubject`: that renders the qualifiers too, and a cause never speaks in
 * `Project — Tab — Panel`. What is being compared here is "is the thing this sentence is about the
 * thing the heading has already named?", and that is a leaf-name question.
 */
function subjectName(subject: NoticeSubject | undefined): string | undefined {
  if (!subject) return undefined;
  switch (subject.kind) {
    case 'none':
      return undefined;
    case 'terminal':
      return subject.flavour;
    default:
      return subject.name;
  }
}

let seq = 0;

/**
 * The panels a raise names, for the shadow's `reported` set (FR-005c).
 *
 * A raise naming no panels reports nothing new by definition, so the ordinary duplicate rule applies
 * to it unchanged — which is every notice in the application except the consolidated one.
 */
function panelIdsOf(input: NoticeInput): readonly string[] {
  return input.affected?.map((c) => casualtyKey(c)) ?? [];
}

/** Shared empty list, so `mergeAffected`'s "nothing joined" identity check has something to match. */
/**
 * Whether two notices list the same details, in the same order (043 T237).
 *
 * Absent and empty are the same answer — a notice with no list and one with an empty list say the
 * same thing. Order counts: a list is what the notice shows, top to bottom, and a caller that lists
 * the same files in a different order has said something differently.
 */
function sameDetails(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  const left = a ?? [];
  const right = b ?? [];
  return left.length === right.length && left.every((line, i) => line === right[i]);
}

const NO_PANELS: readonly AffectedCasualty[] = [];

/**
 * The record one notice files (030 FR-006, FR-007; 082 FR-149 to FR-153).
 *
 * Pure, so the names it carries can be checked against a real anonymiser. A name never sits inside a sentence here:
 * the panels that joined a notice travel in `joined`, each failed item of a report in its own entry, and the message
 * a notice would rather not log in `logMessage`. The writer tokenises each of those fields whole.
 *
 * A GROWTH record (FR-006a) names only the panels that joined, tab included, because a log line has no group heading
 * above it to lean on; its count is the whole list. One field cannot answer both "what is new?" and "how big is it now?".
 */
export function recordOfNotice(
  source: Pick<
    Notice,
    'severity' | 'message' | 'subject' | 'title' | 'action' | 'causeKey' | 'copyDetail' | 'logMessage' | 'logItems' | 'projectId'
  >,
  filed: {
    message?: string;
    pending?: number;
    count?: number;
    details?: readonly AffectedCasualty[];
    joined?: readonly AffectedCasualty[];
    project?: string | undefined;
  } = {},
): NoticeLogRecord {
  const { project } = filed;
  const items = (source.logItems ?? []).map((i) => ({ panel: i.name, detail: i.detail }));
  const panels = filed.details && filed.details.length > 0 ? affectedDetails(filed.details, { project }) : [];
  const withItems = [...panels, ...items];
  const joined = filed.joined && filed.joined.length > 0 ? affectedNames(filed.joined, project) : [];
  return noticeLogRecord({
    severity: source.severity,
    message: source.logMessage ?? filed.message ?? source.message,
    // FR-007 — the record names the subject too. `noticeLogRecord` formats it with NO context: a log line has no
    // heading to lean on, so it carries every part the notice had.
    subject: source.subject ?? { kind: 'none' },
    /*
     * …AND WHAT WAS BEING ATTEMPTED (FR-007).
     *
     * The message states what went wrong; these two are the notice's heading, which states the event (FR-020).
     * Sending only the message filed `severity=error | A fresh workspace was opened instead.` — accurate, and silent
     * about the restore that failed.
     */
    title: source.title,
    action: source.action,
    causeKey: source.causeKey,
    // FR-034: the raw system error, for a silenced severity its only route to the user. A report of several items
    // logs each item's reason in its own entry instead (FR-151), so no item name leads a line of prose.
    ...(items.length > 0 ? {} : { detail: source.copyDetail }),
    // 068 FR-034a: how many entries are waiting unseen in the panel, and the project by INTERNAL id.
    ...(filed.pending === undefined ? {} : { pending: filed.pending }),
    ...(source.projectId ? { projectId: source.projectId } : {}),
    ...(filed.count === undefined ? {} : { affectedCount: filed.count }),
    ...(withItems.length > 0 ? { affectedDetails: withItems } : {}),
    ...(joined.length > 0 ? { joined } : {}),
  });
}

/**
 * The casualties, named through the one formatter. Used by the log and by the reader.
 *
 * 041 — BOTH kinds of row. This projected `groupAffected` alone, which was complete while every
 * casualty had a panel; after FR-013 a refused open has none, and leaving it would have made the
 * growth announcement and the log's name list silently blind to exactly the casualties this feature
 * adds. The same omission `affectedDetails` had, in the surface a screen-reader user hears.
 *
 * A panelled row is `Tab — Panel`; a panel-less one is its own label, because there is no tab
 * heading above it to qualify it with.
 */
function affectedNames(
  affected: readonly AffectedCasualty[],
  project: string | undefined,
): readonly string[] {
  const context = { project };
  return [
    ...groupAffected(affected, context).flatMap((group) =>
      group.rows.map((row) => [group.label, row.label].filter(Boolean).join(' — ')),
    ),
    ...ungroupedAffected(affected, context).map((row) => row.label),
  ];
}

/**
 * How long a notice stays inside the polite live region before it opts out (FR-032a).
 *
 * A notice that GROWS would otherwise be re-read in full on every growth — a forty-row list read
 * again because one row joined, every time the user changes tab. So the body announces once and then
 * goes quiet, and the delta region takes over. The delay only has to outlast the announcement being
 * queued, not spoken: a screen reader that has taken the text keeps reading it after `aria-live`
 * changes.
 */
const ANNOUNCE_MS = 1000;

/**
 * 041 FR-008a/FR-008aa — how long the pulse state stays on.
 *
 * Long enough for the CSS animation to run and be seen, short enough that a user retrying at a human
 * pace gets a distinct pulse per attempt rather than one continuous shimmer. Nothing is measured
 * against this number: absorption is bound to the pulse being in flight, and the announcement to one
 * per pulse, so both are about its start and end rather than its length.
 */
const PULSE_MS = 600;

/**
 * 041 US4 (#314) — where focus was before `focus.notice` was pressed.
 *
 * ══ WHY A MODULE-LEVEL VALUE AND NOT PROVIDER STATE ══
 *
 * The command is dispatched from `app.tsx`, outside the notification provider's subtree, and it must
 * work while focus is anywhere — including inside a terminal (FR-020a). So the entry point is a plain
 * function rather than a hook, and the origin it has to remember lives beside it. There is exactly one
 * notice stack per window, so there is exactly one origin.
 *
 * ══ CAPTURED AT THE PRESS, AND NOT RE-CAPTURED BY TAB (FR-022a) ══
 *
 * A user may press the chord, then Tab on to a second notice, then press Escape. Re-capturing on each
 * focus change would send them back to the PREVIOUS NOTICE — still inside the stack they were trying
 * to leave. So it is written once, when the binding is pressed, and cleared when it is honoured.
 */
let focusOrigin: HTMLElement | null = null;

// Where focus goes back to when the origin is gone (083 re-plan row 24): recorded from the window's start.
if (typeof document !== 'undefined') installSettledFocusTracker(document);

/**
 * Move focus to the most recent notice's list (FR-020).
 *
 * IDEMPOTENT (FR-020d): every press targets the newest notice, and pressing again re-focuses the same
 * one. It never walks the stack — traversing is Tab's job (FR-023), so this only has to get the user
 * IN, which is all SC-005 claims. Cycling here would also contradict FR-020c's reason for keeping
 * notices out of the `focus.cycle` ring: a transient destination makes a constant aid unpredictable.
 *
 * With no notice on screen it does NOTHING, and raises nothing to say so (FR-024) — a notice about
 * the absence of notices is the joke that writes itself and the bug that follows.
 *
 * ══ THE NEWEST CARD, THEN ITS LIST — NOT THE NEWEST LIST (T062) ══
 *
 * This used to look for `[data-testid="notice-affected"]` and take the last one, which is only the
 * most recent NOTICE when every notice happens to carry a casualty list. Most do not: a rename
 * collision, a refused delete, a watcher that fell over — each is a sentence and a Dismiss button,
 * and each is far commoner than the consolidated kind. So the binding did nothing at all on the
 * notices a user actually meets, and where a plain notice was newest it silently skipped BACKWARDS
 * to an older one that had a list, which is the stack-walking FR-020d forbids in as many words.
 *
 * FR-020 says "the most recent notice on screen" and admits no third state where a notice is present
 * and unreachable; FR-024 scopes "do nothing" to there being NO notice. So the card is the target and
 * the list is a preference within it.
 *
 * FR-025 is untouched by this. That rule is about a list ANNOUNCING it is focusable before focus
 * arrives, and a plain notice still has no list to announce — being reachable and advertising a tab
 * stop are different claims, and only the second belongs to the list.
 */
export function focusMostRecentNotice(): void {
  const cards = document.querySelectorAll<HTMLElement>('.notices > .notice');
  const card = cards[cards.length - 1];
  if (!card) return;
  const target = card.querySelector<HTMLElement>('[data-testid="notice-affected"]') ?? card;

  // Only capture on the way IN. Pressing the chord while already inside the stack must not overwrite
  // the origin with a notice, or Escape would return the user to where they already are.
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !active.closest('.notices')) {
    focusOrigin = active instanceof HTMLElement ? active : null;
  }
  // A card is not focusable on its own. `-1` makes it programmatically focusable without adding a
  // tab stop the user would then have to tab past — the same choice `restoreFocusFromNotice` makes,
  // and the reason FR-023's "tab out again" still behaves as it did.
  if (target === card && !card.hasAttribute('tabindex')) card.tabIndex = -1;
  focusFromKeyboard(target);
}

/**
 * Focus `el` and mark it as the keyboard's (083 slice 2 feedback, the maintainer, 2026-12-07): the chord's focus is
 * script focus, which the browser did not always draw, so the stylesheet rings the mark instead. It goes with focus.
 */
function focusFromKeyboard(el: HTMLElement): void {
  el.setAttribute('data-keyboard-focus', '');
  el.addEventListener('blur', () => el.removeAttribute('data-keyboard-focus'), { once: true });
  el.focus();
}

/** A toast's keyboard stops, in order: an activatable card, then what inside it takes Tab (its list, controls, Copy, Dismiss). */
function noticeStops(card: HTMLElement): HTMLElement[] {
  const inside = [...card.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex]')].filter(
    (el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && el.closest('[hidden]') === null,
  );
  return card.tabIndex >= 0 ? [card, ...inside] : inside;
}

const NOTICE_MOVES: Readonly<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * Tab, Shift+Tab and the arrows inside a toast move round its stops and wrap (083 slice 2 feedback, the maintainer,
 * 2026-12-07; Tab used to leave the card). Up and Down on the affected list stay the list's, which they scroll, and a
 * text field keeps its arrows. Returns whether it moved.
 */
function moveInNotice(e: ReactKeyboardEvent<HTMLElement>): boolean {
  if (e.ctrlKey || e.altKey || e.metaKey) return false;
  const target = e.target as HTMLElement;
  let step: 1 | -1;
  if (e.key === 'Tab') step = e.shiftKey ? -1 : 1;
  else {
    const arrow = NOTICE_MOVES[e.key];
    if (arrow === undefined || e.shiftKey) return false;
    if (target.matches('input, textarea, select, [contenteditable]')) return false;
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && target.matches('[data-testid="notice-affected"]')) return false;
    step = arrow;
  }
  const stops = noticeStops(e.currentTarget);
  if (stops.length === 0) return false;
  const at = stops.indexOf(target);
  const next = at < 0 ? (step === 1 ? stops[0] : stops[stops.length - 1]) : stops[(at + step + stops.length) % stops.length];
  e.preventDefault();
  focusFromKeyboard(next!);
  return true;
}

/**
 * Give focus back (FR-022, FR-022b).
 *
 * The origin may have been destroyed while the user was reading — its panel closed, its tab went. A
 * detached element cannot take focus, and calling `.focus()` on one silently leaves focus on
 * `document.body`, which is nowhere: no keybinding scope resolves there, so the user's next chord
 * goes to the window and appears to do nothing. So the fallback is explicit and to something real.
 */
function restoreFocusFromNotice(): void {
  const origin = focusOrigin;
  focusOrigin = null;
  if (origin?.isConnected) {
    origin.focus();
    return;
  }
  /*
   * 083 re-plan row 24 — the control the keyboard last settled on outside the notice stack, a menu or a dialog
   * (`settled-focus.ts`): where the user was before Tab brought them here. It replaced the body's first child, which
   * put focus on the window shell, where no section is drawn and no keyboard mode holds.
   */
  settledFocus()?.focus();
}

/** 083 re-plan row 24 — the id of the toast card that holds focus, or `null`. */
function focusedNoticeId(): string | null {
  const active = document.activeElement;
  return active instanceof HTMLElement ? (active.closest('.notices > .notice')?.getAttribute('data-notice-id') ?? null) : null;
}

export function NotificationProvider({ children }: { children: ReactNode }): ReactElement {
  const appModalUp = useAppModalOpen();
  const [notices, setNotices] = useState<Notice[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  /**
   * The list, held in a ref as well as in state — and the ref is the AUTHORITY.
   *
   * The duplicate and cause rules have to see every notice already accepted, including ones accepted
   * earlier in the same tick whose render has not happened yet. They used to run inside the state
   * updater for exactly that reason, reading `cur`. That is no longer possible: an accepted notice
   * now has a side effect (its log record), a state updater must be pure, and StrictMode
   * double-invokes updaters — which would file every record twice.
   *
   * So the decision is made here, synchronously, against a list this module maintains itself, and
   * `setNotices` merely mirrors it for rendering.
   */
  const live = useRef<Notice[]>([]);
  /** 030 FR-005b — silenced events, which never join the list above. See `notice-suppression.ts`. */
  const silenced = useRef<SilencedNotices>(new Map());

  /**
   * The display settings, read at RAISE time (FR-016).
   *
   * Assigned during render rather than in an effect, and kept out of `notify`'s dependencies, for
   * two reasons that pull the same way. A parent renders before its children commit, so a ref
   * written here is already current for any notice a child effect raises in that same commit — which
   * an effect on this component could not promise, since child effects run first. And `notify` stays
   * identity-stable, so a settings change does not invalidate `useErrorNotice`'s dependency list and
   * re-raise every live store error as a fresh event in the log.
   */
  const settings = useAppSettings().notifications;
  const displaySettings = useRef<NotificationSettings>(settings);
  displaySettings.current = settings;

  /**
   * How many entries are pending in the Notifications panel (068 FR-034a, FR-039), kept for the notice
   * log record. Mirrors main's snapshot; 0 until it arrives, and in a window with no panel API.
   */
  const pendingRef = useRef(0);
  useEffect(() => {
    const api = window.throng?.notifications;
    if (!api) return undefined;
    let live = true;
    void api
      .list()
      .then((s) => {
        if (live && s) pendingRef.current = s.pendingCount;
      })
      .catch((error: unknown) => {
        // Only a log field: a failed read leaves it at the last known count.
        logExpected('notice: read the pending count', 'it is only a log field and the next change refreshes it', error);
      });
    const off = api.onChanged((s) => {
      pendingRef.current = s.pendingCount;
    });
    return () => {
      live = false;
      off();
    };
  }, []);

  /**
   * Keep a `panel`-mode notice as an entry in the Notifications panel (068 FR-024).
   *
   * Sent for every notice ACCEPTED as a new card, from any window (FR-030) — main dedupes (FR-029), so a
   * condition raised again after its toast has left is a repeat there and a second toast here. What
   * crosses is data: the closures a toast carries cannot be stored, so its actions are the notice's
   * `panelActions` descriptors, and the copy text is the very string the toast's Copy writes.
   */
  /** #685 — the panel entry each kept notice became, by its test id, so {@link withdraw} can take it down. */
  const panelEntries = useRef(new Map<string, Promise<string | undefined>[]>());
  /** #774 — the panel entry each KEYED notice became, by its `noticeKey`, so a notice that displaces it takes it down too. */
  const keyedEntries = useRef(new Map<string, Promise<string | undefined>>());

  const routeToPanel = useCallback((notice: NoticeInput, subjectText: string): void => {
    const api = window.throng?.notifications;
    if (!api) return;
    const project = projectOf(notice.subject);
    const heading = noticeHeading(notice);
    const groupKey = notice.panelKey ?? notice.groupKey;
    const entry: NotificationEntryInput = {
      ...(groupKey ? { groupKey } : {}),
      severity: notice.panelSeverity ?? notice.severity,
      ...(heading && !headingIsPlace(notice) ? { title: heading } : {}),
      message: notice.message,
      ...(notice.action ? { action: notice.action } : {}),
      ...(subjectText ? { subject: subjectText } : {}),
      ...(noticeOrigin(notice) ? { origin: noticeOrigin(notice) } : {}),
      ...(noticePlace(notice) ? { place: noticePlace(notice) } : {}),
      ...(notice.testId ? { testId: notice.testId } : {}),
      ...(notice.instanceKey ? { instanceKey: notice.instanceKey } : {}),
      details: [...(notice.details ?? [])],
      copyText: noticeToText(notice),
      affected: (notice.affected ?? []).map((casualty) => {
        const label = affectedNames([casualty], project)[0] ?? '';
        const panelId = 'panelId' in casualty ? casualty.panelId : undefined;
        return panelId ? { panelId, label } : { label };
      }),
      actions: [...(notice.panelActions ?? [])],
    };
    const added = api.add(entry).then(
      (result) => result?.id,
      (error: unknown) => {
        // Principle XIII: the toast is still on screen, but the entry that should outlive it is not.
        window.throng?.notices?.log?.(
          noticeLogRecord({
            severity: 'warning',
            message: 'A notification could not be kept in the Notifications panel.',
            subject: { kind: 'none' },
            detail: error instanceof Error ? error.message : String(error),
          }),
        );
        return undefined;
      },
    );
    if (notice.testId) panelEntries.current.set(notice.testId, [...(panelEntries.current.get(notice.testId) ?? []), added]);
    if (notice.noticeKey) keyedEntries.current.set(notice.noticeKey, added);
  }, []);

  /**
   * WHAT JUST JOINED — the only thing a growing notice announces (030 FR-032a).
   *
   * A consolidated notice sits inside the polite region below, so it is read when it arrives. It
   * then opts OUT (`announced`), because a live region re-reads its changed subtree: a forty-row
   * list gaining one row would be read again in full, every time the user changes tab, for as long
   * as the notice stands. That is worse than silence. This region carries the delta instead.
   */
  const [growth, setGrowth] = useState('');
  /**
   * 041 FR-011a — what a REPEAT says, for a notice that gained nothing.
   *
   * Its own region rather than a share of `growth`: the two carry different facts, and a repeat
   * overwriting a growth still being read would lose the one that named new casualties.
   */
  const [repeat, setRepeat] = useState<{ text: string; seq: number }>({ text: '', seq: 0 });
  const repeatSeq = useRef(0);
  /** Notice ids that have had their one announcement and are now `aria-live="off"`. */
  const [announced, setAnnounced] = useState<readonly string[]>([]);
  /**
   * 041 FR-008aa — the notice ids currently pulsing, as a STATE with a start and an end.
   *
   * "Briefly" is deliberately left without a duration in the spec, because nothing here is measured
   * against the pulse's LENGTH: absorption (FR-008e) is bound to the pulse being in flight and the
   * announcement (FR-011c) to one per pulse. Both are assertions about its start and end, which a
   * test can observe directly — where a duration would have to be raced.
   */
  const [pulsing, setPulsing] = useState<readonly string[]>([]);
  /**
   * 068 T096 (FR-063, last sentence) — toasts whose panel main has said no longer exists. Asked once as the pointer or
   * keyboard focus ENTERS a toast, never on a timer; `asking` keeps a focus move inside the card from asking again.
   */
  const [goneLinks, setGoneLinks] = useState<readonly string[]>([]);
  /**
   * 068 FR-079 — the toast whose text is cut off by the three-line limit and is being hovered or focused: its whole text,
   * in a popover. Decided on entry by comparing the text block's scroll height with its box — never on a timer — and a toast
   * whose text fits never sets it.
   */
  const [cutText, setCutText] = useState<{ id: string; el: HTMLElement; text: string } | null>(null);
  /** 069 FR-052 — the pointer opens the popover only once it has stayed on the toast; focus opens it at once. */
  const cutHover = useHoverIntent(settings.hoverDelayMs);
  const checkCut = useCallback((n: Notice, el: HTMLElement): void => {
    const block = el.querySelector<HTMLElement>('.notice__text');
    if (!block || block.scrollHeight <= block.clientHeight) return;
    const text = noticeParts(n)
      .filter((p) => p.kind === 'heading' || p.kind === 'place' || p.kind === 'message')
      .map(partText)
      .join('\n');
    setCutText({ id: n.id, el, text });
  }, []);
  const askingLink = useRef(new Set<string>());
  const checkLink = useCallback((n: Notice): void => {
    const origin = noticeOrigin(n);
    const ask = window.throng?.attention?.panelsExist;
    if (!origin?.panelId || !ask || askingLink.current.has(n.id)) return;
    askingLink.current.add(n.id);
    void ask([{ panelId: origin.panelId, ...(origin.projectId ? { projectId: origin.projectId } : {}) }])
      .then((found) => {
        if (!found.includes(origin.panelId!)) setGoneLinks((cur) => (cur.includes(n.id) ? cur : [...cur, n.id]));
      })
      .catch((error: unknown) => logExpected('notice: ask main whether the linked panel exists', 'the toast stays a link and main refuses a gone panel on click', error))
      .finally(() => askingLink.current.delete(n.id));
  }, []);
  const linkOf = (n: Notice): (() => void) | undefined => (goneLinks.includes(n.id) ? undefined : n.onActivate);
  const pulseTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  /** `armTimer` needs `expire`, and `expire` is declared after it. A ref breaks the cycle. */
  const expireRef = useRef<(id: string) => void>(() => {});
  /**
   * Who is holding each toast open (068 FR-021, FR-022): the pointer over it, and keyboard focus
   * inside it. Two flags, because the toast stays until BOTH have left. Cleared when the toast goes.
   */
  const holds = useRef(new Map<string, { pointer: boolean; focus: boolean }>());

  /**
   * (Re)start a toast's one timer at the FULL global duration — unless it is `sticky` or held.
   *
   * The duration is read now, from the live settings ref, so a change applies to the next arming and
   * never shortens a dwell already begun (FR-016). One timer per toast: any existing one is cleared.
   */
  const armTimer = useCallback((id: string) => {
    const existing = timers.current.get(id);
    if (existing) {
      clearTimeout(existing);
      timers.current.delete(id);
    }
    const notice = live.current.find((n) => n.id === id);
    if (!notice || notice.sticky) return;
    const hold = holds.current.get(id);
    if (hold?.pointer || hold?.focus) return;
    const ms = effectiveToastDurationMs(
      displaySettings.current?.toastDurationMs ?? DEFAULT_NOTIFICATION_SETTINGS.toastDurationMs,
    );
    timers.current.set(
      id,
      setTimeout(() => expireRef.current(id), ms),
    );
  }, []);

  const setHold = useCallback(
    (id: string, kind: 'pointer' | 'focus', on: boolean) => {
      const next = { ...(holds.current.get(id) ?? { pointer: false, focus: false }), [kind]: on };
      holds.current.set(id, next);
      if (next.pointer || next.focus) {
        const existing = timers.current.get(id);
        if (existing) {
          clearTimeout(existing);
          timers.current.delete(id);
        }
      } else {
        armTimer(id);
      }
    },
    [armTimer],
  );

  /** Mirror the authoritative list into state. The ref moves first; rendering follows it. */
  const publish = useCallback((next: Notice[]) => {
    // 083 re-plan row 24 — a toast leaving while it holds focus (Dismiss, a clear, an update that drops it) hands focus
    // back as Esc does, before its card goes, never to the page.
    const focused = focusedNoticeId();
    if (focused !== null && !next.some((n) => n.id === focused)) restoreFocusFromNotice();
    live.current = next;
    setNotices(next);
  }, []);

  const announceGrowth = useCallback(
    (joined: readonly AffectedCasualty[], project: string | undefined) => {
      const names = affectedNames(joined, project);
      if (names.length === 0) return;
      // Led by the COUNT, because that is the fact a listener needs first and the names are the
      // detail. A region that read the names alone would sound like a fresh failure.
      setGrowth(
        `${names.length === 1 ? '1 more panel' : `${names.length} more panels`}: ${names.join(', ')}`,
      );
    },
    [],
  );

  /**
   * 041 FR-008a — THE FLASH: pulse the card, restart the timer. Two effects, and no others.
   *
   * This replaces two silent `return`s. The model already DETECTED both repeats — a casualty already
   * listed, and an identical notice raised again — and threw the fact away, so a user re-triggering a
   * condition got nothing back and concluded it had not registered. Nothing is added to the notice,
   * nothing in it changes, and no count is rendered (FR-008d).
   *
   * ══ ABSORPTION (FR-008e) ══
   *
   * A repeat arriving while a pulse is still running restarts the timer but queues NO second pulse.
   * The pulse is a signal that the condition recurred, not a counter; a queue of them would make the
   * notice twitch for as long as the user kept trying. `pulseTimers` holding the id IS the in-flight
   * state, so the check and the guarantee are the same fact rather than two that can disagree.
   */
  const flash = useCallback((id: string, subject?: string) => {
    if (!live.current.some((n) => n.id === id)) return;

    // Restart the dismissal timer FIRST, and unconditionally. FR-008b: this is what stops a notice
    // expiring while the user is still producing the condition it reports, and it must happen for an
    // absorbed repeat too — otherwise a fast enough retry loop still loses the notice mid-sequence.
    // 068: every toast shares the one duration, so there is no per-notice number to consult here any
    // more (043 T239's override of the dwell went with the per-notice timeout). A held or sticky
    // toast stays un-armed, which `armTimer` decides.
    armTimer(id);

    if (pulseTimers.current.has(id)) return; // absorbed into the pulse already running
    setPulsing((prev) => (prev.includes(id) ? prev : [...prev, id]));

    /*
     * 041 FR-011a/FR-011c — ONE ANNOUNCEMENT PER PULSE, emitted from here for that reason.
     *
     * It sits below the absorption check so the two cannot disagree: a repeat that was absorbed into
     * a running pulse has already returned, so it announces nothing. That is the whole bound — no
     * timing constant of its own, and a guard that counts utterances against pulses rather than
     * racing a clock.
     *
     * A polite region QUEUES rather than interrupts, which is exactly why the bound is needed: ten
     * rapid retries would otherwise become ten utterances the user must sit through, the audible
     * form of the row-stacking #328 is about.
     *
     * FR-011b — it names the SUBJECT and says the condition recurred, never the list. 030 FR-032a
     * exists to stop a notice re-reading itself, and this does not weaken it.
     */
    /*
     * The SEQUENCE is what makes an identical repeat announce again, and it is deliberately not part
     * of the text. A live region speaks when its content CHANGES, so two consecutive repeats of the
     * same subject produce the same string and the second is silent. Appending a counter or a
     * timestamp to the sentence would fix that by making a screen reader read the number out.
     *
     * So the region is re-keyed on this instead: React mounts a fresh node, the region announces, and
     * what the user hears is the sentence alone. The counter is also what a test counts, which is how
     * "utterances equal pulses" (FR-011c) is asserted without inspecting spoken text for a nonce.
     */
    setRepeat({
      text: subject ? `${subject} again.` : 'That happened again.',
      seq: repeatSeq.current + 1,
    });
    repeatSeq.current += 1;

    pulseTimers.current.set(
      id,
      setTimeout(() => {
        pulseTimers.current.delete(id);
        setPulsing((prev) => prev.filter((p) => p !== id));
      }, PULSE_MS),
    );
  }, [armTimer]);

  /** Take a toast off the screen and out of every table; hands back what was removed. */
  const detach = useCallback(
    (id: string): Notice | undefined => {
      holds.current.delete(id);
      const t = timers.current.get(id);
      if (t) {
        clearTimeout(t);
        timers.current.delete(id);
      }
      const pulse = pulseTimers.current.get(id);
      if (pulse) {
        clearTimeout(pulse);
        pulseTimers.current.delete(id);
        setPulsing((prev) => prev.filter((p) => p !== id));
      }
      const going = live.current.find((n) => n.id === id);
      if (!going) return undefined;
      publish(live.current.filter((n) => n.id !== id));
      return going;
    },
    [publish],
  );

  // `onDismiss` reaches into a STORE (it is how a migrated error strip says "the failure has been
  // acknowledged"), so it must not run inside a state updater: that is calling another component's
  // setState during this one's render, which React warns about and StrictMode double-invokes — the
  // store was told twice. It runs after the list has moved on instead.
  const dismiss = useCallback((id: string) => detach(id)?.onDismiss?.(), [detach]);
  /** The timer ended the toast (068 FR-021): the raiser hears `onExpire`, never `onDismiss`. */
  const expire = useCallback((id: string) => detach(id)?.onExpire?.(), [detach]);
  // `armTimer` ends a toast through `expire`, declared after it. The ref is the smaller way round.
  expireRef.current = expire;

  const notify = useCallback(
    (input: NoticeInput): string => {
      /*
       * WHAT DECIDES THIS NOTICE'S DWELL (030 FR-016; 043 FR-082a).
       *
       * The notice's own `display` when it states one, and the severity-keyed global otherwise. It is
       * resolved ONCE, here, rather than at each of the three places that consult it below — the
       * silenced shadow, the `never` return and the `timed` timer. Three separate reads of the
       * override would be three chances for one notice to be shadowed under one mode and rendered
       * under another.
       *
       * Absence is unchanged behaviour by construction: with no `display`, this is byte-for-byte the
       * expression that was here before FR-082a.
       */
      const behaviour: SeverityNotificationSettings =
        input.display ??
        displaySettings.current?.[input.severity] ??
        DEFAULT_NOTIFICATION_SETTINGS[input.severity];
      const now = Date.now();
      // Lazily, on the way in: the shadow's only clock is the next raise, so it owns no timer and is
      // bounded by the distinct silenced events inside one window.
      pruneSilenced(silenced.current, now);

      // The subject, rendered ONCE per raise: it takes part in the duplicate rule, in the shadow's
      // key and in the log record, and three separate `formatSubject` calls would be three chances
      // for those three to disagree about one notice.
      const subject = formatSubject(input.subject);
      const shadowKey = silencedNoticeKey({ ...input, subject });
      const panelIds = panelIdsOf(input);
      const project = projectOf(input.subject);

      /**
       * File one record for this raise (FR-006/FR-034/FR-048a).
       *
       * `affected` is passed rather than read from `input` because a GROWTH record names only the
       * panels that joined, while its count is the whole list — the two questions a reader asks of a
       * growing notice are "what is new?" and "how big is it now?", and one field cannot answer both.
       */
      const fileRecord = (of: {
        message: string;
        details: readonly AffectedCasualty[];
        count?: number;
        joined?: readonly AffectedCasualty[];
      }): void => {
        window.throng?.notices?.log?.(
          recordOfNotice(input, {
            message: of.message,
            pending: pendingRef.current,
            project,
            details: of.details,
            ...(of.count === undefined ? {} : { count: of.count }),
            ...(of.joined ? { joined: of.joined } : {}),
          }),
        );
      };

      /*
       * ══ ONE CAUSE, ONE NOTICE — AND IT GROWS (030 FR-029/FR-037) ══
       *
       * Checked FIRST, ahead of every suppression rule, because a consolidated notice's message is
       * about the CAUSE and not about any one panel: two casualties of one absent folder produce
       * character-identical text and differ only in their `affected` list. The duplicate rule would
       * therefore drop the second before this had a chance to merge it, and the panel would be lost
       * from the very list that exists to name it.
       *
       * A merge that adds nothing is a repeat, and writes no record — the same rule the duplicate
       * check applies, asked of the list instead of the text.
       */
      if (input.groupKey) {
        const target = live.current.find((n) => n.groupKey === input.groupKey);
        if (target) {
          const existing = target.affected ?? NO_PANELS;
          const incoming = input.affected ?? NO_PANELS;
          const merged = mergeAffected(existing, incoming);
          if (merged === existing) {
            // 041 FR-008 — the same casualty, reported again. This used to return SILENTLY, which is
            // the whole of #328's second half: the model knew the repeat was a repeat and told the
            // user nothing, so a retry looked like it had not registered. Flash instead — the notice
            // it already has, made louder rather than longer.
            // The recurring subject is named, never the list (FR-011b). `incoming` is what was just
            // re-reported, so its first row is the thing the user actually retried.
            flash(target.id, affectedNames(incoming, project)[0]);
            return target.id;
          }
          const joined = joinedPanels(existing, incoming);
          // A MERGE IS AN EVENT TOO (FR-006a). Without this, a user who silenced the severity would
          // have the first batch of casualties in the log and every later one nowhere.
          fileRecord({
            message: input.message,
            details: joined,
            joined,
            count: merged.length,
          });
          publish(
            live.current.map((n) =>
              n.id === target.id
                ? {
                    ...n,
                    affected: merged,
                    // A cause discovered by a later casualty is still this notice's cause, and it is
                    // what suppresses the surfaces that would otherwise report the same thing again.
                    causeKey: n.causeKey ?? input.causeKey,
                  }
                : n,
            ),
          );
          announceGrowth(joined, project);
          // FR-029 — a grown notice updates its panel entry in place: main folds the new casualties into the
          // entry the same group key already names (and into its Copy text), so the entry is as long as the toast.
          if (behaviour.panel) routeToPanel({ ...input, affected: joined }, subject);
          return target.id;
        }
      }

      /*
       * NOTICES STACK. Two failures are two things the user needs to know.
       *
       * This used to drop any live notice sharing the incoming one's test id, so a second delete
       * that failed replaced the first rather than joining it — the user was told about one of
       * their two problems, and the surface silently chose which. Test ids identify a SURFACE
       * ("the explorer reported something"), not an EVENT, so they were never the right thing to
       * collapse on.
       *
       * What must still not stack is the SAME notice raised repeatedly — a file watcher firing on
       * every change re-reporting one unchanged failure. So the comparison is on what the notice
       * SAYS. Identical content is one event seen twice; different content is two events.
       *
       * 030 US2 — AND WHAT IT IS ABOUT. Two files refused for the same reason produce the same
       * sentence ("A file or folder with this name already exists.") and differ only in their
       * subject, so without this clause naming subjects would have made the model SILENTLY DROP the
       * second of two real problems — reintroducing #178 through a door it did not have before.
       */
      const duplicate = live.current.find(
        (n) =>
          n.severity === input.severity &&
          n.message === input.message &&
          n.title === input.title &&
          n.action === input.action &&
          n.testId === input.testId &&
          n.instanceKey === input.instanceKey &&
          formatSubject(n.subject ?? { kind: 'none' }) === subject &&
          /*
           * 043 T237 — AND WHAT IT LISTS. The details are part of what a notice says: a replace
           * summary's headline is built from counts alone, so two commits touching DIFFERENT files
           * with the same counts read as one notice raised twice. The second only pulsed the first
           * card; its own file list was never shown and its record never written. A notice raised
           * again with the SAME list is still one event seen twice, and still collapses.
           */
          sameDetails(n.details, input.details),
      );
      if (duplicate) {
        // 041 FR-008 — an identical notice, raised again. The other silent `return`, at the notice
        // scale rather than the row scale, and the same fix.
        //
        // `.find` rather than `.some`: the matching notice has to be IN HAND to flash the right card.
        // Flashing the most recent live notice instead would pulse the wrong one whenever two are up,
        // which is exactly when a user most needs the signal to mean something.
        flash(duplicate.id, subject || undefined);
        return duplicate.id;
      }
      // …and the same question asked of the notices the user chose not to see (FR-005b). Without
      // this half a silenced repeat is compared against an empty list and files a record every time,
      // so a severity turned off is LOUDER in the log than the same events displayed (SC-003).
      if (shouldSuppressSilenced(silenced.current, shadowKey, panelIds, now)) {
        // 068 FR-029, FR-092: with Panel ticked alone there is no card to flash, so the repeat goes to
        // the store, which groups it onto the entry it already holds and flashes that.
        if (behaviour.panel) routeToPanel(input, subject);
        return '';
      }
      /*
       * ONE CAUSE, ONE NOTICE (029 FR-019).
       *
       * The rule above collapses IDENTICAL notices — one event seen twice. This one collapses
       * DIFFERENT notices that share an underlying cause: a missing project root breaks the file
       * tree AND every terminal, and measured on master that was two notices, in two vocabularies,
       * for one absent folder.
       *
       * Bounded by the live list — which is what makes dismissal re-arm the cause (FR-019c) with no
       * timer to tune — plus the silenced shadow, so the rule means the same thing whether or not
       * the user can see it. Deliberately NOT keyed on the surface or the message text: the two
       * measured messages differ, and `notice-stacking.e2e.ts` proves two genuinely different
       * failures must still stack.
       */
      const causeKeys = [
        ...live.current.map((n) => n.causeKey ?? ''),
        ...silencedCauseKeys(silenced.current, now),
      ];
      /*
       * …EXCEPT that a notice carrying an `affected` list is never the one suppressed (030 FR-029).
       *
       * 029's rule assumes the two notices sharing a cause are interchangeable — one absent folder,
       * so either sentence will do. A consolidated notice is not interchangeable: it says which
       * PANELS the folder took with it, which the surface-level notice cannot know. Suppressing it
       * because a file tree got there first would throw away the only part the user cannot work out
       * for themselves, and which of the two arrives first is a race.
       *
       * The other direction still holds, below and unchanged: once the consolidated notice is up,
       * the surface-level ones are suppressed by it.
       */
      if (!input.affected?.length && shouldSuppressForCause(causeKeys, input.causeKey)) return '';

      /*
       * ACCEPTED — so it is logged, whatever the user chose to see (FR-006).
       *
       * Before the rendering decision, and unconditionally: *Never display* is only offerable
       * because the event still reaches `logs/main.log`, and that promise cannot be made by a branch
       * that a mode could skip. Fire-and-forget by design — a diagnostics write that failed must
       * never become a notice about failing to log a notice.
       */
      /*
       * …AND A SILENCED NOTICE THAT GREW WRITES THE SAME RECORD A DISPLAYED ONE WOULD (FR-005c).
       *
       * The displayed path grows a LIVE notice, so the merge above knows what joined and how many
       * there are in total. Nothing is live here, and the first attempt at this filed each raise as
       * if it were the first: the plain message, and a count of whatever that one raise carried. Two
       * casualties of one cause therefore read as `affected=1` twice in the log — indistinguishable
       * from two unrelated failures, which is exactly the distinction the count is there to draw.
       *
       * FR-005c asks for the two records to match in content as well as in count, and the shadow's
       * `reported` set is all that was needed to answer it. So a silenced growth says what joined and
       * how big the whole thing is now, and `logs/main.log` reads the same whether or not the user
       * chose to watch it happen — which is the whole basis on which *Never display* is offerable.
       */
      const shadow =
        !behaviour.toast
          ? silencedGrowth(silenced.current, shadowKey, panelIds, now)
          : undefined;
      if (shadow?.grew) {
        const joined = (input.affected ?? NO_PANELS).filter((c) =>
          shadow.unreported.includes(casualtyKey(c)),
        );
        fileRecord({
          message: input.message,
          details: joined,
          joined,
          count: shadow.total,
        });
      } else {
        fileRecord({
          message: input.message,
          details: input.affected ?? NO_PANELS,
          ...(input.affected?.length ? { count: input.affected.length } : {}),
        });
      }

      /*
       * ALSO IN THE OS (057 FR-110). A notice accepted as a NEW card — past the flash and duplicate
       * returns above, so never a repeat, and `update` does not come through here — is also offered to
       * main, which raises the Windows notification only while no throng window is focused.
       *
       * Independent of the display mode: Never display with OS Notify on gives the Windows
       * notification alone. And a notice carrying its own `display` does not go (the find-in-files
       * summary): attention reaches the OS from main itself, and a notice that states its own display
       * has not asked for the severity's OS setting either.
       */
      const os = displaySettings.current;
      if (
        input.display === undefined &&
        os?.os === true &&
        os[input.severity]?.os === true
      ) {
        window.throng?.notices?.toOs?.({
          severity: input.severity,
          title: noticeHeading(input) ?? input.severity.charAt(0).toUpperCase() + input.severity.slice(1),
          body: input.message,
        });
      }

      // 068 FR-024, FR-092: Panel — the entry outlives the toast, or stands without one.
      if (behaviour.panel) routeToPanel(input, subject);

      if (!behaviour.toast) {
        // The only state a toastless notice creates here: no id, never rendered, never dismissible. With
        // Panel ticked its entry lives in main's store, which groups a repeat onto it (FR-029).
        rememberSilenced(silenced.current, shadowKey, {
          expiresAt:
            now +
            effectiveToastDurationMs(
              displaySettings.current?.toastDurationMs ?? DEFAULT_NOTIFICATION_SETTINGS.toastDurationMs,
            ),
          causeKey: input.causeKey,
          panelIds,
        });
        return '';
      }

      const id = `n${++seq}`;
      /*
       * A CONSOLIDATED NOTICE SUPERSEDES THE SURFACE-LEVEL ONE it shares a cause with.
       *
       * The exemption above lets it through past 029's rule; this is the other half, and without it
       * the pair would be two notices whenever the file tree happened to report first — the exact
       * storm FR-029 exists to end, reduced from twelve to two rather than to one.
       *
       * `onDismiss` is deliberately NOT run. It is how a migrated error strip learns the user has
       * ACKNOWLEDGED a failure, and nobody has: the failure is still on screen, in a notice that says
       * more about it. Clearing the store here would tell the explorer its error was over.
       */
      const { keep, carried, displacedKeys } = supersede(live.current, input);
      /*
       * #774 — a notice the raiser named as replaced goes from the Notifications panel as well as from the screen: it
       * was the same condition, and two entries for one removal would be the duplicate this exists to end.
       */
      for (const key of displacedKeys) {
        const entry = keyedEntries.current.get(key);
        keyedEntries.current.delete(key);
        void entry?.then((entryId) => {
          if (entryId === undefined) return;
          window.throng?.notifications?.dismiss(entryId).catch((error: unknown) => {
            logExpected('notice: drop a displaced Notifications-panel entry', 'the entry may already have been dismissed by the user', error);
          });
        });
      }
      /*
       * …AND IT INHERITS WHAT THEY WERE CARRYING (FR-034a).
       *
       * The superseded notice was usually the only one naming the FOLDER whose disappearance
       * defeated everything — the rows below name each missing file. Dropping it without its raw
       * error would fix the duplicate by discarding the one fact it held, and do it invisibly, since
       * the raw error is never rendered. It joins this notice's copy instead.
       */
      const copyDetail = [input.copyDetail, ...carried].filter(Boolean).join('\n') || undefined;
      // 068 FR-063: a notice that relates to a panel is a link to it — the whole card, as an attention toast is.
      // Through main's link route, which needs no attention mark and goes nowhere for a panel that is gone.
      const origin = noticeOrigin(input);
      const originPanel = origin?.panelId;
      const onActivate =
        input.onActivate ??
        (originPanel
          ? () =>
              void window.throng?.attention?.goToPanel?.({
                panelId: originPanel,
                ...(origin?.projectId ? { projectId: origin.projectId } : {}),
              })
          : undefined);
      publish([
        ...keep,
        { ...input, id, raisedAt: now, ...(onActivate ? { onActivate } : {}), ...(copyDetail ? { copyDetail } : {}) },
      ]);
      // Every toast gets the one global clock (068 FR-021); a `sticky` one is skipped inside.
      armTimer(id);
      return id;
    },
    [announceGrowth, armTimer, flash, publish, routeToPanel],
  );

  /** See {@link NotifyContextValue.update}. */
  const update = useCallback(
    (id: string, patch: Partial<NoticeInput>): boolean => {
      const current = live.current.find((n) => n.id === id);
      if (!current) return false; // dismissed, never raised, or the '' a suppressed raise returned

      const next: Notice = { ...current, ...patch, id };
      const severityChanged = patch.severity !== undefined && patch.severity !== current.severity;
      const displayChanged = 'display' in patch;

      if (severityChanged) {
        // A new event — "pasting" became "failed" — so one record, exactly as a fresh raise files one.
        window.throng?.notices?.log?.(recordOfNotice(next, { pending: pendingRef.current }));
      }

      publish(live.current.map((n) => (n.id === id ? next : n)));

      if (severityChanged || displayChanged) {
        // Re-resolve the mode: the patch's own display, else the (new) severity's setting.
        const behaviour: SeverityNotificationSettings =
          next.display ??
          displaySettings.current?.[next.severity] ??
          DEFAULT_NOTIFICATION_SETTINGS[next.severity];
        // A card that became a new event ("pasting" became "failed") whose type has Panel ticked is kept
        // as an entry too (068 FR-024, FR-092) — the report must outlive the toast, or stand without one.
        if (behaviour.panel && severityChanged) {
          const subject = next.subject ?? { kind: 'none' as const };
          routeToPanel({ ...next, subject }, formatSubject(subject));
        }
        if (!behaviour.toast) {
          // The user chose no toast for this severity: the record is filed, the card goes.
          dismiss(id);
        } else {
          armTimer(id); // the full global duration again, from the patch
        }
      }
      return true;
    },
    [armTimer, dismiss, publish, routeToPanel],
  );

  const clear = useCallback(
    (testId: string) => {
      // Do NOTHING when there is nothing to remove.
      //
      // A new array — even an identical one — is a new state value, and React re-renders the whole
      // provider subtree for it. `useErrorNotice` calls this on mount and on every render where the
      // store's error is null, which is almost always: the churn re-rendered the entire application
      // continuously and knocked DOM focus out of the file tree, so a keyboard shortcut pressed
      // straight after an action simply went nowhere.
      const next = live.current.filter((n) => n.testId !== testId);
      if (next.length === live.current.length) return;
      publish(next);
    },
    [publish],
  );

  const withdraw = useCallback(
    (testId: string) => {
      clear(testId);
      const entries = panelEntries.current.get(testId);
      if (!entries) return;
      panelEntries.current.delete(testId);
      // Awaited per entry: a withdrawal that arrives while the entry is still being added takes it down once it exists.
      for (const added of entries) {
        void added.then((id) => {
          if (id === undefined) return;
          window.throng?.notifications?.dismiss(id).catch((error: unknown) => {
            logExpected('notice: withdraw a Notifications-panel entry', 'the entry may already have been dismissed by the user', error);
          });
        });
      }
    },
    [clear],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const t of pending.values()) clearTimeout(t);
      pending.clear();
    };
  }, []);

  /**
   * Let each notice have its one announcement, then take it out of the live region (FR-032a).
   *
   * Scheduled rather than immediate: flipping `aria-live` in the same commit that mounts the notice
   * would mean it was never in a live region at all, and the notice would arrive silently. The
   * delay only has to outlast the announcement being QUEUED — a screen reader that has taken the
   * text finishes reading it whatever the attribute says afterwards.
   */
  useEffect(() => {
    const fresh = notices.filter((n) => !announced.includes(n.id)).map((n) => n.id);
    if (fresh.length === 0) return;
    const timer = setTimeout(() => {
      // Filtered against the notices still live: a notice dismissed inside the window would
      // otherwise leave its id in this list for the lifetime of the session.
      setAnnounced((prev) => [...prev, ...fresh].filter((id) => live.current.some((n) => n.id === id)));
    }, ANNOUNCE_MS);
    return () => clearTimeout(timer);
  }, [notices, announced]);

  const value = useMemo<NotifyContextValue>(
    () => ({ notify, update, dismiss, clear, withdraw }),
    [notify, update, dismiss, clear, withdraw],
  );

  return (
    <NotifyContext.Provider value={value}>
      {children}
      {/* 068 FR-076: the toast width is a preference, held at no more than half the window. */}
      <div
        className="notices"
        data-testid="notices"
        role="status"
        aria-live="polite"
        // Drawn outside the window shell, so an app modal makes it inert itself (v1 review, 2026-11-28).
        inert={appModalUp}
        style={{ '--throng-notice-width': `min(${settings.toastWidthPx}px, 50vw)` } as CSSProperties}
      >
        {notices.map((n) => (
          <div
            key={n.id}
            className={`notice notice--${n.severity}${pulsing.includes(n.id) ? ' notice--pulsing' : ''}${linkOf(n) ? ' notice--activatable' : ''}`}
            onClick={
              linkOf(n)
                ? (e) => {
                    // A press on a button inside the card (Copy, Dismiss) is that button's, never the card's.
                    if ((e.target as Element).closest('button')) return;
                    linkOf(n)?.();
                  }
                : undefined
            }
            // Keyboard parity: the focused CARD (not a button inside it, which has its own Enter) activates.
            tabIndex={linkOf(n) ? 0 : undefined}
            onKeyDown={(e) => {
              /* 041 FR-022, 083 re-plan row 24 — Esc anywhere in the card (the card, its list, Copy, Dismiss, its own
                 controls) gives focus back to where it came from. Bound on the card rather than the window so it never
                 swallows an Escape meant for a modal or a find bar; one a control inside already used is left alone. */
              if (e.key === 'Escape') {
                if (e.defaultPrevented) return;
                e.preventDefault();
                e.stopPropagation();
                restoreFocusFromNotice();
                return;
              }
              if (!e.defaultPrevented && moveInNotice(e)) return;
              if (!linkOf(n) || e.target !== e.currentTarget) return;
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              linkOf(n)?.();
            }}
            data-notice-id={n.id}
            data-testid={n.testId ?? `notice-${n.severity}`}
            /* 068 FR-021/FR-022 — the pointer over the card, or keyboard focus anywhere inside it, holds
               the toast open; leaving restarts the full duration. `onFocus`/`onBlur` bubble in React (they
               are focusin/focusout), and a blur whose next target is still inside the card is not a leave. */
            onPointerEnter={(e) => {
              if (toastPointerHoldEnabled()) setHold(n.id, 'pointer', true);
              checkLink(n);
              const card = e.currentTarget;
              cutHover.arm(n.id, () => checkCut(n, card));
            }}
            onPointerLeave={() => {
              setHold(n.id, 'pointer', false);
              cutHover.cancel(n.id);
              setCutText((cur) => (cur?.id === n.id ? null : cur));
            }}
            onFocus={(e) => {
              setHold(n.id, 'focus', true);
              checkLink(n);
              cutHover.cancel(n.id);
              checkCut(n, e.currentTarget);
            }}
            onBlur={(e) => {
              if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
              setHold(n.id, 'focus', false);
              setCutText((cur) => (cur?.id === n.id ? null : cur));
            }}
            /* 041 FR-008aa — the pulse as MARKUP, not only as a class the stylesheet reads.
               jsdom applies no stylesheet, so a pulse expressed only in CSS could be asserted
               nowhere below an Electron launch, and FR-008e/FR-011c both hang on the pulse having an
               observable start and end. The class drives the animation; this drives the tests. */
            data-pulsing={pulsing.includes(n.id) ? 'true' : undefined}
            role={n.severity === 'error' ? 'alert' : undefined}
          >
            <div
              className="notice__body"
              data-testid="notice-body"
              /* Its one announcement, then out of the region — see the effect above and the delta
                 region at the foot of this tree (FR-032a). `undefined` inherits the container's
                 `polite`; `off` overrides it for this subtree, which is what stops a growing list
                 from being re-read in full. */
              aria-live={announced.includes(n.id) ? 'off' : undefined}
            >
              {/*
                RENDERED FROM THE SAME LIST THE CLIPBOARD IS SERIALISED FROM (030 FR-049).
                `noticeParts` is the notice's content, in order; `noticeToText` walks the same array.
                That is what makes the copy text derived from what is RENDERED rather than from a
                remembered list of fields — the defect that dropped `body` silently (#238). Markup
                added here directly, outside a part, is what the E2E's DOM comparison catches.
              */}
              {/* 068 FR-077: heading, place and message are ONE block, clamped to three lines together; the rest
                  (a body, the affected list, details) follows it, and the controls sit outside both. */}
              {(() => {
                const parts = noticeParts(n);
                const isText = (p: NoticePart): boolean => p.kind === 'heading' || p.kind === 'place' || p.kind === 'message';
                return (
                  <>
                    <div className="notice__text">
                      {parts.filter(isText).map((part, index) => (
                        <NoticePartView key={`${part.kind}-${index}`} notice={n} part={part} />
                      ))}
                    </div>
                    {parts.filter((p) => !isText(p)).map((part, index) => (
                      <NoticePartView key={`${part.kind}-${index}`} notice={n} part={part} />
                    ))}
                  </>
                );
              })()}
            </div>
            {/* COPY. A failure message is the one thing in the application a user is most likely to
                need somewhere else — in an issue, in a message to us — and it is also the one thing
                they cannot accurately retype: a path, an errno, a daemon's own words. Selecting text
                out of a toast that may auto-dismiss is not a serious answer. */}
            {/* The card's one control group, top-right: the notice's own controls, then Copy, then Dismiss. */}
            <span className="notice__controls" data-testid="notice-controls">
            {n.controls}
            <IconButton
              token="copy"
              className="notice__copy"
              testId={n.testId ? `${n.testId}-copy` : `notice-${n.severity}-copy`}
              title="Copy this message"
              onClick={(event) => {
                // Through the shared copy path, so a clipboard that refused the write is REPORTED
                // rather than looking exactly like one that accepted it (FR-055). `notify` is this
                // provider's own — the notice about the failed copy is a notice like any other.
                const button = event.currentTarget;
                void copyToClipboard(withRaisedAt(noticeToText(n), n.raisedAt), n.subject ?? { kind: 'none' }, {
                  write: window.throng?.clipboard?.write,
                  notify,
                }).then((copied) => {
                  // "Copied to clipboard" rises over the button, clicked or pressed.
                  if (copied) showCopiedFlyout(button);
                });
              }}
            />
            {/* EVERY notice is dismissable — including the restore notice, which was a stateless
                component with no dismiss path at all, so the only way to be rid of it was to make
                the condition it reported stop being true. */}
            {n.dismissible === false ? null : (
              <IconButton
                token="dismiss"
                className="notice__dismiss"
                testId={
                  n.testIds?.dismiss ??
                  (n.testId ? `${n.testId}-dismiss` : `notice-${n.severity}-dismiss`)
                }
                title="Dismiss"
                onClick={() => dismiss(n.id)}
              />
            )}
            </span>
          </div>
        ))}
      </div>
      {cutText && notices.some((n) => n.id === cutText.id) ? (
        <PlacePopover anchor={cutText.el} text={cutText.text} testId="notice-text-popover" multiline />
      ) : null}
      {/* THE DELTA, and nothing else (FR-032a). Visually hidden rather than `display: none`, which
          would take it out of the accessibility tree along with the pixels. */}
      <div
        className="notice-growth-live"
        data-testid="notice-growth-live"
        role="status"
        aria-live="polite"
      >
        {growth}
      </div>
      {/* 041 FR-011a — THE REPEAT, for a notice that did not grow.
          Its sibling above carries a notice that GAINED a row. This one carries the case where
          nothing was added at all: the pulse is a visual-only signal, so without this a
          screen-reader user's retry is met with silence and they cannot tell it registered.
          Separate region rather than reusing `growth`, because the two say different things and a
          shared one would make a repeat overwrite a growth still being read. */}
      <div
        key={repeat.seq}
        className="notice-growth-live"
        data-testid="notice-repeat-region"
        /* The utterance count, for the guard that asserts one announcement per pulse (FR-011c).
           NOT part of the spoken text — a counter inside the sentence would be read aloud. */
        data-announce-seq={repeat.seq}
        role="status"
        aria-live="polite"
      >
        {repeat.text}
      </div>
    </NotifyContext.Provider>
  );
}

/**
 * ONE PART of a notice, drawn (030 FR-049).
 *
 * The switch is exhaustive over {@link NoticePart}, so a part added to `notice-text.ts` fails to
 * compile until it is drawn — which is the half of the rule TypeScript can enforce. The other half,
 * markup added to the card that is not a part at all, is what the E2E's DOM comparison is for.
 *
 * The notice itself is passed only for the two test ids a folded-in surface brought with it
 * (FR-053); nothing here re-derives content.
 */
function NoticePartView({ notice, part }: { notice: Notice; part: NoticePart }): ReactElement | null {
  switch (part.kind) {
    case 'heading':
      return <h4 className="notice__title">{part.text}</h4>;
    case 'place':
      return (
        <p className="notice__place" data-testid={`${notice.testId ?? 'notice'}-place`}>
          {part.text}
        </p>
      );
    case 'message':
      return (
        <p className="notice__message" data-testid={notice.testIds?.message}>
          {part.text}
        </p>
      );
    case 'body':
      return <Fragment>{part.node}</Fragment>;
    case 'affected':
      return <AffectedList groups={part.groups} ungrouped={part.ungrouped} />;
    case 'details':
      return (
        <ul className="notice__details" data-testid={`${notice.testId ?? 'notice'}-details`}>
          {part.items.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      );
  }
}

/**
 * The panels one cause defeated, grouped by tab (030 FR-030/FR-031/FR-032).
 *
 * Everything about WHAT this shows was decided in `@throng/core` — order, de-duplication, and every
 * rendered name through `formatSubject`. What is left here is elements and a height bound, and that
 * division is deliberate: a row that assembled its own label would bypass the 48-character
 * truncation and let one long panel name break the bound this component exists to keep.
 *
 * Rows are READ, not operated (FR-032b, and #313 does not change this). None is a link, a button or
 * a tab stop — clicking a row to "go to that panel" is a plausible feature and not this one, and
 * offering the affordance without the behaviour is worse than not offering it. What #313 changes is
 * only whether the SCROLL REGION can be reached: it now takes the wheel as well as the arrow keys.
 * The LIST stays focusable, because a bounded scroll region whose lower rows can only be reached
 * with a wheel is unreadable by keyboard.
 */
function AffectedList({
  groups,
  ungrouped,
}: {
  groups: readonly AffectedTabGroup[];
  ungrouped: readonly AffectedRow[];
}): ReactElement {
  /*
   * ALREADY GROUPED, by `noticeParts` (030 FR-049).
   *
   * The grouping used to happen here, which meant the drawn list and the COPIED list each called
   * `groupAffected` for themselves — two paths that could drift in ordering or naming. There is one
   * now, and this component draws what it is handed.
   *
   * 041 — TWO KINDS OF ROW, one list. `groups` are the casualties that have a panel; `ungrouped` are
   * the ones that do not, because FR-013 stopped creating a panel for a refused open. They render
   * after every group, with no heading, because there is no tab to head them with — and NOT inside a
   * synthetic group with a blank label, which already means something else (`affected.test.ts` pins
   * a blank-named tab keeping its rows under an empty heading).
   */
  return (
    <div
      className="notice__affected"
      data-testid="notice-affected"
      /* Focusable so it can be scrolled from the KEYBOARD. That used to be the ONLY way — the card
         took no pointer events — and #313 supersedes that half of 030 FR-032b: the card takes clicks
         now, so the wheel reaches this list too. The tab stop stays. It is what a keyboard user has,
         and removing it because a mouse works would be the same mistake in the other direction.
         Still NOT a focus trap: Tab leaves, because nothing inside it takes focus of its own. */
      tabIndex={0}
      /* 041 FR-025/FR-025a — the affordance, IN THE MARKUP.
         A cue expressed only in the stylesheet could be proven nowhere below an Electron launch,
         because jsdom applies no CSS — and Constitution V reserves E2E for what no cheaper layer can
         observe. This attribute is the contract; `notification.css` decides how it looks. */
      data-focusable="true"
      /* 041 FR-022 — Escape here gives focus back through the card's own handler (083 re-plan row 24). */
    >
      {groups.map((group) => (
        <div className="notice__affected-group" key={group.tabId}>
          {group.label ? (
            <p className="notice__affected-tab" data-testid="notice-affected-tab">
              {group.label}
            </p>
          ) : null}
          <ul className="notice__affected-rows">
            {group.rows.map((row) => (
              <li
                className="notice__affected-row"
                data-testid="notice-affected-row"
                /* The panel this row speaks for. Not rendered, and not an affordance — it is how a
                   test can ask "does every listed panel still show its own failure?" (FR-038)
                   without reconstructing the layout from the outside. */
                data-panel-id={row.panelId}
                key={row.panelId}
              >
                {row.label}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {ungrouped.length > 0 ? (
        <ul className="notice__affected-rows" data-testid="notice-affected-ungrouped">
          {ungrouped.map((row) => (
            <li
              className="notice__affected-row"
              data-testid="notice-affected-row"
              /* No `data-panel-id`: there is no panel, and emitting an empty one would let FR-038's
                 "does every listed panel still show its own failure?" match a row that never had a
                 panel to show anything. */
              key={row.displayPath ?? row.label}
            >
              {row.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** {@link useNotify} for a hook that may run outside a provider (a pane drawn before one exists): `null` there. */
export function useNotifyOptional(): NotifyContextValue | null {
  return useContext(NotifyContext);
}

export function useNotify(): NotifyContextValue {
  const ctx = useContext(NotifyContext);
  if (!ctx) throw new Error('useNotify must be used within a NotificationProvider');
  return ctx;
}

/**
 * Turn a raw failure string into what the user should actually read (029).
 *
 * Exported for unit testing: every vitest project here runs `environment: 'node'`, so a rule buried
 * inside a hook cannot be exercised without a DOM.
 *
 * `raw` is a message, not an Error — by the time a store has recorded it, the errno is long gone.
 * So classification works on the text, which is exactly why the CLOSED set matters: a pattern that
 * matches nothing leaves the string untouched, and nothing that works today can break.
 */
export function speakFailure(
  raw: string,
  /**
   * The subject the NOTICE will present, when it has one (030 FR-023/FR-025).
   *
   * Two jobs, both of them about the same fact — that the reporter knows what it was acting on and
   * this string does not. It is the fallback when the raw message quotes no path at all (the case
   * that used to produce the literal "this item"), and it is what decides whether the cause's
   * sentence should stop restating a name the heading has already given.
   */
  presented?: string,
): { message: string; causeKey?: string; copyDetail?: string } {
  /*
   * The daemon is decided by the MESSAGE ALONE, never by its state.
   *
   * Consulting the state looks strictly better and is strictly worse. `daemonStopped ||` short-
   * circuits before any classification, for ANY string a surface reports — so while the daemon
   * happened to be down, a user renaming a file onto an existing name was told "throng's daemon has
   * stopped" instead of "a file with this name already exists". `FilesService` runs in main and
   * needs no daemon at all; relabelling its refusals is the wrong-words-for-the-actual-failure
   * defect this whole feature exists to remove, re-created inside the fix. FR-011b requires anything
   * matching none of the five kinds to keep today's behaviour EXACTLY.
   *
   * It also made the daemon's state a dependency of this effect, so a daemon dying while a stale
   * error sat in a store re-ran it — undoing the user's dismissal and raising a SECOND notice under
   * a different causeKey, which is precisely what FR-019 forbids.
   *
   * `isTransportFailure` is shared with UI main (`terminal-ipc.ts`), so what the renderer SAYS about
   * a dead daemon and what main DECIDES about a failed attach can never disagree.
   */
  if (isTransportFailure(raw)) {
    const cause: FailureCause = { kind: 'daemon-stopped', subject: 'throng', raw };
    return { message: causeMessage(cause), causeKey: causeKey(cause), copyDetail: raw };
  }
  // #860 — a daemon call that ran out of time names its RPC method, which is nothing a user can act on. The raw text
  // goes to Copy and the log; the notice says what happened.
  if (isDaemonTimeout(raw)) return { message: DAEMON_TIMEOUT_MESSAGE, causeKey: DAEMON_TIMEOUT_CAUSE_KEY, copyDetail: raw };
  const kind = kindFromMessage(raw);
  if (!kind) return { message: raw }; // FR-011b — unmatched failures are untouched
  /*
   * `undefined` means NOTHING in this failure has a name — the message quoted no path and the
   * raiser stated `{ kind: 'none' }`. FR-027: the sentence is left as it is rather than padded, so
   * the cause speaks its subject-free form and `causeKey` collapses on the kind alone, which is
   * what it already did when every nameless failure shared the string "this item".
   */
  const named = subjectFromMessage(raw, presented);
  const cause: FailureCause = { kind, subject: named ?? '', raw };
  /*
   * FR-018 — the raw text is DEMOTED, not discarded.
   *
   * `noticeToText` composes heading + message + details + `copyDetail`, and that is what Copy
   * yields, so the raw error stays in a bug report without appearing in the notice. Dropping it
   * entirely was the first version of this, and it traded one failure of communication for another:
   * the user could read the notice but no longer report it. `details` was the second, and it put
   * the errno straight back on screen — which is why `copyDetail` exists as its own field.
   */
  return {
    // FR-023 — the heading presents the subject, so the sentence below states only what went wrong.
    // Only when the two are the SAME thing: a rename can fail because the containing folder is held,
    // and blanking a name the reader was never given would replace an ambiguity with a nothing.
    // `named === undefined` takes the same branch for the opposite reason (FR-027): there is no name
    // to blank, and quoting an empty subject would read as `"" could not be found.`
    message: causeMessage(cause, { subjectPresented: named === undefined || named === presented }),
    causeKey: causeKey(cause),
    copyDetail: raw,
  };
}

function kindFromMessage(raw: string): FailureCause['kind'] | null {
  if (/^EBUSY\b/.test(raw)) return 'held';
  if (/^EPERM\b/.test(raw)) return 'held'; // reached only from lock-class ops; see classifyFailure
  if (/^ENOENT\b/.test(raw)) return 'path-missing';
  if (/^EACCES\b/.test(raw)) return 'permission-denied';
  if (/^ENOTEMPTY\b/.test(raw)) return 'not-empty';
  // The directory lock's own throw, which carries an errno at the source but arrives here as text.
  if (/^Cannot lock ".*": the path does not exist/.test(raw)) return 'path-missing';
  return null;
}

/**
 * The subject a raw message is about — the last path segment inside its quotes or after its comma.
 *
 * FR-017 wants prose naming the folder, and the only place that name survives in a raw errno is the
 * path. Pulling it out here is what turns "a path is in the string somewhere" into "the sentence
 * names the folder".
 */
function subjectFromMessage(raw: string, presented?: string): string | undefined {
  const quoted = /'([^']+)'|"([^"]+)"/.exec(raw);
  const path = quoted?.[1] ?? quoted?.[2];
  /*
   * 030 FR-025/FR-027 — the RAISER'S subject beats the message's, and NOTHING beats a placeholder.
   *
   * The reporter knows what it was acting on and this string is all that survived of it, so
   * `presented` is preferred. When neither has a name, this used to return the literal `'this item'`
   * — which `causeMessage` then QUOTED, putting `"this item" could not be found.` on screen. That is
   * #195 spelled out, surviving inside the fix for it: US2 made the subject a required field and
   * `{ kind: 'none' }` a legal answer, and this line quietly turned that honest "I have no name" back
   * into a fake one. `packages/ui/tests/unit/notice-phrases.test.ts` is what found it.
   *
   * `undefined` is the honest answer, and FR-027 says what to do with it: leave the sentence as it
   * is rather than padding it with a placeholder or a guess. The caller speaks the cause in its
   * subject-free form — the same form FR-023 already uses when the heading has named the subject.
   */
  if (!path) return presented;
  const parts = path.split(/[/\\]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/**
 * Report a STORE's error field through the notification model.
 *
 * This is the whole of what the four copy-pasted error strips did — projects, explorer,
 * sub-workspaces, terminal-exit — each with its own markup, its own dismiss button and its own CSS
 * block, all saying "this went wrong" in four slightly different ways. Now it is one hook, and the
 * next surface that needs to report a failure will not be tempted to write a fifth.
 *
 * `clearError` keeps the store in step: dismissing the notice acknowledges the failure, rather than
 * merely hiding it while the state still says it is live.
 */
export function useErrorNotice(
  error: string | null | undefined,
  testId: string,
  /**
   * WHAT THE FAILURE WAS ABOUT (030 US2 / T033a, FR-019/FR-025).
   *
   * Positioned BEFORE the optional parameters so it is genuinely required — TypeScript will not
   * accept a required parameter after an optional one, and a `subject?` here would have made this
   * hook the single place in the application where omitting a subject stayed expressible. That
   * matters more here than anywhere else: this one hook is the raiser for EVERY explorer file and
   * folder failure and every project and sub-workspace failure, which is precisely the "this item"
   * path #195 was filed about. Satisfying the compiler with `{ kind: 'none' }` here would leave the
   * feature's most important surface anonymous while every test went green.
   *
   * The stores supply it the same way they already supply {@link action} and the cause: recorded
   * with the failure at the call site that knew what it was operating on.
   */
  subject: NoticeSubject,
  clearError?: () => void,
  /** What the user was doing when it failed — see {@link Notice.action}. Stores that record the
   *  attempted operation alongside the error pass it here, so the notice says both halves. */
  action?: string | null,
  /**
   * The classification the PRODUCER already made, where one was made (029, FR-018).
   *
   * `speakFailure` below classifies from the message text, which is all a surface has when the
   * message is all it was given. But a producer that caught the actual error knows more than the
   * sentence preserves — the errno, and who is holding the file — and a sentence it has already
   * spoken can no longer be classified from its own words. So a supplied cause WINS: it is the
   * upstream fact, not a guess reconstructed from prose.
   */
  cause?: FailureCause | null,
  options?: {
    /**
     * WHERE THE SURFACE IS (068 FR-061, #775): the project it belongs to, and the surface's own name as the UI shows
     * it ("File Explorer"). A notice about a project MUST name the project, and one from a side pane says which pane.
     */
    where?: { projectId: string; place: NoticePlace };
    /** This failure's own name, and the earlier failures it replaces (#774) — see {@link Notice.displaces}. */
    noticeKey?: string;
    displaces?: readonly string[];
  },
): void {
  const { notify, clear } = useNotify();
  const where = options?.where;
  const noticeKey = options?.noticeKey;
  const displaces = options?.displaces;
  /** The place and the keys as they read: stable values to depend on, since callers build `options` inline. */
  const placeKey = where ? `${where.projectId}\u0000${where.place.project ?? ''}\u0000${where.place.panel ?? ''}` : '';
  const linkKey = `${noticeKey ?? ''}\u0000${(displaces ?? []).join('\u0000')}`;
  /*
   * Has the USER dismissed one of this surface's notices?
   *
   * Dismissing a notice acknowledges the failure, which tells the store to clear its error field —
   * and clearing it used to run the `clear(testId)` branch below, which removes EVERY notice from
   * this surface. So dismissing the first of two stacked errors took the second one with it: the
   * user acknowledged one problem and was silently relieved of being told about the other.
   *
   * A programmatic clear (the next operation succeeded) should still tidy the surface's notices
   * away. A clear that is merely the echo of the user's own dismissal should not — those notices
   * persist until they are each dismissed, which is what "an error persists until dismissed" means.
   */
  const dismissedByUser = useRef(false);
  /** The subject as the notice will render it — a stable value to depend on. See the effect's deps. */
  const subjectKey = formatSubject(subject);

  useEffect(() => {
    if (error) {
      dismissedByUser.current = false;
      /*
       * 029 FR-010 / FR-011 — say what actually went wrong.
       *
       * Two substitutions, in priority order, both applied HERE because this is the one raiser the
       * explorer, the projects panel and sub-workspaces all share. Doing it in each store would be
       * three places to keep in step, and the third would be forgotten.
       *
       *   1. The daemon has stopped. EVERY dependent action fails, each with its own unrelated-
       *      looking message — on Windows a bare `ENOENT`, because a named pipe that no longer
       *      exists is a missing path. That code sends the user hunting for a file that was never
       *      involved, so the stopped daemon is named as the cause instead (FR-010).
       *   2. Otherwise, classify the raw error. Anything matching none of the five kinds keeps
       *      today's text exactly (FR-011b), which is what makes this incapable of regressing.
       */
      /*
       * 030 FR-023 — the heading names the subject, so the sentence must not name it again.
       *
       * A producer-supplied cause arrives with its sentence already spoken by main, and it is the
       * SAME sentence `causeMessage` writes here (`files-service.ts:failure` composes it from the
       * cause it returns). Re-deriving it in the subject-free form is therefore not a second
       * wording — it is the cause's own, asked a different question. The equality check keeps that
       * true: a producer that supplied a cause alongside some other message keeps its message
       * untouched, and so does one whose cause is about something the heading has not named.
       */
      const presented = subjectName(subject);
      const spoken = cause
        ? {
            message:
              presented !== undefined && cause.subject === presented && causeMessage(cause) === error
                ? causeMessage(cause, { subjectPresented: true })
                : error,
            causeKey: causeKey(cause),
            copyDetail: cause.raw,
          }
        : speakFailure(error, presented);
      notify({
        severity: 'error',
        message: spoken.message,
        action: action ?? undefined,
        subject,
        testId,
        causeKey: spoken.causeKey,
        ...(where ? { origin: { projectId: where.projectId }, place: where.place } : {}),
        ...(noticeKey ? { noticeKey } : {}),
        ...(displaces?.length ? { displaces } : {}),
        // FR-018: the raw error rides along where Copy can reach it, below the human sentence.
        copyDetail: spoken.copyDetail,
        onDismiss: () => {
          dismissedByUser.current = true;
          clearError?.();
        },
        // B10 — an EXPIRY acknowledges the failure just as a dismissal does: the toast has been shown and
        // has gone, so the store must let go of the error. Left set, an identical next failure would not
        // change it, the effect would not re-run, and nothing would be raised, flashed or logged (#287, #328).
        onExpire: () => {
          dismissedByUser.current = true;
          clearError?.();
        },
      });
    } else if (!dismissedByUser.current) clear(testId);
    // `clearError` is a store callback and is stable; including it would re-notify on every render
    // of a store that rebuilds its handlers. `subject` is depended on THROUGH `subjectKey` for the
    // same reason: every caller builds it inline, so the object is new on every render and the
    // effect would re-run continuously — the identity churn that #144 traced to lost keyboard focus.
    // Its RENDERED form is what the notice is made of, so that is what changing it means.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error, action, testId, notify, clear, cause, subjectKey, placeKey, linkKey]);
}
