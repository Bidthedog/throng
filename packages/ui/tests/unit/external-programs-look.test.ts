/**
 * 082 FR-014f, FR-014h, FR-014i — the program dialog's stylesheet: the three state colours are the theme's success,
 * warning and danger tokens, no colour is written out, and the dialog is wide enough for a full path at 1280 pixels.
 *
 * Layer: unit — the stylesheet text; jsdom computes no layout, so the width is read from the rule.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../src/renderer/external-programs/external-programs.css', import.meta.url), 'utf8');

const ruleFor = (selector: string): string => {
  const at = css.indexOf(selector);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

describe('the program dialog stylesheet', () => {
  it('colours each state from the theme: success, warning and danger', () => {
    expect(ruleFor(".external-programs__entry[data-state='found']")).toContain('var(--throng-colour-success)');
    expect(ruleFor(".external-programs__entry[data-state='warning']")).toContain('var(--throng-colour-warning)');
    expect(ruleFor(".external-programs__entry[data-state='denied']")).toContain('var(--throng-colour-danger)');
  });

  it('flows the groups into up to three columns that fill the dialog and stack as the window narrows (FR-014n)', () => {
    const dialog = ruleFor('.external-programs__dialog {');
    expect(dialog).toMatch(/width:\s*100%/);
    // The one scrolling region, between the intro and the buttons (FR-014n, 2026-12-01).
    expect(dialog).toMatch(/overflow-y:\s*auto/);
    const groups = ruleFor('.external-programs__groups {');
    // Column flow, not a row grid: up to three columns, never narrower than 320px, so the window narrowing re-flows them.
    expect(groups).toMatch(/column-count:\s*3/);
    expect(groups).toMatch(/column-width:\s*320px/);
    expect(groups).not.toContain('display: grid');
    // A group may continue into the next column, so every column fills before the list scrolls; its header stays with its
    // first entry and no entry splits (FR-014n, 2026-12-01).
    expect(ruleFor('.external-programs__group {')).not.toMatch(/break-inside:\s*avoid/);
    expect(ruleFor('.external-programs__group-heading {')).toMatch(/break-after:\s*avoid/);
    expect(ruleFor('\n.external-programs__entry {')).toMatch(/break-inside:\s*avoid/);
    // FR-014g — each group is a card whose look survives the break into the next column.
    expect(ruleFor('.external-programs__group {')).toMatch(/box-decoration-break:\s*clone/);
  });

  it('writes no colour of its own', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(/);
    expect(css).not.toMatch(/\bhsla?\(/);
  });

  it('opens the dialog at least 1100 pixels wide where the window allows, and never wider than the window', () => {
    const rule = ruleFor('.throng-modal:has(.external-programs__dialog)');
    expect(rule).toMatch(/width:\s*min\(\s*(1[1-9]\d\d|[2-9]\d\d\d)px,\s*\d+vw\s*\)/);
  });
});
