/**
 * 083 Phases 2b and 3 — the centre pane's chords through the REAL window dispatcher (`KeybindingsHandler`):
 *
 * - `focus.left` / `focus.right` / `focus.up` / `focus.down` on Ctrl+Shift+Alt+J / L / I / K (decision 1), from a
 *   focused terminal stand-in that never sees the key;
 * - `tabs.next` / `tabs.previous` (decision 2) on Ctrl+Shift+PageDown / PageUp, or a chord the user binds, wrapping at
 *   the strip's ends, and the tab menu's rows calling the same `stepTab`.
 *
 * Layer: component — the lowest that mounts the dispatcher over the real workspace store. `window-chords.ts` names
 * this file as the letter chords' coverage (the manifest guard reads that claim).
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_KEYBINDINGS,
  THRONG_THEME,
  createDefaultLayout,
  type Keybindings,
  type Panel,
  type WorkspaceLayout,
} from '@throng/core';
import { KeybindingsHandler } from '../../src/renderer/app.js';
import { useConfigLoaded } from '../../src/renderer/config/config-store.js';
import { focusBodyStop, panelBody, panelChrome } from '../../src/renderer/common/panel-chrome.js';
import { setActivePane } from '../../src/renderer/workspace/active-pane.js';
import { tabContextMenu } from '../../src/renderer/workspace/tab-menu.js';
import { stepTab } from '../../src/renderer/workspace/tab-step.js';
import { PANEL_FOCUS_FIRST } from '../../src/renderer/workspace/panel-frame.js';
import { mountWorkspace, type MountedWorkspace } from './helpers/mount-workspace.js';

const PROJECT = 'proj';
let m: MountedWorkspace | undefined;

const editor = (id: string): Panel => ({ type: 'panel', id, originProjectId: PROJECT, title: id, kind: 'editor', config: { filePath: `D:/proj/${id}.ts` } });

/** Tab t1 holds a 2×2 grid (p1 p2 over p3 p4, p1 active); t2 and t3 hold one panel each. t1 is shown. */
function layout(): WorkspaceLayout {
  const l = createDefaultLayout(PROJECT, { tab: 't1', panel: 'p1' });
  l.tabs[0].root = {
    type: 'split',
    orientation: 'column',
    sizes: [0.5, 0.5],
    children: [
      { type: 'split', orientation: 'row', sizes: [0.5, 0.5], children: [editor('p1'), editor('p2')] },
      { type: 'split', orientation: 'row', sizes: [0.5, 0.5], children: [editor('p3'), editor('p4')] },
    ],
  };
  l.tabs[0].activePanelId = 'p1';
  l.tabs.push({ ...l.tabs[0], id: 't2', title: 'Two', root: editor('q1'), activePanelId: 'q1' });
  l.tabs.push({ ...l.tabs[0], id: 't3', title: 'Three', root: editor('r1'), activePanelId: 'r1' });
  return l;
}

function Ready(): ReturnType<typeof createElement> {
  const loaded = useConfigLoaded();
  return createElement('span', { 'data-testid': 'cp-ready', 'data-ready': String(loaded) });
}

async function mount(keybindings: Keybindings = DEFAULT_KEYBINDINGS): Promise<void> {
  m = await mountWorkspace(layout(), {
    extras: [
      createElement(KeybindingsHandler, { key: 'keys', onToggleProjects: () => {}, onToggleExplorer: () => {}, onRevealLeft: () => {}, onRevealRight: () => {} }),
      createElement(Ready, { key: 'ready' }),
    ],
    throng: {
      editor: { openInto: () => Promise.resolve({ action: 'open' }) },
      config: {
        get: () => Promise.resolve({ settings: DEFAULT_APP_SETTINGS, theme: THRONG_THEME, keybindings }),
        onChange: () => () => {},
      },
    },
  });
  await waitFor(() => expect(screen.getByTestId('cp-ready')).toHaveAttribute('data-ready', 'true'));
}

/** A focused stand-in terminal: the key must be consumed by the window and never reach it. */
function terminal(): { el: HTMLTextAreaElement; reached: ReturnType<typeof vi.fn> } {
  const el = document.createElement('textarea');
  const reached = vi.fn();
  el.addEventListener('keydown', reached);
  document.body.appendChild(el);
  el.focus();
  return { el, reached };
}

const activePanel = (): string | undefined => m!.ws().layout!.tabs[0].activePanelId;
const activeTab = (): string | undefined => m!.ws().layout!.activeTabId;
const THREE = { ctrlKey: true, shiftKey: true, altKey: true };

beforeEach(() => setActivePane('workspace'));

afterEach(() => {
  m?.unmount();
  m = undefined;
  document.querySelectorAll('textarea').forEach((t) => t.remove());
});

