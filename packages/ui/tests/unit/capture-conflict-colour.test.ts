/**
 * 083 slice 2 hand-test feedback (the maintainer, 2026-12-07): a chord already bound elsewhere is reported in the
 * theme's error colour, as the capture box's other refusals are. The message drew in the body text colour.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../src/renderer/preferences/preferences.css', import.meta.url), 'utf8');

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!match) throw new Error(`no rule for ${selector}`);
  return match[1]!;
}

const colour = (body: string): string | undefined => /(?:^|;|\n)\s*color:\s*([^;]+);/.exec(body)?.[1]?.trim();

describe('the capture box reports in the theme’s error colour', () => {
  it('the conflict message draws in the danger colour', () => {
    expect(colour(rule('.capture-modal__conflict-message'))).toBe('var(--throng-colour-danger)');
  });

  it('the refusal notice draws in the same colour, with no colour of its own to fall back to', () => {
    expect(colour(rule('.capture-modal__error'))).toBe('var(--throng-colour-danger)');
  });
});
