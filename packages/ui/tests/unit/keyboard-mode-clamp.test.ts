/**
 * 082 FR-054 — the keyboard-mode history a view remembers for a terminal holds no more than the bound.
 *
 * Layer: unit — the per-panel store.
 */
import { describe, expect, it } from 'vitest';
import { KITTY_KEYBOARD_STACK_MAX } from '@throng/core';
import { peekKeyboardMode, saveKeyboardMode } from '../../src/renderer/terminal/keyboard-mode-store.js';

describe('the remembered keyboard mode', () => {
  it('keeps no more history than the bound', () => {
    saveKeyboardMode('p1', { flags: 3, stack: Array.from({ length: 400 }, () => 1), win32Input: false, bracketedPaste: true });
    const kept = peekKeyboardMode('p1');
    expect(kept?.stack).toHaveLength(KITTY_KEYBOARD_STACK_MAX);
    expect(kept).toMatchObject({ flags: 3, bracketedPaste: true });
  });
});