describe('the panel moves on I, J, K and L (decision 1)', () => {
  it('L, K, J and I each move the active panel one step, and a focused terminal never sees the keys', async () => {
    await mount();
    const { el, reached } = terminal();
    // One literal press per line: `window-chord-manifest.test.ts` reads each key beside its exact modifiers.
    let notTaken = true;
    act(() => {
      notTaken = fireEvent.keyDown(el, { key: 'L', code: 'KeyL', ctrlKey: true, shiftKey: true, altKey: true });
    });
    expect(notTaken, 'the window did not consume Ctrl+Shift+Alt+L').toBe(false);
    expect(activePanel()).toBe('p2');
    act(() => void fireEvent.keyDown(el, { key: 'K', code: 'KeyK', ctrlKey: true, shiftKey: true, altKey: true }));
    expect(activePanel()).toBe('p4');
    act(() => void fireEvent.keyDown(el, { key: 'J', code: 'KeyJ', ctrlKey: true, shiftKey: true, altKey: true }));
    expect(activePanel()).toBe('p3');
    act(() => void fireEvent.keyDown(el, { key: 'I', code: 'KeyI', ctrlKey: true, shiftKey: true, altKey: true }));
    expect(activePanel()).toBe('p1');
    expect(reached).not.toHaveBeenCalled();
  });

  it('from a panel-level stop, lands on the neighbour’s frame, so Tab goes on round the window', async () => {
    await mount();
    // Stand-ins for p1's body stop and p2's frame: this harness draws no panel boxes.
    const body = document.createElement('div');
    for (const [attr, value] of Object.entries(panelBody('p1'))) body.setAttribute(attr, String(value));
    const frame = Object.assign(document.createElement('div'), { tabIndex: -1 });
    frame.setAttribute('data-panel-host', 'p2');
    document.body.append(body, frame);
    try {
      act(() => focusBodyStop(body));
      expect(document.activeElement).toBe(body);
      act(() => void fireEvent.keyDown(body, { key: 'L', code: 'KeyL', ...THREE }));
      expect(activePanel()).toBe('p2');
      expect(document.activeElement).toBe(frame);
    } finally {
      body.remove();
      frame.remove();
    }
  });

  it('from Panel Body Mode, lands on the neighbour’s own content surface, as Enter does, not its registered one', async () => {
    // Hand-test 2026-12-07: after a move from a grid, PDF, HTML or picture preview the ring sat under the content,
    // because the move focused the preview's outer body host, whose ring is an outline, not the surface Enter picks.
    await mount();
    const { el } = terminal();
    const frame = Object.assign(document.createElement('div'), { tabIndex: -1 });
    frame.setAttribute('data-panel-host', 'p2');
    const body = document.createElement('div');
    for (const [attr, value] of Object.entries(panelBody('p2'))) body.setAttribute(attr, String(value));
    const surface = Object.assign(document.createElement('div'), { tabIndex: 0 });
    surface.setAttribute(PANEL_FOCUS_FIRST, '');
    surface.getClientRects = () => [{}] as unknown as DOMRectList;
    body.append(surface);
    frame.append(body);
    document.body.append(frame);
    try {
      act(() => void fireEvent.keyDown(el, { key: 'L', code: 'KeyL', ...THREE }));
      expect(activePanel()).toBe('p2');
      expect(document.activeElement).toBe(surface);
    } finally {
      frame.remove();
    }
  });

  it('matches the physical key, whatever character the layout reports for it', async () => {
    await mount();
    const { el } = terminal();
    // The key a layout reports (an AltGr+Shift character here) is ignored under Ctrl+Shift+Alt; the code names the key.
    act(() => void fireEvent.keyDown(el, { key: 'Ĺ', code: 'KeyL', ...THREE }));
    expect(activePanel()).toBe('p2');
  });
});

