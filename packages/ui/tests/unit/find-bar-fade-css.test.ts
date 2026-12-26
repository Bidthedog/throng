import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The find bar sits over the top-right of its panel's content. While neither the keyboard nor the pointer is in it, it
 * fades so the text underneath shows through; focus or the pointer brings it back to full strength.
 *
 * Layer: unit — jsdom applies no stylesheet, so the rules are read from source, as
 * `terminal-find-bar-layer-css.test.ts` reads its own.
 */
const FIND_BAR_CSS = readFileSync(fileURLToPath(new URL('../../src/renderer/search/find-bar.css', import.meta.url)), 'utf8');

function declarationsOf(css: string, selector: string): Map<string, string> {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  for (const m of text.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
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

describe('the find bar over a grid', () => {
  it('starts under the column letters, by the height the grid draws them at, so their edges can be dragged', () => {
    const grid = readFileSync(fileURLToPath(new URL('../../src/renderer/grid/data-grid.tsx', import.meta.url)), 'utf8');
    const height = /const HEADER_HEIGHT = (\d+);/.exec(grid)![1];
    expect(declarationsOf(FIND_BAR_CSS, '.preview-panel__body:has(.data-grid)').get('anchor-name')).toBe('--throng-grid-view');
    expect(declarationsOf(FIND_BAR_CSS, '.preview-panel__body:has(.data-grid) ~ .find-bar').get('top')).toBe(
      `calc(anchor(--throng-grid-view top, 0px) + ${height}px * var(--throng-zoom-preview, 1))`,
    );
  });
});

describe('the find bar beside the panel scrollbar', () => {
  it('stands clear of the scrollbar, by the width the theme gives it', () => {
    expect(declarationsOf(FIND_BAR_CSS, '.find-bar').get('right')).toBe('var(--throng-size-scrollbar, 12px)');
  });

  it('stays inside a panel narrower than the bar, its search box giving up the width', () => {
    expect(declarationsOf(FIND_BAR_CSS, '.find-bar').get('max-width')).toBe('calc(100% - var(--throng-size-scrollbar, 12px))');
    expect(declarationsOf(FIND_BAR_CSS, '.find-bar').get('box-sizing')).toBe('border-box');
    expect(declarationsOf(FIND_BAR_CSS, '.find-bar-group--field').get('flex')).toBe('0 1 auto');
    expect(declarationsOf(FIND_BAR_CSS, '.find-bar-group--field').get('min-width')).toBe('0');
    expect(declarationsOf(FIND_BAR_CSS, '.find-bar-input').get('min-width')).toBe('0');
  });
});

describe('the find bar while it is not in use', () => {
  it('fades to partly transparent when neither focus nor the pointer is in it', () => {
    const opacity = Number(declarationsOf(FIND_BAR_CSS, '.find-bar:not(:focus-within):not(:hover)').get('opacity'));
    expect(opacity).toBeGreaterThan(0.2);
    expect(opacity).toBeLessThan(0.8);
  });

  it('eases between the two, rather than snapping', () => {
    expect(declarationsOf(FIND_BAR_CSS, '.find-bar').get('transition')).toMatch(/^opacity /);
  });
});
