/**
 * 074 FR-079 and Constitution 5.5.0 ("one gesture follows a link") for an HTML page's `#fragment` links.
 *
 * The sanitiser hands every other link to the follow route, where a plain click lands on a 204 and Ctrl+click reaches
 * main's window-open guard. A `#fragment` link stays a same-document jump the frame would take on a PLAIN click, and a
 * Ctrl+click asks for `about:srcdoc#…` in a new window, which the guard refuses — so the gesture did nothing and the
 * plain click moved the page. Here, in the frame's own (same-origin) document: a plain click on one moves nothing, and
 * Ctrl+click or Ctrl+Enter (Cmd on macOS) scrolls the page to its target.
 *
 * Also the menu over a link (T075): a right-click on any link in the page opens the panel's link menu — Open Link and
 * Copy Link to Clipboard — as a right-click on a link does in every other preview.
 *
 * And the link popup (#755, 045 FR-167, 044 FR-118): the link under the pointer or holding keyboard focus in
 * the page names its target, as a link in a Markdown preview does.
 */
import { classifyPreviewLink, logExpected, type PreviewLink } from '@throng/core';

import { isBoundFollowKey, linkClick, showPlainClickHint } from '../../../links/link-gesture.js';
import { trackInputModality } from '../../../common/input-modality.js';
import { dismissTransientUi } from '../../../common/hover-popup.js';
import { TARGET_ATTRIBUTE, linkOf } from '../../link-dom.js';
import { framePointToClient } from './frame-input.js';

/** The link with an `href` an event landed on (a `#fragment` or a follow-route link), or `null`. */
function followableLinkOf(target: EventTarget | null): Element | null {
  const el = target as Element | null;
  if (el === null || typeof el.closest !== 'function') return null;
  return el.closest('a[href], area[href]');
}

/**
 * The element a fragment names: an id first, then a named anchor; the top of the page for `#` and `#top`. `true`
 * when it named something to scroll to.
 */
export function scrollToFragment(doc: Document, href: string): boolean {
  let name = href.trim().slice(1);
  try {
    name = decodeURIComponent(name);
  } catch (error) {
    logExpected('frame-fragments: decode a fragment', 'a page may carry a malformed percent escape; it names its own text', error);
  }
  const target = name === '' ? null : (doc.getElementById(name) ?? doc.getElementsByName(name)[0] ?? null);
  if (target !== null) {
    target.scrollIntoView({ block: 'start' });
    return true;
  }
  if (name === '' || name.toLowerCase() === 'top') {
    doc.defaultView?.scrollTo(0, 0);
    return true;
  }
  return false;
}

/** What the page's links need from the panel: the shared gesture's follow, its hint, and the bound follow key. */
export interface FrameLinkGesture {
  /** The panel the frame belongs to: the plain-click hint is its, so closing the panel takes the hint. */
  readonly panelId: string;
  /** Follow a link the page drew, as every preview follows one (`PreviewBodyProps.onFollow`). */
  follow(link: PreviewLink): void;
  /** FR-168's words for where a link goes, for the plain-click hint. */
  hintText(link: PreviewLink): string;
  /** The key bound to `preview.followLink`, as a chord token (`Ctrl+Enter`), or `null` while unbound. */
  followKey(): string | null;
}

/**
 * Listen in the frame's current document; the returned function removes the listeners.
 *
 * Constitution VI, *Every link acts the same*: the page's links take the shared gesture (`links/link-gesture.ts`). A
 * plain click navigates nothing and shows the plain-click hint; Ctrl+click (Cmd on macOS) or the key bound to
 * `preview.followLink` on a focused link follows it. A `#fragment` link follows by scrolling the page here; any other
 * goes to the panel. The click is always prevented, so the frame never takes Chromium's own route for it.
 */
export function listenToFrameFragments(doc: Document, frame?: HTMLIFrameElement, gesture?: FrameLinkGesture): () => void {
  const follow = (anchor: Element, link: PreviewLink | null): void => {
    const href = anchor.getAttribute('href') ?? '';
    if (href.trim().startsWith('#')) scrollToFragment(doc, href);
    else if (link !== null) gesture?.follow(link);
  };
  const onClick = (e: MouseEvent): void => {
    const anchor = followableLinkOf(e.target);
    if (anchor === null) return;
    e.preventDefault();
    const link = linkOf(anchor);
    linkClick(e, {
      follow: () => follow(anchor, link),
      hint: () => {
        if (gesture === undefined || link === null || frame === undefined) return;
        if ((doc.getSelection()?.toString() ?? '') !== '') return; // the click ended a selection
        const at = framePointToClient(frame, e.clientX, e.clientY);
        // The page's coordinates are the frame's; the popover is drawn in the window's.
        showPlainClickHint(gesture.hintText(link), at, gesture.panelId, anchor);
      },
    });
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    const anchor = followableLinkOf(e.target);
    if (anchor === null) return;
    if (e.key === 'Enter') e.preventDefault(); // a plain Enter on a link navigates nothing
    const bound = gesture?.followKey() ?? null;
    if (!isBoundFollowKey(e, bound)) return;
    follow(anchor, linkOf(anchor));
  };
  // A press in the page is a press anywhere (maintainer, 2026-11-30): it hides the hover popup, and closes a context
  // menu, whose own outside-press listener is on the window and never hears the frame's.
  const onPointerDown = (): void => dismissTransientUi({ menus: true });
  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('keydown', onKeyDown, true);
  return () => {
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('click', onClick, true);
    doc.removeEventListener('keydown', onKeyDown, true);
  };
}

