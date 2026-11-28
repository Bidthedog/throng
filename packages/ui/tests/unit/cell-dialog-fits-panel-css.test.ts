import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * #732 (maintainer's v1 review, 2026-11-28) — "The CSV cell dialog - in smaller windows - cuts off the right side of
 * the dialog - it does not resize with the parent panel."
 *
 * The cell dialog is a panel modal: it is drawn inside its panel's box, so its width must resolve against that box.
 * A width taken from the window (`vw`) is wider than any panel narrower than the window, and the box then runs past
 * the panel's right edge, which clips it. The shared frame (`.throng-modal`, `common/modal.css`) caps every modal at
 * the overlay's width; the cell dialog must not loosen that cap.
 *
 * Layer: unit — jsdom applies no stylesheet and lays nothing out, so the declared values are read from source as
 * `panel-layers-css.test.ts` reads its own.
 */
const RENDERER = new URL('../../src/renderer/', import.meta.url);
const read = (path: string): string =>
  readFileSync(fileURLToPath(new URL(path, RENDERER)), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, ' ');

/** Every width-like declaration in `css`, with the selector that declares it. */
function widths(css: string): Array<{ selector: string; prop: string; value: string }> {
  const out: Array<{ selector: string; prop: string; value: string }> = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const d of (m[2] ?? '').matchAll(/(?:^|;)\s*((?:min-|max-)?width)\s*:\s*([^;]+)/g)) {
      out.push({ selector: (m[1] ?? '').trim().replace(/\s+/g, ' '), prop: d[1] ?? '', value: (d[2] ?? '').trim() });
    }
  }
  return out;
}

describe('the CSV cell dialog fits its panel', () => {
  const rules = widths(read('grid/cell-dialog.css'));

  it('takes no width from the window', () => {
    expect(rules.filter((r) => /\d(?:\.\d+)?vw\b/.test(r.value))).toEqual([]);
  });

  it('never grows past the panel it is drawn in', () => {
    const box = rules.filter((r) => r.selector === '.cell-dialog');
    // The body sits inside the frame, so it is capped at the frame's width, which the frame caps at the panel's.
    expect(box.filter((r) => r.prop === 'max-width').map((r) => r.value)).toEqual(['100%']);
    expect(read('common/modal.css')).toMatch(/\.throng-modal \{[^}]*max-width: 100%;/);
  });
});
