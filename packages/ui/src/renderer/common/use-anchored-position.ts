import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { placeHover } from './hover-placement.js';

/** Breathing room between the anchor and the surface, baked into the anchor rect. */
export const ANCHOR_GAP = 6;

/**
 * The part of `anchor` the user can see: its rect clipped by every ancestor that clips (a scrolled tree, a pane) and
 * by the window. A File Explorer row scrolled sideways runs past its pane, and a surface placed beside the WHOLE row
 * found no room on either side and was not shown at all (#803 follow-up). Never empty: an anchor clipped away
 * entirely keeps its own rect.
 */
export function visibleRect(anchor: HTMLElement): { left: number; right: number; top: number; bottom: number } {
  const a = anchor.getBoundingClientRect();
  let { left, right, top, bottom } = a;
  for (let el = anchor.parentElement; el !== null && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    const c = el.getBoundingClientRect();
    if (style.overflowX !== 'visible') {
      left = Math.max(left, c.left);
      right = Math.min(right, c.right);
    }
    if (style.overflowY !== 'visible') {
      top = Math.max(top, c.top);
      bottom = Math.min(bottom, c.bottom);
    }
  }
  left = Math.max(left, 0);
  right = Math.min(right, window.innerWidth);
  if (right <= left || bottom <= top) return { left: a.left, right: a.right, top: a.top, bottom: a.bottom };
  return { left, right, top, bottom };
}

/**
 * Where a hover popover goes: where {@link placeHover} finds it fits whole — and `null` (not shown) when nowhere does — shared by the tab popover (031 FR-051) and the attention popover (057 FR-097), which had
 * the same measurement written out twice.
 *
 * Measured in a layout effect, from the surface's OWN rendered size (it is as tall as it has lines, so
 * there is no constant to guess with), so the caller can hold the surface `visibility: hidden` while
 * `pos` is `null` and it never paints for a frame at the wrong position. `contentKey` is anything that
 * changes the surface's size while it is open (a renamed panel, a line added): a surface positioned for
 * the size it used to be is a surface off the edge of the screen. A move of under half a pixel keeps the
 * previous object so it costs no render.
 */
export function useAnchoredPosition<T extends HTMLElement>(
  anchor: HTMLElement | null,
  contentKey: string,
): { ref: RefObject<T | null>; pos: { left: number; top: number } | null } {
  const ref = useRef<T>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const a = visibleRect(anchor);
    // #757: measure the surface at its natural size. Where it sat last (or the consumer's hidden style put it) it may be
    // near the right edge, where a positioned box shrink-to-fits to the room left of it and is measured squashed.
    const was = { left: el.style.left, top: el.style.top, width: el.style.width };
    el.style.left = '0px';
    el.style.top = '0px';
    el.style.width = 'max-content';
    const r = el.getBoundingClientRect();
    el.style.left = was.left;
    el.style.top = was.top;
    el.style.width = was.width;
    // #757: where it fits whole (down-right, down-left, up-right, up-left), or nowhere: `pos` stays `null` and the
    // surface, held hidden while `pos` is null, is not shown.
    const placed = placeHover(
      { left: a.left, right: a.right, top: a.top - ANCHOR_GAP, bottom: a.bottom + ANCHOR_GAP },
      { width: r.width, height: r.height },
      { width: window.innerWidth, height: window.innerHeight },
    );
    const next = placed === null ? null : { left: placed.left, top: placed.top };
    setPos((prev) =>
      prev && next && Math.abs(prev.left - next.left) < 0.5 && Math.abs(prev.top - next.top) < 0.5 ? prev : next,
    );
  }, [anchor, contentKey]);

  return { ref, pos };
}
