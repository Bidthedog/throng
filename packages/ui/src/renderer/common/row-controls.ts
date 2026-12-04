/**
 * Left and Right move between a list row's action controls (083 FR-024): the project list's and the sub-workspaces
 * list's. The row stays the list's one Tab stop (FR-020) and its controls stay out of the Tab order; from the row,
 * Right reaches its first control, Right and Left walk the rest, and Left from the first (or Escape from any) returns
 * to the row. Up and Down are the list's own and move between rows from a control too.
 */
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

/**
 * Handle `event` if it is a move among `row`'s controls (the elements `selector` matches inside it, disabled ones
 * skipped). Returns whether it was handled, in which case its default is prevented and focus has moved.
 */
export function moveAmongRowControls(event: ReactKeyboardEvent, row: HTMLElement | null, selector: string): boolean {
  if (row === null || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Escape') return false;
  const controls = Array.from(row.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => !(el instanceof HTMLButtonElement && el.disabled),
  );
  const at = controls.indexOf(event.target as HTMLElement);
  let next: HTMLElement | undefined;
  if (event.key === 'ArrowRight') next = at < 0 ? controls[0] : controls[at + 1];
  else if (at >= 0) next = event.key === 'Escape' || at === 0 ? row : controls[at - 1];
  if (next === undefined) return false;
  event.preventDefault();
  next.focus();
  return true;
}
