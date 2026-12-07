/**
 * THE modal (maintainer's v1 review, 2026-11-28, #732): one frame, one look and one behaviour for every dialog that
 * blocks what is behind it. The content is the caller's; everything around it is here.
 *
 * ══ TWO SCOPES ══
 *
 *  - **`panel`**: drawn into its panel's box (`modal-store.ts`'s host), over the panel's header, body and status
 *    bar and nothing else. A scrim fades that panel and takes every pointer press on it; the panel box marks its own
 *    header, body and zoom badge `inert`, so no click, hover, Tab or context menu reaches them; and the window
 *    dispatcher's panel commands (close, Focus Mode, flag, split, zoom) do nothing to that panel. Other panels stay
 *    usable, and the modal stays open while the user works in them: its focus trap holds Tab inside the modal but
 *    arms no window-wide focus guard. Go to Line, Go to Row, Go to Page, Go to Heading, the grid's number prompt and
 *    the cell dialog are panel modals.
 *  - **`app`**: drawn at the document's top level over the whole window, which it fades, and every window shell
 *    marked `data-modal-inert-root` is `inert` beneath it. The focus trap is armed: nothing outside can take the
 *    caret. Quick Open, the tab picker, confirmations, project settings, Properties and the preferences window's
 *    dialogs are app modals.
 *
 * Both are dismissed by Esc, by the ✕ in the header, or by a press on the scrim, and close on whatever action their
 * content takes (the caller unmounts them). The box sits in the middle of its scope, or at the top centre
 * (`placement="top"`) for one whose content is a list to choose from (Go to Heading), so the list grows downward.
 *
 * ══ FOCUS ══
 *
 * In: on open, unless the content has already taken it (an `autoFocus` field), focus goes to the first control that
 * is not the ✕. Back: on close, to `returnFocus()` when given, otherwise to whatever held focus when the modal
 * opened, and only when focus was still inside the modal (or nowhere): a panel modal the user has left open while
 * working elsewhere must not pull them back when it closes. The return runs as an unmount cleanup declared after
 * the focus trap, so the trap's guard is gone first (the order `go-to-dialog.tsx` was written around).
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useKeybindings } from '../config/config-store.js';
import { openHelp } from '../help/help-opener.js';
import { isHelpKey } from '../help/use-help-key.js';
import { expandFrom, installTriggerRecorder, takeRecentTrigger } from './expand-from.js';
import { HelpLink } from './help-link.js';
import { dialogHost } from './dialog-host.js';
import { useFocusTrap } from './focus-trap.js';
import { IconButton } from './icon-button.js';
import { noteModalFocus, openAppModal, openPanelModal, usePanelModalHost } from './modal-store.js';
import { installSettledFocusTracker, settledFocus } from './settled-focus.js';
import { GROUP, moveInTabGroup, useTabGroups } from './tab-groups.js';
import './modal.css';

// Recording from the first import, so the control a menu was opened from is known before any dialog it opens.
if (typeof document !== 'undefined') installSettledFocusTracker(document);

export type ModalScope = 'panel' | 'app';

export interface ModalProps {
  scope: ModalScope;
  /** The panel a `panel` modal belongs to: it is drawn over that panel and disables it alone. */
  panelId?: string;
  /** `centre` (default), or `top` for a modal that drops a list of options (Go to Heading). */
  placement?: 'centre' | 'top';
  /** Shown in the header beside the ✕, and the dialog's accessible name unless `ariaLabel` is given. */
  title?: ReactNode;
  ariaLabel?: string;
  /** Esc, the ✕ or a press on the scrim. */
  onDismiss(): void;
  /**
   * `false` for a modal the user can only leave through its own action (082 FR-014b, the external programs dialog):
   * no ✕, and Esc and a press on the scrim do nothing. Default `true`.
   */
  dismissable?: boolean;
  /**
   * Draw the ✕ although `dismissable` is false (082 FR-174, the external programs dialog): the ✕ calls `onDismiss`, while
   * Esc and a press on the scrim still do nothing.
   */
  closeButton?: boolean;
  /**
   * The control the modal expands from (082 FR-176). Absent, the control the user pressed just now; `null`, none, and the
   * modal appears as it always did. Reduced motion skips the expansion either way.
   */
  origin?: DOMRect | null;
  /** The ✕'s hover title. Default `Close`. */
  closeTitle?: string;
  /** The ✕'s test id. Default `<testId>-close`. */
  closeTestId?: string;
  /** The dialog box's test id. */
  testId: string;
  /** The scrim's test id. Default `<testId>-overlay`. */
  overlayTestId?: string;
  /** The class of the content wrapper inside the box, for the caller's own layout. */
  className?: string;
  /** Where focus goes once the modal has gone; absent, back to what held it when it opened. */
  returnFocus?(): void;
  /**
   * An app modal whose scrim the window's shared transient scrim paints (`transient-scrim.tsx`), so a hand-off
   * between two overlays in different component trees never shows a frame with no scrim.
   */
  transient?: boolean;
  /** Composed before the modal's own Esc and Tab handling; a key it default-prevents is left alone. */
  onKeyDown?(event: ReactKeyboardEvent<HTMLDivElement>): void;
  onKeyDownCapture?(event: ReactKeyboardEvent<HTMLDivElement>): void;
  onBlurCapture?(event: ReactFocusEvent<HTMLDivElement>): void;
  /**
   * The guide section this modal is about (082 FR-162): a (?) at the header's right, before the ✕, opens it, and so does
   * F1, or whatever is bound to `help.open`, anywhere in the modal. Absent for a modal with no section, which draws no (?).
   */
  help?: { url: string; label: string };
  /**
   * Icon controls that act on what the whole dialog shows (083 FR-040: Properties' Show in file manager), drawn in the
   * header between the (?) and the ✕.
   */
  headerActions?: ReactNode;
  /**
   * Controls drawn in the title bar, left of the (?): settings for what the whole dialog lists rather than one field in
   * its body (Quick Open's hidden-files toggle). Absent, the title bar holds the title, the (?) and the ✕ only.
   */
  titleActions?: ReactNode;
  /**
   * Make the title bar's controls (its actions, the (?), the ✕) one Tab stop, walked with Left and Right and wrapping,
   * named this group (083 slice 2 feedback: Quick Open's title options). Absent, each is a Tab stop of its own.
   */
  titleGroup?: string;
  /** The box element, for a caller that must reach it (CodeMirror focus, a measure). */
  boxRef?(el: HTMLDivElement | null): void;
  children: ReactNode;
}

