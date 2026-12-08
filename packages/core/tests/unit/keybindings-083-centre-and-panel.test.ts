/**
 * 083 Phases 2b and 3, the centre pane and the panel (specs/083-keyboard-review/phases/02b-03-centre-and-panel/
 * decisions.md): the panel moves take I, J, K and L on every platform with the arrows kept off Linux, the side-pane
 * toggles move to U and O, the new next and previous tab commands take Ctrl+Shift+PageDown and PageUp, and the panel
 * family is recorded on the physical key unless AltGr typed a character. Saved installs gain the moves through
 * shipped-defaults version 48, and the tab chords through version 49.
 */
import { describe, expect, it } from 'vitest';
import {
  SHIPPED_DEFAULTS_VERSION,
  V47_KEYBINDINGS,
  V47_MACOS_KEYBINDINGS,
  V48_KEYBINDINGS,
  V49_KEYBINDINGS,
  applyKeybindingsUpgrade,
  buildShippedDefaults,
  planKeybindingsUpgrade,
} from '../../src/config/shipped-defaults.js';
import { COMMAND_SCOPES, KEYPAD_REACHABLE_CHORDS, shippedBindingsFor } from '../../src/config/keybindings.js';
import { CHORD_SCOPE } from '../../src/config/keybinding-scopes.js';
import { captureToken, panelPhysicalKey } from '../../src/config/chord-capture.js';
import { withHostTraits } from '../../src/testing/with-host-traits.js';

const MOVES = { 'focus.left': 'J', 'focus.right': 'L', 'focus.up': 'I', 'focus.down': 'K' } as const;
const ARROW = { 'focus.left': 'ArrowLeft', 'focus.right': 'ArrowRight', 'focus.up': 'ArrowUp', 'focus.down': 'ArrowDown' } as const;

describe('083 Phases 2b and 3 shipped defaults', () => {
  it('moves panels on I, J, K and L first, with the arrows as a second chord on Windows and macOS', () => {
    for (const [action, letter] of Object.entries(MOVES)) {
      const arrow = ARROW[action as keyof typeof ARROW];
      expect(shippedBindingsFor('windows').bindings[action], action).toEqual([`Ctrl+Shift+Alt+${letter}`, `Ctrl+Shift+Alt+${arrow}`]);
      expect(shippedBindingsFor('macos').bindings[action], action).toEqual([`Shift+Alt+Meta+${letter}`, `Shift+Alt+Meta+${arrow}`]);
    }
  });

  it('moves panels on the letters alone on Linux, where GNOME takes the arrows, and depends on no keypad key', () => {
    for (const [action, letter] of Object.entries(MOVES)) {
      expect(shippedBindingsFor('linux').bindings[action], action).toEqual([`Ctrl+Shift+Alt+${letter}`]);
    }
    expect(KEYPAD_REACHABLE_CHORDS.linux).toEqual([]);
  });

  it('toggles the side panes on U and O', () => {
    for (const os of ['windows', 'linux'] as const) {
      expect(shippedBindingsFor(os).bindings['view.toggleProjects']).toEqual(['Ctrl+Shift+Alt+U']);
      expect(shippedBindingsFor(os).bindings['view.toggleExplorer']).toEqual(['Ctrl+Shift+Alt+O']);
    }
    expect(shippedBindingsFor('macos').bindings['view.toggleProjects']).toEqual(['Shift+Alt+Meta+U']);
    expect(shippedBindingsFor('macos').bindings['view.toggleExplorer']).toEqual(['Shift+Alt+Meta+O']);
  });

  it('ships next and previous tab on Ctrl+Shift+PageDown and PageUp, in the pane scope and live everywhere', () => {
    for (const os of ['windows', 'linux'] as const) {
      expect(shippedBindingsFor(os).bindings['tabs.next'], os).toEqual(['Ctrl+Shift+PageDown']);
      expect(shippedBindingsFor(os).bindings['tabs.previous'], os).toEqual(['Ctrl+Shift+PageUp']);
    }
    expect(shippedBindingsFor('macos').bindings['tabs.next']).toEqual(['Shift+Meta+PageDown']);
    expect(shippedBindingsFor('macos').bindings['tabs.previous']).toEqual(['Shift+Meta+PageUp']);
    expect(CHORD_SCOPE['tabs.next']).toBe('pane');
    expect(CHORD_SCOPE['tabs.previous']).toBe('pane');
    expect(COMMAND_SCOPES['tabs.next'].has('terminal')).toBe(true);
  });

  it('flags a panel on Ctrl+Alt+F on Windows and Linux, and keeps Option+Cmd+G on macOS, where Option+Cmd+F is Replace', () => {
    for (const os of ['windows', 'linux'] as const) {
      expect(shippedBindingsFor(os).bindings['panel.toggleFlag'], os).toEqual(['Ctrl+Alt+F']);
    }
    expect(shippedBindingsFor('macos').bindings['panel.toggleFlag']).toEqual(['Alt+Meta+G']);
    expect(shippedBindingsFor('macos').bindings['search.replace']).toEqual(['Alt+Meta+F']);
  });

  it('is shipped-defaults version 50', () => {
    expect(SHIPPED_DEFAULTS_VERSION).toBe(51);
  });
});

