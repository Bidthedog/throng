// Writes the keyboard-layout fixture the layout-matrix test reads (083 FR-003, research R3).
//
// For each layout, compiles the XKB keymap (`setxkbmap -print | xkbcomp`) and records, per physical key (by its
// DOM `KeyboardEvent.code`), the character each of the four levels produces: plain, Shift, AltGr, AltGr+Shift.
// A dead key is recorded as `Dead`, a level the layout leaves empty as null. Keysyms map to characters through
// X11's keysymdef.h. Linux only, run by hand when a layout is added; the JSON is committed, so the test needs no
// XKB. XKB gives some letters an AltGr character Windows does not (German AltGr+A, for one), so the fixture errs
// toward reporting an AltGr loss.
//
//   node scripts/keyboard-layouts-fixture.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../packages/ui/tests/shared/keyboard-layouts.json');

/** The ten layouts: the issue's seven (#442) and the AltGr check's seven, merged. */
const LAYOUTS = {
  US: 'us',
  UK: 'gb',
  German: 'de',
  French: 'fr',
  Spanish: 'es',
  Italian: 'it',
  Nordic: 'se',
  Polish: 'pl',
  SwissGerman: 'ch',
  Czech: 'cz',
};

/** XKB key name → DOM `code`, for the main block (the keys a chord can sit on). */
const CODE_OF = {
  TLDE: 'Backquote', BKSL: 'Backslash', LSGT: 'IntlBackslash',
  AE11: 'Minus', AE12: 'Equal', AD11: 'BracketLeft', AD12: 'BracketRight',
  AC10: 'Semicolon', AC11: 'Quote', AB08: 'Comma', AB09: 'Period', AB10: 'Slash',
};
'1234567890'.split('').forEach((d, i) => { CODE_OF[`AE${String(i + 1).padStart(2, '0')}`] = `Digit${d}`; });
'QWERTYUIOP'.split('').forEach((l, i) => { CODE_OF[`AD${String(i + 1).padStart(2, '0')}`] = `Key${l}`; });
'ASDFGHJKL'.split('').forEach((l, i) => { CODE_OF[`AC${String(i + 1).padStart(2, '0')}`] = `Key${l}`; });
'ZXCVBNM'.split('').forEach((l, i) => { CODE_OF[`AB${String(i + 1).padStart(2, '0')}`] = `Key${l}`; });

/**
 * Keysym name → character, from keysymdef.h: the `U+XXXX` comment where there is one, else the value itself when
 * it is Latin-1 (deprecated aliases such as `masculine` carry no comment but keep the Latin-1 value).
 */
function keysymTable() {
  const table = new Map();
  const src = readFileSync('/usr/include/X11/keysymdef.h', 'utf8');
  for (const m of src.matchAll(/^#define XK_(\w+)\s+0x([0-9a-f]+)\s*(?:\/\*[ (]*U\+([0-9A-F]{4,6}))?/gim)) {
    const value = Number.parseInt(m[2], 16);
    if (m[3]) table.set(m[1], String.fromCodePoint(Number.parseInt(m[3], 16)));
    else if (value >= 0x20 && value <= 0xff && value !== 0x7f) table.set(m[1], String.fromCodePoint(value));
  }
  return table;
}

function charOf(sym, table) {
  if (sym === undefined || sym === 'NoSymbol' || sym === 'VoidSymbol') return null;
  if (sym.startsWith('dead_')) return 'Dead';
  const u = /^U([0-9A-Fa-f]{4,6})$/.exec(sym);
  if (u) return String.fromCodePoint(Number.parseInt(u[1], 16));
  if (/^[0-9]$/.test(sym)) return sym;
  return table.get(sym) ?? null;
}

function layoutTable(xkbLayout, table) {
  const rules = execFileSync('setxkbmap', ['-print', '-layout', xkbLayout], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const keymap = execFileSync('xkbcomp', ['-xkb', '-', '-'], { input: rules, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
  const keys = {};
  for (const m of keymap.matchAll(/key <(\w+)>\s*\{([^}]*)\}/g)) {
    const code = CODE_OF[m[1]];
    if (!code) continue;
    const syms = /symbols\[Group1\]\s*=\s*\[([^\]]*)\]/.exec(m[2]) ?? /\[([^\]]*)\]/.exec(m[2]);
    if (!syms) continue;
    const levels = syms[1].split(',').map((s) => s.trim());
    keys[code] = [0, 1, 2, 3].map((i) => charOf(levels[i], table));
  }
  return Object.fromEntries(Object.entries(keys).sort(([a], [b]) => a.localeCompare(b)));
}

const table = keysymTable();
const fixture = {};
for (const [name, xkb] of Object.entries(LAYOUTS)) fixture[name] = layoutTable(xkb, table);
writeFileSync(out, `${JSON.stringify(fixture, null, 2)}\n`, 'utf8');
console.log(`[keyboard-layouts] wrote ${Object.keys(fixture).length} layouts to ${out}`);
