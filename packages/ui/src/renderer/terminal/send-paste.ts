import { bracketedPasteOf } from '@throng/core';

/**
 * The one function every route that pastes into a terminal goes through (082 FR-042 to FR-047): Ctrl+V, Shift+Insert and
 * the menu's Paste. The decision is here; reading the clipboard, drawing the prompt and writing to the shell are injected.
 */

export { bracketedPasteOf };

/** How many lines the prompt shows of a long paste. */
export const PASTE_PREVIEW_LINES = 12;

export interface PastePreview {
  /** The first lines, for the prompt. */
  readonly lines: readonly string[];
  /** Every line of the text. */
  readonly total: number;
  /** Whether lines were left out. */
  readonly truncated: boolean;
}

/** The lines of `text` as a person counts them: LF, CR and CRLF each end one, and a final break does not start another. */
export function pastePreview(text: string): PastePreview {
  const lines = text.split(/\r\n|\r|\n/);
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return { lines: lines.slice(0, PASTE_PREVIEW_LINES), total: lines.length, truncated: lines.length > PASTE_PREVIEW_LINES };
}

export type PasteSource = 'chord' | 'menu';
export type PasteOutcome = 'sent' | 'empty' | 'cancelled' | 'dropped';

export interface SendPasteDeps {
  /** Whether the program has enabled bracketed paste, from the tracked mode state at this moment. */
  bracketedPaste(): boolean;
  /** `confirmations.multiLinePaste`: ask before a multi-line paste that is not bracketed. */
  askBeforeMultiLine(): boolean;
  write(text: string): Promise<void>;
  /** Draws the prompt over `text`. `busy`: one is already open, which has been brought forward. */
  ask(text: string): Promise<'confirm' | 'cancel' | 'busy'>;
  /** Returns focus to the terminal. */
  focus(): void;
  /** Whether the terminal is still there. */
  alive(): boolean;
}

/** `true` when `text` holds a line break of any kind. */
export const hasLineBreak = (text: string): boolean => /[\r\n]/.test(text);

export async function sendPaste(deps: SendPasteDeps, text: string, _source: PasteSource): Promise<PasteOutcome> {
  if (text.length === 0) return 'empty';
  // The program asked for bracketed paste, so it gets one, whatever the setting says: the setting only governs the prompt.
  if (deps.bracketedPaste()) {
    await deps.write(bracketedPasteOf(text));
    deps.focus();
    return 'sent';
  }
  if (hasLineBreak(text) && deps.askBeforeMultiLine()) {
    const answer = await deps.ask(text);
    if (answer === 'busy') return 'dropped';
    if (answer !== 'confirm' || !deps.alive()) return 'cancelled';
  }
  await deps.write(text);
  deps.focus();
  return 'sent';
}
