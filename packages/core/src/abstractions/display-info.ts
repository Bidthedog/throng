/**
 * OS-abstraction contract for display geometry (Principle II / research D8).
 * `core` defines only the interface; the concrete `ElectronDisplayInfo` lives in
 * the UI **main** process (Electron `screen` is main-only). Used by the
 * window-manager to restore sub-workspace windows onto a visible display when a
 * saved position is on a now-absent monitor (FR-028, US4).
 */
export interface DisplayBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DisplayDescriptor {
  id: string;
  bounds: DisplayBounds;
}

export interface WindowBounds extends DisplayBounds {
  displayId?: string;
}

/** The smallest size a window may be given when it shrinks to fit a display. */
export interface WindowSizeLimits {
  minWidth: number;
  minHeight: number;
}

export interface IDisplayInfo {
  listDisplays(): DisplayDescriptor[];
  /**
   * True if the window's WHOLE title bar, window controls included, lies on connected displays (082 FR-126). A
   * window whose body shows but whose bar does not is not visible: the user cannot move or close it.
   */
  isVisible(bounds: WindowBounds): boolean;
  /**
   * Bounds that are visible: unchanged when already so, else moved the shortest distance that puts the whole title
   * bar on one display, shrunk to that display when larger than it and never below `limits` (082 FR-126).
   */
  clampToVisible(bounds: WindowBounds, limits?: WindowSizeLimits): WindowBounds;
  /** The primary display's bounds (the display at the desktop origin, else the
   *  first). Used to place a fresh window predictably on the primary monitor. */
  primaryBounds(): DisplayBounds;
  /** Centre a window of `width`×`height` on the primary display. */
  centerOnPrimary(width: number, height: number): DisplayBounds;
}
