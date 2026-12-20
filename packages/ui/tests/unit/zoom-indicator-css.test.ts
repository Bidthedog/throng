/**
 * #486 — the zoom indicator's declared rule: bottom-left, above the content, out of the pointer's way, fading in
 * fast and out slowly. Its cue is `component/zoom-indicator.test.ts`'s.
 *
 * Layer: unit — jsdom applies no stylesheet, so the declared rule is what a test can hold; how it looks is
 * MT-10's.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../../src/renderer/theme.css', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');

function rule(selector: string): string {
  // The rule that opens a line with this selector: a longer selector ending in it (083's
  // `.tab-body[data-section-focus] .panel-box--active::after`) is a different rule.
  const at = css.indexOf(`\n${selector} {`);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
}

describe('.zoom-indicator', () => {
  it('sits bottom-left, clear of a horizontal scrollbar, above the content, out of the pointer’s way, and fades in fast and out slowly', () => {
    const base = rule('.zoom-indicator');
    expect(base).toMatch(/position:\s*absolute/);
    // The find bar takes the top-right and the view controls the top-left.
    expect(base).toMatch(/bottom:\s*calc\(var\(--throng-size-scrollbar, 12px\) \+ \d+px\)/);
    expect(base).toMatch(/left:\s*\d+px/);
    expect(base).not.toMatch(/(top|right):/);
    // A panel's own stands clear of the status bar drawn at the foot of its body.
    expect(rule('.panel-box__zoom-anchor > .zoom-indicator')).toMatch(/bottom:\s*calc\(22px \+ var\(--throng-size-scrollbar, 12px\) \+ \d+px\)/);
    expect(base).toMatch(/pointer-events:\s*none/);
    expect(base).toMatch(/opacity:\s*0/);
    const shown = rule('.zoom-indicator--shown');
    expect(shown).toMatch(/opacity:\s*1/);
    // At the shared popup fades (constitution v6.7.0), the way out slower than the way in.
    expect(base).toMatch(/transition:\s*opacity var\(--throng-popup-fade-out\)/);
    expect(shown).toMatch(/transition:\s*opacity var\(--throng-popup-fade-in\)/);
    const ms = (name: string): number => Number(new RegExp(`--throng-popup-${name}:\\s*(\\d+)ms`).exec(css)![1]);
    expect(ms('fade-out')).toBeGreaterThan(ms('fade-in'));
  });

  // The active ring is the panel's own border, which the indicator, inside the clipped padding box, cannot cover.
  it('the active panel ring is the panel’s own border, outside everything inside the panel, the indicator included', () => {
    expect(rule('.panel-box--active')).toMatch(/border:\s*var\(--focus-ring-width\) solid/);
    expect(rule('.panel-box')).toMatch(/overflow:\s*hidden/);
  });

  // 074 convergence T070 — FR-031g: a preview's resting indicator is full in Focus Mode, as over the pointer.
  it('shows a resting indicator at full opacity while its panel is in Focus Mode', () => {
    const at = css.indexOf('.tab-body[data-maximised] .panel-box--maximised .zoom-indicator--resting');
    expect(at, 'no Focus Mode selector for the resting indicator').toBeGreaterThanOrEqual(0);
    expect(css.slice(at, css.indexOf('}', at))).toMatch(/opacity:\s*1/);
  });

  it('a panel’s holder takes no height, so showing it moves nothing', () => {
    const anchor = rule('.panel-box__zoom-anchor');
    expect(anchor).toMatch(/position:\s*relative/);
    expect(anchor).toMatch(/height:\s*0/);
  });
});
