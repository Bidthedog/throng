/**
 * 082 FR-182 — every setting, theme and key-binding row highlights under the pointer, as Key Bindings rows did. The rule
 * is read off `preferences.css` as text; that each tab's rows carry `.settings-row` is `preferences-app.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const CSS = readFileSync(resolve(process.cwd(), 'packages/ui/src/renderer/preferences/preferences.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ');
const RULES = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector!.trim(), body: body! }));

describe('the Preferences row hover (082 FR-182)', () => {
  it('highlights every .settings-row with the hover surface token, behind the window-focus gate', () => {
    const rule = RULES.find((r) => /\.settings-row:hover$/.test(r.selector));
    expect(rule, 'no hover rule for .settings-row').toBeDefined();
    expect(rule!.selector).toMatch(/^:where\(body:not\(\[data-window-blurred\]\)\)/);
    expect(rule!.body).toMatch(/background:\s*var\(--throng-colour-hoverSurface\)/);
  });

  // 083 manual test — a row action (+, revert, reset, clear) under the pointer draws the border `.icon-button` does,
  // since the row under it is filled too and the cursor does not change.
  it('borders a row action under the pointer, as .icon-button does', () => {
    const base = RULES.find((r) => r.selector === '.settings-row__action');
    expect(base!.body).toMatch(/border:\s*1px solid transparent/);
    const hover = RULES.find((r) => /\.settings-row__action:hover:not\(:disabled\)$/.test(r.selector));
    expect(hover, 'no hover rule for .settings-row__action').toBeDefined();
    expect(hover!.selector).toMatch(/^:where\(body:not\(\[data-window-blurred\]\)\)/);
    expect(hover!.body).toMatch(/border-color:\s*var\(--border\)/);
    expect(hover!.body).toMatch(/background:\s*var\(--throng-colour-hoverSurface\)/);
  });

  it('keeps no separate key-binding hover, so the three tabs cannot drift apart', () => {
    expect(RULES.some((r) => /\.keybinding-row:hover/.test(r.selector))).toBe(false);
  });
});