/** The link as the page wrote it: a follow-route href gives back its `href` parameter; a `#fragment` stays one. */
function writtenHref(href: string): string | null {
  const value = href.trim();
  if (value.startsWith('#')) return value;
  if (!value.startsWith('throng-preview://follow/')) return null;
  try {
    return new URL(value).searchParams.get('href');
  } catch (error) {
    logExpected('frame-fragments: read a follow link', 'the sanitiser writes every follow link; a malformed one names nothing', error);
    return null;
  }
}

/**
 * Constitution VI, FR-079, FR-085a — a right-click on a link in the frame's document reports it through `report` (the
 * panel's link menu) instead of the body menu. Listened for on the frame's WINDOW in the capture phase, so it runs
 * before the document's own handler that hands every other right-click to the panel's body menu. A right-click over a
 * selection keeps the body menu: that menu copies it. The returned function removes the listener.
 */
export function listenToFrameLinkMenu(
  frame: HTMLIFrameElement,
  doc: Document,
  where: { docPath: string; projectRoot: string },
  report: (link: PreviewLink, point: { x: number; y: number }) => void,
): () => void {
  const view = doc.defaultView;
  if (view === null) return () => undefined;
  const onContextMenu = (e: MouseEvent): void => {
    const el = e.target as Element | null;
    const anchor = el !== null && typeof el.closest === 'function' ? el.closest('a[href], area[href]') : null;
    if (anchor === null || (doc.getSelection()?.toString() ?? '') !== '') return;
    const written = writtenHref(anchor.getAttribute('href') ?? '');
    if (written === null) return;
    const link: PreviewLink = written.startsWith('#')
      ? { kind: 'heading', fragment: written.slice(1) }
      : classifyPreviewLink(written, where);
    e.preventDefault();
    e.stopPropagation();
    report(link, framePointToClient(frame, e.clientX, e.clientY));
  };
  view.addEventListener('contextmenu', onContextMenu, true);
  return () => view.removeEventListener('contextmenu', onContextMenu, true);
}

/** The link in the page an event landed on that the sanitiser marked with a target, or `null`. */
function targetLinkOf(target: EventTarget | null): Element | null {
  const el = target as Element | null;
  if (el === null || typeof el.closest !== 'function') return null;
  return el.closest(`[${TARGET_ATTRIBUTE}]`);
}

/** Reports a link's target for the link popup, as `PreviewBodyProps.onLinkTarget` takes it. */
export type FrameLinkTargetReport = (source: 'hover' | 'focus', target: string | null) => void;

export interface FrameLinkTargets {
  /** Removes the listeners. */
  stop(): void;
  /**
   * After the page was redrawn in place: a hovered link the draw removed is no longer hovered, and the focused link
   * is whatever now holds focus (a removed one sent no blur).
   */
  refresh(): void;
}

/**
 * #755, 045 FR-167, 044 FR-118 — the link under the pointer (`'hover'`) and the one holding keyboard focus (`'focus'`)
 * in the frame's document, reported by the target the sanitiser marked it with (`TARGET_ATTRIBUTE`). Moving between two
 * elements of the same link is not leaving it; leaving the link or the frame clears. A focus a click gave the link is
 * the pointer's (`trackInputModality`), so it reports nothing and the popup fades when the pointer leaves.
 */
export function listenToFrameLinkTargets(doc: Document, report: FrameLinkTargetReport): FrameLinkTargets {
  const modality = trackInputModality(doc);
  const keyboardLink = (el: EventTarget | null): Element | null => (modality.pointer() ? null : targetLinkOf(el));
  let hovered: Element | null = null;
  const onOver = (e: PointerEvent): void => {
    hovered = targetLinkOf(e.target);
    report('hover', hovered?.getAttribute(TARGET_ATTRIBUTE) ?? null);
  };
  const onOut = (e: PointerEvent): void => {
    const from = targetLinkOf(e.target);
    if (from === null || targetLinkOf(e.relatedTarget) === from) return;
    hovered = null;
    report('hover', null);
  };
  const onFocusIn = (e: FocusEvent): void => {
    const link = keyboardLink(e.target);
    if (link !== null) report('focus', link.getAttribute(TARGET_ATTRIBUTE));
  };
  const onFocusOut = (e: FocusEvent): void => {
    if (targetLinkOf(e.target) !== null) report('focus', null);
  };
  doc.addEventListener('pointerover', onOver, true);
  doc.addEventListener('pointerout', onOut, true);
  doc.addEventListener('focusin', onFocusIn, true);
  doc.addEventListener('focusout', onFocusOut, true);
  return {
    stop: () => {
      modality.stop();
      doc.removeEventListener('pointerover', onOver, true);
      doc.removeEventListener('pointerout', onOut, true);
      doc.removeEventListener('focusin', onFocusIn, true);
      doc.removeEventListener('focusout', onFocusOut, true);
    },
    refresh: () => {
      if (hovered !== null && !hovered.isConnected) {
        hovered = null;
        report('hover', null);
      }
      report('focus', keyboardLink(doc.activeElement)?.getAttribute(TARGET_ATTRIBUTE) ?? null);
    },
  };
}
