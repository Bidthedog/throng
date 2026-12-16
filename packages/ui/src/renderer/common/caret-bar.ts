/**
 * The caret Caret Selection Mode draws in every form of it (`caret-selection.ts`): a bar a few pixels wide in the
 * highlight colour, solid, in front of the panel's content, so the reader can find it at a glance. The engine's own
 * caret is a pixel wide in the theme's caret colour, and a terminal's Select Text showed only a selected cell.
 *
 * The bar is an element of the panel's own, never of its content: a preview's root is editable while the mode is on,
 * so a child there would be text the caret could enter, and an HTML page's root is in its frame's document, where the
 * theme does not reach. So it stands in the panel frame (`[data-panel-host]`), placed from the caret's box in the
 * window, and follows every move, scroll, resize and zoom. It hides while its owner has no focus (a menu, a dialog,
 * another panel) and while the caret is scrolled out of view.
 */

/** A caret's place in its own document's viewport: the line it is on, `x` the edge between two characters. */
export interface CaretBox {
  readonly x: number;
  readonly top: number;
  readonly height: number;
}

export const CARET_BAR_CLASS = 'caret-bar';

export interface CaretBar {
  /** Place the bar again now: the caller's caret moved without an event the bar hears. */
  refresh(): void;
  remove(): void;
}

/**
 * Draw a caret bar for `owner` (the element whose focus means the mode is live), at whatever `locate` says, in its
 * own document's coordinates; `null` hides it.
 */
export function showCaretBar(owner: HTMLElement, locate: () => CaretBox | null): CaretBar {
  const doc = owner.ownerDocument;
  const frame = doc.defaultView?.frameElement ?? null;
  const top = frame?.ownerDocument ?? doc;
  const host = (owner.closest('[data-panel-host]') ?? frame?.closest('[data-panel-host]') ?? top.body) as HTMLElement;
  const bar = top.createElement('div');
  bar.className = CARET_BAR_CLASS;
  bar.setAttribute('aria-hidden', 'true');
  bar.hidden = true;
  host.appendChild(bar);

  const place = (): void => {
    // A frame's document keeps its focused element while the window's focus is elsewhere: the frame must hold it too.
    const focused = owner.contains(doc.activeElement) && (frame === null || top.activeElement === frame);
    const box = focused ? locate() : null;
    const offset = frame === null ? { x: 0, y: 0 } : frameOrigin(frame);
    const clip = visibleArea(owner, frame);
    if (box === null || clip === null) {
      bar.hidden = true;
      return;
    }
    const x = box.x + offset.x;
    const y = box.top + offset.y;
    const middle = y + box.height / 2;
    if (x < clip.left - 1 || x > clip.right + 1 || middle < clip.top || middle > clip.bottom) {
      bar.hidden = true;
      return;
    }
    const origin = host.getBoundingClientRect();
    bar.style.left = `${x - origin.left - host.clientLeft}px`;
    bar.style.top = `${y - origin.top - host.clientTop}px`;
    bar.style.height = `${box.height}px`;
    bar.hidden = false;
  };

  let frameRequest: number | null = null;
  const schedule = (): void => {
    if (frameRequest !== null) return;
    frameRequest = requestAnimationFrame(() => {
      frameRequest = null;
      place();
    });
  };

  const docs = frame === null ? [doc] : [doc, top];
  const winOf = (d: Document): Window | null => d.defaultView;
  for (const d of docs) {
    d.addEventListener('scroll', schedule, true);
    d.addEventListener('focusin', schedule);
    d.addEventListener('focusout', schedule);
    winOf(d)?.addEventListener('resize', schedule);
  }
  doc.addEventListener('selectionchange', schedule);
  const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
  sizes?.observe(owner);
  sizes?.observe(host);
  place();

  return {
    refresh: place,
    remove: () => {
      if (frameRequest !== null) cancelAnimationFrame(frameRequest);
      frameRequest = null;
      for (const d of docs) {
        d.removeEventListener('scroll', schedule, true);
        d.removeEventListener('focusin', schedule);
        d.removeEventListener('focusout', schedule);
        winOf(d)?.removeEventListener('resize', schedule);
      }
      doc.removeEventListener('selectionchange', schedule);
      sizes?.disconnect();
      bar.remove();
    },
  };
}

/** Where a frame's viewport starts in the window that holds it. */
function frameOrigin(frame: Element): { x: number; y: number } {
  const box = frame.getBoundingClientRect();
  return { x: box.left + frame.clientLeft, y: box.top + frame.clientTop };
}

/**
 * The part of the window `owner` shows: its box, cut by every ancestor that clips, and by its frame. Null when none of
 * it shows.
 */
function visibleArea(owner: HTMLElement, frame: Element | null): DOMRect | null {
  const offset = frame === null ? { x: 0, y: 0 } : frameOrigin(frame);
  const own = owner.getBoundingClientRect();
  let left = own.left + offset.x;
  let top = own.top + offset.y;
  let right = own.right + offset.x;
  let bottom = own.bottom + offset.y;
  const cut = (r: DOMRectReadOnly, dx: number, dy: number): void => {
    left = Math.max(left, r.left + dx);
    top = Math.max(top, r.top + dy);
    right = Math.min(right, r.right + dx);
    bottom = Math.min(bottom, r.bottom + dy);
  };
  const view = owner.ownerDocument.defaultView;
  for (let el = owner.parentElement; el !== null; el = el.parentElement) {
    const style = view?.getComputedStyle(el);
    if (style !== undefined && style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    cut(el.getBoundingClientRect(), offset.x, offset.y);
  }
  if (frame !== null) cut(frame.getBoundingClientRect(), 0, 0);
  if (right - left <= 0 || bottom - top <= 0) return null;
  return new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top));
}

/**
 * The caret of the selection in `root`: its moving end, as the engine draws it. A collapsed range in text has a box of
 * no width; at an element's edge it has none, so the neighbouring content's edge stands in.
 */
export function selectionCaret(root: HTMLElement): CaretBox | null {
  const doc = root.ownerDocument;
  const selection = doc.getSelection();
  const node = selection?.focusNode ?? null;
  if (selection === null || node === null || !root.contains(node)) return null;
  const offset = selection.focusOffset;
  const range = doc.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  const at = lineBox(range);
  if (at !== null) return { x: at.left, top: at.top, height: at.height };
  if (node.nodeType === Node.TEXT_NODE) return null;
  const after = node.childNodes[offset];
  const before = node.childNodes[offset - 1];
  const neighbour = (n: ChildNode | undefined, start: boolean): CaretBox | null => {
    if (n === undefined) return null;
    const r = doc.createRange();
    r.selectNodeContents(n);
    const rects = rangeRects(r);
    const edge = start ? rects[0] : rects.at(-1);
    if (edge === undefined) return null;
    return { x: start ? edge.left : edge.right, top: edge.top, height: edge.height };
  };
  const fromNeighbour = neighbour(after, true) ?? neighbour(before, false);
  if (fromNeighbour !== null) return fromNeighbour;
  // An empty element: its own box, a line high.
  const own = (node as Element).getBoundingClientRect?.();
  if (own === undefined || own.height === 0) return null;
  const line = Number.parseFloat(doc.defaultView?.getComputedStyle(node as Element).lineHeight ?? '') || own.height;
  return { x: own.left, top: own.top, height: Math.min(own.height, line) };
}

function rangeRects(range: Range): DOMRect[] {
  return typeof range.getClientRects === 'function' ? [...range.getClientRects()].filter((r) => r.height > 0) : [];
}

function lineBox(range: Range): DOMRect | null {
  return rangeRects(range)[0] ?? null;
}