describe('083 Phases 2b and 3 upgrade of a version-47 keybindings file', () => {
  const v47 = (bindings: Record<string, string[]>) => ({ version: 1, bindings: { ...V47_KEYBINDINGS, ...bindings } });
  type Out = { bindings: Record<string, string[]> };

  it('moves all six rows on Windows while they hold the version-47 defaults', () => {
    withHostTraits('windows', () => {
      const out = applyKeybindingsUpgrade(v47({}), buildShippedDefaults()) as Out;
      expect(out.bindings['focus.left']).toEqual(['Ctrl+Shift+Alt+J', 'Ctrl+Shift+Alt+ArrowLeft']);
      expect(out.bindings['focus.down']).toEqual(['Ctrl+Shift+Alt+K', 'Ctrl+Shift+Alt+ArrowDown']);
      expect(out.bindings['view.toggleProjects']).toEqual(['Ctrl+Shift+Alt+U']);
      expect(out.bindings['view.toggleExplorer']).toEqual(['Ctrl+Shift+Alt+O']);
    });
  });

  it('moves the Linux panel moves to the letters alone', () => {
    withHostTraits('linux', () => {
      const out = applyKeybindingsUpgrade(v47({}), buildShippedDefaults()) as Out;
      expect(out.bindings['focus.up']).toEqual(['Ctrl+Shift+Alt+I']);
      expect(out.bindings['view.toggleExplorer']).toEqual(['Ctrl+Shift+Alt+O']);
    });
  });

  it('moves the macOS rows from their own version-47 defaults', () => {
    withHostTraits('macos', () => {
      const doc = { version: 1, bindings: { ...V47_MACOS_KEYBINDINGS } };
      const out = applyKeybindingsUpgrade(doc, buildShippedDefaults()) as Out;
      expect(out.bindings['focus.right']).toEqual(['Shift+Alt+Meta+L', 'Shift+Alt+Meta+ArrowRight']);
      expect(out.bindings['view.toggleProjects']).toEqual(['Shift+Alt+Meta+U']);
    });
  });

  it('leaves a row the user changed', () => {
    withHostTraits('windows', () => {
      const plan = planKeybindingsUpgrade(v47({ 'focus.left': ['F8'], 'view.toggleProjects': ['F9'] }), buildShippedDefaults());
      expect(plan.map((l) => l.action)).not.toContain('focus.left');
      expect(plan.map((l) => l.action)).not.toContain('view.toggleProjects');
    });
  });

  it('refuses J to the left move while a toggle the user kept still holds it', () => {
    withHostTraits('windows', () => {
      const plan = planKeybindingsUpgrade(v47({ 'view.toggleProjects': ['Ctrl+Shift+Alt+J', 'F7'] }), buildShippedDefaults());
      expect(plan.map((l) => l.action)).not.toContain('focus.left');
      expect(plan.map((l) => l.action)).toContain('focus.right');
    });
  });

  it('plans nothing on a second run', () => {
    withHostTraits('windows', () => {
      const once = applyKeybindingsUpgrade(v47({}), buildShippedDefaults());
      expect(planKeybindingsUpgrade(once, buildShippedDefaults())).toEqual([]);
    });
  });
});

describe('083 Phases 2b and 3 upgrade of a version-48 keybindings file', () => {
  type Out = { bindings: Record<string, string[]> };

  it('binds next and previous tab where version 48 wrote them unbound, on every platform', () => {
    for (const [os, next, previous] of [
      ['windows', 'Ctrl+Shift+PageDown', 'Ctrl+Shift+PageUp'],
      ['linux', 'Ctrl+Shift+PageDown', 'Ctrl+Shift+PageUp'],
      ['macos', 'Shift+Meta+PageDown', 'Shift+Meta+PageUp'],
    ] as const) {
      withHostTraits(os, () => {
        const out = applyKeybindingsUpgrade({ version: 1, bindings: { ...V48_KEYBINDINGS } }, buildShippedDefaults()) as Out;
        expect(out.bindings['tabs.next'], os).toEqual([next]);
        expect(out.bindings['tabs.previous'], os).toEqual([previous]);
      });
    }
  });

  it('leaves next tab unbound where the user already holds Ctrl+Shift+PageDown elsewhere', () => {
    withHostTraits('windows', () => {
      const doc = { version: 1, bindings: { ...V48_KEYBINDINGS, 'tabs.openPicker': ['Ctrl+Shift+PageDown'] } };
      const plan = planKeybindingsUpgrade(doc, buildShippedDefaults());
      expect(plan.map((l) => l.action)).not.toContain('tabs.next');
      expect(plan.map((l) => l.action)).toContain('tabs.previous');
    });
  });

  it('leaves a chord the user bound to next tab', () => {
    withHostTraits('windows', () => {
      const doc = { version: 1, bindings: { ...V48_KEYBINDINGS, 'tabs.next': ['Ctrl+PageDown'] } };
      expect(planKeybindingsUpgrade(doc, buildShippedDefaults()).map((l) => l.action)).not.toContain('tabs.next');
    });
  });
});

