/**
 * The Help window's decisions (080 FR-048, FR-051), Electron-free so they are tested on their own; `help-window.ts`
 * applies them.
 */

/** What the toolbar learns about the page (`throng:help:state`). */
export interface HelpViewState {
  readonly title: string;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
}

/** FR-051 — what a key or mouse press in the view does to its history, if anything. */
export function historyStepFor(input: { type: string; key: string; alt: boolean; control: boolean; meta: boolean; shift: boolean }): 'back' | 'forward' | undefined {
  if (input.type !== 'keyDown' || !input.alt || input.control || input.meta || input.shift) return undefined;
  if (input.key === 'ArrowLeft') return 'back';
  if (input.key === 'ArrowRight') return 'forward';
  return undefined;
}

/**
 * The guide's keyboard edges. The guide's view has no preload, so its page (`site/assets/site.js`) tells main about a
 * key it leaves to the window by writing one of these lines to its console: Tab past its last stop, Shift+Tab before its
 * first, or an Esc nothing on the page used.
 */
export const HELP_KEY_PREFIX = 'throng-help:key:';
export type HelpKeySignal = 'toolbar-first' | 'toolbar-last' | 'close';

/** The signal in a console line from the view, or null. Only a page served from the guide's own scheme is heard. */
export function helpKeySignal(message: string, sourceUrl: string, scheme: string): HelpKeySignal | null {
  if (!sourceUrl.startsWith(`${scheme}:`) || !message.startsWith(HELP_KEY_PREFIX)) return null;
  const what = message.slice(HELP_KEY_PREFIX.length);
  return what === 'toolbar-first' || what === 'toolbar-last' || what === 'close' ? what : null;
}

/** Where the view sits: the window's content area below the toolbar. */
export function viewBoundsFor(content: { width: number; height: number }, top: number): { x: number; y: number; width: number; height: number } {
  const y = Math.max(0, Math.min(Math.round(top), content.height));
  return { x: 0, y, width: content.width, height: Math.max(0, content.height - y) };
}
