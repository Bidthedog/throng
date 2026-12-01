/**
 * A diagram's colours and font, from the active theme's tokens (054 FR-046, research R5).
 *
 * Concrete values, never `var(--throng-…)`: mermaid derives shades from the colours it is given, and a CSS
 * variable reference is not a colour it can compute with. A token the active theme leaves out is the
 * default theme's (`THRONG_THEME`, which every theme falls back to) — this file paints no colour of its own.
 * `key` identifies the set, so a body re-renders its diagrams exactly when the theme changes something a
 * diagram uses.
 */
import { THRONG_THEME, cssColourOr, type Theme } from '@throng/core';

export interface DiagramTheme {
  readonly background: string;
  readonly foreground: string;
  readonly muted: string;
  readonly accent: string;
  readonly border: string;
  readonly surface: string;
  readonly selection: string;
  readonly fontFamily: string;
  /** Changes whenever any value above does. */
  readonly key: string;
}

/**
 * `token` from the active theme, else the default theme's. 082 FR-064: a value that is not a colour is the default's, so
 * nothing but a colour reaches mermaid or the page's style.
 */
function colour(theme: Theme, token: string): string {
  return cssColourOr(theme.colours[token], THRONG_THEME.colours[token] ?? '');
}

/** A font family list: names, commas, spaces and quotes only, so it cannot close a rule or open a function. */
const FONT_FAMILY = /^[\w .,'"-]{1,200}$/;

function fontFamily(theme: Theme): string {
  return FONT_FAMILY.test(theme.fonts.family) ? theme.fonts.family : THRONG_THEME.fonts.family;
}

export function diagramThemeFrom(theme: Theme): DiagramTheme {
  const values = {
    // The diagram sits on the document page, so its ground is the page's.
    background: colour(theme, 'editorBg'),
    foreground: colour(theme, 'editorFg'),
    muted: colour(theme, 'textMuted'),
    accent: colour(theme, 'accent'),
    border: colour(theme, 'border'),
    surface: colour(theme, 'surfaceActive'),
    selection: colour(theme, 'editorSelection'),
    fontFamily: fontFamily(theme),
  };
  return { ...values, key: JSON.stringify(values) };
}
