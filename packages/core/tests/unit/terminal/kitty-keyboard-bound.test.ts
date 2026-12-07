/**
 * 082 FR-052, FR-053, SC-022 — a terminal's saved keyboard-mode history holds a fixed number of entries, a new save evicts
 * the oldest, a pop past the history falls back to no enhancement, and a program that pushes without end costs time in
 * proportion to what it prints.
 *
 * Layer: unit — the pure stack the daemon and the view both keep.
 */
import { describe, expect, it } from 'vitest';
import {
  KITTY_KEYBOARD_STACK_MAX,
  clampKeyboardHistory,
  createKittyKeyboardState,
  kittyPop,
  kittyPush,
  type KittyKeyboardState,
} from '../../../src/terminal/kitty-keyboard.js';

const pushed = (count: number, from = 0): KittyKeyboardState => {
  let state = createKittyKeyboardState();
  for (let i = 0; i < count; i += 1) state = kittyPush(state, (from + i) & 0x1f);
  return state;
};

describe('the keyboard-mode history bound', () => {
  it('is a named constant', () => {
    expect(KITTY_KEYBOARD_STACK_MAX).toBe(32);
  });

  it('never exceeds the bound however many pushes arrive', () => {
    expect(pushed(5000).stack.length).toBeLessThanOrEqual(KITTY_KEYBOARD_STACK_MAX);
  });

  it('holds every entry up to the bound', () => {
    expect(pushed(KITTY_KEYBOARD_STACK_MAX).stack).toHaveLength(KITTY_KEYBOARD_STACK_MAX);
  });

  it('evicts the oldest on a push to a full history, and keeps the newest', () => {
    let state = createKittyKeyboardState();
    for (let i = 1; i <= KITTY_KEYBOARD_STACK_MAX + 5; i += 1) state = kittyPush(state, i);
    // Each push saves the flags that were current: 0, then 1, 2, …; the five oldest saves are gone.
    expect(state.stack).toHaveLength(KITTY_KEYBOARD_STACK_MAX);
    expect(state.stack[0]).toBe(5);
    expect(state.stack[state.stack.length - 1]).toBe(KITTY_KEYBOARD_STACK_MAX + 4);
    expect(state.flags).toBe((KITTY_KEYBOARD_STACK_MAX + 5) & 0xff);
  });

  it('pops back through what is kept, newest first', () => {
    const state = kittyPop(kittyPush(kittyPush(createKittyKeyboardState(), 3), 7));
    expect(state.flags).toBe(3);
  });

  it('falls back to no enhancement when a pop goes past the history', () => {
    const state = kittyPop(pushed(KITTY_KEYBOARD_STACK_MAX * 3), KITTY_KEYBOARD_STACK_MAX * 3);
    expect(state).toMatchObject({ flags: 0, stack: [] });
  });

  // The fastest of five runs is timed. On a loaded machine (the whole unit suite on every core) one wall-clock sample read
  // 104–124 ms, 8 runs in 20, while the process waited for a core; process CPU time is no better, since it counts the
  // other test workers' threads too (106 ms on CI). Contention only ever slows a run, so the fastest is the push's own
  // cost; an unbounded history still takes 43 s. One warm-up pass first, so the push is compiled before it is timed.
  it('takes a hundred thousand pushes in under a tenth of a second of work', () => {
    pushed(10_000);
    let fastest = Infinity;
    for (let run = 0; run < 5; run += 1) {
      const start = performance.now();
      pushed(100_000);
      fastest = Math.min(fastest, performance.now() - start);
    }
    expect(fastest).toBeLessThan(100);
  });
});

describe('clamping a history that arrives from elsewhere', () => {
  it('keeps the newest entries of an over-long one', () => {
    const history = Array.from({ length: 500 }, (_, i) => i & 0xff);
    const clamped = clampKeyboardHistory({ ...createKittyKeyboardState(), stack: history });
    expect(clamped.stack).toHaveLength(KITTY_KEYBOARD_STACK_MAX);
    expect(clamped.stack[KITTY_KEYBOARD_STACK_MAX - 1]).toBe(499 & 0xff);
  });

  it('returns a history within the bound as it is', () => {
    const state = pushed(4);
    expect(clampKeyboardHistory(state)).toBe(state);
  });

  it('drops entries that are not flag values', () => {
    const clamped = clampKeyboardHistory({ ...createKittyKeyboardState(), stack: [1, Number.NaN, 2, -1, 999, 3] });
    expect(clamped.stack).toEqual([1, 2, 3]);
  });
});
