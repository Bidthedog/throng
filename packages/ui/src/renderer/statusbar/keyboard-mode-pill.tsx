import { useEffect, useState, type ReactElement } from 'react';
import { KEYBOARD_MODE_LABEL, keyboardModeOf, type KeyboardMode } from '../common/keyboard-mode.js';

/** Focus in a menu or dialog keeps the mode it was opened from: the surface is transient, not a mode of its own. */
const TRANSIENT = '[role="menu"], [role="dialog"], [aria-modal="true"]';

/** The keyboard mode focus is in, as focus moves. */
export function useKeyboardMode(doc: Document = document): KeyboardMode {
  const [mode, setMode] = useState<KeyboardMode>(() => keyboardModeOf(doc.activeElement));
  useEffect(() => {
    const update = (): void => {
      const el = doc.activeElement;
      if (el?.closest(TRANSIENT)) return;
      setMode(keyboardModeOf(el));
    };
    // Focus leaving for somewhere else is followed by its focusin; only a leave to nowhere settles the mode here.
    const onFocusOut = (e: FocusEvent): void => {
      if (e.relatedTarget === null) queueMicrotask(update);
    };
    doc.addEventListener('focusin', update);
    doc.addEventListener('focusout', onFocusOut);
    update();
    return () => {
      doc.removeEventListener('focusin', update);
      doc.removeEventListener('focusout', onFocusOut);
    };
  }, [doc]);
  return mode;
}

/** The window status bar's keyboard mode pill: outlined in App Mode, filled in the others (`status-bar.css`). */
export function KeyboardModePill(): ReactElement {
  const mode = useKeyboardMode();
  return (
    <span className="throng-status-bar__mode" data-testid="status-keyboard-mode" data-mode={mode} title="Keyboard mode">
      {KEYBOARD_MODE_LABEL[mode]}
    </span>
  );
}
