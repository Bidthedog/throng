/**
 * #785 (067 FR-069c) — a title bar too narrow for every action folds them all into one menu button, in place of the X.
 *
 * Layer: component. Which controls the header draws at a width, what the menu lists and what each row does are all
 * visible in jsdom. jsdom has no layout, so the header's width is driven through a ResizeObserver double, as
 * `panel-header-save-icons.test.ts` does; the widths behind the threshold are `panel-header-fit.ts`'s.
 *
 * Mutations that redden this file: fold only some controls (the one-pixel case), leave the X beside the menu button,
 * list the rows in another order or leave one out, give a row a handler of its own instead of its button's, and
 * keep the menu button after widening.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getEditorState, removeEditorState } from '../../src/renderer/editor/editor-state.js';
import { getEditorActions } from '../../src/renderer/editor/editor-actions.js';
import { __resetDirtyCloseStore } from '../../src/renderer/editor/dirty-close-store.js';
import { REVEAL_IN_TREE_EVENT } from '../../src/renderer/explorer/reveal-in-tree.js';
import { __resetMaximise, getMaximiseStack } from '../../src/renderer/workspace/maximise-store.js';
import { headerFoldWidth } from '../../src/renderer/workspace/panel-header-fit.js';
import { __resetHistoryStore, setPanelHistory } from '../../src/renderer/navigation/history-store.js';
import { mountEditor } from './helpers/mount-editor.js';
import { mountMarkdownPreview } from './helpers/mount-preview-panel.js';
import { drawnIcon, iconMarkup } from './helpers/icon-markup.js';

const PANEL = 'p-ed';

const observers: { cb: ResizeObserverCallback; targets: Element[] }[] = [];
class FakeResizeObserver implements ResizeObserver {
  private readonly entry: { cb: ResizeObserverCallback; targets: Element[] };
  constructor(cb: ResizeObserverCallback) {
    this.entry = { cb, targets: [] };
    observers.push(this.entry);
  }
  observe(target: Element): void {
    this.entry.targets.push(target);
  }
  unobserve(): void {}
  disconnect(): void {
    this.entry.targets = [];
  }
}

function resizeHeader(panelId: string, width: number): void {
  const header = screen.getByTestId(`panel-handle-${panelId}`);
  act(() => {
    for (const o of observers) {
      const watching = o.targets.filter((t) => t === header || t.contains(header) || header.contains(t));
      if (watching.length === 0) continue;
      o.cb(
        watching.map(
          (target) =>
            ({
              target,
              contentRect: { width, height: 24, top: 0, left: 0, right: width, bottom: 24, x: 0, y: 0 },
            }) as unknown as ResizeObserverEntry,
        ),
        {} as ResizeObserver,
      );
    }
  });
}

const revealed: (string | undefined)[] = [];
const onReveal = (e: Event): void => {
  revealed.push((e as CustomEvent<{ absPath?: string }>).detail.absPath);
};

beforeEach(() => {
  observers.length = 0;
  revealed.length = 0;
  globalThis.ResizeObserver = FakeResizeObserver;
  window.addEventListener(REVEAL_IN_TREE_EVENT, onReveal);
});
afterEach(() => {
  window.removeEventListener(REVEAL_IN_TREE_EVENT, onReveal);
  __resetDirtyCloseStore();
  __resetMaximise();
  __resetHistoryStore();
  removeEditorState(PANEL);
  Reflect.deleteProperty(window, 'throng');
  Reflect.deleteProperty(globalThis, 'ResizeObserver');
  document.body.replaceChildren();
});

/** Every inline title action an editor draws, by test id prefix. */
const INLINE = [
  'panel-back',
  'panel-forward',
  'panel-open-default',
  'panel-find-in-explorer',
  'panel-save',
  'panel-save-as',
  'panel-maximise',
  'panel-add',
  'panel-close',
] as const;

const drawn = (id = PANEL): string[] => INLINE.filter((t) => screen.queryByTestId(`${t}-${id}`) !== null);
const menuButton = (id = PANEL): HTMLElement | null => screen.queryByTestId(`panel-actions-${id}`);

async function editor(): Promise<ReturnType<typeof mountEditor>> {
  const h = mountEditor({
    panelId: PANEL,
    doc: { text: 'body\n', version: 1, absPath: 'C:/proj/note.txt' },
    withHeader: true,
  });
  await waitFor(() => expect(getEditorState(PANEL)?.filePath).toBe('C:/proj/note.txt'));
  await screen.findByTestId(`panel-handle-${PANEL}`);
  return h;
}

/** The rows of the open menu, top to bottom. */
function menuRows(): HTMLElement[] {
  return [...screen.getByTestId('context-menu').querySelectorAll<HTMLElement>('[data-testid^="menu-item-"]')];
}
const rowLabel = (row: HTMLElement): string => (row.getAttribute('data-testid') ?? '').replace(/^menu-item-/, '');

