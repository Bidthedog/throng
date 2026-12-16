/**
 * Every `title` in the app, drawn as the app's own popup (constitution v6.7.0, "One popup style").
 *
 * The OS draws a native `title` tooltip in its own face, size and colours, unlike every popover throng draws — and no
 * stylesheet can reach it. So the window takes the job over: while the pointer rests on an element with a `title`, the
 * attribute is moved aside (to `data-throng-title`) so the OS has nothing to draw, and after the native delay the text
 * is shown in the shared popup style. When the pointer leaves, the attribute goes straight back. Nothing renders a
 * `title` differently: components keep writing the attribute they always wrote, and keep their accessible description
 * everywhere except under the resting pointer.
 *
 * - A press, a key (other than the follow modifier, #755), a wheel or scroll, or the window losing focus hides it, as
 *   the OS's does. After a press the title stays aside, and the tooltip stays down, until the pointer leaves that
 *   element — a click is not a request to read its label, and the OS must not draw the title under the pointer that
 *   just pressed it.
 * - While a title is aside its element keeps an EMPTY `title`, never none: the OS takes the nearest element that has
 *   the attribute, so removing it would hand the OS an ancestor's title to draw beside this one (a project row's path
 *   inside its "Double-click to rename" button, a panel header's icons inside the header that names the panel).
 *
 * ══ A TITLE ITS OWNER CHANGES UNDER A RESTING POINTER ══
 *
 * The terminal has no element per link, so it writes the hovered link's target into its host's `title` and blanks it
 * (`''`) when the pointer leaves the link — the same element, under a pointer that never left it. Three rules follow,
 * and each was a reported defect before it was a rule:
 *
 * - **The owner blanking it hides the tooltip at once.** Only this module's own writes are ignored, and they are told
 *   apart by being swallowed as they are made (`write`), not by their value: the owner's `''` and ours are the same
 *   string, and reading them as one left a link's tooltip up after the pointer had left the link.
 * - **New text is a new request.** It arms the delay as a fresh rest would, and it ends a press: the press was on the
 *   link that was there, and the next one is a different label. (A click to focus the terminal used to silence every
 *   link in it until the pointer left the whole terminal — so links read reliably only while throng was unfocused.)
 * - **A title written onto the element under the pointer is noticed without a move.** xterm finds a link
 *   asynchronously after the move that reached it, so the pointer has usually stopped by the time the title exists.
 *
 * ══ WHAT THE OS ALSO DRAWS (#718) ══
 *
 * - **An SVG element's `<title>` child.** The OS reads it and ignores an SVG `title` attribute. While an SVG element is
 *   under the pointer an empty `<title>` stands in for its own (the same node goes back on leaving), so the OS has
 *   nothing to draw and cannot fall back to an HTML ancestor's title. Mermaid output and inline SVG carry them; a
 *   component drawing SVG writes a `title` attribute, as any other does.
 * - **A same-origin frame's document** — an HTML Preview's page — which the window's listeners never see.
 *   `installFrameTitleTooltips` takes it over, drawn by this window's popup.
 *
 * ══ A LINK'S TARGET WHILE THE FOLLOW MODIFIER IS HELD (#755) ══
 *
 * A link's `title` says how to follow it (`Ctrl+Click/Ctrl+Enter to follow (external)`), and its `HELD_TITLE`
 * attribute carries its full target. While the follow modifier is down (Ctrl, Cmd on macOS: `primaryModifierHeld`, the
 * test every link surface follows on) the popup shows the target in place of the title; letting go brings the title
 * back. Four rules:
 *
 * - **The modifier swaps the text in place.** Its own press and release do not hide the tooltip, as every other key
 *   does: the user is reaching for the click the tooltip just named.
 * - **Held before the pointer arrives counts.** Every pointer and key event carries the modifier's state, so a link
 *   reached with Ctrl already down opens on its target, and a release missed while the window was away is corrected by
 *   the next move.
 * - **One held state per window, shared with its frames.** A key reaches only the focused document, so a press made
 *   while focus sits in the window must still swap a tooltip drawn for an HTML Preview's frame, and the reverse.
 * - **Both attributes are read when the text is shown or swapped, never cached.** The terminal rewrites its host's
 *   `title` and `HELD_TITLE` together as the pointer crosses links, so the observer watches both, and a held target
 *   rewritten under a visible tooltip is shown at once.
 *
 * `HELD_TITLE` is not a `title`: the OS never draws it, so it stays on the element and needs no moving aside. An element
 * without a `title` gets no tooltip, held or not. The popup wraps a long target (`.title-tooltip` in `theme.css`).
 *
 * One host per window, mounted at the renderer entry every window kind shares (`window-popups.tsx`).
 */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { primaryModifierHeld, primaryModifierKey } from '../config/host-modifiers.js';
