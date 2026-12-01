import type {
  DisplayBounds,
  DisplayDescriptor,
  IDisplayInfo,
  WindowBounds,
  WindowSizeLimits,
} from '../abstractions/display-info.js';

/**
 * The height of the title bar a window must keep on a display to be reachable (082 FR-126): throng draws its own bar,
 * `--title-bar-height` in the renderer's title-bar.css. A window whose body shows under a bar that sits off the
 * display cannot be moved, and one whose controls hang off the edge cannot be closed.
 */
export const WINDOW_TITLE_BAR_HEIGHT = 34;

type Rect = DisplayDescriptor['bounds'];

/** The strip the title bar occupies: the window's full width and the top `WINDOW_TITLE_BAR_HEIGHT` of it. */
function titleBarOf(a: WindowBounds): Rect {
  return { x: a.x, y: a.y, width: a.width, height: Math.min(WINDOW_TITLE_BAR_HEIGHT, a.height) };
}

/** True when every point of `rect` lies on at least one of `rects`. */
function covered(rect: Rect, rects: readonly Rect[]): boolean {
  const xs = new Set<number>([rect.x, rect.x + rect.width]);
  const ys = new Set<number>([rect.y, rect.y + rect.height]);
  for (const r of rects) {
    for (const x of [r.x, r.x + r.width]) if (x > rect.x && x < rect.x + rect.width) xs.add(x);
    for (const y of [r.y, r.y + r.height]) if (y > rect.y && y < rect.y + rect.height) ys.add(y);
  }
  const sx = [...xs].sort((p, q) => p - q);
  const sy = [...ys].sort((p, q) => p - q);
  for (let i = 0; i + 1 < sx.length; i += 1) {
    for (let j = 0; j + 1 < sy.length; j += 1) {
      const cx = (sx[i]! + sx[i + 1]!) / 2;
      const cy = (sy[j]! + sy[j + 1]!) / 2;
      if (!rects.some((r) => cx >= r.x && cx < r.x + r.width && cy >= r.y && cy < r.y + r.height)) return false;
    }
  }
  return true;
}

const within = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), Math.max(low, high));

/**
 * Pure {@link IDisplayInfo} over a fixed list of displays (research D8). The
 * geometry — `isVisible` (the whole title bar lies on connected displays, 082 FR-126) and
 * `clampToVisible` (the shortest move that puts the title bar on one display, shrinking a window larger than
 * that display, never below the minimum size) — lives here in the OS-agnostic core. `ElectronDisplayInfo`
 * supplies the real display list from Electron `screen` and reuses this logic.
 */
export function createStaticDisplayInfo(displays: DisplayDescriptor[]): IDisplayInfo {
  if (displays.length === 0) {
    throw new Error('createStaticDisplayInfo requires at least one display');
  }
  // The OS primary display sits at the desktop origin (0,0) on Windows; fall back
  // to the first listed display if none reports the origin.
  const primary = displays.find((d) => d.bounds.x === 0 && d.bounds.y === 0) ?? displays[0];
  const centerOn = (b: DisplayDescriptor['bounds'], id: string, w: number, h: number): DisplayBounds & { displayId: string } => {
    const width = Math.min(w, b.width);
    const height = Math.min(h, b.height);
    return {
      x: b.x + Math.max(0, Math.floor((b.width - width) / 2)),
      y: b.y + Math.max(0, Math.floor((b.height - height) / 2)),
      width,
      height,
      displayId: id,
    };
  };
  const isVisible = (bounds: WindowBounds): boolean =>
    covered(
      titleBarOf(bounds),
      displays.map((d) => d.bounds),
    );
  return {
    listDisplays: () => displays,
    isVisible,
    clampToVisible: (bounds, limits?: WindowSizeLimits) => {
      if (isVisible(bounds)) return bounds;
      const minWidth = limits?.minWidth ?? 1;
      const minHeight = limits?.minHeight ?? 1;
      let best: { moved: WindowBounds; distance: number } | null = null;
      for (const d of displays) {
        const b = d.bounds;
        // Shrink to the display when larger than it, but never below the minimum size.
        const width = Math.max(Math.min(bounds.width, b.width), Math.min(minWidth, bounds.width));
        const height = Math.max(Math.min(bounds.height, b.height), Math.min(minHeight, bounds.height));
        const bar = Math.min(WINDOW_TITLE_BAR_HEIGHT, height);
        const x = within(bounds.x, b.x, b.x + b.width - width);
        const y = within(bounds.y, b.y, b.y + b.height - bar);
        const distance = Math.hypot(x - bounds.x, y - bounds.y) + (bounds.width - width) + (bounds.height - height);
        if (best === null || distance < best.distance) best = { moved: { x, y, width, height, displayId: d.id }, distance };
      }
      return best!.moved;
    },
    primaryBounds: () => ({ ...primary.bounds }),
    centerOnPrimary: (width, height) => centerOn(primary.bounds, primary.id, width, height),
  };
}
