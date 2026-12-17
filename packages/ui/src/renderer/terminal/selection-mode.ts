/**
 * The terminal's keyboard text selection (083 slice 1 row 12, decisions D1 and D3), as Windows Terminal's mark mode:
 * `terminal.selectionMode` starts it at the cursor, the arrows, Home, End, PageUp and PageDown move it, Shift held
 * extends the selection from where it started, Enter copies and leaves, and Esc leaves without copying.
 *
 * Pure, so the moves are unit-tested without an xterm: the caller turns a state into `term.select` and keeps the moving
 * end in view.
 */

/** A cell in the buffer: `x` the column from 0, `y` the buffer line from 0 (scrollback included). */
export interface SelectionCell {
  readonly x: number;
  readonly y: number;
}

export interface SelectionModeState {
  /** Where the selection started; it stays put while Shift is held. */
  readonly anchor: SelectionCell;
  /** The end the keys move. */
  readonly head: SelectionCell;
}

export interface SelectionBounds {
  readonly cols: number;
  /** Lines in the buffer, scrollback included. */
  readonly lines: number;
  /** Rows in view: how far PageUp and PageDown move. */
  readonly rows: number;
}

/** What a key does in the mode: a new state, copy and leave, leave, or nothing (swallowed all the same). */
export type SelectionModeStep = { readonly kind: 'move'; readonly state: SelectionModeState } | { readonly kind: 'copy' } | { readonly kind: 'exit' } | null;

export function startSelection(cursor: SelectionCell): SelectionModeState {
  return { anchor: cursor, head: cursor };
}

export function stepSelection(
  state: SelectionModeState,
  key: string,
  shift: boolean,
  bounds: SelectionBounds,
): SelectionModeStep {
  if (key === 'Escape') return { kind: 'exit' };
  if (key === 'Enter') return { kind: 'copy' };
  const { x, y } = state.head;
  const lastCol = Math.max(0, bounds.cols - 1);
  const lastLine = Math.max(0, bounds.lines - 1);
  let head: SelectionCell;
  switch (key) {
    case 'ArrowLeft':
      head = x > 0 ? { x: x - 1, y } : y > 0 ? { x: lastCol, y: y - 1 } : state.head;
      break;
    case 'ArrowRight':
      head = x < lastCol ? { x: x + 1, y } : y < lastLine ? { x: 0, y: y + 1 } : state.head;
      break;
    case 'ArrowUp':
      head = { x, y: Math.max(0, y - 1) };
      break;
    case 'ArrowDown':
      head = { x, y: Math.min(lastLine, y + 1) };
      break;
    case 'Home':
      head = { x: 0, y };
      break;
    case 'End':
      head = { x: lastCol, y };
      break;
    case 'PageUp':
      head = { x, y: Math.max(0, y - Math.max(1, bounds.rows)) };
      break;
    case 'PageDown':
      head = { x, y: Math.min(lastLine, y + Math.max(1, bounds.rows)) };
      break;
    default:
      return null;
  }
  return { kind: 'move', state: { anchor: shift ? state.anchor : head, head } };
}

/** The `term.select(column, row, length)` arguments for a state: its first cell and the cells to its last, inclusive. */
export function selectionRange(state: SelectionModeState, cols: number): { column: number; row: number; length: number } {
  const { anchor, head } = state;
  const headFirst = head.y < anchor.y || (head.y === anchor.y && head.x < anchor.x);
  const start = headFirst ? head : anchor;
  const end = headFirst ? anchor : head;
  return { column: start.x, row: start.y, length: (end.y - start.y) * cols + end.x - start.x + 1 };
}
