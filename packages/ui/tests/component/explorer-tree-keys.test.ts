/**
 * The File Explorer tree's keys from the 083 re-plan's row 22: the `file.newFile` command, the type-ahead, and
 * Shift+Home / Shift+End.
 *
 * Layer: component — each is the tree's own keydown handling over react-arborist's state (which row is focused, which
 * are selected, which bridge call a key makes). None needs a real window or filesystem; the doubles are the shared
 * explorer harness's.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createElement, type ReactElement, type ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Services } from '../../src/renderer/composition-root.js';
import { ConfigProvider } from '../../src/renderer/config/config-store.js';
import {
  entry,
  installResizeObserver,
  mountExplorer,
  standardHost,
  uninstallResizeObserver,
} from './helpers/explorer-harness.js';

beforeAll(installResizeObserver);
afterAll(uninstallResizeObserver);
beforeEach(() => localStorage.clear());
afterEach(() => {
  localStorage.clear();
  Reflect.deleteProperty(window, 'throng');
});

const row = (tree: HTMLElement, name: string): HTMLElement =>
  within(tree).getByText(name).closest('.tree-row') as HTMLElement;
const focusedRow = (tree: HTMLElement): string =>
  tree.querySelector('[data-tree-focused="true"] .tree-label')?.textContent ?? '';
const selectedRows = (tree: HTMLElement): string[] =>
  [...tree.querySelectorAll('.tree-row--selected .tree-label')].map((el) => el.textContent ?? '');

/** `file.newFile` ships unbound; the user has bound it here. */
const NEW_FILE_CHORD = { key: 'n', code: 'KeyN', ctrlKey: true, altKey: true };
const withNewFileBound = ({ services, children }: { services: Services; children: ReactNode }): ReactElement =>
  createElement(ConfigProvider, null, standardHost({ services, children }));
const configBridge = {
  config: {
    get: () => Promise.resolve({ keybindings: { bindings: { 'file.newFile': ['Ctrl+Alt+N'] } } }),
    onChange: () => () => {},
  },
};

describe('file.newFile (083 re-plan row 22)', () => {
  it('makes a file where the row menu’s New File does, and opens it for its name', async () => {
    const m = await mountExplorer(withNewFileBound, { extraBridge: configBridge });
    await waitFor(() => row(m.tree, 'Docs'));
    const newFile = vi.fn((dest: string) => {
      const name = 'Untitled.txt';
      m.files.dirs.set(dest, [...(m.files.dirs.get(dest) ?? []), entry(name, 'file')]);
      return Promise.resolve({ relPath: dest === '' ? name : `${dest}/${name}` });
    });
    Reflect.set(m.files.files, 'newFile', newFile);

    // The menu's New File on Docs, for the destination it picks.
    fireEvent.contextMenu(row(m.tree, 'Docs'));
    fireEvent.click(await screen.findByTestId('menu-item-New File'));
    await waitFor(() => expect(newFile).toHaveBeenCalledTimes(1));
    const byMenu = newFile.mock.calls[0];
    m.files.dirs.set('Docs', [entry('note.txt', 'file')]);
    newFile.mockClear();

    fireEvent.click(row(m.tree, 'Docs'));
    fireEvent.keyDown(m.tree, NEW_FILE_CHORD);

    await waitFor(() => expect(newFile).toHaveBeenCalledTimes(1));
    expect(newFile.mock.calls[0]).toEqual(byMenu);
    // The watcher reports the new file; once its row is drawn, its name box opens.
    const onChange = m.files.files.onChange.mock.calls[0]![0] as (evt: { relDir: string; relDirs?: string[] }) => void;
    act(() => onChange({ relDir: 'Docs', relDirs: ['Docs'] }));
    const box = await screen.findByDisplayValue('Untitled.txt');
    expect(box.tagName).toBe('INPUT');
  });
});

describe('type-ahead (083 re-plan row 22)', () => {
  it('a lone Shift is not part of the term, and a capital matches as its lower case', async () => {
    const m = await mountExplorer(standardHost);
    await waitFor(() => row(m.tree, 'b.txt'));
    fireEvent.click(row(m.tree, 'a.txt'));
    await waitFor(() => expect(focusedRow(m.tree)).toBe('a.txt'));

    fireEvent.keyDown(m.tree, { key: 'Shift', shiftKey: true });
    fireEvent.keyDown(m.tree, { key: 'B', shiftKey: true });

    await waitFor(() => expect(focusedRow(m.tree)).toBe('b.txt'));
  });

  it('a capital that react-arborist reads as create-folder moves to the row instead', async () => {
    const m = await mountExplorer(standardHost);
    await waitFor(() => row(m.tree, 'b.txt'));
    fireEvent.click(row(m.tree, 'b.txt'));
    await waitFor(() => expect(focusedRow(m.tree)).toBe('b.txt'));

    fireEvent.keyDown(m.tree, { key: 'A', shiftKey: true });

    await waitFor(() => expect(focusedRow(m.tree)).toBe('a.txt'));
  });
});

describe('Shift+Home and Shift+End (083 re-plan row 22)', () => {
  it('Shift+End extends the selection to the last visible row, and Shift+Home to the first', async () => {
    const m = await mountExplorer(standardHost);
    await waitFor(() => row(m.tree, 'b.txt'));
    fireEvent.click(row(m.tree, 'Docs'));
    await waitFor(() => expect(selectedRows(m.tree)).toEqual(['Docs']));

    fireEvent.keyDown(m.tree, { key: 'End', shiftKey: true });
    await waitFor(() => expect(selectedRows(m.tree)).toEqual(['Docs', 'a.txt', 'b.txt']));
    expect(focusedRow(m.tree)).toBe('b.txt');

    fireEvent.keyDown(m.tree, { key: 'Home', shiftKey: true });
    await waitFor(() => expect(selectedRows(m.tree)).toEqual(['demo', 'Docs']));
    expect(focusedRow(m.tree)).toBe('demo');
  });
});
