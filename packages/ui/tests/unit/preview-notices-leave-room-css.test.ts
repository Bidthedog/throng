import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A preview's notices never take its whole body. An HTML page that left out a dozen resources lists them all in its
 * notice, under the notice that its scripts do not run; in a narrow panel on a small screen the two grew taller than
 * the panel, the page's frame was squeezed to no height at all, and nothing in the page could be seen or clicked
 * (pipeline 48136117869, macOS). The body keeps half the panel; the notices share the rest and scroll.
 *
 * Layer: unit — jsdom lays nothing out, so the rules are read from source, as `content-focus-ring-css.test.ts` does.
 */
const css = readFileSync(fileURLToPath(new URL('../../src/renderer/preview/preview.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, ' ');

function declarationsOf(selector: string): Map<string, string> {
  for (const m of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    if (m[1]!.trim().replace(/\s+/g, ' ') !== selector) continue;
    const declarations = new Map<string, string>();
    for (const part of m[2]!.split(';')) {
      const colon = part.indexOf(':');
      if (colon >= 0) declarations.set(part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim());
    }
    return declarations;
  }
  throw new Error(`no rule for ${selector}`);
}

describe('a preview’s notices in a small panel', () => {
  it('leave the body half the panel', () => {
    expect(declarationsOf('.preview-panel__body').get('min-height')).toBe('50%');
  });

  it('shrink and scroll inside themselves rather than push the body out', () => {
    const notice = declarationsOf('.preview-panel__banners > .panel-failure');
    expect(notice.get('flex-shrink')).toBe('1');
    expect(notice.get('overflow')).toBe('auto');
  });
});
