/**
 * #847 — a right-click on Back or Forward lists that side of the panel's history, and a right-click on any other
 * title-bar button opens nothing.
 *
 * Layer: component. Which menu opens, its rows, what a row does and where focus goes are visible in jsdom, through the
 * real panel header and the real context menu. What a row's text and order are is `tests/unit/history-menu.test.ts`.
 *
 * Mutations that redden this file: let a button's right-click or menu key through to the title menu,
 * step one entry instead of to the row's, leave the list open when an arrow is clicked, and leave focus on a spent arrow.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NavigationHistory } from '@throng/core';
import { __resetHistoryStore, setPanelHistory } from '../../src/renderer/navigation/history-store.js';
import { getEditorActions } from '../../src/renderer/editor/editor-actions.js';
import { asKeyboardMenu } from '../../src/renderer/workspace/keyboard-menu.js';
import { mountEditor, type EditorHarness } from './helpers/mount-editor.js';

const ID = 'p-ed';
const PATHS = ['C:/proj/a.ts', 'C:/proj/b.md', 'C:/proj/c.json', 'C:/proj/a.ts'];
const history = (index: number, paths = PATHS): NavigationHistory => ({
  entries: paths.map((filePath) => ({ filePath })),
  index,
});

let ed: EditorHarness | undefined;

async function mount(index: number, paths = PATHS): Promise<void> {
  ed = mountEditor({
    doc: { text: 'x\n', version: 1, absPath: paths[index] },
    withHeader: true,
    registerProject: true,
    throng: {
      history: {
        attach: vi.fn(() => Promise.resolve({ entries: [], index: -1 })),
        purge: vi.fn(),
        setViewState: vi.fn(),
        onChanged: vi.fn(() => () => {}),
      },
    },
  });
  await screen.findByTestId(`panel-handle-${ID}`);
  await waitFor(() => expect(getEditorActions(ID)).toBeDefined());
  act(() => setPanelHistory(ID, history(index, paths)));
}

const button = (name: string): HTMLButtonElement => screen.getByTestId(`panel-${name}-${ID}`) as HTMLButtonElement;
const menu = (): HTMLElement | null => screen.queryByTestId('context-menu');
const rows = (): string[] =>
  [...(menu()?.querySelectorAll('[role="menuitem"]') ?? [])].map((r) => r.getAttribute('data-testid') ?? '');

beforeEach(() => __resetHistoryStore());
afterEach(() => {
  ed?.unmount();
  ed = undefined;
  Reflect.deleteProperty(window, 'throng');
  document.body.replaceChildren();
});

describe('a right-click on Back or Forward', () => {
  it('lists that side of the history, nearest entry first, and none of the title menu', async () => {
    await mount(2);
    fireEvent.contextMenu(button('back'));
    expect(rows()).toEqual(['history-back-1', 'history-back-0']);
    fireEvent.contextMenu(button('forward'));
    expect(rows()).toEqual(['history-forward-3']);
  });

  it('opens nothing where that side is empty', async () => {
    await mount(0);
    expect(button('back').disabled).toBe(true);
    fireEvent.contextMenu(button('back'));
    expect(menu()).toBeNull();
  });

  it('opens the entry of the row chosen, however far away, with the history intent', async () => {
    await mount(3);
    fireEvent.contextMenu(button('back'));
    // `a.ts` is in the list and open now: the row's own entry is the one opened.
    fireEvent.click(screen.getByTestId('history-back-1'));
    await waitFor(() =>
      expect(ed!.calls.load).toHaveBeenCalledWith(
        expect.objectContaining({ absPath: PATHS[1], navigation: { kind: 'history', index: 1, filePath: PATHS[1] } }),
      ),
    );
    expect(menu()).toBeNull();
  });

  it('does nothing when the history changed under the open list and the entry names another file', async () => {
    await mount(3);
    fireEvent.contextMenu(button('back'));
    const row = screen.getByTestId('history-back-1');
    ed!.calls.load.mockClear();
    act(() => setPanelHistory(ID, history(2, ['C:/proj/a.ts', 'C:/proj/c.json', 'C:/proj/d.ts'])));
    fireEvent.click(row);
    await new Promise((r) => setTimeout(r, 20));
    expect(ed!.calls.load).not.toHaveBeenCalled();
  });

  it('closes on a left-click on the arrow, which steps one entry as ever', async () => {
    await mount(3);
    fireEvent.contextMenu(button('back'));
    fireEvent.pointerDown(button('back'));
    fireEvent.click(button('back'));
    expect(menu()).toBeNull();
    await waitFor(() =>
      expect(ed!.calls.load).toHaveBeenCalledWith(
        expect.objectContaining({ navigation: { kind: 'history', index: 2, filePath: PATHS[2] } }),
      ),
    );
  });
});

describe('a right-click elsewhere on the title bar', () => {
  it.each(['maximise', 'add', 'close', 'save', 'save-as', 'find-in-explorer'])('on the %s button opens nothing', async (name) => {
    await mount(1);
    fireEvent.contextMenu(button(name));
    expect(menu()).toBeNull();
  });

  it('on the title opens the title menu', async () => {
    await mount(1);
    fireEvent.contextMenu(screen.getByTestId(`panel-title-${ID}`));
    expect(screen.getByTestId('menu-item-Split')).toBeTruthy();
  });
});

describe('from the keyboard', () => {
  const menuKey = (el: HTMLElement): void => {
    act(() => {
      el.focus();
      asKeyboardMenu(() => void fireEvent.contextMenu(el));
    });
  };

  it('the menu key on an arrow opens its list, and Escape goes back to the arrow', async () => {
    await mount(2);
    menuKey(button('back'));
    expect(rows()).toEqual(['history-back-1', 'history-back-0']);
    fireEvent.keyDown(menu()!, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(button('back')));
  });

  it.each(['maximise', 'add', 'close', 'save'])('the menu key on the %s button opens nothing, as a right-click does', async (name) => {
    await mount(2);
    menuKey(button(name));
    expect(menu()).toBeNull();
  });

  /** jsdom has no notion of `:focus-visible`: the engine's answer for the focused arrow is given here. */
  const focusVisible = (el: HTMLElement, visible: boolean): void => {
    const matches = el.matches.bind(el);
    el.matches = (selector: string) => (selector === ':focus-visible' ? visible : matches(selector));
  };

  it.each([
    ['back', 'forward', 0],
    ['forward', 'back', 3],
  ] as const)('focus on %s goes to %s when a step reaches the end', async (from, to, end) => {
    await mount(1);
    focusVisible(button(from), true);
    act(() => button(from).focus());
    act(() => setPanelHistory(ID, history(end)));
    expect(button(from).disabled).toBe(true);
    expect(document.activeElement).toBe(button(to));
  });

  it('a mouse click that reaches the end moves no focus', async () => {
    await mount(1);
    focusVisible(button('back'), false);
    act(() => button('back').focus());
    act(() => setPanelHistory(ID, history(0)));
    expect(document.activeElement).not.toBe(button('forward'));
  });
});
