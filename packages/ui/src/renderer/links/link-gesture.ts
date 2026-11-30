/**
 * One link gesture for every link in throng (constitution VI, *Every link acts the same*; #755).
 *
 * Terminals, editors, every preview, the About window, notices and sub-workspace windows decide what a click or a
 * key on a link does HERE, so no surface can disagree with another:
 *
 * - **The follow modifier** is Ctrl, Cmd on macOS ({@link followModifierHeld}). No surface tests `ctrlKey || metaKey`
 *   or its own token.
 * - **A plain click** never navigates. It shows the shared plain-click hint (`link-hint-store.ts`), anchored at the
 *   bottom-right of the link's last line box ({@link showPlainClickHint}).
 * - **A modified click** follows the link ({@link linkClick}).
 * - **An external address** (a web page, `mailto:`, an allowlisted protocol) opens through one route
 *   ({@link openExternalLink}), which honours `editor.links.protocolAllowlist` and the refused schemes, and main
 *   re-checks it and asks `confirmations.openExternalLink` (`main/external-url.ts`, `registerLinkUriIpc`).
 *
 * A file link still follows through the surface's own resolver (`link-actions.ts` `followLink` for editors and
 * terminals, the preview's navigate route for a preview), because only the surface knows the base it is read against;
 * those resolvers share `link-actions.ts` and honour the same `editor.openTarget` and `editor.previews` preferences.
 */
import { protocolAllowlistSet } from '@throng/core';
import { chordCandidates, type ChordEventLike } from '../config/chord-key.js';
import { primaryModifierHeld } from '../config/host-modifiers.js';
import { HELD_TITLE, pointerPopupAnchor } from '../common/title-tooltips.js';
import { showLinkHint } from './link-hint-store.js';
import { openWebLink } from './link-actions.js';

/** Whether the follow modifier is held: Ctrl, or Cmd on macOS. The one test every link surface uses. */
export function followModifierHeld(e: { readonly ctrlKey: boolean; readonly metaKey: boolean }): boolean {
  return primaryModifierHeld(e);
}

/**
 * Show the plain-click hint for a link: `text` is FR-168's wording for where the link goes. It sits where the hover
 * popup sits, just below the click `point` (maintainer, 2026-11-30: "the click (unmodified) popover can stay in the
 * same location as the hover popover"), in the window's coordinates. `owner` is the panel that drew the link, so
 * closing it takes the hint with it (`hideLinkHintFor`). `source` is the clicked element: the link's full target is
 * read from the nearest {@link HELD_TITLE} at or above it, so holding the follow modifier turns the warning into
 * `Visit <target>`, as it does over a hovered link (#755). An empty `text` shows nothing.
 */
export function showPlainClickHint(
  text: string,
  point: { readonly x: number; readonly y: number },
  owner?: string,
  source?: Element | null,
): void {
  if (text.length === 0) return;
  const held = heldTargetOf(source);
  showLinkHint({
    text,
    anchor: pointerPopupAnchor(point.x, point.y),
    ...(owner === undefined ? {} : { owner }),
    ...(held === null ? {} : { held }),
  });
}

/** The full target a link carries for the follow modifier: the nearest {@link HELD_TITLE} at or above `el`. */
export function heldTargetOf(el: Element | null | undefined): string | null {
  if (el === null || el === undefined || typeof el.closest !== 'function') return null;
  return el.closest(`[${HELD_TITLE}]`)?.getAttribute(HELD_TITLE) || null;
}

/** What a click on a link does. */
export type LinkClickOutcome = 'followed' | 'hinted';

/**
 * The click rule: with the follow modifier held the link follows; without it the hint shows and nothing navigates.
 * The caller has already ruled out a click that ended a drag or a selection.
 */
export function linkClick(
  e: { readonly ctrlKey: boolean; readonly metaKey: boolean },
  gesture: { follow(): void; hint(): void },
): LinkClickOutcome {
  if (followModifierHeld(e)) {
    gesture.follow();
    return 'followed';
  }
  gesture.hint();
  return 'hinted';
}

/**
 * Whether a key press is the key bound to `preview.followLink` (`bound`, a chord token such as `Ctrl+Enter`), for a
 * surface whose keys never reach the window's dispatcher (an HTML Preview's frame) or that handles a focused link
 * itself (a PDF Preview). `null`: the command is unbound, and no key follows a link.
 */
export function isBoundFollowKey(e: ChordEventLike, bound: string | null): boolean {
  if (bound === null) return false;
  const want = bound.toLowerCase();
  return chordCandidates(e).some((token) => token.toLowerCase() === want);
}

/**
 * Open an external address — a web page, `mailto:`, an allowlisted protocol — through the one route every surface
 * uses. `allowlist` is `editor.links.protocolAllowlist`; main reads its own copy per request and refuses what the
 * user has not allowed, then asks `confirmations.openExternalLink`.
 */
export function openExternalLink(uri: string, allowlist: readonly string[]): void {
  openWebLink(uri, protocolAllowlistSet(allowlist));
}