describe('Shift+F10 on a panel-level stop opens that part’s menu (route table)', () => {
  it('reaches the header, the body and the status bar each on its own', async () => {
    await mount();
    const host = document.createElement('div');
    host.setAttribute('data-panel-host', 'p1');
    const parts = {
      head: Object.assign(document.createElement('div'), { tabIndex: 0 }),
      body: Object.assign(document.createElement('div'), { tabIndex: 0 }),
      status: Object.assign(document.createElement('div'), { tabIndex: 0 }),
    };
    for (const [attr, value] of Object.entries(panelChrome('head', 'p1'))) parts.head.setAttribute(attr, String(value));
    for (const [attr, value] of Object.entries(panelBody('p1'))) parts.body.setAttribute(attr, String(value));
    for (const [attr, value] of Object.entries(panelChrome('status', 'p1'))) parts.status.setAttribute(attr, String(value));
    host.append(parts.head, parts.body, parts.status);
    document.body.appendChild(host);
    try {
      for (const name of ['head', 'body', 'status'] as const) {
        const opened = { head: vi.fn(), body: vi.fn(), status: vi.fn() };
        const off = (Object.keys(parts) as (keyof typeof parts)[]).map((k) => {
          const listener = (e: Event): void => {
            if (e.target === parts[k]) opened[k]();
          };
          parts[k].addEventListener('contextmenu', listener);
          return () => parts[k].removeEventListener('contextmenu', listener);
        });
        act(() => parts[name].focus());
        act(() => void fireEvent.keyDown(parts[name], { key: 'F10', code: 'F10', shiftKey: true }));
        expect(opened[name], name).toHaveBeenCalledTimes(1);
        for (const other of (Object.keys(parts) as (keyof typeof parts)[]).filter((k) => k !== name)) {
          expect(opened[other], `${name} opened ${other}'s menu`).not.toHaveBeenCalled();
        }
        off.forEach((f) => f());
      }
    } finally {
      host.remove();
    }
  });
});

describe('next and previous tab (decision 2)', () => {
  const bound = (): Keybindings => ({
    ...DEFAULT_KEYBINDINGS,
    bindings: { ...DEFAULT_KEYBINDINGS.bindings, 'tabs.next': ['Ctrl+PageDown'], 'tabs.previous': ['Ctrl+PageUp'] },
  });

  it('leaves Ctrl+PageDown to the terminal: the tab stays put', async () => {
    await mount();
    const { el, reached } = terminal();
    act(() => void fireEvent.keyDown(el, { key: 'PageDown', code: 'PageDown', ctrlKey: true }));
    expect(activeTab()).toBe('t1');
    expect(reached).toHaveBeenCalled();
  });

  it('runs from Ctrl+Shift+PageDown and PageUp out of the box, from a focused terminal, and wraps at both ends', async () => {
    await mount();
    const { el, reached } = terminal();
    const next = (): boolean => fireEvent.keyDown(el, { key: 'PageDown', code: 'PageDown', ctrlKey: true, shiftKey: true });
    const previous = (): boolean => fireEvent.keyDown(el, { key: 'PageUp', code: 'PageUp', ctrlKey: true, shiftKey: true });
    act(() => void next());
    await waitFor(() => expect(activeTab()).toBe('t2'));
    act(() => void next());
    await waitFor(() => expect(activeTab()).toBe('t3'));
    act(() => void next());
    await waitFor(() => expect(activeTab()).toBe('t1'));
    act(() => void previous());
    await waitFor(() => expect(activeTab()).toBe('t3'));
    expect(reached).not.toHaveBeenCalled();
  });

  it('runs from a chord the user binds instead, from a focused terminal', async () => {
    await mount(bound());
    const { el, reached } = terminal();
    const next = (): boolean => fireEvent.keyDown(el, { key: 'PageDown', code: 'PageDown', ctrlKey: true });
    const previous = (): boolean => fireEvent.keyDown(el, { key: 'PageUp', code: 'PageUp', ctrlKey: true });
    act(() => void next());
    await waitFor(() => expect(activeTab()).toBe('t2'));
    act(() => void next());
    await waitFor(() => expect(activeTab()).toBe('t3'));
    act(() => void next());
    await waitFor(() => expect(activeTab()).toBe('t1'));
    act(() => void previous());
    await waitFor(() => expect(activeTab()).toBe('t3'));
    expect(reached).not.toHaveBeenCalled();
  });

  it('the tab menu rows step from the tab the menu opened on, through stepTab', async () => {
    await mount();
    const items = tabContextMenu({
      tabId: 't2',
      tabName: 'Two',
      destroyTabDisabled: false,
      destroyOthersDisabled: false,
      stepDisabled: false,
      moveLeftDisabled: false,
      moveRightDisabled: false,
      detach: null,
      actions: { rename: () => {}, destroyTab: () => {}, destroyOthers: () => {}, step: (id, step) => void stepTab(m!.ws(), id, step), move: () => {} },
    });
    act(() => items.find((i) => i.label === 'Next Tab')?.onClick?.());
    await waitFor(() => expect(activeTab()).toBe('t3'));
    act(() => items.find((i) => i.label === 'Previous Tab')?.onClick?.());
    await waitFor(() => expect(activeTab()).toBe('t1'));
  });

  it('does nothing with one tab', () => {
    const one = createDefaultLayout(PROJECT, { tab: 't1', panel: 'p1' });
    const setActiveTab = vi.fn();
    expect(stepTab({ layout: one, setActiveTab }, null, 1)).toBe(false);
    expect(setActiveTab).not.toHaveBeenCalled();
  });
});
