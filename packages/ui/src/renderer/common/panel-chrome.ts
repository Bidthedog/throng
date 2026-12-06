/**
 * A panel's two keyboard modes.
 *
 * - **App level**: the panel's frame is the Workspace body's stop. The whole panel is drawn selected, and Tab moves on
 *   to the window's next section.
 * - **Panel level**: Enter on the frame. The panel's header, body and status bar are its stops, each drawn selected on
 *   its own. Tab and Shift+Tab cycle among them and never leave the panel; Left and Right move along the header's and
 *   the status bar's buttons and stop at their ends' wrap, never leaving them. Enter on the body goes into the content.
 *
 * Select panel (Ctrl+Shift+Alt+Z) steps back out one level: from the content to the body stop, from a panel-level stop
 * to the frame.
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
 * only as a panel-level stop, given a tabindex for as long as it holds focus, so a click in the content never lands on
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

/** Focus a panel's body stop, giving it a tabindex while it holds focus. */
export function focusBodyStop(body: HTMLElement): void {
  // A status bar drawn inside the body is a stop of its own: the body's box stops above it.
  const strip = body.querySelector<HTMLElement>(`[${CHROME}="status"]`);
  body.style.setProperty('--panel-body-box-bottom', `${strip?.offsetHeight ?? 0}px`);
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

/** The panel whose panel-level stop `el` is on (a header or status bar control, or the body stop), or `null`. */
export function panelLevelOf(el: Element | null): string | null {
  if (!(el instanceof Element)) return null;
  const chrome = el.closest<HTMLElement>(`[${CHROME}]`);
  if (chrome === null) return null;
  // Inside the body is the content, not the body stop.
  if (chrome.getAttribute(CHROME) === 'body' && chrome !== el) return null;
  return chrome.getAttribute(OF);
}

/** A panel's frame: its app-level stop. */
export function panelFrameOf(panelId: string, doc: Document = document): HTMLElement | null {
  return doc.querySelector<HTMLElement>(`[data-panel-host="${CSS.escape(panelId)}"]`);
}

/** The panel's panel-level stops, in order: header, body, status bar — each where it is drawn. */
export function panelStops(panelId: string, doc: Document = document): HTMLElement[] {
  return [chromeStop(panelId, 'head', doc), bodyStop(panelId, doc), chromeStop(panelId, 'status', doc)].filter(
    (el): el is HTMLElement => el !== null,
  );
}

/** Enter on a frame: into panel level, on the body. */
export function enterPanelLevel(panelId: string, doc: Document = document): boolean {
  const body = bodyStop(panelId, doc);
  if (!body) return false;
  focusBodyStop(body);
  return doc.activeElement === body;
}

/**
 * Tab (`step` 1) or Shift+Tab (-1) at panel level: to the next of the panel's stops, wrapping, never out of the panel.
 * `false` when `from` is not on a panel-level stop.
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

/**
 * Select panel (Ctrl+Shift+Alt+Z): one level out. From the content to the body stop; from a panel-level stop to the
 * frame; from anywhere else to the active panel's frame.
 */
export function selectPanelLevelOut(doc: Document = document): void {
  const active = doc.activeElement;
  const host = active?.closest<HTMLElement>('[data-panel-host]') ?? null;
  const level = panelLevelOf(active);
  if (host !== null && level === null && active !== host) {
    const panelId = host.getAttribute('data-panel-host');
    const body = panelId ? bodyStop(panelId, doc) : null;
    if (body) {
      focusBodyStop(body);
      return;
    }
  }
  const frame =
    (level !== null ? panelFrameOf(level, doc) : host) ??
    doc.querySelector<HTMLElement>('[data-panel-host][data-section-stop="true"]');
  frame?.focus();
}
