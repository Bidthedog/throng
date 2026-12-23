import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from 'react';
import type { NoticeSubject } from '@throng/core';
import { IconButton } from './icon-button.js';
import { NEEDS_DAEMON, needsDaemonIf } from './daemon-link.js';
import { useNotify } from './notification.js';
import {
  panelFailureText,
} from './notice-text.js';
import { attemptRetry } from './panel-retry.js';
import { useCopyToClipboard } from './use-copy.js';
import './panel-failure-banner.css';

/**
 * ONE FAILURE BANNER, EVERY PANEL TYPE (030 US4 / #236, FR-039).
 *
 * ══ WHY THIS EXISTS ══
 *
 * An editor that could not read its file and a terminal that could not start its shell used to say
 * so in two unrelated pieces of markup — `editor/unloadable-banner.tsx` and the
 * `terminal-panel__starting` failure strip — which agreed on nothing but their intent. Two designs
 * for one idea is one too many (SC-009), and a third panel type would have made it three. This is
 * the component a new panel type USES rather than copies.
 *
 * ══ WHAT IS PER-TYPE, AND WHAT IS NOT ══
 *
 * Only the {@link PanelFailureBannerProps.headline}, the path, and the optional
 * {@link PanelFailureBannerProps.note}. Layout, spacing, colours, control order, accessible names,
 * the pointer sentence and the retry-failure sentence all belong here, and the E2E proves it
 * structurally: `panel-failure-banner.e2e.ts` compares the two panel types' root class list, role
 * and control names rather than their words, because two independently-written banners can agree on
 * labels and cannot agree on a class list by accident.
 *
 * ══ THE PATH IS NOT DECORATION (FR-040a) ══
 *
 * It stays visible in BOTH panel types — the editor's unreadable file and the terminal's working
 * directory. 027 (#161) FR-011 makes it load-bearing: an editor holding a recovered buffer over a
 * path throng could not open looks entirely ordinary, and a Ctrl+S would write the remembered text
 * back over that path. For the terminal it is 029 FR-004's requirement that a start failure names
 * its folder — the headline does not contain it, so removing the path here would silently delete a
 * shipped requirement.
 *
 * ══ NOT DISMISSIBLE (FR-046) ══
 *
 * There are three controls and none of them closes the banner. *Clear panel type* is not a close
 * button: it says "I no longer want this panel to be this type", which is a different decision with
 * a different consequence. The banner goes when its CONDITION goes — including while the panel is
 * off screen, which is why the condition is the caller's state and never this component's.
 *
 * ══ COPY IS WHY THE POINTER SENTENCE CHANGED (030 US5 / #238, FR-051/FR-053) ══
 *
 * US4 shipped two controls and pointed at the diagnostic log, because that was the only route that
 * was unconditionally true: a notice may have been dismissed, timed out, or never displayed at all
 * (US1 lets a user silence a whole severity, and T056 proves the banner still appears when they
 * have). FR-041 forbids a pointer from promising a route that may not exist.
 *
 * The copy control removes that constraint by being the route that always exists. It is added ONCE,
 * here, rather than per panel type — which is the same reason this component exists at all — and it
 * copies the four facts FR-052 names, through `panelFailureText`. `subject` is a REQUIRED prop for
 * that reason: a banner that could not say which panel it was about would copy a paragraph the
 * reader cannot place, which is #195 one level down.
 */