function openFolded(id = PANEL): void {
  fireEvent.click(menuButton(id)!);
}

describe('the threshold (FR-069c)', () => {
  const editorFold = headerFoldWidth({ fileIcons: true, save: true, history: true });

  it('at the width where everything fits, draws every button and the X, and no menu button', async () => {
    await editor();
    resizeHeader(PANEL, editorFold);
    await waitFor(() => expect(drawn()).toEqual([...INLINE]));
    expect(menuButton()).toBeNull();
  });

  it('one pixel narrower, draws the menu button in place of the X and every button', async () => {
    await editor();
    resizeHeader(PANEL, editorFold - 1);
    await waitFor(() => expect(menuButton()).not.toBeNull());
    expect(drawn()).toEqual([]);
    expect(screen.queryByTestId(`panel-file-separator-${PANEL}`)).toBeNull();
    expect(screen.queryByTestId(`panel-save-separator-${PANEL}`)).toBeNull();
    // The title stays (FR-069b).
    expect(screen.getByTestId(`panel-title-${PANEL}`)).toBeInTheDocument();
  });

  it('widening restores the buttons and the X, and the menu button goes', async () => {
    await editor();
    resizeHeader(PANEL, 100);
    await waitFor(() => expect(menuButton()).not.toBeNull());
    resizeHeader(PANEL, editorFold);
    await waitFor(() => expect(menuButton()).toBeNull());
    expect(drawn()).toEqual([...INLINE]);
  });

  it('draws everything before the header has been measured', async () => {
    await editor();
    expect(drawn()).toEqual([...INLINE]);
    expect(menuButton()).toBeNull();
  });

  it('sets the threshold by the widest set of controls the panel has', () => {
    const panelOnly = headerFoldWidth({ fileIcons: false, save: false, history: false });
    const withHistory = headerFoldWidth({ fileIcons: false, save: false, history: true });
    const withSave = headerFoldWidth({ fileIcons: false, save: true, history: true });
    expect(panelOnly).toBeLessThan(withHistory);
    expect(withHistory).toBeLessThan(withSave);
    expect(withSave).toBeLessThan(editorFold);
  });
});

