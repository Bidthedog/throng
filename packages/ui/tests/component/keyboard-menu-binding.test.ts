/**
 * 083 re-plan row 23 — the keyboard menu is the bindable `menu.open` everywhere, through the REAL window dispatcher
 * (`KeybindingsHandler`):
 *
 * - the CSV data grid matches no key of its own: a rebound `menu.open` opens its menu on the active cell, and Shift+F10
 *   then opens nothing;
 * - in an HTML Preview's page, `menu.open` opens the menu of the element focused in the page: a focused link's Link
 *   menu, as the ContextMenu key in the page does, and the panel's body menu for anything else.
 *
 * Layer: component — the lowest that mounts the dispatcher over a real grid and a real jsdom frame with its own
 * document. The grid's menu targets are `data-grid.test.ts`'s; the frame's replay is `html-frame-input.test.ts`'s.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_KEYBINDINGS,
  THRONG_THEME,
  createDefaultLayout,
  type Keybindings,
} from '@throng/core';
import { KeybindingsHandler } from '../../src/renderer/app.js';
import { useConfigLoaded } from '../../src/renderer/config/config-store.js';
import { DataGrid } from '../../src/renderer/grid/data-grid.js';
import { listenToFrameInput } from '../../src/renderer/preview/providers/html/frame-input.js';
import { listenToFrameLinkMenu } from '../../src/renderer/preview/providers/html/frame-fragments.js';
import { mountWorkspace, type MountedWorkspace } from './helpers/mount-workspace.js';

let m: MountedWorkspace | undefined;
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const f of cleanups.splice(0)) f();
  m?.unmount();
  m = undefined;
  document.body.replaceChildren();
});

function Ready(): ReturnType<typeof createElement> {
  const loaded = useConfigLoaded();
  return createElement('span', { 'data-testid': 'km-ready', 'data-ready': String(loaded) });
}

const rebound = (chords: string[]): Keybindings => ({
  ...DEFAULT_KEYBINDINGS,
  bindings: { ...DEFAULT_KEYBINDINGS.bindings, 'menu.open': chords },
});

async function mount(keybindings: Keybindings = DEFAULT_KEYBINDINGS): Promise<void> {
  m = await mountWorkspace(createDefaultLayout('proj', { tab: 't1', panel: 'p1' }), {
    extras: [
      createElement(KeybindingsHandler, { key: 'keys', onToggleProjects: () => {}, onToggleExplorer: () => {}, onRevealLeft: () => {}, onRevealRight: () => {} }),
      createElement(Ready, { key: 'ready' }),
    ],
    throng: {
      config: {
        get: () => Promise.resolve({ settings: DEFAULT_APP_SETTINGS, theme: THRONG_THEME, keybindings }),
        onChange: () => () => {},
      },
    },
  });
  await waitFor(() => expect(screen.getByTestId('km-ready')).toHaveAttribute('data-ready', 'true'));
}

function grid(): { root: HTMLElement; onContextMenu: ReturnType<typeof vi.fn> } {
  const onContextMenu = vi.fn();
  const view = render(
    createElement(DataGrid, {
      testId: 'km-grid',
      rowCount: 5,
      colCount: 3,
      getCell: () => 'v',
      editable: true,
      columnWidths: {},
      zoom: 1,
      onColumnWidthChange: vi.fn(),
      onContextMenu,
    }),
  );
  cleanups.push(() => view.unmount());
  const root = screen.getByTestId('km-grid');
  act(() => root.focus());
  return { root, onContextMenu };
}

const SHIFT_F10 = { key: 'F10', code: 'F10', shiftKey: true };
const SHIFT_F9 = { key: 'F9', code: 'F9', shiftKey: true };

describe('the CSV grid’s keyboard menu is menu.open', () => {
  it('opens on the active cell from the shipped Shift+F10', async () => {
    await mount();
    const g = grid();
    fireEvent.keyDown(g.root, { key: 'ArrowDown' });
    act(() => void fireEvent.keyDown(g.root, SHIFT_F10));
    expect(g.onContextMenu).toHaveBeenCalledOnce();
    expect(g.onContextMenu.mock.calls[0]![0]).toEqual({ kind: 'cell', row: 1, col: 0 });
  });

  it('follows a rebound menu.open, and Shift+F10 no longer opens it', async () => {
    await mount(rebound(['Shift+F9']));
    const g = grid();
    act(() => void fireEvent.keyDown(g.root, SHIFT_F10));
    act(() => void fireEvent.keyDown(g.root, { key: 'ContextMenu', code: 'ContextMenu' }));
    expect(g.onContextMenu).not.toHaveBeenCalled();
    act(() => void fireEvent.keyDown(g.root, SHIFT_F9));
    expect(g.onContextMenu).toHaveBeenCalledOnce();
    expect(g.onContextMenu.mock.calls[0]![0]).toEqual({ kind: 'cell', row: 0, col: 0 });
  });
});

/**
 * A terminal as the window dispatcher sees it: xterm's helper textarea focused inside `.xterm`, a listener on the
 * textarea standing in for xterm's own keydown (which writes the key to the pty), and the panel's contextmenu handler
 * on the host round it.
 */
