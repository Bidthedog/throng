import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * #850 — a PDF's text layer is transparent text over the canvas that draws the page's glyphs, so a highlight painted on
 * it in an opaque colour hides the word beneath. `search/find-bar.css` paints every preview highlight in the shared,
 * opaque theme colours; `pdf.css` must override each one on the PDF's text spans with a colour the word shows through.
 *
 * This pins the CAUSE for every highlight name; `preview-pdf-find.e2e.ts` samples the real pixels.
 */
const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ');
const FIND_BAR_CSS = read('../../src/renderer/search/find-bar.css');
const PDF_CSS = read('../../src/renderer/preview/providers/pdf/pdf.css');

const previewHighlights = [...new Set([...FIND_BAR_CSS.matchAll(/::highlight\((throng-preview-[\w-]+)\)/g)].map((m) => m[1]!))];

/** The `background-color` `pdf.css` gives `name` on the PDF's text spans, or undefined when it gives none. */
function pdfOverride(name: string): string | undefined {
  const rule = new RegExp(`\\.preview-pdf__text span::highlight\\(${name}\\)\\s*\\{([^}]*)\\}`).exec(PDF_CSS);
  return rule ? /background-color:\s*([^;]+);/.exec(rule[1]!)?.[1]?.trim() : undefined;
}

describe('PDF text layer highlights (#850)', () => {
  it('find-bar.css paints the preview highlights the check below walks', () => {
    // Guard: the parse sees the shared rules, so the per-name check is not vacuous.
    expect(previewHighlights).toEqual(
      expect.arrayContaining(['throng-preview-match', 'throng-preview-match-current', 'throng-preview-selection-inactive', 'throng-preview-occurrence']),
    );
  });

  it.each(previewHighlights)('%s has a PDF override the word shows through', (name) => {
    const colour = pdfOverride(name);
    expect(colour, `a .preview-pdf__text span::highlight(${name}) rule in pdf.css`).toBeDefined();
    // A translucent PDF tint token, or a shared colour mixed with transparent.
    expect(colour).toMatch(/^var\(--throng-colour-pdf\w+\)$|^color-mix\(in srgb, var\(--throng-colour-\w+\) \d+%, transparent\)$/);
  });
});
