/**
 * 082 FR-064 (T249) — a diagram's colours and font reach mermaid and the page's style only as colours and a font family:
 * a theme value that is neither falls back to the default theme's.
 *
 * Layer: unit — `diagramThemeFrom` is pure over a theme.
 */
import { describe, expect, it } from 'vitest';
import { THRONG_THEME, type Theme } from '@throng/core';
import { diagramThemeFrom } from '../../../src/renderer/preview/diagram/diagram-theme.js';

const themeWith = (colours: Record<string, string>, family?: string): Theme => ({
  ...THRONG_THEME,
  colours: { ...THRONG_THEME.colours, ...colours },
  fonts: { ...THRONG_THEME.fonts, ...(family === undefined ? {} : { family }) },
});

describe('diagram theme values (FR-064)', () => {
  it.each(['red;} body{display:none', '#111}</style><script>x</script>', 'url(https://example.test/x)', '"><img src=x onerror=1>'])(
    'keeps the default colour for %j',
    (value) => {
      const diagram = diagramThemeFrom(themeWith({ editorBg: value, editorFg: value, accent: value, border: value, surfaceActive: value }));
      expect(diagram.background).toBe(THRONG_THEME.colours.editorBg);
      expect(diagram.foreground).toBe(THRONG_THEME.colours.editorFg);
      expect(diagram.accent).toBe(THRONG_THEME.colours.accent);
      expect(diagram.border).toBe(THRONG_THEME.colours.border);
      expect(diagram.surface).toBe(THRONG_THEME.colours.surfaceActive);
    },
  );

  it('keeps a colour a theme gives', () => {
    expect(diagramThemeFrom(themeWith({ accent: 'rgb(1, 2, 3)', border: '#abcdef' })).accent).toBe('rgb(1, 2, 3)');
  });

  it.each(["x'; } body{display:none", 'Arial</style><script>', 'url(x)', 'a;b', 'a{b}'])('keeps the default font family for %j', (family) => {
    expect(diagramThemeFrom(themeWith({}, family)).fontFamily).toBe(THRONG_THEME.fonts.family);
  });

  it.each(['Segoe UI, system-ui, sans-serif', "'Helvetica Neue', Arial", '"Fira Code", monospace'])('keeps the font family %s', (family) => {
    expect(diagramThemeFrom(themeWith({}, family)).fontFamily).toBe(family);
  });
});
