import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * 083 FR-027 — a disabled header action (`.panel__action`, Dismiss all with no notifications among them) is drawn
 * dimmed, as a disabled icon button is, and its hover offers nothing. jsdom applies no stylesheet, so the rule is read
 * from `theme.css`.
 */
const THEME = readFileSync(fileURLToPath(new URL('../../src/renderer/theme.css', import.meta.url)), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');

function bodiesNaming(selector: string): string[] {
  const out: string[] = [];
  for (const m of THEME.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const selectors = m[1].split(',').map((s) => s.replace(/\/\*[\s\S]*?\*\//g, '').trim());
    if (selectors.includes(selector)) out.push(m[2]);
  }
  return out;
}

const opacityOf = (selector: string): string | undefined =>
  bodiesNaming(selector).map((b) => /opacity:\s*([\d.]+)/.exec(b)?.[1]).find((v) => v !== undefined);

describe('a disabled header action reads as unavailable (083 FR-027)', () => {
  it('dims as much as a disabled icon button', () => {
    expect(opacityOf('.panel__action:disabled')).toBeDefined();
    expect(opacityOf('.panel__action:disabled')).toBe(opacityOf('.icon-button:disabled'));
  });

  it('keeps its resting colours under the pointer, so no hover highlight offers a press', () => {
    const body = bodiesNaming('.panel__action:disabled:hover').join('\n');
    expect(body).toMatch(/border-color:\s*var\(--border\)/);
    expect(body).toMatch(/color:\s*var\(--text\)/);
    expect(body).toMatch(/cursor:\s*default/);
  });
});
