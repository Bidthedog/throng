import { useState, type ReactElement } from 'react';
import { useHoverPopupsDismissed } from './hover-popup.js';
import './link-target-popover.css';

/**
 * #755 (maintainer, 2026-11-30) — the hovered or keyboard-focused link's full target, in a popup at the
 * bottom-left of its panel. It replaces the status bar readout (045 FR-167, 044 FR-118): no status bar
 * carries a link target any more.
 *
 * Every panel type that draws links mounts this one component (editor, terminal, every preview provider),
 * so all of them place, clip, fade and theme it alike. It has no setting.
 *
 * Placement: a zero-height anchor the panel renders where its status bar starts, so the popup sits just above
 * the bar while the bar shows, and near the panel's bottom edge while the bar is hidden. `statusBar` tells it
 * which, for the offset.
 *
 * Shown target: `hover ?? focus`. The hovered link wins while the pointer is over it; a link holding keyboard
 * focus shows when the pointer leaves, and stays until focus moves off it. A preview's focus is its focused link,
 * an editor's the link its keyboard caret sits in. A terminal has no keyboard link focus and passes `null`.
 * A link a click focused counts as hovered, never focused (`input-modality.ts`).
 *
 * Always mounted, so it fades both ways: with nothing to show it drops its shown class and keeps the last
 * target as its text while it fades out. It takes no pointer events, and assistive technology never hears it:
 * it changes on every pointer move, and the link's own accessible name already carries its target.
 */
export interface LinkTargetPopoverProps {
  panelId: string;
  /** The target of the link under the pointer, or `null`. */
  hover: string | null;
  /** The target of the link holding keyboard focus, or `null`. */
  focus?: string | null;
  /** Whether the panel's status bar is drawn below the anchor. */
  statusBar: boolean;
}

export function LinkTargetPopover({ panelId, hover, focus = null, statusBar }: LinkTargetPopoverProps): ReactElement {
  /*
   * A project or tab switch drops the hover this popover showed: the pointer may not have moved, so no leave arrives to
   * clear it. The dropped target stays hidden until the surface reports a different hover (or none).
   */
  const dismissed = useHoverPopupsDismissed();
  const [dropped, setDropped] = useState<{ generation: number; hover: string | null }>({ generation: dismissed, hover: null });
  if (dropped.generation !== dismissed) setDropped({ generation: dismissed, hover });
  else if (dropped.hover !== null && hover !== dropped.hover) setDropped({ generation: dismissed, hover: null });
  const liveHover = hover !== null && hover === dropped.hover ? null : hover;
  const target = liveHover || focus || null;
  const source = liveHover ? 'hover' : focus ? 'focus' : 'none';
  // The text the popup last showed: kept while it fades out, so the fade has something to fade.
  const [last, setLast] = useState<string>('');
  if (target !== null && target !== last) setLast(target);
  const text = target ?? last;
  const place = statusBar ? 'link-target-popover--above-bar' : 'link-target-popover--at-edge';
  return (
    <div className="link-target-popover-anchor">
      <div
        className={`throng-popup link-target-popover ${place}${target !== null ? ' link-target-popover--shown' : ''}`}
        data-testid={`link-target-popover-${panelId}`}
        data-source={source}
        aria-hidden="true"
      >
        {text}
      </div>
    </div>
  );
}
