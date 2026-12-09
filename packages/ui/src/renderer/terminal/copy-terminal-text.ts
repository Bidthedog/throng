import { terminalDebug } from './debug-log.js';

/**
 * The one route that copies a terminal's text to the clipboard: the body menu's Copy, `terminal.copy` and the keyboard
 * selection's Enter (083 slice 1 row 12; one action, one code path).
 *
 * #290 — the copy symptom: Copy enabled, clipboard unchanged. What was sent and whether the write came back are
 * recorded, so a log from the fault can tell the two halves apart.
 */
export function copyTerminalText(panelId: string, text: string, route: 'menu' | 'chord' | 'selection-mode'): void {
  terminalDebug(panelId, 'menu-copy', { selectionLength: text.length, route });
  void window.throng?.terminal
    ?.writeClipboard?.(text)
    .then(
      () => terminalDebug(panelId, 'menu-copy-written', {}),
      (error: unknown) => terminalDebug(panelId, 'menu-copy-failed', { error: String(error) }),
    );
}
