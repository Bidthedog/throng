/**
 * 083 FR-030, FR-032, FR-037 — the main window's Tab cycle: Tab and Shift+Tab walk the window's sections in a fixed
 * order and wrap; Left, Right, Home and End walk a group's controls; a panel's content keeps Tab; the section the
 * keyboard is in is drawn selected (`common/app-sections.ts`, `common/tab-groups.ts`). Layer: component — Tab order,
 * focus and tabindex inside one rendered miniature window.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement as h, useRef, useState, type ReactElement } from 'react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useTabGroups } from '../../src/renderer/common/tab-groups.js';
import { moveToSection, SECTIONS_ROOT, SECTION_ORDER, useAppSections } from '../../src/renderer/common/app-sections.js';

// jsdom has no layout: report a box for every element, so a section counts as shown.
const original = HTMLElement.prototype.getClientRects;
beforeAll(() => {
  HTMLElement.prototype.getClientRects = function () {
    return [{}] as unknown as DOMRectList;
  };
});
afterAll(() => {
  HTMLElement.prototype.getClientRects = original;
});

const btn = (label: string, disabled = false): ReactElement => h('button', { key: label, type: 'button', disabled }, label);
const row = (label: string, stop: boolean): ReactElement => h('li', { key: label, role: 'treeitem', tabIndex: stop ? 0 : -1 }, label);

/** The window in miniature, one element per section, in the order the real window draws them. */
function Window({ dismissDisabled, subworkspaces }: { dismissDisabled: boolean; subworkspaces: boolean }): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  useTabGroups(ref);
  useAppSections(ref);
  return h(
    'div',
    { ref, [SECTIONS_ROOT]: '', 'data-testid': 'window' },
    h('header', { 'data-tab-group': 'projects-head' }, btn('Hide projects'), btn('New project')),
    h('ul', { 'data-section': 'projects-list' }, row('Project A', true), row('Project B', false)),
    h('header', { 'data-tab-group': 'subworkspaces-head' }, btn('New sub-workspace')),
    subworkspaces ? h('ul', { 'data-section': 'subworkspaces-list' }, row('Sub A', true)) : null,
    h(
      'div',
      { 'data-tab-group': 'workspace-tabs' },
      h('div', { role: 'button', tabIndex: -1, 'data-tab-current': 'true' }, 'Tab 1'),
      h('div', { role: 'button', tabIndex: -1 }, 'Tab 2', h('button', { type: 'button', 'data-tab-skip': 'true' }, 'Destroy Tab')),
      btn('New tab'),
    ),
    h(
      'div',
      { 'data-section': 'workspace-body', 'data-section-stop': 'true', 'data-workspace-stop': '', tabIndex: -1, 'data-testid': 'workspace' },
      h(
        'div',
        { 'data-section-content': '', 'data-active-frame': 'true', 'data-panel-host': 'p1', tabIndex: -1, 'data-testid': 'frame' },
        h('textarea', { 'data-testid': 'terminal', 'aria-label': 'terminal' }),
        btn('Split right'),
      ),
    ),
    h('header', { 'data-tab-group': 'explorer-head' }, btn('Project settings')),
    h('button', { type: 'button', 'data-tab-group': 'explorer-head' }, 'Hide explorer'),
    h('div', { 'data-tab-group': 'explorer-toolbar' }, btn('Expand'), btn('Collapse all')),
    h('div', { 'data-section': 'explorer-list' }, h('div', { role: 'tree', tabIndex: 0 }, 'tree')),
    h('header', { 'data-tab-group': 'notifications-head' }, btn('Order'), btn('Dismiss all', dismissDisabled), btn('Minimise')),
    h('ul', { 'data-section': 'notifications-list' }, row('Notice 1', true)),
    h('footer', { 'data-tab-group': 'status-bar' }, btn('Resources')),
    h('div', { 'data-tab-group': 'window-controls' }, btn('Settings'), btn('Help'), btn('Close')),
  );
}

function Host({ subworkspaces = true }: { subworkspaces?: boolean }): ReactElement {
  const [disabled, setDisabled] = useState(true);
  return h(
    'div',
    null,
    h(Window, { dismissDisabled: disabled, subworkspaces }),
    h('button', { type: 'button', onClick: () => setDisabled((d) => !d) }, 'toggle'),
  );
}

