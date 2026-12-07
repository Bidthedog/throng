/**
 * 083 slice 2 hand-test feedback (the maintainer, 2026-12-07): Preferences as a panel in the main window, focused from
 * the keyboard, drew its title bar over the top of its highlight border. The border must be on top.
 *
 * The focused element is `.prefs-root`; an outline paints under positioned descendants, and the title bar is one
 * (z-index 15). So the ring is an `::after` overlay stacked above the title bar, and the outline is off.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../src/renderer/preferences/preferences-panel.css', import.meta.url), 'utf8');

/** The declarations of the rule whose selector starts a line and is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`no rule for ${selector}`);
  return match[1]!;
}

const prop = (body: string, name: string): string | undefined =>
  new RegExp(`(?:^|;|\\n)\\s*${name}:\\s*([^;]+);`).exec(body)?.[1]?.trim();

describe('Preferences as a panel draws its keyboard ring above its title bar', () => {
  it('the focused root draws no outline of its own', () => {
    expect(prop(rule('.prefs-panel .prefs-root:focus-visible'), 'outline')).toBe('none');
  });

  it('the ring is an overlay in the highlight colour, the ring width and corner, stacked over the title bar', () => {
    const ring = rule('.prefs-panel .prefs-root:focus-visible::after');
    expect(prop(ring, 'position')).toBe('absolute');
    expect(prop(ring, 'inset')).toBe('0');
    expect(prop(ring, 'pointer-events')).toBe('none');
    expect(prop(ring, 'border')).toBe('var(--focus-ring-width) solid var(--throng-colour-activePanelBorder)');
    expect(prop(ring, 'border-radius')).toBe('var(--focus-ring-radius)');
    const title = Number(prop(rule('.prefs-panel__title'), 'z-index'));
    expect(Number(prop(ring, 'z-index'))).toBeGreaterThan(title);
  });
});
