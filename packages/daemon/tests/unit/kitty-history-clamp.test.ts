/**
 * 082 FR-053, FR-054 — the history the background component hands a reattaching view holds no more than the bound, and
 * scanning output that pushes without end takes time in proportion to the output.
 *
 * Layer: unit — the scan and the snapshot function over generated output.
 */
import { describe, expect, it } from 'vitest';
import { KITTY_KEYBOARD_STACK_MAX, createNegotiationScan, scanKeyboardNegotiation } from '@throng/core';
import { keyboardForAttach } from '../../src/keyboard-snapshot.js';

const PUSH = '\x1b[>1u';

describe('the keyboard history a reattaching view is given', () => {
  it('holds no more than the bound after a program that only pushes', () => {
    const scan = scanKeyboardNegotiation(createNegotiationScan(), PUSH.repeat(50_000));
    expect(scan.state.stack.length).toBeLessThanOrEqual(KITTY_KEYBOARD_STACK_MAX);
    expect(keyboardForAttach(scan.state).stack.length).toBeLessThanOrEqual(KITTY_KEYBOARD_STACK_MAX);
  });

  it('clamps a history that arrives longer than the bound', () => {
    const long = { flags: 1, stack: Array.from({ length: 1000 }, () => 1), win32Input: false, bracketedPaste: false };
    expect(keyboardForAttach(long).stack).toHaveLength(KITTY_KEYBOARD_STACK_MAX);
  });

  it('scans a megabyte of pushes in time proportional to its size', () => {
    const output = PUSH.repeat(170_000); // about a megabyte
    const start = performance.now();
    scanKeyboardNegotiation(createNegotiationScan(), output);
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it('keeps the live flags and the other modes as they were', () => {
    const state = { flags: 5, stack: [1, 2], win32Input: true, bracketedPaste: true };
    expect(keyboardForAttach(state)).toEqual(state);
  });
});