const b = (label: string): HTMLElement => screen.getByRole('button', { name: label });
const name = (): string => {
  const el = document.activeElement as HTMLElement;
  if (el === screen.queryByTestId('frame')) return 'frame';
  if (el === screen.queryByTestId('workspace')) return 'workspace';
  return el.getAttribute('aria-label') ?? el.firstChild?.textContent ?? el.textContent ?? '';
};

/** Where each Tab lands, starting from the first section's stop. */
const WALK = [
  'Hide projects',
  'Project A',
  'New sub-workspace',
  'Sub A',
  'Tab 1',
  'workspace', // the tab body: the workspace's App Mode stop
  'Project settings',
  'Expand',
  'tree',
  'Order',
  'Notice 1',
  'Resources',
  'Settings',
];

describe('the window’s Tab cycle (083 FR-037)', () => {
  it('walks every section once, in the window’s order, and wraps; Shift+Tab walks back', async () => {
    render(h(Host));
    const user = userEvent.setup({ delay: null });
    act(() => b('Hide projects').focus());
    const seen = [name()];
    for (let i = 1; i < WALK.length; i++) {
      await user.tab();
      seen.push(name());
    }
    expect(seen).toEqual(WALK);
    expect(SECTION_ORDER).toHaveLength(WALK.length);
    await user.tab();
    expect(name()).toBe('Hide projects'); // past the window controls, back to the Projects header
    await user.tab({ shift: true });
    expect(name()).toBe('Settings');
  });

  it('skips a section with nothing to stop on', async () => {
    render(h(Host, { subworkspaces: false }));
    const user = userEvent.setup({ delay: null });
    act(() => b('New sub-workspace').focus());
    await user.tab();
    expect(name()).toBe('Tab 1');
  });

  it('leaves Tab to a panel’s content, and Ctrl+Shift+Alt+S’s move takes focus out of it', async () => {
    render(h(Host));
    const user = userEvent.setup({ delay: null });
    const terminal = screen.getByTestId('terminal');
    act(() => terminal.focus());
    expect(fireEvent.keyDown(terminal, { key: 'Tab' })).toBe(true); // not prevented: the terminal's
    const split = b('Split right'); // a button, so only the content rule keeps its Tab inside the panel
    act(() => split.focus());
    expect(fireEvent.keyDown(split, { key: 'Tab' })).toBe(true);
    act(() => terminal.focus());
    act(() => moveToSection(1));
    expect(name()).toBe('Project settings');
    act(() => moveToSection(-1));
    expect(name()).toBe('workspace');
    await user.tab({ shift: true });
    expect(name()).toBe('Tab 1');
  });

  it('Left and Right walk a group: the tab strip’s tabs, then its controls, never a chip’s ✕', async () => {
    render(h(Host));
    const user = userEvent.setup({ delay: null });
    act(() => screen.getByText('Tab 1').focus());
    await user.keyboard('{ArrowRight}');
    expect(name()).toBe('Tab 2');
    await user.keyboard('{ArrowRight}');
    expect(name()).toBe('New tab');
    await user.keyboard('{ArrowRight}');
    expect(name()).toBe('Tab 1'); // wraps round from the last to the first
    await user.keyboard('{ArrowLeft}');
    expect(name()).toBe('New tab'); // and from the first to the last
    await user.keyboard('{Home}');
    expect(name()).toBe('Tab 1');
  });

  it('keeps the header and the toolbar as separate groups, and remembers each one’s stop', async () => {
    render(h(Host));
    const user = userEvent.setup({ delay: null });
    act(() => b('Project settings').focus());
    await user.keyboard('{ArrowRight}');
    expect(name()).toBe('Hide explorer'); // the pane's Hide is the header group's last
    await user.tab();
    await user.keyboard('{End}');
    expect(name()).toBe('Collapse all');
    await user.tab({ shift: true });
    await user.tab();
    expect(name()).toBe('Collapse all');
  });

  it('hands a group’s stop on when its control is disabled, and an enabled one joins the walk', async () => {
    render(h(Host));
    const user = userEvent.setup({ delay: null });
    await user.click(b('toggle')); // Dismiss all enabled
    act(() => b('Order').focus());
    await user.keyboard('{ArrowRight}');
    expect(name()).toBe('Dismiss all');
    await user.click(b('toggle')); // …and disabled again while it is the stop
    await waitFor(() => expect(b('Order').tabIndex).toBe(0));
  });
});

