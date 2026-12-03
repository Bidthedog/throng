/**
 * When a panel header folds its actions into one menu button (067 FR-069c, #785; supersedes FR-069a's and FR-069b's
 * one-at-a-time give-way).
 *
 * The title keeps a minimum share of the header, ellipsised, down to the narrowest a panel can be (FR-069b; its floor
 * is `.panel-box__title`'s `min-width` in `theme.css`). Below the width the panel's full set of title actions needs,
 * every one of them leaves the title bar at once, the X with them, and one menu button that lists them all takes the
 * X's place. At or above it, all of them show and the menu button goes.
 *
 * The width a set needs is the step its widest group had under the old give-way order, each set from the controls'
 * drawn widths (28 px a button, measured by `panel-header-narrow.e2e.ts`) so that, with the type icon and an editor's
 * file pill beside them, the title keeps its 4em floor. The header's width is the panel's, and folding never changes
 * it (the title absorbs the difference), so there is no loop at the threshold to damp.
 */
import { useEffect, useState, type RefObject } from 'react';

/** Open in OS Default Program and Find in File Explorer with their separator, on top of everything below (081 FR-043). */
export const FILE_ICONS_MIN_HEADER_WIDTH = 440;
/** Save, Save As and their separator, on top of everything below (FR-069a). */
export const SAVE_MIN_HEADER_WIDTH = 360;
/** Back and Forward, on top of everything below. */
export const HISTORY_MIN_HEADER_WIDTH = 240;
/** Focus Mode, Split and the X: what every panel has. */
export const PANEL_CONTROLS_MIN_HEADER_WIDTH = 170;

/** Which groups of title actions a panel has, beyond Focus Mode, Split and the X that every panel has. */
export interface HeaderControls {
  /** Open in OS Default Program and Find in File Explorer: an editor or a preview (081 FR-040). */
  fileIcons: boolean;
  /** Save and Save As: an editor or a CSV Preview Editor (FR-069, 073 FR-035a). */
  save: boolean;
  /** Back and Forward: an editor or a preview (044 FR-100). */
  history: boolean;
}

/** The header width at and above which every one of `controls` fits; below it they fold into the menu button. */
export function headerFoldWidth(controls: HeaderControls): number {
  if (controls.fileIcons) return FILE_ICONS_MIN_HEADER_WIDTH;
  if (controls.save) return SAVE_MIN_HEADER_WIDTH;
  if (controls.history) return HISTORY_MIN_HEADER_WIDTH;
  return PANEL_CONTROLS_MIN_HEADER_WIDTH;
}

/** Whether a header `width` pixels wide folds `controls`. `0` means "not measured yet": nothing folds. */
export function headerFolded(width: number, controls: HeaderControls): boolean {
  return width > 0 && width < headerFoldWidth(controls);
}

/**
 * The content width of the panel header `anchor` sits in, kept current while it is mounted. `0` until the header has
 * been measured — before a first paint, and wherever there is no `ResizeObserver` (jsdom) — so every control shows.
 */
export function useHeaderWidth(anchor: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const header = anchor.current?.closest<HTMLElement>('.panel-box__header');
    if (!header || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver((entries) => {
      // An entry may carry no measured box; that is "not measured yet", which leaves every control showing.
      const entry = entries.find((e) => e.target === header) ?? entries[0];
      const w = entry?.contentRect?.width ?? entry?.contentBoxSize?.[0]?.inlineSize;
      if (typeof w === 'number') setWidth(Math.floor(w));
    });
    observer.observe(header);
    return () => observer.disconnect();
  }, [anchor]);
  return width;
}