interface PanelFailureBannerCommon {
  panelId: string;
  /** The ONE per-type sentence: what could not be done, in this panel type's terms (FR-040). */
  headline: string;
  /**
   * A SECOND per-type sentence, where a panel type carries a shipped requirement the headline
   * cannot hold (026 `contracts/editor-unloadable.md` P3, via 030 FR-039).
   *
   * ══ WHY THIS PROP EXISTS AT ALL ══
   *
   * FR-039 confines per-type wording to the headline, and it was written to stop TWO DIVERGENT
   * BANNERS — not to forbid a panel type from carrying a sentence it is required to say. Read the
   * strict way, the migration to this component silently dropped 026 P3: the editor's banner used to
   * say *"What is shown here is not the file."*, and that sentence is the only thing on screen
   * telling a user that the text under it is a REMEMBERED buffer rather than the file, over a path
   * throng could not read. `unloadable` guards no save path anywhere in the renderer today (026 P6
   * is not implemented renderer-side), so it was also the only in-panel warning that Ctrl+S would
   * write that remembered text back — the very scenario FR-040a cites as its own reason for keeping
   * the path visible.
   *
   * So it is one OPTIONAL line, in the shared component, rendered with the shared tokens and in a
   * fixed position — which is the opposite of the divergence FR-039 forbids. The terminal passes
   * none, and the structural E2E is unaffected: root class list, role and control set are identical
   * either way.
   */
  note?: string;
  /**
   * #779 — content a notice needs below its text that one line cannot carry, such as the HTML preview's list of
   * blocked sources, each with its own button. Drawn inside the text block, under the note, in the banner's tokens.
   */
  details?: ReactNode;
  /**
   * WHICH panel this is about, for the copied text (FR-052).
   *
   * Required, and structured: `formatSubject` renders it in the full `Project — Tab — Panel` form
   * because a copied paragraph carries no surrounding context to elide against. Never a string —
   * that would let each call site spell the form its own way, which is the defect 030 US2 closed.
   */
  subject: NoticeSubject;
  /**
   * The path involved, ready to display (FR-040a), and the raw system error (FR-052).
   *
   * The path RENDERS; the system error does NOT (FR-034) and reaches the user only through Copy and
   * the diagnostic log. For a silenced severity those two are the whole of its route.
   */
  detail?: { path?: string; systemError?: string };
  /**
   * How many times the SAME condition has been reported again since this banner went up (044 FR-026,
   * *one condition, one notice*). Each increase flashes this banner — the same element, restarted in
   * place, so a keyboard user's focus on a control survives it — rather than raising a second one.
   * Absent or 0: no flash.
   */
  flash?: number;
  /**
   * Whether a notification was raised for this condition, so the pointer may name it (030 FR-041).
   * Defaults to `true`, the shipped wording. A condition reported only here and in the diagnostics log
   * — a preview's file notice, its attach and body failures (044 FR-026 as amended) — passes `false`,
   * and the pointer offers Copy alone rather than a route that does not exist.
   */
  notified?: boolean;
  /**
   * #779 — what kind of news this is. Every inline panel notice draws through this one control, and not all of them
   * are failures: "Terminal is still starting…" or "Scripts are off" in the error colours would teach the reader that
   * red means nothing. `error` (the default) keeps the failure palette; `warning` and `info` draw on the panel's
   * own surface with an amber or accent edge, as the matching toasts do.
   */
  tone?: 'error' | 'warning' | 'info';
  /** #779 — the root's test id where one panel can show more than one banner; `panel-failure-<panelId>` otherwise. */
  testId?: string;
}

/** The standard three controls: Try again, Copy details, Clear panel type (FR-042). */
interface PanelFailureBannerRetryProps extends PanelFailureBannerCommon {
  /**
   * Re-attempt the operation that failed (FR-045).
   *
   * Resolves `true` when the condition cleared — the caller's state drops the banner with it, so
   * this component says nothing on success. Resolves `false` when it did not, which is the only
   * case this component reports.
   */
  onRetry: () => Promise<boolean>;
  /** Trying again needs the daemon (a terminal starts there). A file read again does not. */
  retryNeedsDaemon?: boolean;
  /**
   * Clear the panel's type: back to the panel-type selection screen, panel intact (FR-043/FR-044). Absent for a
   * condition the banner must stand over until it clears (#784, a missing file's editor): then there is no X.
   */
  onCancel?: () => void;
  onClose?: never;
  copyable?: never;
  actions?: never;
}

