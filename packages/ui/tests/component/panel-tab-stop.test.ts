import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { createPortal } from 'react-dom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { keepTabInPanel } from '../../src/renderer/common/panel-tab-stop.js';

/**
 * T11 (maintainer's v1 review, 2026-11-27) — Tab never takes focus out of a panel on its own. 083 FR-017 makes it
 * wrap: past the last control focus goes to the first, and the side panes keep it the same way.
 *
 * jsdom has no layout, so `getClientRects()` is empty for every element; it is defined here to report a box for any
 * element not hidden by an inline `display: none` on itself or an ancestor, the way a browser would.
 */
const original = HTMLElement.prototype.getClientRects;
beforeAll(() => {
  HTMLElement.prototype.getClientRects = function (this: HTMLElement) {
    const hidden = this.closest('[style*="display: none"]') !== null;
    return (hidden ? [] : [{}]) as unknown as DOMRectList;
  };
});
afterAll(() => {
  HTMLElement.prototype.getClientRects = original;
});

function panel(children: ReturnType<typeof h>[]): void {
  render(h('div', { 'data-testid': 'panel', onKeyDown: keepTabInPanel }, ...children));
}

/** Fires Tab on `el`; true when the browser's own focus move would go ahead. */
function tab(el: HTMLElement, shift = false): boolean {
  return fireEvent.keyDown(el, { key: 'Tab', shiftKey: shift });
}

describe('keepTabInPanel (T11)', () => {
  it('lets Tab move between the panel\'s own controls', () => {
    panel([h('button', { key: 'a' }, 'A'), h('button', { key: 'b' }, 'B')]);
    expect(tab(screen.getByText('A'))).toBe(true);
    expect(tab(screen.getByText('B'), true)).toBe(true);
  });

  it('wraps Tab at the last control to the first, and Shift+Tab at the first to the last (083 FR-017)', () => {
    panel([h('button', { key: 'a' }, 'A'), h('button', { key: 'b' }, 'B')]);
    screen.getByText('B').focus();
    expect(tab(screen.getByText('B'))).toBe(false);
    expect(document.activeElement).toBe(screen.getByText('A'));
    expect(tab(screen.getByText('A'), true)).toBe(false);
    expect(document.activeElement).toBe(screen.getByText('B'));
  });

  it('in Panel Body Mode wraps inside the body: never to the title bar, nor a status bar drawn inside the body', () => {
    panel([
      h('div', { key: 'head', 'data-panel-chrome': 'head' }, h('button', null, 'Title')),
      h(
        'div',
        { key: 'body', 'data-panel-chrome': 'body' },
        h('button', null, 'Zoom in'),
        h('div', { tabIndex: 0 }, 'drawing'),
        h('div', { 'data-panel-chrome': 'status' }, h('button', null, 'Status')),
      ),
    ]);
    screen.getByText('drawing').focus();
    expect(tab(screen.getByText('drawing'))).toBe(false);
    expect(document.activeElement).toBe(screen.getByText('Zoom in'));
    expect(tab(screen.getByText('Zoom in'), true)).toBe(false);
    expect(document.activeElement).toBe(screen.getByText('drawing'));
  });

  it('wraps from a focused element that is not a tab stop but sits after the last one', () => {
    panel([h('button', { key: 'a' }, 'A'), h('div', { key: 'r', tabIndex: -1 }, 'row')]);
    screen.getByText('row').focus();
    expect(tab(screen.getByText('row'))).toBe(false);
    expect(document.activeElement).toBe(screen.getByText('A'));
  });

  it('does not count a hidden or tabindex=-1 control as somewhere to go', () => {
    panel([
      h('button', { key: 'a' }, 'A'),
      h('button', { key: 'b', tabIndex: -1 }, 'B'),
      h('div', { key: 'c', style: { display: 'none' } }, h('button', null, 'C')),
    ]);
    screen.getByText('A').focus();
    expect(tab(screen.getByText('A'))).toBe(false);
    expect(document.activeElement).toBe(screen.getByText('A')); // the only stop: wrapping lands where it was
  });

  it('leaves a key a surface already handled, and one from a portalled dialog, alone', () => {
    const elsewhere = document.createElement('div');
    document.body.appendChild(elsewhere);
    panel([
      h('button', { key: 'a', onKeyDown: (e: { preventDefault(): void }) => e.preventDefault() }, 'A'),
      createPortal(h('button', { key: 'p' }, 'P'), elsewhere) as unknown as ReturnType<typeof h>,
    ]);
    // Already prevented by the button itself: false either way, and the handler moves nothing.
    screen.getByText('A').focus();
    expect(tab(screen.getByText('A'))).toBe(false);
    expect(document.activeElement).toBe(screen.getByText('A'));
    // The portal's element is outside the panel's DOM: its Tab is the dialog's business.
    expect(tab(screen.getByText('P'))).toBe(true);
  });
});

// 083 FR-037 supersedes FR-017 for the side panes: Tab walks the window's sections (`tab-groups.test.ts`), and only a
// panel keeps Tab inside itself.
describe('the window, not each side pane, owns Tab (083 FR-037)', () => {
  it('runs one section cycle from the window root, and no side pane keeps Tab to itself', () => {
    const app = readFileSync(join(__dirname, '../../src/renderer/app.tsx'), 'utf8');
    expect(app).toMatch(/useAppSections\(sectionsRef\)/);
    expect(app).toMatch(/className="throng-root"[^>]*ref=\{sectionsRef\}/);
    for (const testId of ['sidebar-pane', 'file-explorer-pane']) {
      const at = app.indexOf(`data-testid="${testId}"`);
      expect(app.slice(at, at + 200)).not.toMatch(/onKeyDown=/);
    }
  });

  it('keeps Tab inside a panel’s content, and Enter on its frame goes in', () => {
    const panel = readFileSync(join(__dirname, '../../src/renderer/workspace/panel-placeholder.tsx'), 'utf8');
    expect(panel).toMatch(/enterPanel\(e\.currentTarget, panel\.id\)/);
    expect(panel).toMatch(/keepTabInPanel\(e\)/);
  });
});
