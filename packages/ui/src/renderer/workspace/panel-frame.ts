import { focusPanel } from './panel-focus.js';

/**
 * 083 FR-037 — a panel's FRAME (its root, `data-panel-host`) is the Workspace body's Tab stop: focus on it is focus on
 * the panel as one thing, with its content left alone. Enter goes in; Ctrl+Shift+Alt+arrows move frame to frame.
 */
export const panelFrame = (panelId: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-panel-host="${CSS.escape(panelId)}"]`);

/** Whether focus is on a panel's frame rather than in its content. */
export const onPanelFrame = (el: Element | null = document.activeElement): boolean =>
  el instanceof HTMLElement && el.hasAttribute('data-panel-host') && el.hasAttribute('data-section-content');

/** Put focus into the panel's content: its registered input surface, else its first focusable control. */
export function enterPanel(frame: HTMLElement, panelId: string): void {
  if (focusPanel(panelId)) return;
  const first = Array.from(
    frame.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex], [contenteditable]'),
  ).find((el) => el.tabIndex >= 0 && !(el instanceof HTMLButtonElement && el.disabled));
  first?.focus();
}

/**
 * A tab opened from the keyboard in the tab strip (Enter on its chip) keeps focus on the chip: nothing takes focus
 * from a section until the user goes in (083 FR-037). A click still sends focus into the opened tab's panel.
 */
let holdNextTabSwitch = false;
export function holdFocusOnNextTabSwitch(): void {
  holdNextTabSwitch = true;
}
export function consumeHoldOnTabSwitch(): boolean {
  const held = holdNextTabSwitch;
  holdNextTabSwitch = false;
  return held;
}
