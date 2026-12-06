/**
 * Reusable themeable action icon button (constitution v3.12.0, Themeable icon
 * controls). Every interactive control that performs an action renders through
 * this: the icon is drawn by the shared <Icon> component — which honours the selected icon SET (017 / #54, 069) — and the colours come from theme tokens via CSS. The
 * button always carries a hover title / aria-label naming the action; the icon inside it is
 * decorative, so a screen reader announces the action once and never the glyph.
 *
 * The dedicated {@link DismissButton} is a thin wrapper over this (token `dismiss`).
 */
import {
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { isDestructiveLabel } from './destructive.js';
import type { IconKey } from '@throng/core';
import { Icon } from './icon.js';

export interface IconButtonProps {
  /** Icon key whose art is rendered (e.g. `retry`, `add`, `rename`). */
  token: IconKey;
  /** Hover title + aria-label naming the action (required — the icon carries no text). */
  title: string;
  onClick: (event: ReactMouseEvent) => void;
  className?: string;
  testId?: string;
  disabled?: boolean;
  /**
   * An optional COUNT rendered beside the icon — never a label.
   *
   * 031 FR-021 needs three tab-strip controls that each show how many tabs they concern (hidden
   * left, hidden right, total). That is a live quantity, not a name for the action, so it does not
   * breach the icon-control rule: the action is still named by the hover title alone, and the icon
   * is still what identifies it. Adding it here rather than hand-rolling a fourth kind of button is
   * what keeps every action control in the application on one code path.
   */
  badge?: ReactNode;
  /**
   * Draw the badge BEFORE the icon rather than after it (031 FR-052).
   *
   * The tab strip's two step controls point in opposite directions and their counts belong on the
   * side each control points at: `‹ 3` reads "three that way", and so does `3 ›`. Ordering is a
   * property of the control, not of the badge, so it is a flag here rather than two markups.
   */
  badgeFirst?: boolean;
  /**
   * Pointer events the HOST needs to intercept. A control sitting inside a clickable surface — the
   * tab close affordance inside its chip — must stop the surface's own handlers from also firing,
   * and only the host knows what those are.
   *
   * The pointer pair additionally carries PRESS-AND-HOLD (031 FR-054): a hold begins on
   * `pointerdown` and must end the moment the pointer is released or leaves the control.
   */
  onDoubleClick?: (event: ReactMouseEvent) => void;
  onMouseDown?: (event: ReactMouseEvent) => void;
  onPointerDown?: (event: ReactPointerEvent) => void;
  onPointerUp?: (event: ReactPointerEvent) => void;
  onPointerLeave?: (event: ReactPointerEvent) => void;
  onPointerCancel?: (event: ReactPointerEvent) => void;
  /**
   * Extra `data-*` attributes for the host to expose STATE that has no other visible surface — the
   * tab strip's `data-repeating` while a press-and-hold is running. Deliberately narrow: it carries
   * data attributes and nothing else, so it cannot be used to smuggle a second className or handler
   * past the one code path every action control shares.
   */
  dataAttrs?: Record<string, string>;
  /**
   * The underlying button element, for a host that must REGISTER it with something outside React.
   *
   * The one caller is the New Tab control, which is also a drop target (031 FR-027): `@dnd-kit`
   * hands back a `setNodeRef` callback and measures whatever is passed to it, so a droppable whose
   * node is never registered is a droppable that silently never fires.
   *
   * That requirement is why the control used to be a hand-rolled `<button>` with a literal `+`
   * inside it — and being off this path is what cost it its accessible name (#282). A callback ref
   * is the whole of what it needed, so it gets one, rather than a second button implementation.
   * Deliberately just a ref: it cannot smuggle in another className, child or handler.
   */
  nodeRef?: (element: HTMLButtonElement | null) => void;
  /**
   * A TOGGLE-shaped control's pressed state, announced as `aria-pressed` (044 FR-014: the editor's
   * preview button is pressed while the file has a preview). Omitted for a plain action, which then
   * carries no `aria-pressed` at all rather than a misleading `false`.
   */
  ariaPressed?: boolean;
  /**
   * The accessible name, when the hover title says MORE than the action's name (044 FR-104: Back's title is
   * `Back (Alt+ArrowLeft)`, its name is `Back`). Omitted, the title is both — the common case.
   */
  ariaLabel?: string;
  /**
   * Opt this control OUT of Tab order (046 T090, review finding 5's fix applied here too) — a control
   * nested inside a WAI-ARIA tree row, reached by activating the row rather than by tabbing past it.
   * Omitted, the button keeps its native default (a real Tab stop), which is every other caller's
   * unchanged behaviour.
   */
  tabIndex?: number;
  /**
   * Override the button's implicit ARIA role (046 fix round, MINOR review finding) — a control
   * grouped with siblings inside a `role="group"` row (the cog menu's Zoom row) is itself
   * `role="menuitem"`, WAI-ARIA's own pattern for several related actions inside one menu. Omitted,
   * the button keeps its native "button" role, which is every other caller's unchanged behaviour.
   */
  role?: string;
  /**
   * The control OPENS a menu (048 FR-014: a panel's **+** button opens the split menu), announced as
   * `aria-haspopup`. Omitted for every other button, which then carries no such attribute at all.
   */
  ariaHasPopup?: 'menu';
  /** A DISCLOSURE control's state (055 FR-119: a "?" that opens its words), announced as `aria-expanded`. */
  ariaExpanded?: boolean;
  /**
   * No native hover title: the accessible name (`aria-label`) stays, but no tooltip is drawn. A recorded
   * exception to the hover-title rule (055 FR-119, sixth feedback) for a control whose own click opens its
   * words — a tooltip over a "?" that opens a popover says the same thing twice.
   */
  noTitle?: boolean;
  /** The element that describes this control right now (the disclosed words), by id. */
  ariaDescribedBy?: string;
}

export function IconButton({
  token,
  title,
  onClick,
  className = 'icon-button',
  testId,
  disabled = false,
  badge,
  badgeFirst = false,
  onDoubleClick,
  onMouseDown,
  onPointerDown,
  onPointerUp,
  onPointerLeave,
  onPointerCancel,
  dataAttrs,
  nodeRef,
  ariaPressed,
  ariaLabel,
  tabIndex,
  role,
  ariaHasPopup,
  ariaExpanded,
  ariaDescribedBy,
  noTitle = false,
}: IconButtonProps): ReactElement {
  /*
   * The pill is the SAME class the per-tab panel-count pill wears (031 FR-052b) — reused, not
   * copied, so one visual vocabulary covers "this tab holds three panels" and "three tabs are
   * hidden that way", and a change to the pill reaches both.
   */
  const pill =
    badge === undefined ? null : (
      <span className="icon-button__badge throng-count-pill" aria-hidden="true">
        {badge}
      </span>
    );
  return (
    <button
      ref={nodeRef}
      type="button"
      className={className}
      data-testid={testId}
      title={noTitle ? undefined : title}
      role={role}
      aria-label={ariaLabel ?? title}
      // 083 FR-031 — a Destroy, Delete or Remove control turns the danger colour on hover (`destructive.ts`).
      data-destructive={isDestructiveLabel(ariaLabel ?? title) ? 'true' : undefined}
      aria-pressed={ariaPressed}
      aria-haspopup={ariaHasPopup}
      aria-expanded={ariaExpanded}
      aria-describedby={ariaDescribedBy}
      tabIndex={tabIndex}
      disabled={disabled}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onMouseDown={onMouseDown}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerLeave}
      onPointerCancel={onPointerCancel}
      {...dataAttrs}
    >
      {badgeFirst ? pill : null}
      <Icon token={token} />
      {badgeFirst ? null : pill}
    </button>
  );
}
