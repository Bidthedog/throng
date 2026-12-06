/**
 * The layout matrix (083 FR-003, SC-003): every shipped default, on Windows, Linux and macOS, against ten keyboard
 * layouts, pressed through the resolver that ships.
 *
 * `layout-matrix-known.json` records every stroke that is keypad-only or unreachable somewhere, with the layouts. A
 * new gap fails here, and so does a gap that a fix closed while it stays listed: the list only shrinks, by the
 * phase that owns each row (specs/083-keyboard-review/phases/00-scope-model/findings.md).
 */
import { describe, expect, it } from 'vitest';
import KNOWN from '../shared/layout-matrix-known.json';
import { LAYOUT_NAMES, MATRIX_PLATFORMS, layoutGaps, reachStroke } from '../shared/layout-matrix.js';

describe('the layout matrix (083 FR-003)', () => {
  it('finds exactly the recorded gaps: no new one, and none fixed but still listed', () => {
    expect(layoutGaps()).toEqual(KNOWN);
  });

  // Each of these pins one modelling rule the matrix rests on, so a change to the model cannot pass silently.
  it('loses a Ctrl+Alt letter to AltGr on Windows where the layout types a character there', () => {
    expect(reachStroke('Ctrl+Alt+Q', 'German', 'windows')).toBe('none'); // AltGr+Q types @
    expect(reachStroke('Ctrl+Alt+Q', 'German', 'linux')).toBe('main');
    expect(reachStroke('Ctrl+Alt+Q', 'US', 'windows')).toBe('main');
  });

  it('matches the window family on the physical key, on every layout', () => {
    expect(reachStroke('Ctrl+Shift+Alt+M', 'French', 'windows')).toBe('main');
    expect(reachStroke('Ctrl+Shift+Alt+Y', 'German', 'windows')).toBe('main');
  });

  it('matches the panel family on the physical key where Ctrl+Alt types nothing (083 Phases 2b and 3)', () => {
    expect(reachStroke('Ctrl+Alt++', 'SwissGerman', 'linux')).toBe('main');
    expect(reachStroke('Ctrl+Alt+0', 'French', 'linux')).toBe('main');
    expect(reachStroke('Ctrl+Alt+0', 'Czech', 'linux')).toBe('main');
  });

  it('reaches the panel moves and the pane toggles from the main keys on every layout and platform', () => {
    for (const layout of LAYOUT_NAMES) {
      for (const platform of MATRIX_PLATFORMS) {
        const mod = platform === 'macos' ? 'Shift+Alt+Meta' : 'Ctrl+Shift+Alt';
        for (const key of ['I', 'J', 'K', 'L', 'U', 'O']) expect(reachStroke(`${mod}+${key}`, layout, platform), `${platform} ${layout} ${key}`).toBe('main');
      }
    }
  });

  it('reaches Ctrl+Alt++ from the keypad alone where AltGr owns the main-row key', () => {
    expect(reachStroke('Ctrl+Alt++', 'US', 'windows')).toBe('main');
    expect(reachStroke('Ctrl+Alt++', 'German', 'windows')).toBe('keypad');
  });
});
