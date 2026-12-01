/**
 * #757 — the ONE placement rule for a hover popover or tooltip (Principle VIII).
 *
 * It measures the room around the anchor and opens where the popover fits WHOLE, trying in order: down-right (the
 * popover's left edge at the anchor's left, below it), down-left (its right edge at the anchor's right, below it),
 * up-right, up-left. When it fits in none it is not shown at all: a popover squashed against an edge or clipped is worse
 * than none. A pointer anchor is a zero-size rect, as for `clampToViewport`. Menus and the colour picker are not hover
 * popovers and keep `clampToViewport`.
 */
import type { AnchorRect, Size, Viewport } from './clamp-to-viewport.js';

export type HoverPlacement = 'down-right' | 'down-left' | 'up-right' | 'up-left';

export interface PlacedHover {
  readonly placement: HoverPlacement;
  readonly left: number;
  readonly top: number;
}

export function placeHover(anchor: AnchorRect, size: Size, viewport: Viewport): PlacedHover | null {
  const down = anchor.bottom;
  const up = anchor.top - size.height;
  const right = anchor.left;
  const left = anchor.right - size.width;
  // Each side is checked as the popover's WHOLE extent, so an anchor that is itself off the viewport (a stale one, after a
  // resize) places nothing inside it.
  const rightFits = right >= 0 && right + size.width <= viewport.width;
  const leftFits = left >= 0 && left + size.width <= viewport.width;
  const downFits = down >= 0 && down + size.height <= viewport.height;
  const upFits = up >= 0 && up + size.height <= viewport.height;
  if (downFits && rightFits) return { placement: 'down-right', left: right, top: down };
  if (downFits && leftFits) return { placement: 'down-left', left, top: down };
  if (upFits && rightFits) return { placement: 'up-right', left: right, top: up };
  if (upFits && leftFits) return { placement: 'up-left', left, top: up };
  return null;
}
