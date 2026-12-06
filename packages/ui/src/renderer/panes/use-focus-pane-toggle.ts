import { useEffect, useRef } from 'react';

export type PaneSide = 'left' | 'right';

/**
 * A side pane hidden or shown from the keyboard (Enter or Space on its Hide or Show button, or the toggle chord) hands
 * focus to the button that undoes it once the pane has changed: `pane-show-<side>` after a hide, `pane-hide-<side>`
 * after a show. Focus is drawn as the keyboard's, and the user can toggle straight back. The File Explorer's button
 * moves between its header and the rail, so without this focus would drop to the window. A mouse click toggles the pane
 * and leaves focus where the click put it.
 *
 * Returns `noteToggle(side, event?)`, to call before toggling: no event (a chord) or a click with `detail` 0 (Enter or
 * Space on a button) counts as the keyboard.
 */
export function useFocusPaneToggle(
  leftShown: boolean,
  rightShown: boolean,
): (side: PaneSide, event?: { detail: number }) => void {
  const pending = useRef<{ side: PaneSide; from: boolean } | null>(null);
  useEffect(() => {
    const note = pending.current;
    if (note === null) return;
    const shown = note.side === 'left' ? leftShown : rightShown;
    if (shown === note.from) return;
    pending.current = null;
    document.querySelector<HTMLElement>(`[data-testid="pane-${shown ? 'hide' : 'show'}-${note.side}"]`)?.focus();
  }, [leftShown, rightShown]);
  return (side, event) => {
    if (event === undefined || event.detail === 0) pending.current = { side, from: side === 'left' ? leftShown : rightShown };
  };
}
