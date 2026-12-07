import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * An engaged Match case or Whole word toggle must look engaged. The find bar drew it in the Confirm hover pair, which
 * every bundled theme sets to the same colours as the Confirm pair at rest, so a toggle looked the same on and off and
 * read as never toggling. It now reads as SELECTED (`surfaceActive`), as its twin in Find in Files does.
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

describe('an engaged find toggle looks engaged', () => {
  const bar = css('search/find-bar.css');
  const at = rule(bar, '.find-bar-btn');
  const on = rule(bar, '.find-bar-btn--on');

  it('borrows no Confirm colour, which the resting button already wears', () => {
    expect(at.background).toMatch(/confirmButton/);
    for (const value of [on.color, on.background, on['border-color']]) expect(value).not.toMatch(/confirmButton/);
  });

  it('uses the colours of Find in Files’ engaged toggle', () => {
    const fif = rule(css('find-in-files/find-in-files.css'), '.fif-btn--on');
    expect({ color: on.color, background: on.background, border: on['border-color'] }).toEqual({
      color: fif.color,
      background: fif.background,
      border: fif['border-color'],
    });
  });
});
