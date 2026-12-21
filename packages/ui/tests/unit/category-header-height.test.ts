/**
 * #860 hand test — a category header kept growing by a pixel as it collapsed, because only the minimised
 * header drew a lower border. Every header now carries a border of the same width, so the height holds.
 *
 * jsdom applies no layout, so the claim is asserted on the stylesheet text, where it is made. Measured in the
 * built app before the fix: 26 px expanded, 27 px minimised.
 *
 * ANTI-VACUITY CONTROL: drop the transparent border from `.category-header` and this test fails.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../src/renderer/theme.css'), 'utf8');

/** The body of the rule whose selector is exactly `selector`, at the start of a line. */
function ruleOf(selector: string): string {
  const m = new RegExp(`^${selector.replace(/[.-]/g, '\\$&')} \\{([^}]*)\\}`, 'm').exec(css);
  expect(m, `theme.css has no \`${selector} {\` rule`).not.toBeNull();
  return m![1];
}

/** The width of a `border-bottom` shorthand in a rule body, or null when the rule sets none. */
function bottomBorderWidth(body: string): string | null {
  return /border-bottom:\s*(\d+px)\s/.exec(body)?.[1] ?? null;
}

describe('category header height', () => {
  it('draws a lower border of the same width expanded and minimised', () => {
    const minimised = bottomBorderWidth(ruleOf('.category-header--minimised'));
    expect(minimised).not.toBeNull();
    expect(bottomBorderWidth(ruleOf('.category-header'))).toBe(minimised);
  });

  it('changes no other box size when minimised', () => {
    const body = ruleOf('.category-header--minimised');
    expect(body).not.toMatch(/(^|[\s;])(padding|margin|height|min-height|border-top|font-size|line-height)\s*:/);
  });
});
