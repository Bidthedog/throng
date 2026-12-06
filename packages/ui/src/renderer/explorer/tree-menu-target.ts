/**
 * Which File Explorer row Shift+F10 (or the menu key) opens a menu for, given the element holding focus inside the
 * tree. A synthetic contextmenu on that element alone could open the ROOT menu while a row is highlighted, so the
 * keyboard path picks a row:
 *
 *   1. the row DOM focus is on. After a menu closes, focus returns to the row, but react-arborist no longer counts it
 *      focused (it lost focus to the menu), so the marker below alone sent the second Shift+F10 to the root;
 *   2. the row react-arborist marks focused (`data-tree-focused`), for focus on the tree's container;
 *   3. the selected row;
 *   4. the root row, so the menu still comes off the root folder rather than mid-pane.
 *
 * Returns null when `el` is not inside the tree.
 */
export function treeMenuTarget(el: Element | null): HTMLElement | null {
  const tree = el?.closest('[data-testid="file-explorer-tree"]') ?? null;
  if (!tree) return null;
  return (
    el?.closest('[role="treeitem"]')?.querySelector<HTMLElement>('.tree-row') ??
    tree.querySelector<HTMLElement>('[data-tree-focused="true"]') ??
    tree.querySelector<HTMLElement>('.tree-row--selected') ??
    tree.querySelector<HTMLElement>('.tree-row--root')
  );
}