describe('the menu button (FR-069c)', () => {
  it('is a themed, focusable icon button that says it opens a menu', async () => {
    await editor();
    resizeHeader(PANEL, 100);
    const btn = await waitFor(() => {
      const b = menuButton();
      expect(b).not.toBeNull();
      return b!;
    });
    expect(btn.tagName).toBe('BUTTON');
    expect(btn).not.toBeDisabled();
    expect(btn.getAttribute('tabindex')).not.toBe('-1');
    expect(btn.getAttribute('aria-haspopup')).toBe('menu');
    expect(btn.getAttribute('title')).toBe('Panel actions');
    expect(drawnIcon(btn)).toBe(iconMarkup('panelActions'));
  });

  it('lists every title action in the wide order, each with its icon, then Close last', async () => {
    await editor();
    resizeHeader(PANEL, 100);
    await waitFor(() => expect(menuButton()).not.toBeNull());
    openFolded();
    const rows = menuRows();
    const labels = rows.map(rowLabel);
    expect(labels.slice(0, -1)).toEqual([
      'Back',
      'Forward',
      'Back History…',
      'Forward History…',
      'Open in OS Default Program',
      'Find in File Explorer',
      'Save',
      'Save As…',
      'Enter Focus Mode',
      'Split',
    ]);
    expect(labels.at(-1)).toMatch(/^(Close|Destroy) Panel$/);
    // The two history lists are not buttons of the title bar, so they have no icon to draw.
    const icons = rows.filter((r) => !rowLabel(r).endsWith('History…')).map(drawnIcon);
    expect(icons).toEqual(
      [
        'navigateBack',
        'navigateForward',
        'openInDefaultProgram',
        'findInFileExplorer',
        'save',
        'saveAs',
        'panelMaximise',
        'add',
        'windowClose',
      ].map((k) => iconMarkup(k as Parameters<typeof iconMarkup>[0])),
    );
  });

  it('opens from the keyboard and walks its rows with the arrow keys', async () => {
    await editor();
    resizeHeader(PANEL, 100);
    await waitFor(() => expect(menuButton()).not.toBeNull());
    menuButton()!.focus();
    openFolded();
    const menu = screen.getByTestId('context-menu');
    await waitFor(() => expect(menu.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    // Back and Forward are disabled with no history, so the first row the keys reach is the next enabled one.
    expect(rowLabel(document.activeElement as HTMLElement)).toBe('Open in OS Default Program');
  });
});

describe('each row does what its button does (FR-069c)', () => {
  async function folded(): Promise<ReturnType<typeof mountEditor>> {
    const h = await editor();
    resizeHeader(PANEL, 100);
    await waitFor(() => expect(menuButton()).not.toBeNull());
    return h;
  }

  it('Back and Forward are disabled where their buttons are', async () => {
    await editor();
    const back = screen.getByTestId(`panel-back-${PANEL}`);
    resizeHeader(PANEL, 100);
    await waitFor(() => expect(menuButton()).not.toBeNull());
    openFolded();
    expect(back).toBeDisabled();
    expect(screen.getByTestId('menu-item-Back')).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByTestId('menu-item-Forward')).toHaveAttribute('aria-disabled', 'true');
  });

  it('Back History… and Forward History… open the lists the arrows’ right-click opens (#847)', async () => {
    await folded();
    act(() =>
      setPanelHistory(PANEL, {
        entries: ['C:/proj/a.txt', 'C:/proj/note.txt', 'C:/proj/b.txt'].map((filePath) => ({ filePath })),
        index: 1,
      }),
    );
    for (const [row, entry] of [['Back History…', 'history-back-0'], ['Forward History…', 'history-forward-2']]) {
      // A real click focuses the button, which is then where each menu hands focus back. `fireEvent.click` alone left the
      // editor as the first menu's opener, and on a slow runner its late hand-back beat the list's (run 52354445014).
      act(() => menuButton()!.focus());
      openFolded();
      fireEvent.click(screen.getByTestId(`menu-item-${row}`));
      expect(await screen.findByTestId(entry)).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByTestId('context-menu'));
      fireEvent.keyDown(screen.getByTestId('context-menu'), { key: 'Escape' });
      await waitFor(() => expect(document.activeElement).toBe(menuButton()));
    }
  });

  it('Find in File Explorer reveals the file', async () => {
    await folded();
    openFolded();
    fireEvent.click(screen.getByTestId('menu-item-Find in File Explorer'));
    expect(revealed).toEqual(['C:/proj/note.txt']);
  });

  it('Open in OS Default Program hands the file to the OS', async () => {
    await folded();
    const open = vi.fn(async () => ({ ok: true }));
    const throng = window.throng as unknown as { links?: Record<string, unknown> };
    throng.links = { ...(throng.links ?? {}), open };
    openFolded();
    fireEvent.click(screen.getByTestId('menu-item-Open in OS Default Program'));
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(open.mock.calls[0]?.[0]).toMatchObject({ text: 'C:/proj/note.txt', panelId: PANEL });
  });

  it('Save and Save As run the editor actions', async () => {
    await folded();
    const actions = getEditorActions(PANEL)!;
    const save = vi.spyOn(actions, 'save').mockResolvedValue(undefined as never);
    const saveAs = vi.spyOn(actions, 'saveAs').mockResolvedValue(undefined as never);
    openFolded();
    fireEvent.click(screen.getByTestId('menu-item-Save'));
    openFolded();
    fireEvent.click(screen.getByTestId('menu-item-Save As…'));
    expect(save).toHaveBeenCalledTimes(1);
    expect(saveAs).toHaveBeenCalledTimes(1);
  });

  it('Enter Focus Mode maximises the panel', async () => {
    await folded();
    openFolded();
    fireEvent.click(screen.getByTestId('menu-item-Enter Focus Mode'));
    expect(getMaximiseStack('t1').length).toBe(1);
  });

  it('Split offers the four splits the + offers', async () => {
    await folded();
    openFolded();
    const split = screen.getByTestId('menu-item-Split');
    fireEvent.keyDown(screen.getByTestId('context-menu'), { key: 'ArrowRight' });
    fireEvent.mouseEnter(split);
    fireEvent.click(split);
    for (const row of ['Split Down', 'Split Up', 'Split Right', 'Split Left']) {
      expect(await screen.findByTestId(`menu-item-${row}`), row).toBeTruthy();
    }
  });

  it('Close closes the panel as the X does', async () => {
    const h = await folded();
    openFolded();
    fireEvent.click(menuRows().at(-1)!);
    await waitFor(() => expect(h.calls.destroy).toHaveBeenCalled());
  });
});

describe('a preview title bar (FR-069c)', () => {
  it('folds too, and its menu leads with Back and Forward and ends with Close', async () => {
    const m = await mountMarkdownPreview('hello', 'D:/proj/notes.md', {});
    await screen.findByTestId(`panel-handle-${m.id}`);
    resizeHeader(m.id, 100);
    await waitFor(() => expect(menuButton(m.id)).not.toBeNull());
    expect(screen.queryByTestId(`panel-close-${m.id}`)).toBeNull();
    openFolded(m.id);
    const labels = menuRows().map(rowLabel);
    expect(labels.slice(0, 4)).toEqual(['Back', 'Forward', 'Back History…', 'Forward History…']);
    expect(labels).not.toContain('Save');
    expect(labels.at(-1)).toMatch(/^(Close|Destroy) Panel$/);
    m.unmount();
  });
});