/**
 * 044 FR-027 — a condition no retry can clear and no other panel type would suit: a preview whose file
 * type has no preview. Its ONE action is *Close*: no Try again, no Clear panel type, and no Copy details.
 * FR-027 (as amended 2026-09-15, US2 review) supersedes 030 FR-042 for this banner alone — the headline
 * and the path under it are the whole of what there is to know, and nothing but Close resolves it.
 */
interface PanelFailureBannerCloseProps extends PanelFailureBannerCommon {
  /** Close the panel, exactly as its header's Close Panel does. */
  onClose: () => void;
  /**
   * 050 FR-035 — also draw Copy details, before Close: the moved notice (an editor or preview whose
   * file moved to another project) is a Close banner that still has a path and a sentence worth
   * copying. No pointer and no Retry either way. Absent: 044 FR-027's Close-only banner.
   */
  copyable?: boolean;
  onRetry?: never;
  retryNeedsDaemon?: never;
  onCancel?: never;
  actions?: never;
}

/**
 * One decision a standing notice offers (052 FR-012). The label IS the consequence being consented to — the
 * constitution's exception for decision buttons — so it is text, drawn as the button type that names its weight:
 * `confirm` for the safe way out, `destroy` for the one that gives something up.
 */
export interface PanelFailureAction {
  label: string;
  type: 'confirm' | 'destroy';
  onClick: () => void;
  /** The action needs the daemon, so its button is refused while the daemon cannot be reached. */
  needsDaemon?: boolean;
}

/**
 * 052 FR-012 — a condition the USER resolves by choosing: the replaced notice (a Replace landed on a document that
 * has unsaved changes). No Try again (nothing to retry), no Close (the notice goes when the condition does), and
 * Copy details only where asked. The actions lead, in the order given.
 */
interface PanelFailureBannerDecisionProps extends PanelFailureBannerCommon {
  actions: readonly PanelFailureAction[];
  copyable?: boolean;
  onRetry?: never;
  retryNeedsDaemon?: never;
  onCancel?: never;
  onClose?: never;
}

export type PanelFailureBannerProps =
  | PanelFailureBannerRetryProps
  | PanelFailureBannerCloseProps
  | PanelFailureBannerDecisionProps;

/**
 * Where the detail is (FR-041), drawn only when a notification was raised for this condition (`notified`). A banner
 * with no notification behind it draws no pointer at all (#783): its Copy control is in plain sight beside it.
 */
export const BANNER_POINTER = 'Copy the details here, or see the notification.';

/**
 * THE MOUNTED BANNERS' OWN RETRIES, BY PANEL — so the menu item is the SAME COMMAND (FR-042c).
 *
 * ══ THE DEFECT THIS CLOSES ══
 *
 * FR-042c makes the panel menu's *Try again* the same command as the banner's control, and FR-045
 * requires a failed retry to remain and say so. But each menu ran the underlying operation DIRECTLY
 * — `getEditorActions(id).reloadFromDisk()` and the terminal's `retryStart()` — so neither ever
 * touched the banner's retry state. Retrying from the menu left the banner standing, saying nothing,
 * which is precisely the "did my click do anything?" failure `terminal-panel.tsx` records the design
 * as existing to prevent. The requirement held on the button and nowhere else.
 *
 * A module registry rather than a prop because the two surfaces are far apart in the tree: the
 * terminal's menu is built in `terminal-panel.tsx` and the editor's in `workspace/panel-placeholder
 * .tsx`, neither of which renders the banner. It is the same idiom `editor-actions.ts` already uses
 * for the editor's imperative commands, and it is per-window by construction — a sub-workspace runs
 * its own module instance, so a banner in one window can never be driven from another.
 */
const MOUNTED_RETRIES = new Map<string, () => void>();

/**
 * #782 — when each mounted banner was last raised, by panel, so a panel menu's *Copy details* writes the same
 * Timestamp as the banner's own Copy (030 FR-042c: the two are one command).
 */
const MOUNTED_RAISED_AT = new Map<string, number>();

/** When the banner mounted for `panelId` was last raised; `undefined` when none is mounted. */
export function bannerRaisedAt(panelId: string): number | undefined {
  return MOUNTED_RAISED_AT.get(panelId);
}

