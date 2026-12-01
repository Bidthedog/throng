import { describe, expect, it } from 'vitest';
import { THRONG_THEME, buildShippedDefaults, completeTheme, planThemeUpgrade, reservedThemeNames, resolveSplitColour, themeFillSource, toCssVariables, type Theme } from '@throng/core';

/**
 * 082 FR-139, FR-140 — a custom theme's missing hover link underline comes from the theme's own colours: its resting
 * link underline at full strength, else its accent at full strength; never from the base theme and never at the
 * resting underline's faded strength. An upgrade writes that value and leaves a present one alone; built-ins keep
 * their shipped values.
 *
 * Layer: unit — pure derivation over theme data.
 */
const SHIPPED = buildShippedDefaults();
const BASE_HOVER = THRONG_THEME.colours.linkUnderlineHover;

/** A custom theme that sets only what a test names, over throng's other colours. */
function custom(colours: Record<string, string>): Theme {
  const full = { ...THRONG_THEME, name: 'My theme', colours: { ...THRONG_THEME.colours, ...colours } } as Theme;
  const rest = { ...full.colours } as Record<string, string>;
  delete rest.linkUnderlineHover;
  return { ...full, colours: rest } as Theme;
}
function withoutKeys(theme: Theme, keys: string[]): Theme {
  const colours = { ...theme.colours } as Record<string, string>;
  for (const k of keys) delete colours[k];
  return { ...theme, colours } as Theme;
}

const hoverOf = (theme: Theme): string | undefined => (theme.colours as Record<string, string>).linkUnderlineHover;

describe('a custom theme with no hover link underline', () => {
  it('draws it from its own resting underline at full strength', () => {
    const theme = custom({ linkUnderline: '#11223373' });
    expect(hoverOf(completeTheme('My theme', theme, SHIPPED))).toBe('#112233');
  });

  it('draws it from its own accent at full strength when the resting underline is unset too', () => {
    const theme = withoutKeys(custom({ accent: '#aabbccdd' }), ['linkUnderline']);
    expect(hoverOf(completeTheme('My theme', theme, SHIPPED))).toBe('#aabbcc');
  });

  it('is never the base theme’s value', () => {
    const theme = custom({ linkUnderline: '#010203' });
    const hover = hoverOf(completeTheme('My theme', theme, SHIPPED));
    expect(hover).not.toBe(BASE_HOVER);
    expect(hover).toBe('#010203');
  });

  it('is not faded to the resting underline’s strength', () => {
    const theme = custom({ linkUnderline: '#33445566' });
    const hover = hoverOf(themeFillSource('My theme', SHIPPED, SHIPPED.themes.throng, theme));
    expect(hover).toBe('#334455');
  });
});

describe('drawn without the upgrade having run (FR-139, SC-054)', () => {
  it('resolves at full strength from the resting underline, as the file would be written', () => {
    const theme = custom({ linkUnderline: '#11223373' });
    expect(resolveSplitColour(theme, 'linkUnderlineHover')).toBe('#112233');
    expect(toCssVariables(theme)['--throng-colour-linkUnderlineHover']).toBe('#112233');
  });

  it('resolves from the accent at full strength when the resting underline is unset', () => {
    const theme = withoutKeys(custom({ accent: '#aabbccdd' }), ['linkUnderline']);
    expect(resolveSplitColour(theme, 'linkUnderlineHover')).toBe('#aabbcc');
  });

  it('keeps a hover underline the theme sets itself exactly as written', () => {
    const theme = custom({ linkUnderline: '#11223373' });
    (theme.colours as Record<string, string>).linkUnderlineHover = '#fedcba80';
    expect(resolveSplitColour(theme, 'linkUnderlineHover')).toBe('#fedcba80');
  });
});

describe('the upgrade', () => {
  it('writes the value the theme’s own colours give, never the base theme’s', () => {
    const theme = custom({ linkUnderline: '#a1b2c3' });
    const plan = planThemeUpgrade({ shipped: SHIPPED, present: { 'My theme': theme }, throngBase: SHIPPED.themes.throng! });
    const filled = plan.fillThemes.find((f) => f.name === 'My theme')?.theme;
    expect(hoverOf(filled!)).toBe('#a1b2c3');
  });

  it('leaves a hover link underline already in the file as it is', () => {
    const theme = custom({ linkUnderline: '#a1b2c3' });
    (theme.colours as Record<string, string>).linkUnderlineHover = '#fedcba';
    const plan = planThemeUpgrade({ shipped: SHIPPED, present: { 'My theme': theme }, throngBase: SHIPPED.themes.throng! });
    const filled = plan.fillThemes.find((f) => f.name === 'My theme')?.theme ?? theme;
    expect(hoverOf(filled)).toBe('#fedcba');
  });
});

describe('a built-in theme', () => {
  it.each(reservedThemeNames(SHIPPED))('%s keeps its shipped hover link underline', (name) => {
    const shipped = SHIPPED.themes[name]!;
    const withoutHover = withoutKeys(shipped, ['linkUnderlineHover']);
    expect(hoverOf(completeTheme(name, withoutHover, SHIPPED))).toBe(hoverOf(shipped));
  });
});
