import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A Blank Panel's Confirm and Clear stay inside a panel too narrow to hold both on one line. The row is right-aligned,
 * and a right-aligned row that overflows spills to its START: since Confirm comes first, it slid out over the
 * neighbouring panel, which painted on top of it, so it could neither be seen nor clicked (pipeline 48136117869,
 * Windows and macOS). The row wraps instead.
 *
 * Layer: unit — jsdom lays nothing out, so the rule is read from source, as `content-focus-ring-css.test.ts` does.
 */
const css = readFileSync(
  fileURLToPath(new URL('../../src/renderer/panel-type/panel-type.css', import.meta.url)),
  'utf8',
)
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

describe('a Blank Panel’s buttons in a narrow panel', () => {
  it('wrap onto another line rather than spill out of the panel', () => {
    const row = declarationsOf('.panel-type-form__actions');
    expect(row.get('flex-wrap')).toBe('wrap');
    // Right-aligned, but never past the start: what cannot fit overflows at the end, inside the panel's own clip.
    expect(row.get('justify-content')).toBe('safe flex-end');
  });
});
