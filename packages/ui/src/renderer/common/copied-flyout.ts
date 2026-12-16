import './copied-flyout.css';

/** How long the flyout stands, rising and fading, before it is removed. Matches the animation in the stylesheet. */
export const COPIED_FLYOUT_MS = 1100;
/** The space between the flyout and its button. */
const GAP_PX = 6;
/** The nearest the flyout comes to the window's edge. */
const EDGE_PX = 4;

/**
 * "Copied to clipboard", shown centred above the Copy button that copied, then fading out as it rises. Clicked or
 * pressed with Enter, the button is the anchor either way. It sits on the document body so no card or banner clips
 * it, flips below the button where there is no room above, and is clamped to the window's width. It takes no pointer
 * and no focus, and a screen reader hears it once through its status role.
 *
 * A copy with no button (Caret Selection Mode's copy keys) gives the place it stands over as a rectangle in the window's
 * coordinates instead: where the selection ended (`caretCopyAnchor` in `caret-selection.ts`).
 */
export function showCopiedFlyout(anchor: Element | DOMRectReadOnly | null): void {
  let rect: DOMRectReadOnly;
  if (anchor instanceof HTMLElement) {
    if (!anchor.isConnected) return;
    rect = anchor.getBoundingClientRect();
  } else if (anchor !== null && typeof (anchor as { bottom?: unknown }).bottom === 'number') rect = anchor as DOMRectReadOnly;
  else return;
  const flyout = document.createElement('div');
  flyout.className = 'copied-flyout';
  flyout.setAttribute('role', 'status');
  flyout.setAttribute('data-testid', 'copied-flyout');
  flyout.textContent = 'Copied to clipboard';
  document.body.appendChild(flyout);

  const width = flyout.offsetWidth;
  const height = flyout.offsetHeight;
  const above = rect.top - height - GAP_PX;
  const below = above < EDGE_PX;
  const top = below ? rect.bottom + GAP_PX : above;
  const centred = rect.left + rect.width / 2 - width / 2;
  const left = Math.max(EDGE_PX, Math.min(centred, window.innerWidth - width - EDGE_PX));
  flyout.style.top = `${Math.round(top)}px`;
  flyout.style.left = `${Math.round(left)}px`;
  if (below) flyout.classList.add('copied-flyout--below');

  window.setTimeout(() => flyout.remove(), COPIED_FLYOUT_MS);
}
