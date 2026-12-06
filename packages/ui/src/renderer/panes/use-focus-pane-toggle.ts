import { useEffect, useRef } from 'react';

export type PaneSide = 'left' | 'right';

interface PendingToggle {
  readonly side: PaneSide;
  readonly from: boolean;
  /** For the toggle chord: the control focused when it was pressed, which keeps focus if the toggle leaves it. */
  readonly keep: Element | null;
}

/**
 * Where focus goes once a side pane has been hidden or shown from the keyboard.
 *
 * - Enter or Space on its Hide or Show button hands focus to the button that undoes it: `pane-show-<side>` after a
 *   hide, `pane-hide-<side>` after a show. Focus is drawn as the keyboard's, and the user can toggle straight back. The
 *   File Explorer's button moves between its header and the rail, so without this focus would drop to the window.
 * - The toggle chord leaves focus where it was, so moving between panels and hiding a pane do not break each other
 *   (083, maintainer 2026-12-06). Only when the focused control went with the hidden pane does focus go to Show.
 * - A mouse click toggles the pane and leaves focus where the click put it.
 *
 * Returns `noteToggle(side, event?)`, to call before toggling: no event is the chord, and a click with `detail` 0 is
 * Enter or Space on a button.
 */
export function useFocusPaneToggle(
  leftShown: boolean,
  rightShown: boolean,
): (side: PaneSide, event?: { detail: number }) => void {
  const pending = useRef<PendingToggle | null>(null);
  useEffect(() => {
    const note = pending.current;
    if (note === null) return;
    const shown = note.side === 'left' ? leftShown : rightShown;
    if (shown === note.from) return;
    pending.current = null;
    if (note.keep !== null && note.keep.isConnected && document.activeElement === note.keep) return;
    document.querySelector<HTMLElement>(`[data-testid="pane-${shown ? 'hide' : 'show'}-${note.side}"]`)?.focus();
  }, [leftShown, rightShown]);
  return (side, event) => {
    const from = side === 'left' ? leftShown : rightShown;
    if (event === undefined) pending.current = { side, from, keep: document.activeElement };
    else if (event.detail === 0) pending.current = { side, from, keep: null };
  };
}