function terminal(): { textarea: HTMLTextAreaElement; sentToShell: ReturnType<typeof vi.fn>; onContextMenu: ReturnType<typeof vi.fn> } {
  const host = document.createElement('div');
  host.className = 'terminal-panel-wrap';
  const xterm = document.createElement('div');
  xterm.className = 'xterm';
  const textarea = document.createElement('textarea');
  xterm.append(textarea);
  host.append(xterm);
  document.body.append(host);
  const sentToShell = vi.fn();
  const onContextMenu = vi.fn();
  textarea.addEventListener('keydown', (e) => sentToShell(e.key));
  host.addEventListener('contextmenu', () => onContextMenu());
  act(() => textarea.focus());
  return { textarea, sentToShell, onContextMenu };
}

describe('menu.open in a terminal opens its menu and sends the shell nothing', () => {
  it('Shift+F10 with xterm’s textarea focused: one contextmenu, no key for the shell', async () => {
    await mount();
    const t = terminal();
    act(() => void fireEvent.keyDown(t.textarea, SHIFT_F10));
    expect(t.onContextMenu).toHaveBeenCalledOnce();
    expect(t.sentToShell).not.toHaveBeenCalled();
  });

  it('follows a rebound menu.open there too, and Shift+F10 then reaches the shell', async () => {
    await mount(rebound(['Shift+F9']));
    const t = terminal();
    act(() => void fireEvent.keyDown(t.textarea, SHIFT_F9));
    expect(t.onContextMenu).toHaveBeenCalledOnce();
    expect(t.sentToShell).not.toHaveBeenCalled();
    act(() => void fireEvent.keyDown(t.textarea, SHIFT_F10));
    expect(t.sentToShell).toHaveBeenCalledWith('F10');
  });
});

async function page(html: string): Promise<{
  frame: HTMLIFrameElement;
  doc: Document;
  linkMenu: ReturnType<typeof vi.fn>;
  bodyMenu: ReturnType<typeof vi.fn>;
}> {
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin allow-popups');
  const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
  document.body.append(frame);
  await loaded;
  const doc = frame.contentDocument!;
  doc.body.innerHTML = html;
  const linkMenu = vi.fn();
  const bodyMenu = vi.fn();
  frame.addEventListener('contextmenu', () => bodyMenu());
  cleanups.push(listenToFrameInput(frame, doc));
  cleanups.push(listenToFrameLinkMenu(frame, doc, { docPath: 'D:/proj/page.html', projectRoot: 'D:/proj' }, linkMenu));
  return { frame, doc, linkMenu, bodyMenu };
}

/** A key pressed in the page, on what it has focused: the frame replays it to the window when it is the app's. */
function pressInPage(doc: Document, init: KeyboardEventInit): void {
  const W = doc.defaultView as Window & typeof globalThis;
  act(() => void (doc.activeElement ?? doc.body).dispatchEvent(new W.KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })));
}

describe('menu.open in an HTML Preview’s page opens the menu of what the page has focused', () => {
  it('a focused link: its Link menu, never the body menu', async () => {
    await mount();
    const p = await page('<p>text</p><a id="l" href="#intro">Intro</a>');
    act(() => p.frame.focus());
    act(() => p.doc.getElementById('l')!.focus());
    expect(document.activeElement).toBe(p.frame);
    pressInPage(p.doc, SHIFT_F10);
    expect(p.linkMenu).toHaveBeenCalledOnce();
    expect(p.linkMenu.mock.calls[0]![0]).toEqual({ kind: 'heading', fragment: 'intro' });
    expect(p.bodyMenu).not.toHaveBeenCalled();
  });

  it('a focused control that is no link: the panel’s body menu', async () => {
    await mount();
    const p = await page('<button id="b">Go</button>');
    act(() => p.frame.focus());
    act(() => p.doc.getElementById('b')!.focus());
    pressInPage(p.doc, SHIFT_F10);
    expect(p.linkMenu).not.toHaveBeenCalled();
    expect(p.bodyMenu).toHaveBeenCalledOnce();
  });
});
