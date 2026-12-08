import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Every panel has the same parts, a title bar, a body and a status bar, and each keyboard mode draws them one way
 * whatever the panel holds (the maintainer, 2026-12-07). In Panel Body Mode the panel's body box is the one ring: an
 * overlay above whatever the content draws, so a grid's sticky header, a PDF's text layers or a page's frame never
 * cover it. No content draws a ring round its whole surface, which earlier differed by panel type and showed for a
 * click as well; a control inside the content keeps its own.
 *
 * Layer: unit — jsdom applies no stylesheet and computes no stacking, so the rules are read from source, as
 * `terminal-find-bar-layer-css.test.ts` reads its own. Which element carries the box is `panel-body-ring.test.ts`.
 */
const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(`../../src/renderer/${path}`, import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ');

function declarationsOf(css: string, selector: string): Map<string, string> {
  for (const m of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    if (m[1].trim().replace(/\s+/g, ' ') !== selector) continue;
    const declarations = new Map<string, string>();
    for (const part of m[2].split(';')) {
      const colon = part.indexOf(':');
      if (colon < 0) continue;
      declarations.set(part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim());
    }
    return declarations;
  }
  throw new Error(`no rule for ${selector}`);
}

describe('Panel Body Mode’s ring is the panel’s body box, for every panel type', () => {
  it('the body box is an overlay above anything the content draws', () => {
    const ring = declarationsOf(read('theme.css'), ".panel-box__body[data-section-focus='true']::after");
    expect(ring.get('content')).toBe("''");
    expect(ring.get('position')).toBe('absolute');
    expect(ring.get('pointer-events')).toBe('none');
    expect(Number(ring.get('z-index'))).toBeGreaterThanOrEqual(10);
    expect(ring.get('border')).toMatch(/var\(--focus-ring-width\) solid var\(--throng-colour-activePanelBorder/);
  });

  it('Panel Body Mode draws the box a pixel thicker than Panel Mode, on the same overlay', () => {
    const thick = declarationsOf(read('theme.css'), ".panel-box__body[data-section-focus='true'][data-panel-body-mode]::after");
    expect(thick.get('border-width')).toBe('calc(var(--focus-ring-width) + 1px)');
    // Width only: no margin, padding or inset, so the panel's layout does not move between the modes.
    expect([...thick.keys()]).toEqual(['border-width']);
  });

  it('a surface the content focuses as a whole draws no outline of its own', () => {
    const theme = read('theme.css');
    expect(
      declarationsOf(
        theme,
        '.panel-box__body [data-panel-focus-first]:not(input, select, textarea, button):focus-visible, .preview-panel__body:focus-visible',
      ).get('outline'),
    ).toBe('none');
    expect(declarationsOf(read('preview/providers/pdf/pdf.css'), '.preview-pdf:focus-visible').get('outline')).toBe('none');
  });

  it('a form control that is the panel’s first stop keeps its own ring (the Blank Panel’s Panel Type drop-down)', () => {
    const theme = read('theme.css');
    // Every rule that takes the outline from a first-stop surface leaves the form controls out.
    const suppressions = [...theme.matchAll(/([^{};]*\[data-panel-focus-first\][^{};]*)\{[^{}]*outline:\s*none/g)];
    expect(suppressions.length).toBeGreaterThan(0);
    for (const [, selector] of suppressions) {
      const marks = selector.split('[data-panel-focus-first]').length - 1;
      expect(selector.split('[data-panel-focus-first]:not(input, select, textarea, button)').length - 1).toBe(marks);
    }
    expect(declarationsOf(read('panel-type/panel-type.css'), ".panel-type-form select:focus, .panel-type-form input[type='text']:focus").get('outline')).toMatch(
      /solid/,
    );
  });

  it.each([
    ['grid/grid.css', /\.data-grid:focus-visible::after/],
    ['preview/providers/pdf/pdf.css', /\.preview-pdf-view:has\([^)]*\)::after/],
    ['preview/providers/html/html.css', /\.preview-html__stage:has\([^)]*\)::after/],
    ['preview/diagram/diagram.css', /\.preview-diagram-frame:focus-within::after/],
  ])('%s draws no ring round the whole surface', (file, ring) => {
    expect(read(file)).not.toMatch(ring);
  });

  it('a diagram inside a document rings for the keyboard only, and one that fills its panel not at all', () => {
    const diagram = read('preview/diagram/diagram.css');
    const ring = declarationsOf(
      diagram,
      '.preview-diagram-frame:not(.preview-diagram-frame--fills):has(:focus-visible)::after, .preview-diagram-frame--in-pane::after',
    );
    expect(Number(ring.get('z-index'))).toBeGreaterThanOrEqual(10);
    expect(diagram).not.toMatch(/:focus-within::after/);
  });
});
