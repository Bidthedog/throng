/**
 * The layout matrix (083 FR-003, research R4): whether each shipped default can be pressed on each keyboard layout,
 * on each platform, through the resolver that ships (`resolveKeydown`).
 *
 * A stroke is reachable on a layout when some key, pressed with the stroke's modifiers, resolves to the stroke. The
 * produced character comes from `keyboard-layouts.json` (XKB). Windows reports AltGr as Ctrl+Alt, so a
 * `Ctrl+Alt+<key>` press there produces the layout's AltGr character; Linux keeps AltGr apart; macOS composes with
 * Option, which the resolver matches on the physical key. A two-stroke chord is checked stroke by stroke, the
 * second as its own keys alone, since the resolver strips the modifiers the first stroke carried.
 */
import {
  normalizeToken,
  shippedBindingsFor,
  splitStrokes,
  eventToToken,
  type ActionId,
} from '@throng/core';
import { withHostTraits } from '@throng/core/testing';
import { resolveKeydown, windowProducedEvent, type ChordEventLike } from '../../src/renderer/config/chord-key.js';
import LAYOUTS from './keyboard-layouts.json';

export type MatrixPlatform = 'windows' | 'linux' | 'macos';
export const MATRIX_PLATFORMS: readonly MatrixPlatform[] = ['windows', 'linux', 'macos'];
export type LayoutName = keyof typeof LAYOUTS;
export const LAYOUT_NAMES = Object.keys(LAYOUTS) as LayoutName[];

/** Keys every layout places alike, by `code`, with the `key` they report. */
const NAMED_KEYS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, `F${i + 1}`])),
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight',
  Enter: 'Enter', Escape: 'Escape', Tab: 'Tab', Backspace: 'Backspace', Space: ' ',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Delete: 'Delete', Insert: 'Insert',
  ContextMenu: 'ContextMenu',
};

/** The keypad, NumLock on without Shift (digits) — the keys a compact keyboard lacks. */
const KEYPAD_KEYS: Readonly<Record<string, string>> = {
  Numpad0: '0', NumpadAdd: '+', NumpadSubtract: '-',
  Numpad2: 'ArrowDown', Numpad4: 'ArrowLeft', Numpad6: 'ArrowRight', Numpad8: 'ArrowUp',
};

const OPTION_PLACEHOLDER = '¿'; // what Option composes is irrelevant: the macOS resolver reads the physical key

interface Mods { ctrl: boolean; shift: boolean; alt: boolean; meta: boolean }

function modsOf(stroke: string): Mods {
  const parts = stroke.endsWith('++') ? stroke.slice(0, -2).split('+') : stroke.split('+').slice(0, -1);
  return { ctrl: parts.includes('Ctrl'), shift: parts.includes('Shift'), alt: parts.includes('Alt'), meta: parts.includes('Meta') };
}

function producedOnLayout(levels: readonly (string | null)[], m: Mods, platform: MatrixPlatform): string {
  if (platform === 'macos' && m.alt) return OPTION_PLACEHOLDER;
  const base = (m.shift ? levels[1] : levels[0]) ?? levels[0] ?? '';
  if (platform === 'windows' && m.ctrl && m.alt) return (m.shift ? levels[3] ?? levels[2] : levels[2]) ?? base;
  return base;
}

const toToken = (r: Parameters<typeof eventToToken>[0]): string | null => {
  const token = eventToToken(r);
  return token ? normalizeToken(token) : null;
};

/**
 * Whether the press resolves to `want` at either kind of site: a panel's own resolver (the event as reported) or the
 * window listener, whose produced token keeps Shift only where `windowProducedEvent` says (the backtick, for one).
 */
function resolvesTo(e: ChordEventLike, want: string): boolean {
  return resolveKeydown(e, toToken) === want || resolveKeydown(e, toToken, windowProducedEvent(e)) === want;
}

function event(code: string, key: string, m: Mods): ChordEventLike {
  return { code, key, ctrlKey: m.ctrl, shiftKey: m.shift, altKey: m.alt, metaKey: m.meta };
}

export type Reach = 'main' | 'keypad' | 'none';

/** How a single stroke is reached on one layout: from the main keys, only from the keypad, or not at all. */
export function reachStroke(stroke: string, layout: LayoutName, platform: MatrixPlatform): Reach {
  const want = normalizeToken(stroke);
  const m = modsOf(want);
  return withHostTraits(platform, () => {
    for (const [code, levels] of Object.entries(LAYOUTS[layout] as Record<string, (string | null)[]>)) {
      if (resolvesTo(event(code, producedOnLayout(levels, m, platform), m), want)) return 'main';
    }
    for (const [code, key] of Object.entries(NAMED_KEYS)) {
      if (resolvesTo(event(code, key, m), want)) return 'main';
    }
    for (const [code, key] of Object.entries(KEYPAD_KEYS)) {
      if (resolvesTo(event(code, key, m), want)) return 'keypad';
    }
    return 'none';
  });
}

const GESTURES = /\+?(WheelUp|WheelDown|MiddleClick)$/;

/**
 * Every (platform, command) that no chord reaches from the main keys on every layout, keyed
 * `platform action chords`, with the layouts on which it is keypad-only or unreachable.
 */
export function layoutGaps(): Record<string, { keypadOnly: LayoutName[]; unreachable: LayoutName[] }> {
  const gaps: Record<string, { keypadOnly: LayoutName[]; unreachable: LayoutName[] }> = {};
  for (const platform of MATRIX_PLATFORMS) {
    const table = shippedBindingsFor(platform).bindings;
    for (const action of Object.keys(table).sort() as ActionId[]) {
      const chords = (table[action] ?? []).filter((t) => !GESTURES.test(t));
      if (chords.length === 0) continue;
      const keypadOnly: LayoutName[] = [];
      const unreachable: LayoutName[] = [];
      for (const layout of LAYOUT_NAMES) {
        const reach = reachCommand(chords, layout, platform);
        if (reach === 'keypad') keypadOnly.push(layout);
        if (reach === 'none') unreachable.push(layout);
      }
      if (keypadOnly.length + unreachable.length > 0) {
        gaps[`${platform} ${action} ${chords.map(normalizeToken).join(' | ')}`] = { keypadOnly, unreachable };
      }
    }
  }
  return gaps;
}

const RANK: Readonly<Record<Reach, number>> = { none: 0, keypad: 1, main: 2 };

/**
 * How a command is reached on one layout: by its best chord, where a chord is only as reachable as its least
 * reachable stroke. A keypad-only chord is no gap when the same command has a chord on the main keys (083 Phase 1).
 */
function reachCommand(chords: readonly string[], layout: LayoutName, platform: MatrixPlatform): Reach {
  let best: Reach = 'none';
  for (const token of chords) {
    let chord: Reach = 'main';
    for (const stroke of splitStrokes(token) ?? [token]) {
      const r = reachStroke(stroke, layout, platform);
      if (RANK[r] < RANK[chord]) chord = r;
    }
    if (RANK[chord] > RANK[best]) best = chord;
  }
  return best;
}
