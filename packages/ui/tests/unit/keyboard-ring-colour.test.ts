/**
 * 083 FR-039 — whatever the keyboard reaches is ringed in the theme's highlight colour (`activePanelBorder`), the
 * colour the section highlight and a focused row already use. Controls with no rule of their own drew Chromium's ring,
 * white in a dark theme, and others drew the accent; the maintainer asked for one colour.
 *
 * Read as text across every renderer stylesheet: a ring is declared, not computed, and a new rule in any file must not
 * reintroduce a second colour. A ring in the danger colour (an invalid value) is a different signal and stays. The
 * Markdown preview's rings are document content, not controls, and stay in the accent: 075 SC-005 limits that sheet to
 * colours theme-quality measures against the editor background (`preview-css-tokens.test.ts`).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RENDERER = fileURLToPath(new URL('../../src/renderer', import.meta.url));

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return cssFiles(path);
    return name.endsWith('.css') ? [path] : [];
  });
}

/** Content, not chrome: see the header. */
const EXEMPT = new Set(['preview/providers/markdown/markdown.css']);

const strip = (css: string): string => css.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every `selector { body }` whose selector names `:focus-visible` and whose body draws a solid outline. */
function rings(): { file: string; selector: string; outline: string; body: string }[] {
  return cssFiles(RENDERER).flatMap((file) =>
    [...strip(readFileSync(file, 'utf8')).matchAll(/([^{}]*:focus-visible[^{}]*)\{([^{}]*)\}/g)].flatMap((m) => {
      const outline = /outline:\s*([^;]*solid[^;]*);/.exec(m[2] ?? '')?.[1];
      return outline ? [{ file: file.slice(RENDERER.length + 1), selector: (m[1] ?? '').trim(), outline, body: m[2] ?? '' }] : [];
    }),
  );
}

describe('the keyboard focus ring (083 FR-039)', () => {
  it('is drawn in the highlight colour in every stylesheet, or the danger colour for an invalid value', () => {
    const found = rings();
    expect(found.length).toBeGreaterThan(20);
    const stray = found.filter((r) => !EXEMPT.has(r.file.split('\\').join('/'))).filter((r) => !/--throng-colour-activePanelBorder|--throng-colour-danger|var\(--danger\)/.test(r.outline));
    expect(stray.map((r) => `${r.file}: ${r.selector} → ${r.outline}`)).toEqual([]);
  });

  // One width and one corner radius, set once on the root, so the rings read as one style and change together.
  it('is drawn at the shared width with rounded corners, in every highlight-coloured ring', () => {
    const theme = strip(readFileSync(join(RENDERER, 'theme.css'), 'utf8'));
    expect(theme).toMatch(/--focus-ring-width:\s*1px;/);
    expect(theme).toMatch(/--focus-ring-radius:\s*3px;/);
    const highlight = rings().filter((r) => !EXEMPT.has(r.file.split('\\').join('/'))).filter((r) => /--throng-colour-activePanelBorder/.test(r.outline));
    const off = highlight.filter((r) => !/^var\(--focus-ring-width\) solid/.test(r.outline) || !/border-radius:/.test(r.body));
    expect(off.map((r) => `${r.file}: ${r.selector}`)).toEqual([]);
  });

  it('is drawn by default on any control with no rule of its own, as specific as one class so a control’s own rule wins', () => {
    const theme = strip(readFileSync(join(RENDERER, 'theme.css'), 'utf8'));
    const at = theme.indexOf(':where(button, a[href]');
    expect(at).toBeGreaterThan(-1);
    const rule = theme.slice(at, theme.indexOf('}', at));
    // Text entry and editable content keep their own focus treatment.
    expect(rule).toMatch(/:where\(:not\(\s*input,\s*textarea,\s*select,/);
    expect(rule).toMatch(/\):focus-visible \{\s*outline: var\(--focus-ring-width\) solid var\(--throng-colour-activePanelBorder\);/);
    // Before every control's own focus rule in the sheet, so equal specificity resolves to the control's.
    expect(at).toBeLessThan(theme.indexOf('.icon-button:focus-visible'));
    expect(at).toBeLessThan(theme.indexOf('.context-menu__item:focus-visible'));
  });

  // A list row stays ringed while Left or Right has put the keyboard on one of its own buttons.
  it.each([
    ['theme.css', '.project-item'],
    ['theme.css', '.subworkspace-item'],
    ['notifications/notifications.css', '.notification-entry'],
  ])('rings %s %s while one of its buttons has keyboard focus', (file, row) => {
    const found = rings().find((r) => r.file.split('\\').join('/') === file && r.selector.split(/,\s*/).includes(`${row}:has(button:focus-visible)`));
    expect(found?.outline).toMatch(/var\(--focus-ring-width\) solid var\(--throng-colour-activePanelBorder/);
  });

  // The tabs and the status bar's items painted over their section's outline: the box is an overlay above them.
  it.each([
    ['theme.css', ".tab-strip[data-section-focus='true'] > .tab-strip__ring", '.tab-strip__ring'],
    ['theme.css', ".throng-status-bar[data-section-focus='true']::after", ".throng-status-bar[data-section-focus='true']::after"],
  ])('%s draws the section box for %s above the section’s contents, at the shared width and radius', (file, shown, box) => {
    const css = strip(readFileSync(join(RENDERER, file), 'utf8'));
    const rule = (sel: string): string =>
      [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => (m[1] ?? '').split(/,\s*/).map((s) => s.trim()).includes(sel))?.[2] ?? '';
    expect(rule(shown)).not.toBe('');
    expect(rule(box)).toMatch(/border:\s*var\(--focus-ring-width\) solid var\(--throng-colour-activePanelBorder/);
    expect(rule(box)).toMatch(/border-radius:\s*var\(--focus-ring-radius\)/);
    expect(rule(box)).toMatch(/position:\s*absolute/);
    expect(rule(box)).toMatch(/z-index:\s*40/);
  });
});