import { placeHover } from './hover-placement.js';
import { claimHoverPopup, hoverPopupsPaused } from './hover-popup.js';
import { installLinkHintDismissals, useLinkHint } from '../links/link-hint-store.js';

/** How long the pointer rests before the tooltip shows — the OS's own delay. */
export const TITLE_TOOLTIP_DELAY_MS = 500;
/** Where a hovered element's `title` waits while the app draws it. */
export const MOVED_TITLE = 'data-throng-title';
/** #755 — what the tooltip shows in place of the `title` while the follow modifier is held: a link's full target. */
export const HELD_TITLE = 'data-throng-title-held';
/** #755 — the words the tooltip shows for a held target: "Visit <path or URL>". */
export function heldTitleText(target: string): string {
  return `Visit ${target}`;
}
/** The tooltip sits this far below the pointer, clear of the cursor's own glyph. */
const BELOW_POINTER = 18;

/**
 * Where the link popover sits for a pointer at (`x`, `y`) in window coordinates: just below it, flipped above it at the
 * window's foot by the one positioner. The hover popup and the plain-click warning both sit here (#755).
 */
export function pointerPopupAnchor(x: number, y: number): { left: number; top: number; right: number; bottom: number } {
  return { left: x, top: y - BELOW_POINTER, right: x, bottom: y + BELOW_POINTER };
}

/**
 * The lowest point of this window the popover can be seen above, or null for the window's foot. The Help window lays
 * the guide's view over everything below its toolbar, so a popover drawn there sits under the guide, out of sight; its
 * document sets the toolbar's bottom edge here (MT-02, #442).
 */
let visibleBottom: number | null = null;

export function setPopoverVisibleBottom(bottom: number | null): void {
  visibleBottom = bottom;
}

