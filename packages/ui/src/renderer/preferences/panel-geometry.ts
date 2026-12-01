/**
 * 082 FR-169 — where the in-window Preferences panel sits: its size for a window, its first position, and the clamp that
 * keeps it inside the window wherever it is dragged to or however the window is resized.
 */
export interface Size {
  width: number;
  height: number;
}
export interface Point {
  left: number;
  top: number;
}

/** The size the Preferences window opens at, reduced to fit a smaller main window. */
const PREFERRED: Size = { width: 820, height: 680 };
const MARGIN = 16;
/** The least of the panel that must stay reachable: it can never be dragged or resized out of its title bar. */
const MIN: Size = { width: 320, height: 240 };

export function panelSize(viewport: Size): Size {
  return {
    width: Math.max(MIN.width, Math.min(PREFERRED.width, viewport.width - 2 * MARGIN)),
    height: Math.max(MIN.height, Math.min(PREFERRED.height, viewport.height - 2 * MARGIN)),
  };
}

/** Keeps the whole panel inside the viewport. */
export function clampPosition(at: Point, size: Size, viewport: Size): Point {
  const maxLeft = Math.max(0, viewport.width - size.width);
  const maxTop = Math.max(0, viewport.height - size.height);
  return { left: Math.min(Math.max(0, at.left), maxLeft), top: Math.min(Math.max(0, at.top), maxTop) };
}

/** Where it first opens: centred horizontally, near the top, as a dialog over the window's content would. */
export function initialPosition(size: Size, viewport: Size): Point {
  return clampPosition({ left: (viewport.width - size.width) / 2, top: Math.min(48, (viewport.height - size.height) / 2) }, size, viewport);
}