describe('083 Phases 2b and 3 upgrade of a version-49 keybindings file', () => {
  type Out = { bindings: Record<string, string[]> };

  it('moves the flag from Ctrl+Alt+G to Ctrl+Alt+F on Windows and Linux', () => {
    for (const os of ['windows', 'linux'] as const) {
      withHostTraits(os, () => {
        const out = applyKeybindingsUpgrade({ version: 1, bindings: { ...V49_KEYBINDINGS } }, buildShippedDefaults()) as Out;
        expect(out.bindings['panel.toggleFlag'], os).toEqual(['Ctrl+Alt+F']);
      });
    }
  });

  it('leaves the macOS flag on Option+Cmd+G', () => {
    withHostTraits('macos', () => {
      const doc = { version: 1, bindings: { 'panel.toggleFlag': ['Alt+Meta+G'] } };
      expect(planKeybindingsUpgrade(doc, buildShippedDefaults()).map((l) => l.action)).not.toContain('panel.toggleFlag');
    });
  });

  it('leaves the flag on G where the user holds Ctrl+Alt+F elsewhere, or rebound the flag', () => {
    withHostTraits('windows', () => {
      const taken = { version: 1, bindings: { ...V49_KEYBINDINGS, 'tabs.openPicker': ['Ctrl+Alt+F'] } };
      expect(planKeybindingsUpgrade(taken, buildShippedDefaults()).map((l) => l.action)).not.toContain('panel.toggleFlag');
      const rebound = { version: 1, bindings: { 'panel.toggleFlag': ['F9'] } };
      expect(planKeybindingsUpgrade(rebound, buildShippedDefaults()).map((l) => l.action)).not.toContain('panel.toggleFlag');
    });
  });
});

describe('the panel family is matched on the physical key (083 Phases 2b and 3, decision 3)', () => {
  it('names the key by its US position where Ctrl+Alt types nothing (Linux)', () => {
    expect(panelPhysicalKey('Equal', '¨', false)).toBe('+'); // Swiss-German, the key right of 0
    expect(panelPhysicalKey('Digit0', 'à', false)).toBe('0'); // French, where the digit needs Shift
    expect(panelPhysicalKey('Minus', 'ß', false)).toBe('-'); // German
    expect(panelPhysicalKey('KeyG', 'g', false)).toBe('G');
  });

  it('lets the character win where AltGr types one (Windows)', () => {
    expect(panelPhysicalKey('Minus', '\\', true)).toBeUndefined(); // German AltGr+ß
    expect(panelPhysicalKey('Digit0', '@', true)).toBeUndefined(); // AZERTY AltGr+0
    expect(panelPhysicalKey('KeyG', ']', true)).toBeUndefined(); // Czech AltGr+G
    expect(panelPhysicalKey('KeyA', 'ą', true)).toBeUndefined(); // Polish AltGr+A
  });

  it('matches physically on Windows where AltGr types nothing there', () => {
    expect(panelPhysicalKey('Equal', '=', true)).toBe('+');
    expect(panelPhysicalKey('Minus', '-', true)).toBe('-');
    expect(panelPhysicalKey('Digit0', '0', true)).toBe('0');
    expect(panelPhysicalKey('KeyG', 'g', true)).toBe('G');
  });

  it('counts a dead key on AltGr as typing, since it composes the next character', () => {
    expect(panelPhysicalKey('Equal', 'Dead', true)).toBeUndefined();
    expect(panelPhysicalKey('Equal', 'Dead', false)).toBe('+');
  });

  it('keeps the keypad keys and leaves every other key to the produced match', () => {
    expect(panelPhysicalKey('NumpadAdd', '+', true)).toBe('+');
    expect(panelPhysicalKey('Numpad0', 'Insert', true)).toBe('Numpad0');
    expect(panelPhysicalKey('Enter', 'Enter', false)).toBeUndefined();
  });

  it('records the same chord in the capture modal', () => {
    const capture = (code: string, key: string) => captureToken({ code, key, ctrl: true, alt: true, shift: false, meta: false });
    withHostTraits('linux', () => {
      expect(capture('Digit0', 'à')).toBe('Ctrl+Alt+0');
      expect(capture('Equal', '¨')).toBe('Ctrl+Alt++');
    });
    withHostTraits('windows', () => {
      expect(capture('Digit0', '@')).toBe('Ctrl+Alt+@');
      expect(capture('KeyG', 'g')).toBe('Ctrl+Alt+G');
    });
  });
});
