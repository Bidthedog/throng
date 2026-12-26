import { logExpected } from '@throng/core';
import { primaryModifierHeld } from '../config/host-modifiers.js';

/**
 * The pointer on throng's scrollbars, in every window: the whole bar drags, Ctrl+click (Cmd+click on macOS) jumps, and
 * the cursor shows which way the bar moves.
 *
 * #862 — Chromium starts no drag on a `::-webkit-scrollbar` thumb in roughly the last half CSS pixel before the
 * scroller's outer edge (measured at zoom 1.1 and 1.2: the last 0.5 px; at zoom 1: the last 0.2 px), so a pointer that
 * reports positions between device pixels (Wayland, a macOS trackpad) could press the thumb's bottom row and move
 * nothing. Such a press still reaches the page, and so do the moves after it, which a native thumb drag swallows. So
 * a press on the thumb arms a drag of our own that acts only on moves that arrive: where Chromium drags, none do.
 *
 * Ctrl+click scrolls at once so the thumb is centred on the pointer, during the `pointerdown` itself. Chromium then
 * finds the thumb under the press and drags it from there, so the jump runs straight into a drag, as on GTK and
 * Windows. Where it does not (the same outer strip), the armed drag carries on instead.
 *
 * The cursor: over a bar the scroller carries {@link SCROLLBAR_HOVER} (`x` or `y`), which `theme.css` turns into the
 * left-right or up-down resize cursor. Chromium draws a styled scrollbar with its scroller's cursor.
 */
export const SCROLLBAR_HOVER = 'data-scrollbar-hover';

/**
 * The shortest a thumb is drawn, in CSS px. `theme.css` sets the same `min-width` and `min-height` on
 * `::-webkit-scrollbar-thumb`, so the thumb this module works out is the one Chromium draws.
 */
export const SCROLLBAR_MIN_THUMB = 24;

export type ScrollAxis = 'x' | 'y';

/** A scroller's border box and scroll state, in CSS px: what `scrollerBox` reads from the page. */
export interface ScrollerBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly borderLeft: number;
  readonly borderTop: number;
  readonly borderRight: number;
  readonly borderBottom: number;
  readonly clientWidth: number;
  readonly clientHeight: number;
  readonly scrollWidth: number;
  readonly scrollHeight: number;
  readonly scrollLeft: number;
  readonly scrollTop: number;
  /** Whether the overflow on each axis is one that shows a scrollbar (`auto` or `scroll`). */
  readonly barX: boolean;
  readonly barY: boolean;
}

/** A point on a scrollbar: how far along the track it is, and where the thumb sits. */
export interface BarPoint {
  readonly axis: ScrollAxis;
  /** The point's distance from the start of the track. */
  readonly along: number;
  readonly track: number;
  readonly thumbStart: number;
  readonly thumbLength: number;
  /** How far the content scrolls on this axis. */
  readonly range: number;
  readonly scroll: number;
}

/** The scrollbar of `box` under the point, or `null` when the point is not on one or nothing scrolls there. */
export function barAt(box: ScrollerBox, x: number, y: number): BarPoint | null {
  const innerLeft = box.left + box.borderLeft;
  const innerTop = box.top + box.borderTop;
  const barTop = innerTop + box.clientHeight;
  const barLeft = innerLeft + box.clientWidth;
  if (box.barX && x >= innerLeft && x < barLeft && y >= barTop && y <= box.bottom - box.borderBottom) {
    return point('x', x - innerLeft, box.clientWidth, box.scrollWidth, box.scrollLeft);
  }
  if (box.barY && y >= innerTop && y < barTop && x >= barLeft && x <= box.right - box.borderRight) {
    return point('y', y - innerTop, box.clientHeight, box.scrollHeight, box.scrollTop);
  }
  return null;
}

function point(axis: ScrollAxis, along: number, client: number, size: number, scroll: number): BarPoint | null {
  const range = size - client;
  if (range < 1 || client <= 0) return null;
  const track = client;
  const thumbLength = Math.min(track, Math.max(SCROLLBAR_MIN_THUMB, (track * client) / size));
  const thumbStart = (Math.min(range, Math.max(0, scroll)) / range) * (track - thumbLength);
  return { axis, along, track, thumbStart, thumbLength, range, scroll };
}

/** Whether the point is on the thumb, with a pixel's give for Chromium rounding the thumb it draws. */
export function onThumb(p: BarPoint): boolean {
  return p.along >= p.thumbStart - 1 && p.along <= p.thumbStart + p.thumbLength + 1;
}

/** The scroll offset that centres the thumb on the point: where Ctrl+click goes. */
export function jumpScroll(p: BarPoint): number {
  const free = p.track - p.thumbLength;
  if (free <= 0) return p.scroll;
  return clamp(((p.along - p.thumbLength / 2) / free) * p.range, p.range);
}

