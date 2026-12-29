import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * A project row's and a sub-workspace row's controls show while the keyboard has the row or one of its
 * controls, as they do on hover, and a control reached with Left or Right wears the row's focus ring. jsdom applies no
 * stylesheet, so the rules are read from `theme.css`.
 */
const THEME = readFileSync(fileURLToPath(new URL('../../src/renderer/theme.css', import.meta.url)), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');

/** The declaration block of every rule naming `selector`. */
function rulesNaming(selector: string): string[] {
  const out: string[] = [];
  for (const m of THEME.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selectors = m[1].split(',').map((s) => s.replace(/\/\*[\s\S]*?\*\//g, '').trim());
    if (selectors.includes(selector)) out.push(m[2]);
  }
  return out;
}

describe('row controls show for the keyboard', () => {
  it.each([
    ['.project-item:focus-visible .project-item__controls'],
    ['.project-item__controls:has(:focus-visible)'],
    ['.subworkspace-item:focus-visible .subworkspace-item__controls'],
    ['.subworkspace-item:has(:focus-visible) .subworkspace-item__controls'],
  ])('%s shares the hover rule that shows them', (selector) => {
    expect(rulesNaming(selector).some((body) => /opacity:\s*1/.test(body))).toBe(true);
  });

  it('asks a project row’s controls for the focus, not the row, which restyles every row on any change (#922)', () => {
    expect(THEME).not.toMatch(/\.project-item:has\([^{},]*\)\s+\S/);
  });

  it.each([
    ['.project-item__controls button:focus-visible'],
    ['.subworkspace-item__controls button:focus-visible'],
    ['.subworkspace-item__swatch button:focus-visible'],
  ])('%s draws the row focus ring', (selector) => {
    expect(rulesNaming(selector).some((body) => /outline:\s*var\(--focus-ring-width\) solid var\(--throng-colour-activePanelBorder/.test(body))).toBe(true);
  });
});
