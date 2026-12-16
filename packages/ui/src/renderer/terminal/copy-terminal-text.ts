import { terminalDebug } from './debug-log.js';

/**
 * The one route that copies a terminal's text to the clipboard: the body menu's Copy, `terminal.copy` and the keyboard
 * selection's Enter (083 slice 1 row 12; one action, one code path).
 *
 * #290 — the copy symptom: Copy enabled, clipboard unchanged. What was sent and whether the write came back are
 * recorded, so a log from the fault can tell the two halves apart. Resolves whether the clipboard took the text.
 */
export function copyTerminalText(panelId: string, text: string, route: 'menu' | 'chord' | 'selection-mode'): Promise<boolean> {
  terminalDebug(panelId, 'menu-copy', { selectionLength: text.length, route });
  const write = window.throng?.terminal?.writeClipboard?.(text);
  if (write === undefined) return Promise.resolve(false);
  return write.then(
    () => {
      terminalDebug(panelId, 'menu-copy-written', {});
      return true;
    },
    (error: unknown) => {
      terminalDebug(panelId, 'menu-copy-failed', { error: String(error) });
      return false;
    },
  );
}
