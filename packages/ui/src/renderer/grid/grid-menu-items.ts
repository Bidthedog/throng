/**
 * Menu rows the CSV grid and the spreadsheet preview build alike (maintainer's v1 review, 2026-11-27).
 *
 * - **Copy as ▸** is the app's one builder (`common/copy-as-menu.ts`), in the grid's clipboard group (T15).
 * - **Clear Cells** shows **Del**, the key that clears the selection in the grid. The grid reads Delete itself,
 *   so it is not a command in Key Bindings and the label is fixed (T12).
 * - **Wrap**, **Lock First Row** and **Lock First Column** are checked toggles on every grid menu (cell, row, column,
 *   corner), moved from the panel's title menu by the v1 review (#732, amending 073 FR-013 and FR-039a): they change
 *   how the body shows its cells.
 * - **Auto Fit Column(s)**, **Column Width…** and **Reset Column Width(s)** size the columns a menu acts on: every
 *   selected column while whole columns are selected, on every menu (#769, 073 FR-011a).
 */
import { fixedShortcut } from '../common/fixed-shortcut.js';
import type { PreviewCopyFormat } from '@throng/core';
import { copyAsSubmenu } from '../common/copy-as-menu.js';
import type { MenuAction } from '../workspace/context-menu.js';
import type { GridViewToggles } from '../preview/provider-view.js';
import { selectedColumns, type GridSelection } from './grid-selection.js';

/** What the column sizing rows run, each on every column it is given. */
export interface GridColumnSizingActions {
  /** Fit each column to its widest value (FR-011). */
  fitColumns(cols: readonly number[]): void;
  /** Ask for one width and give it to every column. */
  columnWidth(cols: readonly number[]): void;
  resetWidth(cols: readonly number[]): void;
}

/** The three column sizing rows for `cols`, in View & state; plural labels for more than one column. */
/** What a grid cell menu's Select ▸ runs: the same calls as Ctrl+A, Shift+Space and Ctrl+Space. */
export interface GridSelectActions {
  selectAll(): void;
  selectRows(): void;
  selectColumns(): void;
}

/** A cell menu's Select ▸: All, the selection's whole rows, its whole columns, each showing its key. */
export function gridSelectSubmenu(a: GridSelectActions): MenuAction {
  return {
    label: 'Select',
    icon: 'selectAll',
    section: 'content',
    group: 'clipboard',
    submenu: [
      { label: 'All', icon: 'selectAll', section: 'content', testId: 'menu-item-Select All', shortcut: fixedShortcut('selectAll'), onClick: a.selectAll },
      { label: 'Row', section: 'content', testId: 'menu-item-Select Row', shortcut: fixedShortcut('selectRow'), onClick: a.selectRows },
      { label: 'Column', section: 'content', testId: 'menu-item-Select Column', shortcut: fixedShortcut('selectColumn'), onClick: a.selectColumns },
    ],
  };
}

export function gridColumnSizingRows(cols: readonly number[], a: GridColumnSizingActions): MenuAction[] {
  const several = cols.length > 1;
  return [
    { label: several ? 'Auto Fit Columns' : 'Auto Fit Column', section: 'viewState', onClick: () => a.fitColumns(cols) },
    // FR-006 (T086) — no icon, as the cell's own Column Width… has none.
    { label: 'Column Width…', section: 'viewState', onClick: () => a.columnWidth(cols) },
    { label: several ? 'Reset Column Widths' : 'Reset Column Width', icon: 'resetColumnWidth', section: 'viewState', onClick: () => a.resetWidth(cols) },
  ];
}

/** The whole columns `sel` spans, as indexes, or none while it spans no whole column (#769). */
export function selectedColumnList(sel: GridSelection, rowCount: number, colCount: number): number[] {
  const span = selectedColumns(sel, rowCount, colCount);
  return span === null ? [] : Array.from({ length: span.right - span.left + 1 }, (_, i) => span.left + i);
}

/** What the grid shows beside Clear Cells: the Delete key, which the grid handles itself. */
export const CLEAR_CELLS_SHORTCUT = 'Del';

/** The grid's Copy as ▸, its only copy row, in the clipboard group; `preferred`'s leaf shows the copy key. */
export function gridCopyAs(copy: (format: PreviewCopyFormat) => void, preferred?: PreviewCopyFormat): MenuAction {
  return copyAsSubmenu({ section: 'content', group: 'clipboard', copy, ...(preferred !== undefined ? { preferred } : {}) });
}

/**
 * The grid's view toggles, in View & state, in the order the status bar draws them. A toggle the provider does not
 * have is absent from `toggles`, and draws no row. No chord: none of the three is a command in Key Bindings.
 */
export function gridViewToggleRows(toggles: GridViewToggles | undefined): MenuAction[] {
  const rows: MenuAction[] = [];
  const row = (label: string, icon: MenuAction['icon'], t: GridViewToggles['wrap'], id = label): void => {
    if (t === undefined) return;
    rows.push({ label, checked: t.on, testId: `menu-item-${id}`, icon, section: 'viewState', group: 'gridView', onClick: () => t.onToggle() });
  };
  // The menu says what it wraps (v1 review); the status bar's button keeps its short name. The test id is unchanged.
  row('Wrap cell contents', 'wrapCells', toggles?.wrap, 'Wrap');
  row('Lock First Row', 'lockFirstRow', toggles?.lockFirstRow);
  row('Lock First Column', 'lockFirstColumn', toggles?.lockFirstColumn);
  return rows;
}
