import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * The toolbar toggles (the find bar's and Find in Files' match modes, File Explorer's Follow the active file, a
 * preview's Fit) look and act as the panel title buttons do (the maintainer, 2026-12-08). A toggle has no pressed
 * background, so the pointer's hover never reads as its on state: a click used to leave the hover and the pressed
 * background the same colour, and the toggle looked unchanged. On is the full-strength glyph; off is the muted glyph
 * struck through. Find in Files keeps a border at rest, as the app's own icon buttons do.
 *
 * Layer: unit. Reads the stylesheets as text; the colours are theme tokens jsdom does not resolve.
 */

const DIR = join(process.cwd(), 'packages', 'ui', 'src', 'renderer');
const css = (file: string): string => readFileSync(join(DIR, file), 'utf8');

/** The declarations of the rule whose selector is exactly `selector`, at a line start. */
function rule(sheet: string, selector: string): Record<string, string> {
  const start = sheet.search(new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{`, 'm'));
  expect(start, selector).toBeGreaterThanOrEqual(0);
  const body = sheet.slice(sheet.indexOf('{', start) + 1, sheet.indexOf('}', start));
  return Object.fromEntries(
    body
      .split(';')
      .map((d) => d.replace(/\/\*[\s\S]*?\*\//g, '').trim())
      .filter((d) => d.includes(':'))
      .map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]),
  );
}

const HOVER = ':where(body:not([data-window-blurred]))';

describe('a toolbar toggle is drawn as a panel title button', () => {
  const toggle = css('common/setting-toggle.css');

  it('has no pressed background: on and off differ by the glyph, and off is struck through', () => {
    expect(toggle).not.toMatch(/\.icon-toggle\[aria-pressed='true'\][^{]*\{[^}]*background/);
    expect(rule(toggle, ".icon-toggle[aria-pressed='false']::after").content).toBe("''");
    expect(toggle).toMatch(/\.icon-toggle\[aria-pressed='false'\] \.icon \{\s*color: var\(--throng-colour-textMuted\)/);
    expect(toggle).toMatch(/\.icon-toggle\[aria-pressed='true'\] \.icon \{\s*color: var\(--throng-colour-text\)/);
  });

  it('the find bar’s buttons are the title buttons’ look: no Confirm colours, hoverSurface on hover', () => {
    const bar = css('search/find-bar.css');
    const at = rule(bar, '.find-bar-btn');
    expect(Object.values(at).join(' ')).not.toMatch(/confirmButton/);
    expect(at.background).toBe('transparent');
    expect(rule(bar, `${HOVER} .find-bar-btn:hover:not(:disabled)`).background).toBe('var(--throng-colour-hoverSurface)');
    expect(bar).not.toMatch(/\.find-bar-btn--on/);
  });

  it('Find in Files’ buttons keep a border at rest, as the app’s icon buttons do', () => {
    const fif = rule(css('find-in-files/find-in-files.css'), '.fif-btn');
    expect(fif.border).toMatch(/solid var\(--throng-colour-border\)/);
  });

  it('File Explorer’s Follow toggle has no pressed background', () => {
    expect(rule(css('explorer/explorer.css'), ".explorer-toolbar__btn.setting-toggle[aria-pressed='true']").background).toBe(
      'transparent',
    );
  });

  it('a preview’s view toolbar draws no accent behind a pressed Fit', () => {
    expect(css('preview/diagram/diagram.css')).not.toMatch(/\[aria-pressed='true'\][^{]*\{[^}]*background/);
  });
});
