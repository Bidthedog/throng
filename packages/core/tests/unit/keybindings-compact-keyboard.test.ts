/**
 * No default depends on a numpad key, the Menu key or a dedicated navigation key without a chord a compact or laptop
 * keyboard types (083 FR-016), except the accepted dependencies listed here, each with its reason. A laptop reaches
 * Home, End, PageUp, PageDown and Insert through Fn, so those are accepted only where the key's meaning is the point
 * of the chord.
 *
 * Layer: unit — over the shipped record, every platform.
 */
import { describe, expect, it } from 'vitest';
import { SHIPPED_KEYBINDINGS_BY_PLATFORM, normalizeToken, parseChordStrokes } from '../../src/config/keybindings.js';

/** Keys a compact or laptop keyboard has no key of their own for. */
const DEDICATED = /(^|\+)(Numpad\w+|ContextMenu|Home|End|PageUp|PageDown|Insert)$/;

/** Commands whose only chords use a dedicated key, and why that is accepted. */
const ACCEPTED: Readonly<Record<string, string>> = {
  'panel.splitDown': 'the End-prefixed split family; laptops reach End through Fn',
  'panel.splitUp': 'the End-prefixed split family',
  'panel.splitLeft': 'the End-prefixed split family',
  'panel.splitRight': 'the End-prefixed split family',
  'tabs.next': 'PageDown is what next means in every tabbed app; Fn reaches it',
  'tabs.previous': 'PageUp, as tabs.next',
  'project.next': 'PageDown, as tabs.next',
  'project.previous': 'PageUp, as tabs.next',
  'terminal.scrollPageUp': 'every terminal pages its scrollback on Shift+PageUp',
  'terminal.scrollPageDown': 'every terminal pages its scrollback on Shift+PageDown',
  'terminal.scrollToTop': 'Home is what the command means; Fn reaches it',
  'terminal.scrollToBottom': 'End, as terminal.scrollToTop',
  'terminal.pageUp': 'the pager key itself',
  'terminal.pageDown': 'the pager key itself',
};

/** Commands whose every shipped chord on `platform` uses a dedicated key. */
function dependentCommands(platform: string): string[] {
  const table = SHIPPED_KEYBINDINGS_BY_PLATFORM[platform as keyof typeof SHIPPED_KEYBINDINGS_BY_PLATFORM]?.bindings ?? {};
  return Object.entries(table)
    .filter(([, tokens]) => tokens.length > 0)
    .filter(([, tokens]) =>
      tokens.every((t) => (parseChordStrokes(normalizeToken(t)) ?? [normalizeToken(t)]).some((s) => DEDICATED.test(s))),
    )
    .map(([action]) => action);
}

describe('defaults a compact keyboard can type (FR-016)', () => {
  it('reads a shipped record for every platform', () => {
    for (const platform of ['windows', 'linux', 'macos']) {
      expect(Object.keys(SHIPPED_KEYBINDINGS_BY_PLATFORM[platform as 'windows']?.bindings ?? {}).length, platform).toBeGreaterThan(0);
    }
  });

  it('no command depends on a numpad, Menu or navigation key alone, except the accepted ones', () => {
    for (const platform of ['windows', 'linux', 'macos']) {
      const unaccepted = dependentCommands(platform).filter((a) => !(a in ACCEPTED));
      expect(unaccepted, platform).toEqual([]);
    }
  });

  it('no accepted dependency is stale', () => {
    const dependent = new Set(['windows', 'linux', 'macos'].flatMap(dependentCommands));
    expect(Object.keys(ACCEPTED).filter((a) => !dependent.has(a))).toEqual([]);
  });

  it('no default uses a numpad key or the Menu key without a twin a compact keyboard types', () => {
    for (const platform of ['windows', 'linux', 'macos']) {
      const table = SHIPPED_KEYBINDINGS_BY_PLATFORM[platform as 'windows']?.bindings ?? {};
      const bare = Object.entries(table)
        .filter(([, tokens]) => tokens.some((t) => /Numpad|ContextMenu/.test(t)))
        .filter(([, tokens]) => tokens.every((t) => /Numpad|ContextMenu/.test(t)))
        .map(([a]) => a);
      expect(bare, platform).toEqual([]);
    }
  });
});
