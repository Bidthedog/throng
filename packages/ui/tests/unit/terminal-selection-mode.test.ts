import { describe, expect, it } from 'vitest';
import { selectionRange, startSelection, stepSelection, type SelectionModeState } from '../../src/renderer/terminal/selection-mode.js';

// 083 slice 1 row 12 — no key selected terminal text, so nothing could be copied without the pointer.
const BOUNDS = { cols: 10, lines: 50, rows: 5 };

function press(state: SelectionModeState, ...keys: (string | [string, 'shift'])[]): SelectionModeState {
  let s = state;
  for (const k of keys) {
    const [key, shift] = typeof k === 'string' ? [k, false] : [k[0], true];
    const step = stepSelection(s, key, shift, BOUNDS);
    if (step?.kind !== 'move') throw new Error(`${key} did not move`);
    s = step.state;
  }
  return s;
}

describe('the terminal keyboard selection', () => {
  it('starts as one cell at the cursor', () => {
    const s = startSelection({ x: 3, y: 20 });
    expect(selectionRange(s, 10)).toEqual({ column: 3, row: 20, length: 1 });
  });

  it('moves both ends with a plain arrow, and only the head with Shift', () => {
    const moved = press(startSelection({ x: 3, y: 20 }), 'ArrowRight');
    expect(moved).toEqual({ anchor: { x: 4, y: 20 }, head: { x: 4, y: 20 } });
    const extended = press(moved, ['ArrowRight', 'shift'], ['ArrowDown', 'shift']);
    expect(extended).toEqual({ anchor: { x: 4, y: 20 }, head: { x: 5, y: 21 } });
    // Row 20 from column 4 to row 21 column 5: 6 + 6 cells.
    expect(selectionRange(extended, 10)).toEqual({ column: 4, row: 20, length: 12 });
  });

  it('selects backwards from where it started', () => {
    const s = press(startSelection({ x: 4, y: 20 }), ['ArrowLeft', 'shift'], ['ArrowLeft', 'shift']);
    expect(selectionRange(s, 10)).toEqual({ column: 2, row: 20, length: 3 });
  });

  it('wraps Left and Right across lines, and stops at the buffer’s ends', () => {
    expect(press(startSelection({ x: 0, y: 20 }), 'ArrowLeft').head).toEqual({ x: 9, y: 19 });
    expect(press(startSelection({ x: 9, y: 20 }), 'ArrowRight').head).toEqual({ x: 0, y: 21 });
    expect(press(startSelection({ x: 0, y: 0 }), 'ArrowLeft', 'ArrowUp').head).toEqual({ x: 0, y: 0 });
    expect(press(startSelection({ x: 9, y: 49 }), 'ArrowRight', 'ArrowDown').head).toEqual({ x: 9, y: 49 });
  });

  it('Home and End go to the line’s ends; PageUp and PageDown move a screen', () => {
    const s = startSelection({ x: 4, y: 20 });
    expect(press(s, 'Home').head).toEqual({ x: 0, y: 20 });
    expect(press(s, 'End').head).toEqual({ x: 9, y: 20 });
    expect(press(s, 'PageUp').head).toEqual({ x: 4, y: 15 });
    expect(press(s, 'PageDown').head).toEqual({ x: 4, y: 25 });
  });

  it('Enter copies, Esc leaves, and any other key does nothing', () => {
    const s = startSelection({ x: 4, y: 20 });
    expect(stepSelection(s, 'Enter', false, BOUNDS)).toEqual({ kind: 'copy' });
    expect(stepSelection(s, 'Escape', false, BOUNDS)).toEqual({ kind: 'exit' });
    expect(stepSelection(s, 'a', false, BOUNDS)).toBeNull();
  });
});
