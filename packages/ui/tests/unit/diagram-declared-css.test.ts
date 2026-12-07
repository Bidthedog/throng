/**
 * 054 (manual test change requests, 2026-10-12) — two diagram rules that live only in CSS: the box is
 * highlighted while anything in it holds focus, and the toolbar's text glyph ("1:1") never wraps.
 *
 * Layer: unit — jsdom applies no stylesheet, so the declared rules are what a test can hold; how they paint
 * is the manual test plan's (MT-04).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../../src/renderer/preview/diagram/diagram.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n');

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const at = css.indexOf(`${selector} {`);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
}

describe('diagram.css', () => {
  // The ring is an overlay above the viewport, never an outline under it (2026-10-13; B8 measures the paint).
  // Keyboard only, and only a diagram inside a document (the maintainer, 2026-12-07): with the pointer only the panel's
  // frame is highlighted, and in Panel Body Mode the panel's body box is the one ring round a diagram that fills it.
  it('rings a diagram inside a document while the keyboard is in it, above the diagram', () => {
    // One rule for both: a diagram in a document under the keyboard, and a diagram in Focus Mode, which stands in for its
    // panel and so always draws the frame, mouse or keyboard (B8 measures it).
    expect(css).toContain('.preview-diagram-frame:not(.preview-diagram-frame--fills):has(:focus-visible)::after,\n.preview-diagram-frame--in-pane::after {');
    const ring = rule('.preview-diagram-frame--in-pane::after');
    expect(ring).toMatch(/border:\s*var\(--focus-ring-width\) solid var\(--panel-border-colour, var\(--throng-colour-activePanelBorder\)\)/);
    expect(ring).toMatch(/border-radius:\s*var\(--focus-ring-radius\)/);
    expect(ring).toMatch(/position:\s*absolute/);
    expect(ring).toMatch(/z-index:\s*10/); // above every layer the diagram draws, its toolbar and reveal mark included
    expect(ring).toMatch(/pointer-events:\s*none/);
    expect(css).not.toMatch(/\.preview-diagram-frame:focus-within\s*\{/);
  });

  it('shows the move cursor over the whole viewport while panning', () => {
    expect(rule('.preview-diagram-frame__viewport--panning,\n.preview-diagram-frame__viewport--panning *')).toMatch(/cursor:\s*move/);
  });

  // FR-046a (manual test change request, 2026-10-13) — a .mmd preview's diagram fills the panel; no scrollbar.
  // 074 FR-031 (2026-11-19) — every one-drawing body (Mermaid, Image, SVG), not `.preview-mermaid` alone: named for
  // Mermaid only, an Image or SVG preview's viewport collapsed to its 36px floor.
  it('never scrolls a one-drawing preview’s body, and gives its drawing the whole height', () => {
    expect(rule('.preview-panel__body:has(.preview-drawing-file)')).toMatch(/overflow:\s*hidden/);
    expect(rule('.preview-drawing-file')).toMatch(/height:\s*100%/);
    expect(rule('.preview-drawing-file > .preview-diagram-host,\n.preview-drawing-file .preview-diagram')).toMatch(/flex:\s*1 1 auto/);
    expect(rule('.preview-diagram-frame--fills > .preview-diagram-frame__viewport')).toMatch(/flex:\s*1 1 auto/);
    expect(css.replace(/\/\*[\s\S]*?\*\//g, ''), 'no rule names one drawing type alone').not.toMatch(/\.preview-mermaid\b/);
  });

  // 074 FR-031a, FR-027a (2026-11-19) — a picture's viewport scrolls, on the theme's picture canvas. With no scrollbars
  // (the maintainer, 2026-12-07): the drag, the zoom, the keys and the wheel move it (diagram-frame.tsx).
  it('scrolls a picture’s viewport without scrollbars, over the picture canvas', () => {
    expect(rule('.preview-diagram-frame--scrolls .preview-diagram-frame__viewport')).toMatch(/overflow:\s*hidden/);
    expect(rule('.preview-diagram-frame--scrolls')).toMatch(/var\(\s*--throng-colour-pictureCanvas,/);
  });

  // 074 FR-027b (2026-11-19) — a hatch in the theme's colour, outside the scaled layer and never under the pointer.
  it('hatches behind a picture in the picture hatch colour', () => {
    const hatch = rule('.preview-diagram-frame__hatch');
    // One tile repeated — ten thin lines, ten thick (2026-11-20) — never a repeating gradient's drifting stops.
    expect(hatch).toMatch(/background-size:\s*160px 160px/);
    expect(hatch).not.toMatch(/repeating-linear-gradient\(/);
    expect(hatch).toMatch(/var\(--throng-colour-pictureHatch,/);
    expect(hatch).toMatch(/pointer-events:\s*none/);
    expect(css).not.toMatch(/svg\[data-throng-picture\]\s*\{/);
  });

  // #748 — the hatch at the theme's opacity, over the theme's picture background, which covers the picture alone.
  it('draws the hatch at the theme opacity, over a picture background that leaves the canvas alone', () => {
    expect(rule('.preview-diagram-frame__hatch')).toMatch(/opacity:\s*var\(--throng-picture-hatch-opacity, 1\)/);
    const backdrop = rule('.preview-diagram-frame__backdrop');
    expect(backdrop).toMatch(/background:\s*var\(--throng-colour-pictureBackground, transparent\)/);
    expect(backdrop).toMatch(/pointer-events:\s*none/);
    expect(rule('.preview-diagram-frame--dimmed .preview-diagram-frame__hatch')).toMatch(
      /opacity:\s*calc\(0\.45 \* var\(--throng-picture-hatch-opacity, 1\)\)/,
    );
  });

  // MT-04 retest (2026-10-13) — a .mmd preview's diagram is selected with its panel; only the panel is bordered.
  it('draws no ring of its own around a diagram that fills its panel, nor for a click on any diagram', () => {
    expect(css).not.toMatch(/\.preview-diagram-frame:focus-within::after/);
    expect(css).not.toMatch(/(^|\.preview-diagram-frame)\.preview-diagram-frame--fills[^{,]*::after\s*\{/m);
  });

  // FR-032 (2026-10-13) — a diagram a Find in Files match revealed is marked above the drawing, then fades.
  it('marks a revealed diagram above the drawing, in the find match colour, fading out', () => {
    const mark = rule('.preview-diagram-host--revealed .preview-diagram-frame::before');
    expect(mark).toMatch(/var\(--throng-colour-searchMatchCurrent/);
    expect(mark).toMatch(/z-index:\s*2/);
    expect(mark).toMatch(/pointer-events:\s*none/);
    expect(mark).toMatch(/animation:\s*preview-diagram-revealed 1600ms/);
  });

  it('lets a toolbar glyph grow to its text and never wrap', () => {
    const icon = rule('.preview-diagram-frame__toolbar .icon');
    expect(icon).toMatch(/white-space:\s*nowrap/);
    expect(icon).toMatch(/width:\s*auto/);
  });
});
