/**
 * 083 FR-030 — a side pane's header controls are one Tab stop each, walked with Left, Right, Home and End
 * (`common/tab-groups.ts`). Layer: component — Tab order, focus and tabindex inside one rendered pane.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useRef, useState, type ReactElement } from 'react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sidePaneKeyDown, useTabGroups } from '../../src/renderer/common/tab-groups.js';

// jsdom has no layout: report a box for every element, as `panel-tab-stop.test.ts` does, so the pane's Tab
// containment (FR-017) sees its stops.
const original = HTMLElement.prototype.getClientRects;
beforeAll(() => {
  HTMLElement.prototype.getClientRects = function () {
    return [{}] as unknown as DOMRectList;
  };
});
afterAll(() => {
  HTMLElement.prototype.getClientRects = original;
});

const btn = (label: string, disabled = false): ReactElement =>
  createElement('button', { key: label, type: 'button', disabled }, label);

/** A right pane in miniature: a header group spanning the header and the pane's Hide, a toolbar group, a tree, then a
 * second header group. */
function Pane({ dismissDisabled }: { dismissDisabled: boolean }): ReactElement {
  const ref = useRef<HTMLElement>(null);
  useTabGroups(ref);
  return createElement(
    'section',
    { ref, onKeyDown: sidePaneKeyDown, 'data-testid': 'pane' },
    createElement('header', { 'data-tab-group': 'explorer-head' }, btn('Project settings')),
    createElement('button', { type: 'button', 'data-tab-group': 'explorer-head' }, 'Hide'),
    createElement('div', { 'data-tab-group': 'explorer-toolbar' }, btn('Expand'), btn('Collapse all')),
    createElement('div', { role: 'tree', tabIndex: 0, 'data-testid': 'tree' }, 'tree'),
    createElement('header', { 'data-tab-group': 'notifications-head' }, btn('Order'), btn('Dismiss all', dismissDisabled), btn('Minimise')),
  );
}

function Host(): ReactElement {
  const [disabled, setDisabled] = useState(true);
  return createElement(
    'div',
    null,
    createElement(Pane, { dismissDisabled: disabled }),
    createElement('button', { type: 'button', onClick: () => setDisabled((d) => !d) }, 'toggle'),
  );
}

const b = (name: string): HTMLElement => screen.getByRole('button', { name });
const stops = (): string[] =>
  [...screen.getByTestId('pane').querySelectorAll<HTMLElement>('button, [role="tree"]')]
    .filter((el) => el.tabIndex === 0 && !(el as HTMLButtonElement).disabled)
    .map((el) => el.textContent ?? '');

describe('a side pane header is one Tab stop (083 FR-030)', () => {
  it('leaves each group one Tab stop, its first usable button', () => {
    render(createElement(Host));
    expect(stops()).toEqual(['Project settings', 'Expand', 'tree', 'Order']);
  });

  it('Tab goes header, toolbar, tree, next header; Left and Right walk a group, stopping at its ends', async () => {
    render(createElement(Host));
    const user = userEvent.setup({ delay: null });
    act(() => b('Project settings').focus());
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(b('Hide')); // the pane's Hide is part of the header's group
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(b('Hide')); // …and its last: the toolbar is a group of its own (FR-033)
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(b('Project settings'));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(b('Hide'));
    await user.tab();
    expect(document.activeElement).toBe(b('Expand'));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(b('Collapse all'));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByTestId('tree'));
    await user.tab();
    expect(document.activeElement).toBe(b('Order'));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(b('Minimise')); // the disabled Dismiss all is skipped
  });

  it('comes back to the button last moved to, and a click makes the clicked button the stop', async () => {
    render(createElement(Host));
    const user = userEvent.setup({ delay: null });
    act(() => b('Expand').focus());
    await user.keyboard('{ArrowRight}');
    expect(stops()[1]).toBe('Collapse all');
    await user.click(b('Hide'));
    expect(stops()[0]).toBe('Hide');
  });

  it('draws the group the keyboard is in as selected, across all its elements; a click draws nothing (083 FR-032)', async () => {
    render(createElement(Host));
    const user = userEvent.setup({ delay: null });
    const marked = (): string[] =>
      [...screen.getByTestId('pane').querySelectorAll('[data-tab-group-focus="true"]')].map((el) => el.textContent ?? '');
    act(() => b('Project settings').focus());
    await user.keyboard('{ArrowRight}');
    expect(marked()).toEqual(['Project settings', 'Hide']); // the header and the pane's Hide: one group
    await user.tab();
    expect(marked()).toEqual(['ExpandCollapse all']); // the toolbar, a group of its own
    await user.tab();
    expect(marked()).toEqual([]); // the tree is not a header
    await user.tab();
    expect(marked()).toEqual(['OrderDismiss allMinimise']);
    await user.click(b('Order'));
    expect(marked()).toEqual([]);
  });

  it('is drawn in the focused row’s colour, one box per group element', () => {
    const theme = readFileSync(resolve(__dirname, '../../src/renderer/theme.css'), 'utf8');
    const selector = ":not(button)[data-tab-group-focus='true']";
    const at = theme.indexOf(`${selector} {`);
    expect(at).toBeGreaterThan(-1);
    expect(theme.slice(at, theme.indexOf('}', at))).toMatch(/inset 0 0 0 2px var\(--throng-colour-activePanelBorder/);
    // The header and toolbar were once drawn as one box across two rows; now each is its own (FR-033).
    expect(theme).not.toMatch(/\.explorer-toolbar\[data-tab-group-focus/);
  });

  it('hands the stop on when its button is disabled, and a newly enabled button joins the walk', async () => {
    render(createElement(Host));
    const user = userEvent.setup({ delay: null });
    await user.click(b('toggle')); // Dismiss all enabled
    act(() => b('Order').focus());
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(b('Dismiss all'));
    await user.click(b('toggle')); // …and disabled again while it is the stop
    await waitFor(() => expect(stops()[3]).toBe('Order'));
  });
});
