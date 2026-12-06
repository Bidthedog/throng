import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A content control's keyboard focus ring sits above the content it surrounds. Drawn as an outline or an inset shadow,
 * it painted under the control's positioned children: a grid's sticky header covered its top edge, a PDF's text and
 * toolbar layers covered its outline, and an HTML page's frame had no ring at all. Each is an overlay now, above
 * everything its control draws.
 *
 * Layer: unit — jsdom applies no stylesheet and computes no stacking, so the rules are read from source, as
 * `terminal-find-bar-layer-css.test.ts` reads its own.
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

/** The ring is an overlay above every layer its control draws (the highest of them is a sticky corner at 4). */
function expectOverlayRing(css: string, selector: string): void {
  const ring = declarationsOf(css, selector);
  expect(ring.get('content'), selector).toBe("''");
  expect(ring.get('position'), selector).toBe('absolute');
  expect(ring.get('inset'), selector).toBe('0');
  expect(ring.get('pointer-events'), selector).toBe('none');
  expect(Number(ring.get('z-index')), selector).toBeGreaterThanOrEqual(10);
  expect(ring.get('border'), selector).toMatch(/var\(--focus-ring-width\) solid/);
}

describe('a content control’s focus ring is drawn above its content', () => {
  it('a data grid: an overlay, not an inset shadow its sticky header covers', () => {
    const grid = read('grid/grid.css');
    expectOverlayRing(grid, '.data-grid:focus-visible::after');
    expect(grid).not.toMatch(/\.data-grid:focus-visible \{[^}]*box-shadow/);
  });

  it('a PDF: an overlay on the view, not an outline on the scroller its pages paint over', () => {
    const pdf = read('preview/providers/pdf/pdf.css');
    expectOverlayRing(pdf, '.preview-pdf-view:has(> .preview-pdf:focus-visible)::after');
    expect(declarationsOf(pdf, '.preview-pdf:focus-visible').get('outline')).toBe('none');
  });

  it('an HTML page: an overlay on its stage while the page has focus', () => {
    expectOverlayRing(read('preview/providers/html/html.css'), '.preview-html__stage:has(> .preview-html__frame:focus)::after');
  });

  it('a diagram or picture that fills its panel still shows the ring for keyboard focus', () => {
    const diagram = read('preview/diagram/diagram.css');
    expect(() => declarationsOf(diagram, '.preview-diagram-frame.preview-diagram-frame--fills:focus-within::after')).toThrow();
    expect(declarationsOf(diagram, '.preview-diagram-frame.preview-diagram-frame--fills:not(:has(:focus-visible))::after').get('content')).toBe(
      'none',
    );
    expect(Number(declarationsOf(diagram, '.preview-diagram-frame:focus-within::after').get('z-index'))).toBeGreaterThanOrEqual(10);
  });
});
