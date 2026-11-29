import { describe, expect, it } from 'vitest';
import {
  ALL_DEFAULT_THEMES,
  THEME_METADATA,
  THRONG_THEME,
  TINT_TOKENS,
  buildShippedDefaults,
  completeTheme,
  parseHexAlpha,
  planLinkUnderlineAlphaUpgrade,
  resolveColour,
  type Theme,
} from '@throng/core';
import { hexToRgb } from '../../src/config/colour-math.js';

/**
 * #750 — every tint the stylesheets used to mix is a translucent theme colour. Layer: unit — the derivation, the
 * shipped values and the descriptors are plain data; `preview-css-tokens.test.ts` and the notification tests read the
 * stylesheets.
 */

type Rgb = { r: number; g: number; b: number };

/** What the old `color-mix(in srgb, from P%, base)` drew, over `under` when the mix went toward transparent. */
function oldMix(from: string, percent: number, base: string): Rgb {
  const a = hexToRgb(from);
  const b = hexToRgb(base);
  const p = percent / 100;
  return { r: a.r * p + b.r * (1 - p), g: a.g * p + b.g * (1 - p), b: a.b * p + b.b * (1 - p) };
}

/** What the new tint draws, layered over `base`. */
function layered(tint: string, base: string): Rgb {
  const t = parseHexAlpha(tint)!;
  const b = hexToRgb(base);
  return { r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a) };
}

/**
 * What each stylesheet mixed before #750, read off the old rules: source colour, strength, the colour the mix went toward
 * (absent: transparent) and, for the JSON flash border, the fixed colour. A frozen literal so a change to `TINT_RULES`
 * that moves a shipped value fails here.
 */
const PRE_750: Readonly<Record<string, readonly [string, number, string?, string?]>> = {
  notificationErrorTint: ['danger', 16, 'surfaceActive'],
  notificationWarningTint: ['warning', 16, 'surfaceActive'],
  notificationAttentionTint: ['attentionMark', 16, 'surfaceActive'],
  notificationInfoTint: ['accent', 16, 'surfaceActive'],
  notificationSuccessTint: ['success', 16, 'surfaceActive'],
  noticePulseRing: ['accent', 45],
  noticeAffectedRule: ['textMuted', 35],
  modalScrimPanel: ['appBg', 45],
  modalScrimApp: ['appBg', 60],
  modalWarningTint: ['danger', 14],
  clashNewerTint: ['accent', 14],
  linkUnderline: ['linkUnderline', 45],
  statusBarAdminTint: ['danger', 14],
  panelAttentionHeader: ['attentionMark', 30, 'sidebarBg'],
  panelNoticeFilesTint: ['border', 22],
  panelNoticeFileRule: ['border', 55],
  tabDropTarget: ['accent', 22],
  dropZoneHover: ['accent', 35],
  dropZonePreview: ['accent', 12],
  gridSelection: ['accent', 22],
  pdfTextSelection: ['editorSelection', 55],
  editorActiveLineTint: ['editorFg', 6],
  editorFocusToggleOn: ['accentText', 22],
  syncMark: ['accent', 22],
  calloutNeutralTint: ['calloutNeutral', 12, 'editorBg'],
  calloutInfoTint: ['calloutInfo', 12, 'editorBg'],
  calloutAccentTint: ['calloutAccent', 12, 'editorBg'],
  calloutSuccessTint: ['calloutSuccess', 12, 'editorBg'],
  calloutQuestionTint: ['calloutQuestion', 12, 'editorBg'],
  calloutWarningTint: ['calloutWarning', 12, 'editorBg'],
  calloutDangerTint: ['calloutDanger', 12, 'editorBg'],
  explorerActiveFile: ['accent', 10],
  explorerDropTarget: ['accent', 22],
  categoryHeaderMinimised: ['categoryHeaderBackground', 45, 'sidebarBg'],
  jsonErrorTint: ['danger', 12],
  jsonErrorFlashTint: ['danger', 34],
  jsonErrorHeldTint: ['danger', 28],
  jsonErrorFlashBorder: ['danger', 80, undefined, '#ffffff'],
  jsonWarningTint: ['warning', 12],
  jsonExternalTint: ['accent', 14],
};

const THEMES: ReadonlyArray<readonly [string, Theme]> = [['throng', THRONG_THEME], ...Object.entries(ALL_DEFAULT_THEMES)];

