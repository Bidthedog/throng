/**
 * Hand test 2026-12-22 — a toast sat 16px from the window's bottom edge, partly over the 24px status bar. It now stands
 * its offset above the status bar in a window that draws one, and keeps its offset from the edge in one that does not.
 *
 * Unit: the rule is in the stylesheets; how it looks is the manual test plan's.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const renderer = resolve(__dirname, '../../src/renderer');
const theme = readFileSync(resolve(renderer, 'theme.css'), 'utf8');
const statusBar = readFileSync(resolve(renderer, 'statusbar/status-bar.css'), 'utf8');

function rule(css: string, selector: string): string {
  const start = css.search(new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&')} \\{`, 'm'));
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('\n}', start));
}

describe('the toast stack and the status bar', () => {
  it('measures its offset from the top of the status bar where the window draws one', () => {
    const stack = rule(theme.slice(theme.indexOf('--throng-notice-offset: 16px') - 200), '.notices');
    expect(stack).toContain('--throng-notice-floor: 0px;');
    expect(stack).toContain('bottom: calc(var(--throng-notice-floor) + var(--throng-notice-offset));');
    expect(stack).toContain('max-height: calc(100vh - var(--throng-notice-floor) - 2 * var(--throng-notice-offset));');
    expect(rule(theme, ':root:has(.throng-status-bar) .notices')).toContain(
      '--throng-notice-floor: var(--status-bar-height);',
    );
  });

  it('reads the status bar height from the document root, where the toast stack can see it', () => {
    expect(rule(statusBar, ':root')).toContain('--status-bar-height: 24px;');
    expect(rule(statusBar, '.throng-root')).not.toContain('--status-bar-height');
  });
});