/** The scroll offset after the thumb, pressed at scroll offset `from`, is dragged `moved` px along its track. */
export function dragScroll(p: BarPoint, from: number, moved: number): number {
  const free = p.track - p.thumbLength;
  if (free <= 0) return from;
  return clamp(from + (moved * p.range) / free, p.range);
}

const clamp = (v: number, max: number): number => Math.min(max, Math.max(0, v));

const SHOWS_BAR = new Set(['auto', 'scroll']);

/** Read `el` as a {@link ScrollerBox}. */
export function scrollerBox(el: Element): ScrollerBox {
  const r = el.getBoundingClientRect();
  const s = getComputedStyle(el);
  const px = (v: string): number => Number.parseFloat(v) || 0;
  return {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    borderLeft: px(s.borderLeftWidth),
    borderTop: px(s.borderTopWidth),
    borderRight: px(s.borderRightWidth),
    borderBottom: px(s.borderBottomWidth),
    clientWidth: el.clientWidth,
    clientHeight: el.clientHeight,
    scrollWidth: el.scrollWidth,
    scrollHeight: el.scrollHeight,
    scrollLeft: el.scrollLeft,
    scrollTop: el.scrollTop,
    barX: SHOWS_BAR.has(s.overflowX),
    barY: SHOWS_BAR.has(s.overflowY),
  };
}

/** The scrollbar under a pointer event, when its target is a scroller and the point is on that scroller's bar. */
function barUnder(e: PointerEvent): { el: HTMLElement; p: BarPoint } | null {
  const el = e.target;
  if (!(el instanceof HTMLElement)) return null;
  // A press or hover on a bar targets the scroller itself; anything over its content targets a child.
  if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return null;
  const p = barAt(scrollerBox(el), e.clientX, e.clientY);
  return p ? { el, p } : null;
}

const setScroll = (el: HTMLElement, axis: ScrollAxis, value: number): void => {
  if (axis === 'x') el.scrollLeft = value;
  else el.scrollTop = value;
};

/** Install the pointer handling on `win`, in the capture phase. The answer removes it. */
export function installScrollbarPointer(win: Window): () => void {
  let hovered: HTMLElement | null = null;
  let drag: { el: HTMLElement; p: BarPoint; from: number; start: number; pointerId: number; captured: boolean } | null = null;

  const hover = (el: HTMLElement | null, axis?: ScrollAxis): void => {
    if (hovered && hovered !== el) hovered.removeAttribute(SCROLLBAR_HOVER);
    hovered = el;
    if (el && axis) el.setAttribute(SCROLLBAR_HOVER, axis);
  };

  const down = (e: PointerEvent): void => {
    drag = null;
    if (e.button !== 0 || e.pointerType === 'touch') return;
    const hit = barUnder(e);
    if (!hit) return;
    const { el } = hit;
    let { p } = hit;
    if (primaryModifierHeld(e)) {
      setScroll(el, p.axis, jumpScroll(p));
      const after = barAt(scrollerBox(el), e.clientX, e.clientY);
      if (after) p = after;
    } else if (!onThumb(p)) {
      return;
    }
    drag = { el, p, from: p.scroll, start: p.along, pointerId: e.pointerId, captured: false };
    hover(el, p.axis);
  };

  const move = (e: PointerEvent): void => {
    if (drag && e.pointerId === drag.pointerId) {
      if ((e.buttons & 1) === 0) {
        drag = null;
      } else {
        // Moves arrive only where Chromium is not dragging the thumb itself, so this drag never fights it.
        if (!drag.captured) {
          drag.captured = true;
          try {
            drag.el.setPointerCapture(e.pointerId);
          } catch (error) {
            logExpected('scrollbar-pointer: capture the pointer', 'the pointer has already gone; the next move or release ends the drag', error);
          }
        }
        const r = drag.el.getBoundingClientRect();
        const along = drag.p.axis === 'x' ? e.clientX - r.left - drag.el.clientLeft : e.clientY - r.top - drag.el.clientTop;
        setScroll(drag.el, drag.p.axis, dragScroll(drag.p, drag.from, along - drag.start));
        return;
      }
    }
    if (e.buttons !== 0) return;
    const hit = barUnder(e);
    hover(hit?.el ?? null, hit?.p.axis);
  };

  const up = (e: PointerEvent): void => {
    if (drag?.pointerId === e.pointerId) drag = null;
  };

  const listeners: [string, (e: PointerEvent) => void][] = [
    ['pointerdown', down],
    ['pointermove', move],
    ['pointerup', up],
    ['pointercancel', up],
  ];
  for (const [type, fn] of listeners) win.addEventListener(type, fn as EventListener, true);
  return () => {
    for (const [type, fn] of listeners) win.removeEventListener(type, fn as EventListener, true);
    hover(null);
    drag = null;
  };
}
