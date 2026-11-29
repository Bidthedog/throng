import { describe, expect, it } from 'vitest';
import {
  ALL_DEFAULT_THEMES,
  ENTRY_BASE_SURFACE_TOKEN,
  ENTRY_SEVERITIES,
  ENTRY_TINT_TOKEN,
  TINT_RULES,
  parseHexAlpha,
  ENTRY_TYPE_ICON_TOKEN,
  THRONG_THEME,
  resolveColour,
} from '@throng/core';
import { contrastRatio, hexToRgb } from '../../../src/config/colour-math.js';
import { isIconKey } from '../../../src/icons/icon-keys.js';

/**
 * 068 T103–T105 (FR-071, FR-074) — what a Notifications panel entry looks like by TYPE: a pastel tint of the type's colour
 * behind its text, and an icon of its own. Layer: unit — the mapping and the theme data are plain; the stylesheet and the
 * rendering are `notification-entry-look.test.ts`'s (component).
 */

/** A translucent tint layered over the opaque `bg`, as the stylesheet's gradient-over-surface draws it. */
const blend = (tint: string, bg: string): string => {
  const a = parseHexAlpha(tint)!;
  const b = hexToRgb(bg);
  const mix = (x: number, y: number): number => Math.round(x * a.a + y * (1 - a.a));
  return `#${[mix(a.r, b.r), mix(a.g, b.g), mix(a.b, b.b)].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
};

const THEMES = [['throng', THRONG_THEME] as const, ...Object.entries(ALL_DEFAULT_THEMES)];

describe('the tint is pastel and the text stays readable (FR-071)', () => {
  it('ships as a modest share of the type colour, so it is understated', () => {
    for (const severity of ENTRY_SEVERITIES) {
      const rule = TINT_RULES[ENTRY_TINT_TOKEN[severity]]!;
      expect(rule.percent, severity).toBeGreaterThan(0);
      expect(rule.percent, severity).toBeLessThanOrEqual(20);
    }
  });

  it.each(THEMES)('%s: the entry text reaches 4.5:1 on every type\'s tint', (_name, theme) => {
    const surface = resolveColour(theme, ENTRY_BASE_SURFACE_TOKEN);
    const text = resolveColour(theme, 'text');
    for (const severity of ENTRY_SEVERITIES) {
      const tint = blend(resolveColour(theme, ENTRY_TINT_TOKEN[severity]), surface);
      expect(contrastRatio(text, tint), `${severity} in ${_name}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('maps every type to a tint each theme carries', () => {
    expect(Object.keys(ENTRY_TINT_TOKEN).sort()).toEqual([...ENTRY_SEVERITIES].sort());
    for (const [name, theme] of THEMES) {
      for (const severity of ENTRY_SEVERITIES) {
        expect(theme.colours[ENTRY_TINT_TOKEN[severity]], `${name}.${severity}`).toMatch(/^#[0-9a-f]{8}$/);
      }
    }
  });
});

describe('every type has its own themeable icon (FR-074)', () => {
  const tokens = ENTRY_SEVERITIES.map((s) => ENTRY_TYPE_ICON_TOKEN[s]);

  it('five types, five different tokens', () => {
    expect(new Set(tokens).size).toBe(ENTRY_SEVERITIES.length);
  });

  it('draws every one from a key the default icon set defines (069)', () => {
    for (const token of tokens) expect(isIconKey(token), token).toBe(true);
  });
});
