/**
 * 082 FR-176 — a dialog or panel that opens inside a window expands from the control that opened it.
 *
 * Two parts, shared by the modal and the in-window Preferences panel:
 *
 * - A recorder that remembers the control the user last pressed (a pointer press, or Enter or Space on a focused
 *   control) for a moment, so a dialog opened by it can find its origin without every open call carrying the element
 *   through. A dialog opened with no recent press (the program dialog at start) has no origin and appears as it did.
 * - `expandFrom`, which sets the element's transform-origin to that control's centre and plays one short scale and fade
 *   in. It does nothing without an origin, and nothing when the system asks for reduced motion.
 *
 * A separate OS window is not part of this: under native Wayland an app cannot place or animate its own window.
 */

/** How long a press stays "the thing that opened this": a click to its dialog is well inside it. */
const FRESH_MS = 800;

let last: { rect: DOMRect; at: number } | null = null;

const INTERACTIVE = 'button, a[href], [role="menuitem"], [role="button"], summary, [role="tab"]';

function record(target: EventTarget | null): void {
  const el = target instanceof Element ? target.closest(INTERACTIVE) : null;
  if (!el) return;
  last = { rect: el.getBoundingClientRect(), at: performance.now() };
}

let installed = false;
/** Starts remembering presses. Idempotent; the first Modal calls it. */
export function installTriggerRecorder(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('pointerdown', (e) => record(e.target), true);
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' || e.key === ' ') record(e.target);
    },
    true,
  );
}

/** The control pressed just now, once: a second dialog opened from the same press does not reuse it. */
export function takeRecentTrigger(): DOMRect | null {
  const found = last && performance.now() - last.at <= FRESH_MS ? last.rect : null;
  last = null;
  return found;
}

export const reducedMotion = (): boolean =>
  typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

/** The class that plays the expansion (modal.css), removed when it ends. */
export const EXPAND_CLASS = 'throng-expand-in';

/**
 * Expands `el` from `origin` (the opening control's box). Call once the element is in the DOM and laid out in its final
 * place; with no origin, or under reduced motion, it leaves the element untouched.
 */
export function expandFrom(el: HTMLElement, origin: DOMRect | null | undefined): void {
  if (!origin || reducedMotion()) return;
  const box = el.getBoundingClientRect();
  const x = origin.left + origin.width / 2 - box.left;
  const y = origin.top + origin.height / 2 - box.top;
  el.style.transformOrigin = `${x}px ${y}px`;
  el.classList.add(EXPAND_CLASS);
  const done = (): void => {
    el.classList.remove(EXPAND_CLASS);
    el.style.transformOrigin = '';
  };
  el.addEventListener('animationend', done, { once: true });
  el.addEventListener('animationcancel', done, { once: true });
}

/** The cog button's box: where About and Preferences expand from, however they were opened. */
export function cogRect(): DOMRect | null {
  return document.querySelector('[data-testid="title-bar-cog"]')?.getBoundingClientRect() ?? null;
}
