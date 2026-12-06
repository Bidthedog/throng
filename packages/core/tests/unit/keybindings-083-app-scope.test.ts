/**
 * 083 Phase 1, the app scope (specs/083-keyboard-review/phases/01-app/decisions.md): Settings gets `Ctrl+,` off macOS,
 * and the window zoom reset gains the main-row `0` beside the keypad zero. Saved installs gain both through
 * shipped-defaults version 47's guarded rewrite, which leaves a binding the user changed alone.
 */
import { describe, expect, it } from 'vitest';
import {
  SHIPPED_DEFAULTS_VERSION,
  V46_KEYBINDINGS,
  V46_MACOS_KEYBINDINGS,
  applyKeybindingsUpgrade,
  buildShippedDefaults,
  planKeybindingsUpgrade,
} from '../../src/config/shipped-defaults.js';
import { shippedBindingsFor } from '../../src/config/keybindings.js';
import { withHostTraits } from '../../src/testing/with-host-traits.js';

describe('083 Phase 1 shipped defaults', () => {
  it('binds Settings to Ctrl+, on Windows and Linux, and keeps Cmd+, on macOS', () => {
    expect(shippedBindingsFor('windows').bindings['app.settings']).toEqual(['Ctrl+,']);
    expect(shippedBindingsFor('linux').bindings['app.settings']).toEqual(['Ctrl+,']);
    expect(shippedBindingsFor('macos').bindings['app.settings']).toEqual(['Meta+,']);
  });

  it('resets the window zoom from the keypad zero and the main-row 0', () => {
    expect(shippedBindingsFor('windows').bindings['zoom.reset']).toEqual(['Ctrl+Shift+Alt+Numpad0', 'Ctrl+Shift+Alt+0']);
    expect(shippedBindingsFor('linux').bindings['zoom.reset']).toEqual(['Ctrl+Shift+Alt+Numpad0', 'Ctrl+Shift+Alt+0']);
    expect(shippedBindingsFor('macos').bindings['zoom.reset']).toEqual(['Shift+Alt+Meta+Numpad0', 'Shift+Alt+Meta+0']);
  });

  it('is shipped-defaults version 47 or later (re-pinned: 083 Phases 2b and 3 bump it to 48)', () => {
    expect(SHIPPED_DEFAULTS_VERSION).toBe(51);
  });
});

describe('083 Phase 1 upgrade of a version-45 keybindings file', () => {
  const v45 = (bindings: Record<string, string[]>) => ({ version: 1, bindings: { ...V46_KEYBINDINGS, ...bindings } });

  it('moves both rows while they still hold the version-45 defaults', () => {
    withHostTraits('windows', () => {
      const out = applyKeybindingsUpgrade(v45({}), buildShippedDefaults()) as { bindings: Record<string, string[]> };
      expect(out.bindings['app.settings']).toEqual(['Ctrl+,']);
      expect(out.bindings['zoom.reset']).toEqual(['Ctrl+Shift+Alt+Numpad0', 'Ctrl+Shift+Alt+0']);
    });
  });

  it('moves the macOS zoom reset from its own version-45 default', () => {
    withHostTraits('macos', () => {
      const doc = { version: 1, bindings: { ...V46_MACOS_KEYBINDINGS } };
      const out = applyKeybindingsUpgrade(doc, buildShippedDefaults()) as { bindings: Record<string, string[]> };
      expect(out.bindings['zoom.reset']).toEqual(['Shift+Alt+Meta+Numpad0', 'Shift+Alt+Meta+0']);
    });
  });

  it('leaves a row the user changed', () => {
    withHostTraits('windows', () => {
      const plan = planKeybindingsUpgrade(v45({ 'app.settings': ['Ctrl+Shift+Alt+S'], 'zoom.reset': ['Ctrl+Shift+Alt+R'] }), buildShippedDefaults());
      expect(plan.map((l) => l.action)).not.toContain('app.settings');
      expect(plan.map((l) => l.action)).not.toContain('zoom.reset');
    });
  });

  it('refuses Ctrl+, when the user already holds it on another command', () => {
    withHostTraits('windows', () => {
      const plan = planKeybindingsUpgrade(v45({ 'editor.toggleWhitespace': ['Ctrl+,'] }), buildShippedDefaults());
      expect(plan.map((l) => l.action)).not.toContain('app.settings');
    });
  });

  it('plans nothing on a second run', () => {
    withHostTraits('windows', () => {
      const once = applyKeybindingsUpgrade(v45({}), buildShippedDefaults());
      const plan = planKeybindingsUpgrade(once, buildShippedDefaults()).map((l) => l.action);
      expect(plan).not.toContain('app.settings');
      expect(plan).not.toContain('zoom.reset');
    });
  });
});