/**
 * Run the banner's OWN retry for `panelId` — state, disabling and failure report included.
 *
 * `false` when no banner is mounted for that panel, which is not a case any caller has to handle
 * today: every menu offering this command is itself gated on the failure that renders the banner.
 * The value is returned so that a future caller which is NOT so gated cannot silently do nothing.
 */
export function retryPanelFailure(panelId: string): boolean {
  const run = MOUNTED_RETRIES.get(panelId);
  if (!run) return false;
  run();
  return true;
}

/**
 * 044 FR-026 — flash an in-panel notice IN PLACE: each change of `flash` while `active` restarts the
 * `panel-failure--flash` animation on the same element (cleared, a reflow, restored). Re-keying the root
 * instead would remount its controls and drop the focus of a keyboard user who has just pressed the
 * control that reported the repeat. Shared by this banner and the preview's link notice, so the two
 * in-panel notices flash one way.
 */
export function useInPlaceFlash(flash: number, active: boolean): RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null || !active) return;
    el.style.animation = 'none';
    void el.offsetHeight;
    el.style.animation = '';
  }, [flash, active]);
  return ref;
}

export function PanelFailureBanner({
  panelId,
  headline,
  note,
  details,
  subject,
  detail,
  flash = 0,
  notified = true,
  tone = 'error',
  testId,
  onRetry,
  retryNeedsDaemon = false,
  onCancel,
  onClose,
  copyable = false,
  actions,
}: PanelFailureBannerProps): ReactElement {
  // Which of the three variants this is. Retry and Close are told apart by their callbacks, a decision
  // banner by its `actions`; every control below keys on one of these rather than on a negation.
  const isRetry = onRetry !== undefined || (onClose === undefined && actions === undefined);
  const hasClose = onClose !== undefined;
  const copy = useCopyToClipboard();
  const { notify } = useNotify();
  const [retrying, setRetrying] = useState(false);
  /*
   * #783 — a retry that finds the condition unchanged FLASHES the banner, as a second report of any standing condition
   * does (CLAUDE.md, "One condition, one notice"), rather than adding a sentence about the attempt. The banner's own
   * flashes add to the caller's.
   */
  const [retryFlash, setRetryFlash] = useState(0);
  // #782 — when the banner was last raised: mounted, flashed by its caller, or flashed by a retry that failed.
  const [raisedAt, setRaisedAt] = useState(() => Date.now());
  const shownFlash = flash + retryFlash;
  useEffect(() => {
    if (shownFlash > 0) setRaisedAt(Date.now());
  }, [shownFlash]);
  useEffect(() => {
    MOUNTED_RAISED_AT.set(panelId, raisedAt);
    return () => {
      if (MOUNTED_RAISED_AT.get(panelId) === raisedAt) MOUNTED_RAISED_AT.delete(panelId);
    };
  }, [panelId, raisedAt]);
  // A retry in flight when the caller re-renders must not have its result applied twice, and a
  // second click must not start a second attempt — the control is disabled, and this is the belt.
  // It is also what makes the menu item safe: a menu has no disabled state to borrow.
  const inFlight = useRef(false);

  const retry = useCallback((): void => {
    if (inFlight.current || onRetry === undefined) return;
    inFlight.current = true;
    setRetrying(true);
    void (async () => {
      let ok = false;
      try {
        // `attemptRetry` never rejects: a REJECTING `onRetry` is a different failure from the one
        // this banner is about, and it is raised through the notice model rather than disappearing
        // into a `void`ed promise. Before it existed, the only `catch` here was the absence of one.
        ok = await attemptRetry(onRetry, subject, { notify });
      } finally {
        inFlight.current = false;
        setRetrying(false);
        // Only the FAILURE is reported. On success the condition has gone and this banner unmounts
        // with it; saying so anyway would flash a message about a state that has just ended.
        if (!ok) setRetryFlash((n) => n + 1);
      }
    })();
  }, [onRetry, subject, notify]);

  // Published for as long as this banner is on screen — the menus' *Try again* runs THIS, so the
  // retry state, the in-flight guard and the failure sentence are shared rather than bypassed.
  useEffect(() => {
    // A Close banner has nothing to retry, so the menus' Try again finds none for it.
    if (onRetry === undefined) return undefined;
    MOUNTED_RETRIES.set(panelId, retry);
    return () => {
      // Only if it is still ours: a re-registration for the same id has already replaced it, and
      // deleting unconditionally on the old effect's cleanup would unpublish the live one.
      if (MOUNTED_RETRIES.get(panelId) === retry) MOUNTED_RETRIES.delete(panelId);
    };
  }, [panelId, retry, onRetry]);

  const rootRef = useInPlaceFlash(shownFlash, shownFlash > 0);

  return (
    <div
      ref={rootRef}
      className={['panel-failure', tone === 'error' ? '' : `panel-failure--${tone}`, shownFlash > 0 ? 'panel-failure--flash' : '']
        .filter(Boolean)
        .join(' ')}
      data-testid={testId ?? `panel-failure-${panelId}`}
      data-tone={tone}
      data-flash={shownFlash}
      role="status"
    >
      <div className="panel-failure__text">
        <strong className="panel-failure__headline">{headline}</strong>
        {detail?.path ? <span className="panel-failure__path">{detail.path}</span> : null}
        {/*
          The per-type note (026 P3), directly under the path it is about and ABOVE the retry
          result — it states a standing fact about the panel's content, so it must not read as
          something the last retry produced.
        */}
        {note ? <span className="panel-failure__note">{note}</span> : null}
        {details !== undefined ? <div className="panel-failure__details">{details}</div> : null}
        {/* A Close banner (044 FR-027) has no Copy control, so a pointer to one would name a route that is
            not there (030 FR-041): it draws none. */}
        {isRetry && notified ? (
          <span className="panel-failure__pointer">{BANNER_POINTER}</span>
        ) : null}
      </div>
      {/*
        Three controls, in a fixed order, identical in every panel type (FR-042/FR-042d), each a
        themeable icon resolving a theme token with a hover title (FR-042b, Constitution VI). The
        labels are 029's own, unchanged, which is what keeps the terminal's shipped behaviour and
        its tests describing the same thing they always did.
      */}
      {actions?.map((action) => (
        <button
          key={action.label}
          type="button"
          className={`panel-failure__action panel-failure__action--${action.type}`}
          {...needsDaemonIf(action.needsDaemon === true)}
          onClick={action.onClick}
        >
          {action.label}
        </button>
      ))}
      {isRetry ? (
        <IconButton
          token="retry"
          title="Try again"
          className="panel-failure__control"
          dataAttrs={needsDaemonIf(retryNeedsDaemon)}
          disabled={retrying}
          onClick={retry}
        />
      ) : null}
      {/*
        COPY, in the MIDDLE (FR-051). Never a literal glyph: `copy` is an icon key — a component that
        hard-coded 📋 would ignore the user's icon set and
        render something the rest of the application does not use.
      */}
      {isRetry || copyable ? (
        <IconButton
          token="copy"
          title="Copy details"
          className="panel-failure__control"
          onClick={(event) =>
            // #782 — the shared copied layout: when this banner was last raised, the panel, the headline with
            // its path and note, and the system error it never shows.
            copy(
              panelFailureText({
                headline,
                subject,
                detail,
                note,
                raisedAt,
              }),
              subject,
              event.currentTarget,
            )
          }
        />
      ) : null}
      {isRetry ? (
        onCancel ? (
          <IconButton token="dismiss" title="Clear panel type" className="panel-failure__control" dataAttrs={NEEDS_DAEMON} onClick={onCancel} />
        ) : null
      ) : hasClose ? (
        // 044 FR-027 — Close, the panel's own removal, in the last slot.
        <IconButton token="dismiss" title="Close" className="panel-failure__control" onClick={onClose} />
      ) : null}
    </div>
  );
}