describe('each theme draws its tints as its old mixes did', () => {
  it.each(THEMES)('%s', (name, theme) => {
    expect(Object.keys(PRE_750).sort()).toEqual([...TINT_TOKENS].sort());
    for (const token of TINT_TOKENS) {
      const [from, percent, over, toward] = PRE_750[token]!;
      const rule = { from, percent, over, toward };
      const value = theme.colours[token];
      expect(value, `${name}.${token}`).toBeDefined();
      // A tint drawn from itself (`linkUnderline`) had, before #750, the colour its hover twin still carries.
      const source = resolveColour(theme, rule.from === token ? 'linkUnderlineHover' : rule.from);
      if (rule.toward !== undefined) {
        // An opaque mix toward a fixed colour, stored opaque.
        const want = oldMix(source, rule.percent, rule.toward);
        const got = hexToRgb(value!);
        for (const c of ['r', 'g', 'b'] as const) expect(Math.abs(got[c] - want[c]), `${name}.${token}.${c}`).toBeLessThanOrEqual(1);
        continue;
      }
      // Over the colour it is layered on (or, for a tint over whatever is beneath, over the theme's own background):
      // within one 8-bit step of the mix, the most a two-digit alpha can differ by.
      const base = resolveColour(theme, rule.over ?? 'appBg');
      const want = oldMix(source, rule.percent, base);
      const got = layered(value!, base);
      for (const c of ['r', 'g', 'b'] as const) expect(Math.abs(got[c] - want[c]), `${name}.${token}.${c}`).toBeLessThanOrEqual(1);
    }
  });
});

describe('a custom theme takes its missing tints from its own colours', () => {
  it('derives them from the custom theme, not from throng', () => {
    const custom: Theme = { ...THRONG_THEME, name: 'Mine', colours: { danger: '#00ff00', accent: '#0000ff' } };
    const done = completeTheme('Mine', custom, buildShippedDefaults());
    expect(done.colours.notificationErrorTint).toBe('#00ff0029');
    expect(done.colours.explorerActiveFile).toBe('#0000ff1a');
    // A tint the user set is theirs: the fill never replaces it.
    const set = completeTheme('Mine', { ...custom, colours: { ...custom.colours, notificationErrorTint: '#12345678' } });
    expect(set.colours.notificationErrorTint).toBe('#12345678');
  });

  it('follows the custom theme\'s own split chain for a source it leaves unset', () => {
    // `linkUnderline` unset follows the theme's `accent`, at its shipped 45%.
    const done = completeTheme('Mine', { ...THRONG_THEME, name: 'Mine', colours: { accent: '#ff0000' } });
    expect(done.colours.linkUnderline).toBe('#ff000073');
  });
});

describe('an opaque link underline on disk takes the alpha it was drawn at (#750)', () => {
  it('gives an opaque value 45% once, below version 44, in any theme', () => {
    const theme = { name: 'Mine', colours: { linkUnderline: '#6aa3ff', accent: '#000000' } };
    expect(planLinkUnderlineAlphaUpgrade(theme, 43)?.colours.linkUnderline).toBe('#6aa3ff73');
    expect(planLinkUnderlineAlphaUpgrade(theme, 0)?.colours.accent, 'nothing else moves').toBe('#000000');
  });

  it('owes nothing at version 44, to a translucent value, or to an unset one', () => {
    expect(planLinkUnderlineAlphaUpgrade({ colours: { linkUnderline: '#6aa3ff' } }, 44)).toBeUndefined();
    expect(planLinkUnderlineAlphaUpgrade({ colours: { linkUnderline: '#6aa3ff73' } }, 43)).toBeUndefined();
    expect(planLinkUnderlineAlphaUpgrade({ colours: {} }, 43)).toBeUndefined();
  });

  it('never fades an already-derived underline again when a theme is derived twice', () => {
    expect(completeTheme('Mine', completeTheme('Mine', { ...THRONG_THEME, name: 'Mine' })).colours.linkUnderline).toBe(
      THRONG_THEME.colours.linkUnderline,
    );
    expect(THRONG_THEME.colours.linkUnderline).toBe('#6aa3ff73');
  });
});

describe('every tint is a translucent colour setting', () => {
  it('offers an opacity strip on each tint, and on no other colour', () => {
    const colours = THEME_METADATA.filter((d) => d.control === 'colour');
    const tints = new Set(TINT_TOKENS.map((t) => `colours.${t}`));
    for (const d of colours) expect(d.alpha === true, d.key).toBe(tints.has(d.key));
    expect(colours.filter((d) => d.alpha).length).toBe(TINT_TOKENS.length);
  });
});
