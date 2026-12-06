/**
 * Shift+F10 in the File Explorer opens the menu of the row the keyboard is on. After Esc closed a row's menu, focus
 * came back to the row, but react-arborist no longer marked it focused, so a second Shift+F10 opened the root folder's
 * menu. Layer: component — the row picker against a DOM shaped as the tree draws it.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { treeMenuTarget } from '../../src/renderer/explorer/tree-menu-target.js';

function tree(): { root: HTMLElement; item: (rel: string, cls?: string) => HTMLElement } {
  const root = document.createElement('div');
  root.dataset.testid = 'file-explorer-tree';
  document.body.append(root);
  const item = (rel: string, cls = ''): HTMLElement => {
    const wrap = document.createElement('div');
    wrap.setAttribute('role', 'treeitem');
    wrap.tabIndex = -1;
    const row = document.createElement('div');
    row.className = `tree-row ${cls}`.trim();
    row.dataset.relPath = rel;
    wrap.append(row);
    root.append(wrap);
    return wrap;
  };
  return { root, item };
}

afterEach(() => document.body.replaceChildren());

describe('the File Explorer row a keyboard menu opens for', () => {
  it('is the row focus is on, even when the tree no longer marks it focused (after a menu closed)', () => {
    const { item } = tree();
    item('', 'tree-row--root');
    const file = item('b.txt');
    expect(treeMenuTarget(file)?.dataset.relPath).toBe('b.txt');
  });

  it('falls back to the marked row, then the selected row, then the root, for focus on the tree itself', () => {
    const { root, item } = tree();
    item('', 'tree-row--root');
    const selected = item('a.txt', 'tree-row--selected');
    expect(treeMenuTarget(root)?.dataset.relPath).toBe('a.txt');
    selected.querySelector('.tree-row')!.classList.remove('tree-row--selected');
    expect(treeMenuTarget(root)?.dataset.relPath).toBe('');
    const marked = item('c.txt');
    marked.querySelector<HTMLElement>('.tree-row')!.dataset.treeFocused = 'true';
    expect(treeMenuTarget(root)?.dataset.relPath).toBe('c.txt');
  });

  it('is nothing outside the tree', () => {
    const other = document.createElement('button');
    document.body.append(other);
    expect(treeMenuTarget(other)).toBeNull();
  });
});
