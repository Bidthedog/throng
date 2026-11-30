/**
 * #755 — a long link target wraps in full in the hover popup, and is cut with an ellipsis on one line in the panel's
 * link popup. jsdom lays nothing out, so this pins the rules both rest on.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

function sheet(path: string): string {
  return readFileSync(fileURLToPath(new URL(`../../src/renderer/${path}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
}

/** The first rule written for exactly `selector` in `css`. */
function rule(css: string, selector: string): string {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
}

describe('a long link target (#755)', () => {
  it('wraps in the hover popup, at any character, inside a bounded width', () => {
    const popup = rule(sheet('theme.css'), '.title-tooltip');
    expect(popup).toMatch(/overflow-wrap:\s*anywhere/);
    expect(popup).toMatch(/max-width:\s*\d+px/);
    expect(popup).not.toMatch(/text-overflow|white-space:\s*nowrap/);
  });

  it('is cut with an ellipsis on one line in the link popup, inside the panel’s width', () => {
    const readout = rule(sheet('common/link-target-popover.css'), '.link-target-popover');
    expect(readout).toMatch(/max-width:\s*calc\(100% - \d+px\)/);
    expect(readout).toMatch(/text-overflow:\s*ellipsis/);
    expect(readout).toMatch(/white-space:\s*nowrap/);
    expect(readout).toMatch(/overflow:\s*hidden/);
    expect(readout).toMatch(/min-width:\s*0/);
  });
});
