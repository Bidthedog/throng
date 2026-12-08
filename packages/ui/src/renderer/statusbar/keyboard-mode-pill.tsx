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

/** Which input the user last used: a key, or a pointer press. The mouse until the first input. */
export type InputKind = 'mouse' | 'keyboard';

const INPUT_LABEL: Record<InputKind, string> = { mouse: 'Mouse', keyboard: 'Keyboard' };

/** The input the user last used, as they use it. Captured on the window, so no handler below can hide a key or press. */
export function useInputKind(win: Window = window): InputKind {
  const [kind, setKind] = useState<InputKind>('mouse');
  useEffect(() => {
    const onKey = (): void => setKind('keyboard');
    const onPress = (): void => setKind('mouse');
    win.addEventListener('keydown', onKey, true);
    win.addEventListener('pointerdown', onPress, true);
    win.addEventListener('mousedown', onPress, true);
    return () => {
      win.removeEventListener('keydown', onKey, true);
      win.removeEventListener('pointerdown', onPress, true);
      win.removeEventListener('mousedown', onPress, true);
    };
  }, [win]);
  return kind;
}

/**
 * The window status bar's keyboard mode pill: outlined in App Mode, filled in the others (`status-bar.css`). It names
 * the input in use beside the mode, "(Mouse)" or "(Keyboard)" (the maintainer, 2026-12-08).
 */
export function KeyboardModePill(): ReactElement {
  const mode = useKeyboardMode();
  const input = useInputKind();
  return (
    <span
      className="throng-status-bar__mode"
      data-testid="status-keyboard-mode"
      data-mode={mode}
      data-input={input}
      title="Keyboard mode and the input in use"
    >
      {KEYBOARD_MODE_LABEL[mode]} ({INPUT_LABEL[input]})
    </span>
  );
}
