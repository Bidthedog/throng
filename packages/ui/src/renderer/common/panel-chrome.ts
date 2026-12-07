/**
 * A panel's Panel Mode stops (the four keyboard modes are `keyboard-mode.ts`).
 *
 * Enter on a panel's frame (Workspace Mode) enters Panel Mode: the panel's header, body and status bar are its stops,
 * each drawn selected on its own. Tab and Shift+Tab cycle among them and never leave the panel; Left and Right move
 * along the header's and the status bar's buttons, wrapping, never leaving them. Enter on the body enters Panel Body
 * Mode, the content.
 *
 * Stops are found by panel id rather than inside the frame, because Focus Mode lifts a status bar out of its panel.
 */
export type ChromePart = 'head' | 'body' | 'status';

export const CHROME = 'data-panel-chrome';
const OF = 'data-chrome-of';

/** The attributes of a panel's header or status bar: its part, its panel, and its arrow-key group. */
export function panelChrome(part: 'head' | 'status', panelId: string): Record<string, string> {
  return { [CHROME]: part, [OF]: panelId, 'data-tab-group': `panel-${part}-${panelId}` };
}

/**
 * The attributes of a panel's body. Not an arrow-key group: the buttons inside belong to the content. It takes focus
 * only as a Panel Mode stop, given a tabindex for as long as it holds focus, so a click in the content never lands on
 * the body element itself.
 */
export function panelBody(panelId: string): Record<string, string> {
  return { [CHROME]: 'body', [OF]: panelId };
}

const shown = (el: HTMLElement): boolean => el.closest('[inert]') === null && el.getClientRects().length > 0;

function chromeOf(panelId: string, part: ChromePart, doc: Document): HTMLElement | null {
  const el = doc.querySelector<HTMLElement>(`[${CHROME}="${part}"][${OF}="${CSS.escape(panelId)}"]`);
  return el && shown(el) ? el : null;
}

/** The body element of `panelId`, as a stop. */
export function bodyStop(panelId: string, doc: Document = document): HTMLElement | null {
  return chromeOf(panelId, 'body', doc);
}

/** The focusable control a header or status bar stands on: its group's current button, else its first usable one. */
export function chromeStop(panelId: string, part: 'head' | 'status', doc: Document = document): HTMLElement | null {
  const chrome = chromeOf(panelId, part, doc);
  if (!chrome) return null;
  const buttons = Array.from(chrome.querySelectorAll<HTMLElement>('button, [role="button"]')).filter(
    (b) => !(b instanceof HTMLButtonElement && b.disabled) && b.getAttribute('aria-disabled') !== 'true' && shown(b),
  );
  return buttons.find((b) => b.tabIndex >= 0) ?? buttons[0] ?? null;
}

/** Whether `el` is a panel's body stop itself (not something inside the body). */
export function isBodyStop(el: Element | null): boolean {
  return el instanceof HTMLElement && el.getAttribute(CHROME) === 'body';
}

/** Fit the body's box above a status bar drawn inside the body, which is a stop of its own. */
export function fitBodyBox(body: HTMLElement): void {
  const strip = body.querySelector<HTMLElement>(`[${CHROME}="status"]`);
  body.style.setProperty('--panel-body-box-bottom', `${strip?.offsetHeight ?? 0}px`);
}

/** Focus a panel's body stop, giving it a tabindex while it holds focus. */
export function focusBodyStop(body: HTMLElement): void {
  fitBodyBox(body);
  if (!body.hasAttribute('tabindex')) {
    body.setAttribute('tabindex', '-1');
    body.addEventListener('blur', () => body.removeAttribute('tabindex'), { once: true });
  }
  body.focus();
}

function focusStop(el: HTMLElement): void {
  if (isBodyStop(el)) focusBodyStop(el);
  else el.focus();
}

/** The panel whose Panel Mode stop `el` is on (a header or status bar control, or the body stop), or `null`. */
export function panelLevelOf(el: Element | null): string | null {
  if (!(el instanceof Element)) return null;
  const chrome = el.closest<HTMLElement>(`[${CHROME}]`);
  if (chrome === null) return null;
  // Inside the body is the content, not the body stop.
  if (chrome.getAttribute(CHROME) === 'body' && chrome !== el) return null;
  return chrome.getAttribute(OF);
}

/** A panel's frame: its stop in Workspace Mode. */
export function panelFrameOf(panelId: string, doc: Document = document): HTMLElement | null {
  return doc.querySelector<HTMLElement>(`[data-panel-host="${CSS.escape(panelId)}"]`);
}

/** The panel's Panel Mode stops, in order: header, body, status bar — each where it is drawn. */
export function panelStops(panelId: string, doc: Document = document): HTMLElement[] {
  return [chromeStop(panelId, 'head', doc), bodyStop(panelId, doc), chromeStop(panelId, 'status', doc)].filter(
    (el): el is HTMLElement => el !== null,
  );
}

/** Enter on a frame: into Panel Mode, on the body. */
export function enterPanelLevel(panelId: string, doc: Document = document): boolean {
  const body = bodyStop(panelId, doc);
  if (!body) return false;
  focusBodyStop(body);
  return doc.activeElement === body;
}

/**
 * Tab (`step` 1) or Shift+Tab (-1) in Panel Mode: to the next of the panel's stops, wrapping, never out of the panel.
 * `false` when `from` is not on a Panel Mode stop.
 */
export function movePanelStop(from: Element | null, step: 1 | -1): boolean {
  const panelId = panelLevelOf(from);
  if (panelId === null || !(from instanceof HTMLElement)) return false;
  const doc = from.ownerDocument;
  const stops = panelStops(panelId, doc);
  const part = from.closest<HTMLElement>(`[${CHROME}]`);
  const at = stops.findIndex((s) => s === from || (part !== null && !isBodyStop(part) && part.contains(s)));
  if (stops.length === 0) return true;
  const next = stops[(((at < 0 ? 0 : at + step) % stops.length) + stops.length) % stops.length]!;
  focusStop(next);
  return true;
}
