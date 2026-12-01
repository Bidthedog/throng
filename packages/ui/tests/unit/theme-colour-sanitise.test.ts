import { describe, expect, it, vi } from 'vitest';
import { THRONG_THEME, resolveColour, toCssVariables, type Theme } from '@throng/core';

vi.mock('electron', () => ({ BrowserWindow: class {}, ipcMain: { on: () => undefined, handle: () => undefined }, screen: {} }));

import { setGhostTheme, shellHtml } from '../../src/main/ghost-window.js';

/**
 * 082 FR-064 — a colour value read from a theme is used only as a colour in every window. A value that is not one
 * falls back to its token's default, and no theme value adds markup, a style rule or script to the ghost window or to
 * any theme-to-CSS path.
 *
 * Layer: unit — the shared theme-to-CSS functions in core, and the ghost window's shell page.
 */
const HOSTILE = [
  '#111}</style><script>window.x=1</script><style>',
  'red;} body{display:none',
  'url(https://example.test/x.png)',
  'rgb(0,0,0);background:url(x)',
  '"><img src=x onerror=1>',
  '#12345',
  'expression(1)',
  '/* a */ red',
  '',
  '   ',
];

function themeWith(token: string, value: unknown): Theme {
  return { ...THRONG_THEME, colours: { ...THRONG_THEME.colours, [token]: value as string } };
}

describe('theme values that are not colours (FR-064)', () => {
  it.each(HOSTILE)('toCssVariables keeps the default for %j', (value) => {
    const vars = toCssVariables(themeWith('accent', value));
    expect(vars['--throng-colour-accent']).toBe(THRONG_THEME.colours.accent);
    expect(Object.values(vars).join('\n')).not.toMatch(/<|>|\{|\}|url\(|expression/);
  });

  it.each(HOSTILE)('resolveColour keeps the default for %j', (value) => {
    expect(resolveColour(themeWith('surface', value), 'surface')).toBe(THRONG_THEME.colours.surface);
  });

  it('keeps a carved-out token on its parent when its own value is not a colour', () => {
    const theme = { ...themeWith('surface', '#123456'), colours: { ...THRONG_THEME.colours, surface: '#123456', hoverSurface: '<b>' } };
    expect(toCssVariables(theme)['--throng-colour-hoverSurface']).toBe('#123456');
  });

  it('leaves an optional token unset when its value is not a colour', () => {
    expect(toCssVariables(themeWith('iconColour', 'x}</style>'))['--throng-colour-iconColour']).toBeUndefined();
  });

  it.each(['#abc', '#abcd', '#aabbcc', '#aabbccdd', 'rgb(1, 2, 3)', 'rgba(0 0 0 / 50%)', 'hsl(120deg 40% 50%)', 'transparent', 'red'])(
    'keeps the colour %s as written',
    (value) => {
      expect(toCssVariables(themeWith('accent', value))['--throng-colour-accent']).toBe(value);
    },
  );

  it('keeps every colour the shipped theme holds', () => {
    const vars = toCssVariables(THRONG_THEME);
    for (const [token, value] of Object.entries(THRONG_THEME.colours)) {
      if (value.trim() !== '') expect(vars[`--throng-colour-${token}`], token).toBe(value.trim());
    }
  });
});

describe('the drag ghost window’s page (FR-064)', () => {
  const page = (): string => decodeURIComponent(shellHtml().replace(/^data:text\/html;charset=utf-8,/, ''));
  const own = (html: string): number => (html.match(/<script/g) ?? []).length;

  it.each(HOSTILE)('adds nothing to the page for %j', (value) => {
    const before = page();
    setGhostTheme({ surface: value, surfaceActive: value, text: value, accent: value, border: value });
    const after = page();
    expect(own(after)).toBe(own(before));
    expect((after.match(/<\/style>/g) ?? []).length).toBe((before.match(/<\/style>/g) ?? []).length);
    expect(after).not.toContain('window.x=1');
    expect(after).not.toContain('onerror');
    expect(after).toContain('--g-surface:#1e1f23');
  });

  it('uses a colour a theme gives', () => {
    setGhostTheme({ surface: '#010203', surfaceActive: '#040506', text: '#070809', accent: 'red', border: 'rgb(1, 2, 3)' });
    expect(page()).toContain('--g-surface:#010203;--g-surface-active:#040506;--g-text:#070809;--g-accent:red;--g-border:rgb(1, 2, 3)');
  });
});