const FIELD_FIRST = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled])';
const ANY_CONTROL = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** The first control to give focus to on open: a field, else any control but the ✕, else the ✕. */
function firstControl(box: HTMLElement): HTMLElement | null {
  const content = box.querySelector<HTMLElement>('.throng-modal__body');
  return (
    content?.querySelector<HTMLElement>(FIELD_FIRST) ??
    content?.querySelector<HTMLElement>(ANY_CONTROL) ??
    box.querySelector<HTMLElement>('.throng-modal__close button, button.throng-modal__close')
  );
}

/** Where Left and Right already mean something of their own: text entry, lists, menus, radio sets, tab rows, groups. */
const ARROWS_TAKEN = 'input, textarea, select, [contenteditable="true"], [role="listbox"], [role="menu"], [role="radiogroup"], [role="tablist"], [role="slider"], [data-tab-group]';

/**
 * Left and Right on a button in any modal move to the previous or next enabled button beside it (the buttons sharing
 * its row), wrapping at the ends. Returns whether it moved. A control that handles the arrows itself keeps them.
 */
function moveAmongButtons(event: ReactKeyboardEvent<HTMLElement>): boolean {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return false;
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
  const target = event.target;
  if (!(target instanceof HTMLElement) || target.closest(ARROWS_TAKEN) !== null) return false;
  if (!target.matches('button, [role="button"], a[href]')) return false;
  const row = target.parentElement;
  if (!row) return false;
  const buttons = [...row.querySelectorAll<HTMLElement>(':scope > :is(button, [role="button"], a[href])')].filter(
    (b) => !(b as HTMLButtonElement).disabled && b.getAttribute('aria-disabled') !== 'true' && b.offsetParent !== null,
  );
  const at = buttons.indexOf(target);
  if (at < 0 || buttons.length < 2) return false;
  event.preventDefault();
  buttons[(at + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length]!.focus();
  return true;
}

export function Modal({
  scope,
  panelId,
  placement = 'centre',
  title,
  ariaLabel,
  onDismiss,
  dismissable = true,
  closeButton = false,
  origin,
  closeTitle = 'Close',
  closeTestId,
  testId,
  overlayTestId,
  className,
  returnFocus,
  transient = false,
  onKeyDown,
  onKeyDownCapture,
  onBlurCapture,
  help,
  headerActions,
  titleActions,
  titleGroup,
  boxRef,
  children,
}: ModalProps): ReactElement {
  const keybindings = useKeybindings();
  // Read through a ref: a rebind while the modal is open must still count.
  const liveBindings = useRef(keybindings);
  liveBindings.current = keybindings;
  const titleId = useId();
  const box = useRef<HTMLDivElement | null>(null);
  // A title bar drawn as one group keeps exactly one Tab stop as its controls come and go.
  useTabGroups(box);
  // Read during the first render, before anything else can take the press: a modal opened by a click has its origin in the
  // recorder; one opened by nothing has none.
  const expandOrigin = useRef<DOMRect | null | undefined>(undefined);
  if (expandOrigin.current === undefined) {
    installTriggerRecorder();
    expandOrigin.current = origin !== undefined ? origin : takeRecentTrigger();
  }
  useLayoutEffect(() => {
    if (box.current) expandFrom(box.current, expandOrigin.current);
  }, []);

  // What held focus when the modal opened, read during the first render: an `autoFocus` field inside has already
  // taken it by the time any effect runs (the picker's original reason).
  const openedOver = useRef<Element | null | undefined>(undefined);
  // And where the keyboard was before any menu the modal was opened from: the item it was opened over is gone by close.
  const openedFrom = useRef<HTMLElement | null | undefined>(undefined);
  if (openedOver.current === undefined && typeof document !== 'undefined') {
    openedOver.current = document.activeElement;
    openedFrom.current = settledFocus();
  }

  // Initial focus is declared BEFORE the trap: it has no cleanup to order, and the trap's own "take the keyboard"
  // would otherwise land on the ✕, the first control in the box.
  useEffect(() => {
    const el = box.current;
    if (el && !el.contains(document.activeElement)) (firstControl(el) ?? el).focus();
  }, []);

  // The trap's focusin guard holds the whole window, so only an app modal arms it; a panel modal uses its Tab wrap.
  const trap = useFocusTrap<HTMLDivElement>(scope === 'app');

  // Whether focus was inside when the modal began to close, read while its DOM is still attached.
  const focusWasInside = useRef(false);
  useLayoutEffect(
    () => () => {
      const active = document.activeElement;
      focusWasInside.current = active === null || active === document.body || (box.current?.contains(active) ?? false);
    },
    [],
  );

  const latestDismiss = useRef(onDismiss);
  latestDismiss.current = onDismiss;
  const returnTo = useRef(returnFocus);
  returnTo.current = returnFocus;

  // Registered on mount, released on unmount — and the release comes BEFORE the focus return, because an app modal
  // keeps the window inert until it is released, and nothing inert can take focus.
  useEffect(() => {
    // A getter, not the element: the box is re-created if the panel's host arrives after the first render.
    const release =
      scope === 'app' ? openAppModal() : panelId !== undefined ? openPanelModal(panelId, () => box.current) : () => undefined;
    return () => {
      release();
      if (!focusWasInside.current) return;
      if (returnTo.current) {
        returnTo.current();
        return;
      }
      const previous = openedOver.current;
      if (previous instanceof HTMLElement && previous !== document.body && previous.isConnected) {
        previous.focus();
        if (document.activeElement === previous) return;
      }
      // Opened from a menu item (gone now) or over nothing: back to the control the keyboard was on before.
      const from = openedFrom.current;
      if (from && from.isConnected && from !== document.body) from.focus();
    };
  }, [scope, panelId]);

  const host = usePanelModalHost(scope === 'panel' ? panelId : undefined);
  const hosted = scope === 'panel' && host !== null;

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (box.current && moveInTabGroup(event, box.current)) return;
    if (moveAmongButtons(event)) return;
    // 082 FR-162 — F1 opens the section the (?) opens, and the modal stays.
    if (help && isHelpKey(event.nativeEvent, liveBindings.current)) {
      event.preventDefault();
      openHelp(help.url);
      return;
    }
    if (event.key === 'Escape') {
      // Stopped as well: Esc is also the find bar's and Focus Mode's key, and one keystroke has one effect.
      event.preventDefault();
      event.stopPropagation();
      if (dismissable) latestDismiss.current();
      return;
    }
    trap.onKeyDown(event);
  };

  const overlayClass = [
    'throng-modal-overlay',
    `throng-modal-overlay--${scope}`,
    `throng-modal-overlay--${placement}`,
    scope === 'panel' && !hosted ? 'throng-modal-overlay--unhosted' : '',
    transient && scope === 'app' ? 'throng-modal-overlay--transient' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const frame = (
    <div
      className={overlayClass}
      data-testid={overlayTestId ?? `${testId}-overlay`}
      data-modal-scope={scope}
      // `mousedown`, not `click`: a drag that began in the box and ended on the scrim is not a dismissal. The press
      // is default-prevented, so it cannot take focus from the box first.
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        event.preventDefault();
        if (dismissable) latestDismiss.current();
      }}
      // A right-click inside a modal is the modal's: the menus of whatever drew it (a grid, a panel) must not open.
      onContextMenu={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) event.preventDefault();
      }}
    >
      <div
        ref={(el) => {
          box.current = el;
          trap.ref.current = el;
          boxRef?.(el);
        }}
        className="throng-modal"
        data-testid={testId}
        data-modal-scope={scope}
        role="dialog"
        aria-modal="true"
        {...(ariaLabel !== undefined ? { 'aria-label': ariaLabel } : title !== undefined ? { 'aria-labelledby': titleId } : {})}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        {...(onKeyDownCapture ? { onKeyDownCapture } : {})}
        {...(onBlurCapture ? { onBlurCapture } : {})}
        onFocus={(event) => {
          if (box.current && event.target instanceof HTMLElement) noteModalFocus(box.current, event.target);
        }}
      >
        <div className="throng-modal__header" {...(titleGroup ? { [GROUP]: titleGroup } : {})}>
          {title !== undefined ? (
            <h3 className="throng-modal__title" id={titleId}>
              {title}
            </h3>
          ) : (
            <span className="throng-modal__title" aria-hidden="true" />
          )}
          {titleActions}
          {help ? <HelpLink url={help.url} label={help.label} testId={`${testId}-help`} full className="icon-button throng-modal__help" /> : null}
          {headerActions ? <div className="throng-modal__header-actions">{headerActions}</div> : null}
          {(dismissable || closeButton) && (
            <IconButton
              token="dismiss"
              className="icon-button throng-modal__close"
              title={closeTitle}
              testId={closeTestId ?? `${testId}-close`}
              onClick={() => latestDismiss.current()}
            />
          )}
        </div>
        <div className={`throng-modal__body${className ? ` ${className}` : ''}`}>{children}</div>
      </div>
    </div>
  );

  return createPortal(frame, hosted ? host : dialogHost());
}
