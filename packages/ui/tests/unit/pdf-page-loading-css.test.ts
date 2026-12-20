import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A PDF page waiting to be drawn says so at any zoom, and fades in when it is drawn. At 100% and above a page is taller
 * than its panel: a spinner centred in the page sat outside the view, and the page looked blank.
 *
 * Layer: unit — jsdom lays nothing out, so the rules are read from source, as `pdf-highlight-css.test.ts` reads its own.
 */
const PDF_CSS = readFileSync(fileURLToPath(new URL('../../src/renderer/preview/providers/pdf/pdf.css', import.meta.url)), 'utf8').replace(
  /\/\*[\s\S]*?\*\//g,
  ' ',
);

/** The body of the rule for exactly `selector`, in `css`. */
function rule(css: string, selector: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1]!.trim() === selector) return m[2]!;
  throw new Error(`no rule for ${selector}`);
}

describe('a PDF page waiting to be drawn', () => {
  it('keeps its spinner in the part of the page the panel shows', () => {
    expect(rule(PDF_CSS, '.preview-pdf')).toMatch(/container-type:\s*size/);
    const view = rule(PDF_CSS, '.preview-pdf__page-loading-view');
    expect(view).toMatch(/position:\s*sticky/);
    expect(view).toMatch(/height:\s*min\(100%, 100cqh\)/);
    expect(view).toMatch(/width:\s*min\(100%, 100cqw\)/);
    expect(rule(PDF_CSS, '.preview-pdf__page-loading .throng-spinner')).toMatch(/position:\s*sticky/);
  });

  it('fades in when it is drawn, and not for a reader who asked for less motion', () => {
    expect(rule(PDF_CSS, '.preview-pdf__canvas[data-drawn]')).toMatch(/animation:\s*preview-pdf-page-in \d+ms/);
    const reduced = PDF_CSS.slice(PDF_CSS.lastIndexOf('prefers-reduced-motion'));
    expect(reduced).toMatch(/\.preview-pdf__canvas\[data-drawn\]\s*\{\s*animation:\s*none/);
  });
});
