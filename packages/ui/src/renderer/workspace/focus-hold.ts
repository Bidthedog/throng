/**
 * A control the keyboard acted on keeps focus while the panels it changed remount around it: a tab opened with Enter in
 * the tab strip, and a panel's Focus Mode button pressed with Enter or Space. The control is held until focus leaves
 * it: the panel-focus sync (`app.tsx`) and every panel that takes focus as it remounts (an editor restoring its caret,
 * a terminal attaching) check `focusHeld()` and stay quiet. A one-shot flag was not enough: the sync consumed it, and
 * the editor, mounting a moment later, took focus anyway.
 */
let held: HTMLElement | null = null;

export function holdFocus(el: HTMLElement): void {
  held = el;
  const release = (): void => {
    if (held === el) held = null;
    el.removeEventListener('focusout', release);
  };
  el.addEventListener('focusout', release);
}

/** Whether focus sits on a held control, which no panel may take it from. */
/** Set while a control is promised focus it cannot take yet (a modal still over it): its hold starts before it has focus. */
let reserved: { el: HTMLElement; until: number } | null = null;

/**
 * Hold focus for `el` before it can take it: a tab switched from the tab list, whose modal still makes the window inert,
 * must not hand focus to the new tab's panel on the way. Lasts until `el` takes focus (then it is an ordinary hold) or
 * `ms` passes.
 */
export function reserveFocus(el: HTMLElement, ms = 1000): void {
  reserved = { el, until: performance.now() + ms };
  el.addEventListener(
    'focus',
    () => {
      if (reserved?.el === el) reserved = null;
      holdFocus(el);
    },
    { once: true },
  );
}

export function focusHeld(): boolean {
  if (reserved !== null && (!reserved.el.isConnected || performance.now() > reserved.until)) reserved = null;
  if (reserved !== null) return true;
  return held !== null && held.isConnected && document.activeElement === held;
}

/**
 * Put focus back on the control `testId` names once the render a keyboard action caused has settled, and hold it there.
 * For a control redrawn in another place by its own action (a panel's Focus Mode button, drawn on the panel in Focus
 * Mode), whose new element only exists a frame or two later, and whose panel may pull focus into itself as it mounts.
 */
export function refocusAndHold(testId: string, frames = 3): void {
  const step = (left: number): void => {
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(testId)}"]`);
      if (el && document.activeElement !== el) el.focus();
      if (el) holdFocus(el);
      if (left > 0) step(left - 1);
    });
  };
  step(frames);
}
