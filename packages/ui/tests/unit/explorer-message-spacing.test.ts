/**
 * 082 FR-014aa — the explorer's program card and its other messages have comfortable spacing around their text, the
 * same padding the app's notice cards have.
 *
 * Layer: unit — the stylesheets. The notice geometry tokens were scoped to the floating `.notices` column, so a card drawn
 * outside it read them as undefined and had no padding at all; they are declared on :root now.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A Windows checkout may carry CRLF line ends; the selectors below are written with LF.
const read = (rel: string): string => readFileSync(new URL(`../../src/renderer/${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const rule = (css: string, selector: string): string => {
  const at = css.indexOf(`${selector} {`);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

describe('the notice geometry tokens', () => {
  const theme = read('theme.css');

  it('are declared on :root, so a card outside the floating column reads them', () => {
    const root = rule(theme, ':root,\n.notices');
    for (const token of ['--throng-notice-padding', '--throng-notice-radius', '--throng-notice-font-size', '--throng-notice-line-height']) {
      expect(root, token).toContain(token);
    }
  });
});

describe('the explorer messages', () => {
  const card = read('external-programs/program-reason-card.css');
  const explorer = read('explorer/explorer.css');
  const panes = read('panes/panes.css');

  it('give the program card the notice padding, with room around the card', () => {
    const r = rule(card, '.program-reason-card');
    expect(r).toContain('padding: var(--throng-notice-padding)');
    expect(r).toMatch(/margin:\s*(8|10|12)px (8|10|12|16)px/);
    expect(r).toMatch(/gap:\s*(10|12)px/);
  });

  it('give the crash message the same padding and radius', () => {
    const r = rule(explorer, '.explorer__crash');
    expect(r).toContain('padding: var(--throng-notice-padding)');
    expect(r).toContain('border-radius: var(--throng-notice-radius)');
  });

  // 083 FR-035 — the empty explorer now shares every pane's empty-state rule.
  it('give the empty-explorer message the notice padding', () => {
    expect(rule(read('theme.css'), '.pane-empty')).toContain('padding: var(--throng-notice-padding)');
    expect(panes).not.toMatch(/\.pane-explorer__empty \{/);
  });
});