interface Shown {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

let shown: Shown | null = null;
const listeners = new Set<() => void>();
/** The tooltip's hold on the one hover popup slot (`hover-popup.ts`), while it is up. */
let releaseSlot: (() => void) | null = null;

function notify(): void {
  for (const listener of listeners) listener();
}

function publish(next: Shown | null): void {
  if (next !== null && releaseSlot === null) {
    // Showing takes the slot from any other hover popup; another popup taking it hides this one.
    releaseSlot = claimHoverPopup(() => {
      releaseSlot = null;
      shown = null;
      notify();
    });
  } else if (next === null && releaseSlot !== null) {
    releaseSlot();
    releaseSlot = null;
  }
  shown = next;
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): Shown | null {
  return shown;
}

/** #755 — whether the follow modifier is down, shared by the window's document and its frames'. */
let followHeld = false;
/** Each installed document's swap, run when `followHeld` changes. */
const heldWatchers = new Set<() => void>();

function setFollowHeld(next: boolean): void {
  if (next === followHeld) return;
  followHeld = next;
  for (const watcher of heldWatchers) watcher();
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/*
 * Realm-free tests: a frame's nodes are not `instanceof` this window's `Node` or `Element` (#718).
 */
function asNode(target: EventTarget | null): Node | null {
  return target !== null && typeof (target as Partial<Node>).nodeType === 'number' ? (target as Node) : null;
}

function asElement(target: EventTarget | null): Element | null {
  const node = asNode(target);
  return node !== null && node.nodeType === 1 ? (node as Element) : null;
}

function isSvg(el: Element): boolean {
  return el.namespaceURI === SVG_NS;
}

/** An SVG element's first `<title>` child — what the OS draws for it (it ignores an SVG `title` attribute). */
function svgTitleChild(el: Element): Element | null {
  for (const child of el.children) if (child.namespaceURI === SVG_NS && child.localName === 'title') return child;
  return null;
}

/**
 * The nearest element from `start` up whose title is (or is being) drawn: `current` itself, or one with a `title` —
 * the OS's own rule, under which the nearest element that HAS the attribute decides, and an empty one means "no
 * tooltip here" rather than "ask my ancestors" (the attention mark relies on it, FR-097). An SVG element's title is
 * also its `<title>` child (#718): Mermaid output and an HTML page's inline SVG carry them.
 */
function titledAncestor(start: EventTarget | null, current: Element | null): Element | null {
  let node = asElement(start);
  while (node !== null) {
    if (node === current) return node;
    const title = node.getAttribute('title');
    if (title !== null) return title.trim() === '' ? null : node;
    const child = isSvg(node) ? svgTitleChild(node) : null;
    if (child !== null) return (child.textContent ?? '').trim() === '' ? null : node;
    node = node.parentElement;
  }
  return null;
}

/**
 * Take over `title` tooltips in `doc`. Returns the uninstall. `show`/`hide` default to this module's host; tests pass
 * their own.
 */
export function installTitleTooltips(
  doc: Document = document,
  delayMs: number = TITLE_TOOLTIP_DELAY_MS,
  show: (text: string, x: number, y: number) => void = (text, x, y) => publish({ text, x, y }),
  hide: () => void = () => {
    if (shown !== null) publish(null);
  },
): () => void {
  const view = doc.defaultView;
  /** The element whose title is moved aside now. */
  let current: Element | null = null;
  /** Whether `current`'s owner REMOVED its title while it was aside, rather than blanking it. */
  let removedByOwner = false;
  /** An element pressed while hovered: left alone until the pointer leaves it, or its owner retitles it. */
  let pressed: Element | null = null;
  /** The element under the pointer, for a title written there without a move. */
  let under: Element | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pointer = { x: 0, y: 0 };
  let visible = false;
  /** Whether `current`'s text came from its SVG `<title>` child, so it has no `title` attribute to put back. */
  let fromChild = false;
  /**
   * #718 — an SVG `current` with an empty `<title>` standing in for its own: the OS reads an SVG element's first
   * `<title>` child and ignores the attribute, and an empty one stops it falling back to an ancestor's.
   */
  let shield: { el: Element; placeholder: Element; original: Element | null } | null = null;

  const raiseShield = (el: Element, original: Element | null): void => {
    const placeholder = (el.ownerDocument ?? doc).createElementNS(SVG_NS, 'title');
    if (original !== null) el.replaceChild(placeholder, original);
    else el.insertBefore(placeholder, el.firstChild);
    shield = { el, placeholder, original };
  };

  const lowerShield = (): void => {
    if (shield === null) return;
    const { el, placeholder, original } = shield;
    shield = null;
    if (placeholder.parentNode === el && original !== null) el.replaceChild(original, placeholder);
    else placeholder.remove();
  };

  const stopTimer = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };

  const conceal = (): void => {
    stopTimer();
    if (visible) hide();
    visible = false;
  };

  /** What `el` shows now: "Visit <target>" while the modifier is down and it has a held target, else its title. */
  const textFor = (el: Element): string => {
    const title = el.getAttribute(MOVED_TITLE) ?? '';
    if (title === '' || !followHeld) return title;
    const held = el.getAttribute(HELD_TITLE);
    return held ? heldTitleText(held) : title;
  };

  const arm = (): void => {
    stopTimer();
    timer = setTimeout(() => {
      timer = undefined;
      if (current === null || !current.isConnected) return;
      const now = textFor(current);
      if (!now) return;
      visible = true;
      show(now, pointer.x, pointer.y + BELOW_POINTER);
    }, delayMs);
  };

  /** #755 — the modifier went down or up, or the held target changed: swap the visible text in place. */
  const swap = (): void => {
    if (!visible || current === null) return;
    const now = textFor(current);
    if (now) show(now, pointer.x, pointer.y + BELOW_POINTER);
  };
  heldWatchers.add(swap);

  /** The owner wrote `current`'s title while it was aside. */
  const rewritten = (el: Element): void => {
    const text = el.getAttribute('title');
    if (text === null || text === '') {
      // Taken away or blanked: nothing to show, so the tooltip goes now.
      removedByOwner = text === null;
      if (text === null) write(el, () => el.setAttribute('title', ''));
      el.setAttribute(MOVED_TITLE, '');
      conceal();
      return;
    }
    removedByOwner = false;
    fromChild = false;
    const previous = el.getAttribute(MOVED_TITLE);
    write(el, () => el.setAttribute('title', ''));
    el.setAttribute(MOVED_TITLE, text);
    if (visible) {
      show(textFor(el), pointer.x, pointer.y + BELOW_POINTER);
      return;
    }
    if (text === previous) return; // the same label restated — a repaint, not a new request
    if (pressed === el) pressed = null;
    if (pressed === null) arm();
  };

  /** Re-judge the element under a pointer that has not moved — as a move to the same point would. */
  const reconsider = (): void => {
    if (under === null || !under.isConnected) return;
    if (pressed !== null && pressed.contains(under)) return;
    const target = titledAncestor(under, current);
    if (target === current) return;
    release();
    if (target !== null) take(target);
  };

  const handle = (records: readonly MutationRecord[]): void => {
    let currentChanged = false;
    let heldChanged = false;
    let nearPointer = false;
    for (const record of records) {
      if (record.attributeName === HELD_TITLE) {
        if (record.target === current) heldChanged = true;
      } else if (record.target === current) currentChanged = true;
      else if (under !== null && record.target.contains(under)) nearPointer = true;
    }
    if (currentChanged && current !== null) rewritten(current);
    else if (heldChanged && followHeld) swap();
    if (nearPointer) reconsider();
  };

  // Every `title` in the document: the owner's writes are what this listens for, so this module's own are swallowed.
  const observer = new (view?.MutationObserver ?? MutationObserver)(handle);

  /**
   * Make one of this module's own writes to `el`, which the observer must not mistake for the owner's. The owner's
   * records still pending for `el` go too: the caller read `el`'s title as it stands, so they are already acted on,
   * and replayed after the write they would read this module's blank as the owner's.
   */
  function write(el: Element, change: () => void): void {
    const pending = observer.takeRecords().filter((record) => record.target !== el);
    change();
    observer.takeRecords();
    if (pending.length > 0) handle(pending);
  }

  /** Put the moved title back, and take the tooltip down. */
  function release(): void {
    conceal();
    if (current === null) return;
    const el = current;
    const text = el.getAttribute(MOVED_TITLE);
    const removed = removedByOwner;
    const childOnly = fromChild;
    current = null;
    removedByOwner = false;
    fromChild = false;
    write(el, () => {
      el.removeAttribute(MOVED_TITLE);
      if (childOnly) return; // the text lives in the SVG `<title>`, which the shield gives back
      // Our blank goes; a title the owner blanked stays blank, and one it took away stays away.
      if (text) el.setAttribute('title', text);
      else if (removed) el.removeAttribute('title');
      else el.setAttribute('title', '');
    });
    lowerShield();
  }

  function take(el: Element): void {
    const attribute = el.getAttribute('title');
    const child = isSvg(el) ? svgTitleChild(el) : null;
    const text = attribute ?? child?.textContent ?? '';
    current = el;
    removedByOwner = false;
    fromChild = attribute === null;
    write(el, () => {
      el.setAttribute(MOVED_TITLE, text);
      // EMPTY, not removed: removing it would hand the OS the nearest ancestor's title to draw instead.
      if (attribute !== null) el.setAttribute('title', '');
    });
    if (isSvg(el)) raiseShield(el, child);
    arm();
  }

  const onMove = (event: Event): void => {
    const e = event as PointerEvent;
    pointer = { x: e.clientX, y: e.clientY };
    under = asElement(e.target);
    setFollowHeld(primaryModifierHeld(e));
    if (pressed !== null) {
      if (pressed.contains(asNode(e.target))) return;
      pressed = null;
    }
    // 083 FR-019 — no tooltip arms while keyboard navigation or a switch has hover popups paused.
    if (hoverPopupsPaused()) {
      if (current !== null) release();
      return;
    }
    const target = titledAncestor(e.target, current);
    if (target === current) return;
    release();
    if (target !== null) take(target);
  };

  const onOut = (event: Event): void => {
    const related = (event as PointerEvent).relatedTarget;
    const inside = (el: Element | null): boolean => el !== null && el.contains(asNode(related));
    if (related === null) under = null;
    if (!inside(pressed)) pressed = null;
    if (current !== null && !inside(current)) release();
  };

  // The title stays aside until the pointer leaves: put back under a resting pointer, the OS would draw it.
  const onPress = (): void => {
    if (current === null) return;
    pressed = current;
    conceal();
  };

  /**
   * #755 — over a link (an element with a `HELD_TITLE`), the follow modifier's own press or release swaps the text.
   * Any other key, and the modifier over anything else, hides the tooltip as before.
   */
  const onKey = (event: Event): void => {
    const e = event as KeyboardEvent;
    const own = e.key === primaryModifierKey();
    setFollowHeld(own ? e.type === 'keydown' : primaryModifierHeld(e));
    const swaps = own && current !== null && current.hasAttribute(HELD_TITLE);
    if (e.type === 'keydown' && !swaps) conceal();
  };

  const onBlur = (): void => {
    release();
    setFollowHeld(false); // its release may land in another window; the next pointer event says how it stands
  };

  const root = doc.documentElement ?? doc;
  observer.observe(root, { attributes: true, attributeFilter: ['title', HELD_TITLE], subtree: true });
  doc.addEventListener('pointerover', onMove, true);
  doc.addEventListener('pointermove', onMove, true);
  doc.addEventListener('pointerout', onOut, true);
  doc.addEventListener('pointerdown', onPress, true);
  doc.addEventListener('keydown', onKey, true);
  doc.addEventListener('keyup', onKey, true);
  doc.addEventListener('wheel', conceal, { capture: true, passive: true });
  doc.addEventListener('scroll', conceal, true);
  view?.addEventListener('blur', onBlur);
  return () => {
    release();
    observer.disconnect();
    heldWatchers.delete(swap);
    if (heldWatchers.size === 0) followHeld = false;
    doc.removeEventListener('pointerover', onMove, true);
    doc.removeEventListener('pointermove', onMove, true);
    doc.removeEventListener('pointerout', onOut, true);
    doc.removeEventListener('pointerdown', onPress, true);
    doc.removeEventListener('keydown', onKey, true);
    doc.removeEventListener('keyup', onKey, true);
    doc.removeEventListener('wheel', conceal, true);
    doc.removeEventListener('scroll', conceal, true);
    view?.removeEventListener('blur', onBlur);
  };
}

/**
 * #718 — take over the titles in a same-origin frame's document (an HTML Preview's page), drawn by this window's
 * popup. The frame's pointer coordinates are its own, so `toWindow` maps a point in the frame's viewport into the
 * window's (the HTML body's `framePointToClient`, which knows how the panel's zoom scales the frame). Returns the
 * uninstall; a new document (the frame reloaded) needs installing again.
 */
export function installFrameTitleTooltips(doc: Document, toWindow: (x: number, y: number) => { x: number; y: number }): () => void {
  return installTitleTooltips(doc, TITLE_TOOLTIP_DELAY_MS, (text, x, y) => {
    const at = toWindow(x, y - BELOW_POINTER);
    publish({ text, x: at.x, y: at.y + BELOW_POINTER });
  });
}

function subscribeHeld(listener: () => void): () => void {
  heldWatchers.add(listener);
  return () => {
    heldWatchers.delete(listener);
  };
}

function heldSnapshot(): boolean {
  return followHeld;
}

/** What the link popover draws now: its words, and the rectangle it is anchored to. */
interface PopoverView {
  readonly kind: 'title' | 'hint';
  readonly text: string;
  readonly anchor: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
}

/**
 * THE link popover (#755, maintainer 2026-11-30: "These three popovers should be the same popover and respond
 * depending on what action the user is taking"). One element in every window, drawn in the shared popup style, whose
 * words follow what the user is doing:
 *
 * | The user | The popover shows | From |
 * |---|---|---|
 * | rests the pointer on a link (or any titled element) | how to follow it: `Ctrl+Click/Ctrl+Enter to follow (…)` | the element's `title`, via this module's title layer |
 * | clicks a link without the modifier | the plain-click warning: `Ctrl+Click to open in …` (045 FR-165) | `links/link-hint-store.ts` (`showPlainClickHint`) |
 * | holds Ctrl (Cmd on macOS) over either | `Visit <target>` | the link's {@link HELD_TITLE}, or the hint's `held` |
 *
 * The warning takes precedence over a hover tooltip while it is up; letting go of the modifier brings back what the
 * modifier replaced. A hover popup is anchored below the pointer, the warning at the link's bottom-right corner, and
 * both are kept on screen by the one positioner (`clampToViewport`).
 */
export function TitleTooltipHost(): ReactElement | null {
  const tip = useSyncExternalStore(subscribe, snapshot, snapshot);
  const hint = useLinkHint();
  const held = useSyncExternalStore(subscribeHeld, heldSnapshot, heldSnapshot);
  const box = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<{ key: string; spot: { left: number; top: number } | null } | null>(null);
  /** Bumped by a `resize`, to re-place the popover against the new viewport (FR-165c). */
  const [viewportGeneration, setViewportGeneration] = useState(0);

  // FR-165d — what hides the warning; and the follow modifier, tracked here as well as by the title layer, so a
  // window whose layer is not installed (a test, a bare host) still swaps the warning for the target.
  useEffect(() => {
    const stopHint = installLinkHintDismissals(window);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === primaryModifierKey()) setFollowHeld(e.type === 'keydown');
    };
    const onResize = (): void => setViewportGeneration((n) => n + 1);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('resize', onResize);
    return () => {
      stopHint();
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const view: PopoverView | null =
    hint !== null
      ? { kind: 'hint', text: held && hint.held ? heldTitleText(hint.held) : hint.text, anchor: hint.anchor }
      : tip !== null
        ? { kind: 'title', text: tip.text, anchor: pointerPopupAnchor(tip.x, tip.y - BELOW_POINTER) }
        : null;
  const key = view === null ? '' : `${view.kind}|${view.text}|${view.anchor.left},${view.anchor.top},${view.anchor.right},${view.anchor.bottom}|${viewportGeneration}`;

  useLayoutEffect(() => {
    const el = box.current;
    if (view === null || el === null) return;
    // #757: where it fits whole, or not shown at all (`spot` null).
    const pos = placeHover(
      view.anchor,
      { width: el.offsetWidth, height: el.offsetHeight },
      { width: window.innerWidth, height: visibleBottom === null ? window.innerHeight : Math.min(window.innerHeight, visibleBottom) },
    );
    setPlaced({ key, spot: pos === null ? null : { left: pos.left, top: pos.top } });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names everything the placement reads
  }, [key]);

  if (view === null) return null;
  const at = placed?.key === key ? placed : null;
  return createPortal(
    <div
      ref={box}
      className={view.kind === 'hint' ? 'throng-popup link-hint title-tooltip' : 'throng-popup title-tooltip'}
      role="tooltip"
      data-testid={view.kind === 'hint' ? 'link-hint' : 'title-tooltip'}
      style={
        at?.spot
          ? { left: `${at.spot.left}px`, top: `${at.spot.top}px`, width: 'max-content', visibility: 'visible' }
          : // #757: measured at its natural size — at the origin, sized to its content — never at the anchor, where a box near
            // the right edge shrink-to-fits to the room left of it and "fits" squashed.
            { left: 0, top: 0, width: 'max-content', visibility: 'hidden' }
      }
    >
      {view.text}
    </div>,
    document.body,
  );
}
