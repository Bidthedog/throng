import { logExpected } from '@throng/core';

/**
 * Leave the tree where it is when the row being revealed is already in full view (#419).
 *
 * Clicking a row SELECTS it, and react-arborist's `select` asks for that row to be scrolled into view
 * — through react-window's `scrollToItem`. react-window clamps the target with the list's full
 * `height`, not its `clientHeight`, so it does not know a horizontal scrollbar is taking room at the
 * bottom. A list scrolled all the way down therefore sits PAST the offset react-window believes is
 * its last, and "revealing" a row that is plainly on screen scrolls the tree up — by the horizontal
 * scrollbar's height, measured at 12px. Any scroll also sets react-window's 150 ms
 * `pointer-events: none` window on the rows, which is how a double-click on that row could miss.
 *
 * The guard answers the one question react-window gets wrong — is this row fully visible? — against
 * the element's REAL viewport, and only asks react-arborist to scroll when it is not. A row that is
 * off screen, or half under an edge, still scrolls exactly as before, keyboard navigation included —
 * and a row in view vertically still gets react-arborist's HORIZONTAL reveal (#220), which is the
 * half of `scrollTo` react-window never did and has nothing wrong with it.
 *
 * react-arborist 4.1 asks for the scroll a click's focus and selection make through `scrollQuietly`, not `scrollTo`, so
 * the guard wraps both.
 *
 * A CENTRED scroll is never answered by "already in view" (#794): a reveal (Follow the active file, Find in
 * File Explorer) puts its row on the pane's middle line even when the row is already in view.
 *
 * Its offset is worked out here too. react-window's 'center' averages two offsets it has already clamped to the list and
 * answers 0 when the average is under half the pane, so in a pane nearly as tall as its list, revealing a file near the
 * bottom sent the view to the TOP with the file out of sight, and a file near the end stopped short of the middle line.
 */

const GUARDED = Symbol('throng.visibleRowScroll');

/** The slice of `TreeApi` the guard reads. Narrow, so a test can stand one up without a tree. */
export interface ScrollableTree {
  scrollTo: (identity: unknown, align?: 'auto' | 'smart' | 'center' | 'end' | 'start') => Promise<void> | undefined;
  /** react-arborist 4.1's scroll for focus and selection, which goes round `scrollTo`; absent before 4.1. */
  scrollQuietly?: (identity: unknown, align?: 'auto' | 'smart' | 'center' | 'end' | 'start') => void;
  readonly idToIndex: Record<string, number>;
  readonly rowHeight: number;
  readonly listEl: { current: HTMLElement | null };
  /** The rows the list holds, open folders' children included. */
  readonly visibleNodes?: readonly unknown[];
  /** The list's height as react-arborist was given it, before any scrollbar. */
  readonly height?: number;
  scrollToOffset?: (offset: number) => void;
  /** react-arborist's node lookup and its private horizontal reveal (#220), when present. */
  get?: (id: string) => unknown;
  scrollToNodeHorizontally?: (node: unknown) => void;
  [GUARDED]?: true;
}

function idOf(identity: unknown): string | null {
  if (typeof identity === 'string') return identity;
  if (identity && typeof identity === 'object' && 'id' in identity) {
    const id = (identity as { id: unknown }).id;
    return typeof id === 'string' ? id : null;
  }
  return null;
}

/** Is the row at `index` entirely inside the list's real viewport? */
export function rowFullyVisible(el: HTMLElement, index: number, rowHeight: number): boolean {
  const top = index * rowHeight;
  return top >= el.scrollTop && top + rowHeight <= el.scrollTop + el.clientHeight;
}

/** The offset that puts the row at `index` on the pane's middle line, short of it only at the list's top or bottom. */
export function centredOffset(index: number, rowHeight: number, rowCount: number, paneHeight: number): number {
  const last = Math.max(0, rowCount * rowHeight - paneHeight);
  return Math.min(last, Math.max(0, Math.round(index * rowHeight - (paneHeight - rowHeight) / 2)));
}

/** Wrap the tree's `scrollTo` once, so a row already in full view is left where it is, unless the scroll centres it. */
export function guardVisibleRowScroll(tree: object): void {
  // Typed as `object` because react-arborist's TreeApi keeps the horizontal reveal private; the
  // members read here are checked for, not assumed.
  const api = tree as ScrollableTree;
  if (api[GUARDED]) return;
  /** True when the row is already in full view: only its horizontal reveal is done, and the scroll is not asked for. */
  const inView = (identity: unknown, align: string | undefined): boolean => {
    const id = idOf(identity);
    const el = api.listEl.current;
    const index = id === null ? undefined : api.idToIndex[id];
    if (align === 'center' || !el || id === null || index === undefined || !rowFullyVisible(el, index, api.rowHeight)) {
      return false;
    }
    api.scrollToNodeHorizontally?.(api.get?.(id));
    return true;
  };
  /** Put a row react-arborist has just scrolled to on the middle line, in the same frame. */
  const centre = (identity: unknown): void => {
    const id = idOf(identity);
    const index = id === null ? undefined : api.idToIndex[id];
    const paneHeight = api.listEl.current?.clientHeight || api.height;
    if (index === undefined || !paneHeight || !api.visibleNodes) return;
    api.scrollToOffset?.(centredOffset(index, api.rowHeight, api.visibleNodes.length, paneHeight));
  };
  const original = api.scrollTo.bind(api);
  let centring = 0;
  api.scrollTo = (identity, align) => {
    const turn = ++centring;
    if (inView(identity, align)) return Promise.resolve();
    const scrolled = original(identity, align);
    if (align !== 'center') return scrolled;
    // The row may only now be appearing, under folders just opened. A newer scroll leaves the pane to itself.
    return scrolled?.then(() => {
      if (turn === centring) centre(identity);
    });
  };
  if (api.scrollQuietly) {
    const quiet = api.scrollQuietly.bind(api);
    api.scrollQuietly = (identity, align) => {
      // Centred, it goes by `scrollTo`, the one that says when the row is there.
      if (align === 'center') void api.scrollTo(identity, align)
          ?.catch((error: unknown) => logExpected('visible-row-scroll: centre a row', 'the row left the tree before it was drawn', error));
      else {
        centring += 1;
        if (!inView(identity, align)) quiet(identity, align);
      }
    };
  }
  api[GUARDED] = true;
}
