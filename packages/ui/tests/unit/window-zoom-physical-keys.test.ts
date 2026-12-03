/**
 * 083 Phase 1 decision 2: the window family matches the `=` and `-` keys on the physical key, like every other
 * window-family key, so the window zoom is reachable from the main keys on layouts that type something else there.
 * The `Ctrl+Alt` guard against AltGr stays (046 FR-105's review fix), since AltGr types on that family.
 */
import { describe, expect, it } from 'vitest';
import { chordCandidates } from '../../src/renderer/config/chord-key.js';

const press = (code: string, key: string, shiftKey: boolean) => ({ code, key, ctrlKey: true, altKey: true, shiftKey, metaKey: false });

describe('window zoom on the physical = and - keys (083 Phase 1)', () => {
  it('resolves Ctrl+Shift+Alt++ from the Equal key whatever it types (German dead accent, Nordic ´)', () => {
    expect(chordCandidates(press('Equal', 'Dead', true))).toEqual(['Ctrl+Shift+Alt++']);
    expect(chordCandidates(press('Equal', '`', true))).toEqual(['Ctrl+Shift+Alt++']);
  });

  it('resolves Ctrl+Shift+Alt+- from the Minus key whatever it types (German ?, Polish —)', () => {
    expect(chordCandidates(press('Minus', '?', true))).toEqual(['Ctrl+Shift+Alt+-']);
    expect(chordCandidates(press('Minus', '—', true))).toEqual(['Ctrl+Shift+Alt+-']);
  });

  it('keeps the AltGr guard for Ctrl+Alt: a German AltGr+ß types \\ and fires no panel zoom', () => {
    expect(chordCandidates(press('Minus', '\\', false))).toEqual(['Ctrl+Alt+\\']);
  });
});
