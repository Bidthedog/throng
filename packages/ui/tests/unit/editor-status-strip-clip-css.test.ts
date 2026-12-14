/**
 * #862 — the editor's status strip clips its hit area to its own top and bottom edges, so it stops taking the last
 * pixel of the horizontal scrollbar above it. It must NOT clip its sides: in a panel narrower than the trailing
 * controls (language, wrap, sync, Preview), those controls run past the strip's right edge, and a side clip cut them
 * off. The full pipeline caught it as `preview-media.e2e.ts`'s hostile-fixtures test, whose Markdown editor sits in a
 * narrow panel beside four previews and whose Preview button was then hidden and unclickable.
 *
 * The real hit test is `e2e/hscrollbar-drag.e2e.ts` (the scrollbar rows) and `e2e/preview-media.e2e.ts` (the narrow
 * panel's Preview button). This reads the claim where it is made, as `editor-status-strip-dim-css.test.ts` does:
 * jsdom has no layout and no clip.
 *
 * ANTI-VACUITY CONTROL: set the strip's clip back to `inset(0)`, or drop it, and a test here fails.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../src/renderer/editor/editor.css'), 'utf8');

/** The body of the first rule whose selector is exactly `selector`. */
function blockOf(source: string, selector: string): string {
  const at = source.indexOf(`${selector} {`);
  expect(at, `editor.css has no \`${selector} {\``).toBeGreaterThanOrEqual(0);
  const end = source.indexOf('}', at);
  return source.slice(at + selector.length + 2, end);
}

/** The four edges of the strip's `clip-path: inset(...)`, expanded the way CSS expands one to four values. */
function insetEdges(): { top: string; right: string; bottom: string; left: string } {
  const match = /clip-path:\s*inset\(([^)]*)\)/.exec(blockOf(css, '.editor-status-strip'));
  expect(match, 'the strip declares a clip-path inset').not.toBeNull();
  const [top, right = top, bottom = top, left = right] = match![1].trim().split(/\s+/);
  return { top, right, bottom, left };
}

const isZero = (value: string): boolean => /^0(px)?$/.test(value);
const isNegative = (value: string): boolean => value.startsWith('-');

describe('the editor status strip clips its top and bottom edges only (#862)', () => {
  it('clips at its own top and bottom, so the scrollbar above keeps its last row', () => {
    const { top, bottom } = insetEdges();
    expect(isZero(top), `top inset ${top}`).toBe(true);
    expect(isZero(bottom), `bottom inset ${bottom}`).toBe(true);
  });

  it("leaves its sides open, so controls past a narrow panel's strip are still drawn and clickable", () => {
    const { left, right } = insetEdges();
    expect(isNegative(left), `left inset ${left}`).toBe(true);
    expect(isNegative(right), `right inset ${right}`).toBe(true);
  });
});