describe('the section the keyboard is in is drawn selected (083 FR-032, FR-037)', () => {
  const marked = (): string[] =>
    [...screen.getByTestId('window').querySelectorAll('[data-section-focus="true"]')].map((el) => el.textContent ?? '');

  it('marks the whole section, each one on its own; a click marks nothing', async () => {
    render(h(Host));
    const user = userEvent.setup({ delay: null });
    act(() => b('Project settings').focus());
    await user.keyboard('{ArrowRight}');
    expect(marked()).toEqual(['Project settings', 'Hide explorer']);
    await user.tab();
    expect(marked()).toEqual(['ExpandCollapse all']);
    await user.tab();
    expect(marked()).toEqual(['tree']);
    await user.click(b('Order'));
    expect(marked()).toEqual([]);
  });

  it('flags the window while a section is marked, so the side panes’ active frames are put away', async () => {
    render(h(Host));
    const user = userEvent.setup({ delay: null });
    const win = screen.getByTestId('window');
    act(() => b('Project settings').focus());
    await user.keyboard('{ArrowRight}');
    expect(win.hasAttribute('data-section-walk')).toBe(true);
    await user.click(b('Order'));
    expect(win.hasAttribute('data-section-walk')).toBe(false);
    const panes = readFileSync(resolve(__dirname, '../../src/renderer/panes/panes.css'), 'utf8');
    for (const pane of ['explorer', 'projects', 'subworkspaces', 'notifications']) {
      expect(panes).toContain(`[data-section-walk] .${pane}-panel--active::after`);
    }
    expect(panes).toMatch(/\[data-section-walk\] \.notifications-panel--active::after \{\s*display: none;/);
  });

  // The modality tracker heard the key only after the section handler had already moved focus, so the first Tab
  // after a click drew nothing.
  it('marks the section the first Tab after a click lands in', async () => {
    render(h(Host));
    const user = userEvent.setup({ delay: null });
    await user.click(b('Order'));
    expect(marked()).toEqual([]);
    await user.tab();
    expect(marked().length).toBeGreaterThan(0);
  });

  it('marks nothing while focus is in a panel’s content', () => {
    render(h(Host));
    act(() => screen.getByTestId('terminal').focus());
    expect(marked()).toEqual([]);
  });

  it('is drawn in the focused row’s colour, round the whole workspace in App Mode and on the frame in Workspace Mode', () => {
    const theme = readFileSync(resolve(__dirname, '../../src/renderer/theme.css'), 'utf8');
    const body = (selector: string): string => {
      const at = theme.indexOf(`${selector} {`);
      expect(at, selector).toBeGreaterThan(-1);
      return theme.slice(at, theme.indexOf('}', at));
    };
    expect(body(":not(button)[data-section-focus='true']")).toMatch(/outline: var\(--focus-ring-width\) solid var\(--throng-colour-activePanelBorder/);
    const workspace = body(".tab-body[data-section-focus='true']::after");
    expect(workspace).toMatch(/border: var\(--focus-ring-width\) solid var\(--throng-colour-activePanelBorder/);
    expect(workspace).toMatch(/z-index: 40/);
    expect(body(".panel-box[data-section-focus='true']")).toMatch(/border-color: var\(--throng-colour-activePanelBorder/);
    // A list with positioned rows draws its box as an overlay above them: as an outline, the selected row's fill
    // covered it.
    const lists = ':is(.explorer__body, .pane-explorer__empty, .project-list, .subworkspace-list)[data-section-focus=\'true\']';
    expect(body(lists)).toMatch(/outline: none/);
    const overlay = body(`${lists}::after`);
    expect(overlay).toMatch(/position: absolute/);
    expect(overlay).toMatch(/inset: 0/);
    expect(overlay).toMatch(/border: var\(--focus-ring-width\) solid var\(--throng-colour-activePanelBorder/);
    expect(overlay).toMatch(/pointer-events: none/);
    const z = (s: string): number => Number(/z-index:\s*(\d+)/.exec(s)?.[1] ?? 0);
    expect(z(overlay)).toBeGreaterThan(0);
    // The project list fills its pane, as every other list does, so its box frames the pane, not just its rows.
    expect(body('.project-list')).toMatch(/flex: 1 0 auto/);
  });
});
