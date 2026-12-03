/**
 * Middle-button drag pans one known scrolling box (#788, 004 FR-019a): hold the middle button anywhere in the
 * element the handlers are spread on, move the pointer, and the box's content follows it on each axis that has a
 * scrollbar. An axis with no overflow stays put; a box with none on either axis leaves the press alone.
 *
 * The File Explorer uses it with react-arborist's list element, which scrolls on both axes. A preview body finds
 * its box under the pointer instead and keeps its own hook (`preview/middle-drag-scroll.ts`).
 *
 * A press it takes is cancelled, with its compatibility `mousedown` and `auxclick`, so nothing under the pointer is
 * focused, selected, opened or pasted into (`no-middle-paste.ts` already drops the paste window-wide). The pointer is
 * captured, so a drag that leaves the element still pans. Release, a lost capture, Escape or the window losing focus
 * ends it. Ctrl+middle-click (Cmd on macOS) stays the zoom reset (`mouse-zoom.ts`), and a press another handler
 * already cancelled stays theirs.
 */
import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import './use-middle-drag-scroll.css';

/** On the element the handlers are spread on, for as long as a drag lasts: the grabbing cursor over all of it. */
export const MIDDLE_DRAG_PAN_CLASS = 'middle-drag-pan';

export interface MiddleDragPanHandlers {
  onPointerDown(e: ReactPointerEvent<HTMLElement>): void;
  onPointerMove(e: ReactPointerEvent<HTMLElement>): void;
  onPointerUp(e: ReactPointerEvent<HTMLElement>): void;
  onPointerCancel(e: ReactPointerEvent<HTMLElement>): void;
  onLostPointerCapture(e: ReactPointerEvent<HTMLElement>): void;
  onMouseDown(e: ReactMouseEvent<HTMLElement>): void;
  onAuxClick(e: ReactMouseEvent<HTMLElement>): void;
}

interface Drag {
  readonly pointerId: number;
  readonly host: HTMLElement;
  readonly box: HTMLElement;
  readonly x: number | null;
  readonly y: number | null;
  readonly left: number;
  readonly top: number;
}

/** The handlers for the element a drag starts in; `scroller` names the box they pan, read at each press. */
export function useMiddleDragPan(scroller: () => HTMLElement | null): MiddleDragPanHandlers {
  const scrollerRef = useRef(scroller);
  scrollerRef.current = scroller;
  const drag = useRef<Drag | null>(null);
  /** A middle press this element took: its compatibility mousedown and auxclick are swallowed too. */
  const took = useRef(false);
  const detach = useRef<() => void>(() => {});

  const stop = useCallback((): void => {
    const d = drag.current;
    if (d === null) return;
    drag.current = null;
    d.host.classList.remove(MIDDLE_DRAG_PAN_CLASS);
    detach.current();
    detach.current = () => {};
  }, []);

  useEffect(() => stop, [stop]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>): void => {
      took.current = false;
      if (e.button !== 1 || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      const box = scrollerRef.current();
      if (box === null) return;
      const panX = box.scrollWidth > box.clientWidth;
      const panY = box.scrollHeight > box.clientHeight;
      if (!panX && !panY) return;
      e.preventDefault();
      stop();
      took.current = true;
      const host = e.currentTarget;
      drag.current = {
        pointerId: e.pointerId,
        host,
        box,
        x: panX ? e.clientX : null,
        y: panY ? e.clientY : null,
        left: box.scrollLeft,
        top: box.scrollTop,
      };
      host.classList.add(MIDDLE_DRAG_PAN_CLASS);
      (host as Element & { setPointerCapture?: (id: number) => void }).setPointerCapture?.(e.pointerId);
      const onKey = (k: KeyboardEvent): void => {
        if (k.key === 'Escape') stop();
      };
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('blur', stop);
      detach.current = () => {
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('blur', stop);
      };
    },
    [stop],
  );

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>): void => {
    const d = drag.current;
    if (d === null || d.pointerId !== e.pointerId) return;
    // The content follows the pointer, so the scroll moves against it.
    if (d.x !== null) d.box.scrollLeft = d.left - (e.clientX - d.x);
    if (d.y !== null) d.box.scrollTop = d.top - (e.clientY - d.y);
  }, []);

  const end = useCallback(
    (e: ReactPointerEvent<HTMLElement>): void => {
      if (drag.current?.pointerId === e.pointerId) stop();
    },
    [stop],
  );

  // The compatibility mousedown would focus the row and start autoscroll; the auxclick would act on what is under it.
  const swallow = useCallback((e: ReactMouseEvent<HTMLElement>): void => {
    if (e.button === 1 && took.current) e.preventDefault();
  }, []);

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onMouseDown: swallow,
    onAuxClick: swallow,
  };
}
