import { clampKeyboardHistory, type KittyKeyboardState } from '@throng/core';

/**
 * The keyboard-mode state handed to a view that attaches (082 FR-054): its history never exceeds the bound, whatever path it
 * took to get here.
 */
export function keyboardForAttach(state: KittyKeyboardState): KittyKeyboardState {
  return clampKeyboardHistory(state);
}
