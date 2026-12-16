/**
 * The spreadsheet preview's grid menus: a cell's, a column header's and the select-all corner's. A builder of its own,
 * out of `spreadsheet-body.tsx`, so `menu-shortcuts.test.ts` can build every row.
 *
 * FR-037e — every menu carries Copy, header menus included. T18 (maintainer's v1 review, 2026-11-27, superseding
 * FR-050c) — and nothing that edits: a workbook stays read-only in throng, so no state of the application can enable
 * Cut, Paste, Clear Cells, a delete or an insert here, and a row that can never act is not drawn.
 *
 * Every row a key performs shows that key (#732): Copy and Select All the grid's own (`fixedShortcut`), Go to Row…
 * `preview.goToHeading` (FR-043a: the grid claims it). Print… is the panel title menu's (v1 review, #732); Wrap and the
 * two locks moved here from it, on every menu.
 */
import { firstBinding, type Keybindings, type PreviewCopyFormat } from '@throng/core';
import type { GridMenuTarget } from '../../../grid/data-grid.js';
import { gridColumnSizingRows, gridCopyAs, gridSelectSubmenu, gridViewToggleRows, selectedColumnList, type GridColumnSizingActions } from '../../../grid/grid-menu-items.js';
import type { GridSelection } from '../../../grid/grid-selection.js';
import type { GridViewToggles } from '../../provider-view.js';
import { fixedShortcut } from '../../../common/fixed-shortcut.js';
import type { MenuAction } from '../../../workspace/context-menu.js';

export interface SpreadsheetMenuArgs {
  target: GridMenuTarget;
  /** #769 — the grid's selection as the right-click left it, and the sheet's rows and columns, to find whole columns. */
  sel: GridSelection;
  rowCount: number;
  colCount: number;
  keybindings: Keybindings;
  /** The preference's copy format (`editor.previews.copyFormat`): the copy key copies in it. */
  copyFormat?: PreviewCopyFormat;
  /** The panel's Wrap and lock toggles; absent draws none. */
  toggles?: GridViewToggles;
  /** 083 slice 1 row 9 — the workbook's sheets, in order, for the Sheet submenu; the shown one checked. */
  sheets?: readonly { name: string; current: boolean }[];
  actions: GridColumnSizingActions & {
    /** Copy the selection the right-click left, in `format` (the setting's when absent). */
    copy(format?: PreviewCopyFormat): void;
    selectAll(): void;
    selectRows(): void;
    selectColumns(): void;
    goToRow(): void;
    showSheet?(name: string): void;
  };
}

export function spreadsheetMenu(args: SpreadsheetMenuArgs): MenuAction[] {
  const { target, keybindings, actions: a } = args;
  // v1 review (2026-11-28): Copy as ▸ is the only copy row; the preference's format shows the copy key.
  const copies: MenuAction[] = [gridCopyAs((format) => a.copy(format), args.copyFormat)];
  const goToRow: MenuAction = { label: 'Go to Row…', icon: 'goToRow', section: 'navigate', onClick: a.goToRow, shortcut: firstBinding(keybindings, 'preview.goToHeading') };
  // #769 — as in the CSV Preview Editor: while whole columns are selected, every menu sizes all of them.
  const spanCols = selectedColumnList(args.sel, args.rowCount, args.colCount);
  const sizing = spanCols.length > 0 ? gridColumnSizingRows(spanCols, a) : [];
  const items: MenuAction[] =
    target.kind === 'column'
      ? [...copies, ...(sizing.length > 0 ? sizing : gridColumnSizingRows([target.col], a))]
      : target.kind === 'corner'
        ? [...copies, goToRow, ...sizing]
        : [
            ...copies,
            // A row header selected its row already (FR-037h): its menu keeps Select All alone; a cell's has Select ▸.
            target.kind === 'row'
              ? { label: 'Select All', icon: 'selectAll', section: 'content', group: 'clipboard', shortcut: fixedShortcut('selectAll'), onClick: a.selectAll }
              : gridSelectSubmenu(a),
            goToRow,
            ...sizing,
          ];
  // 083 slice 1 row 9 — the keyboard's route to another sheet: the strip under the grid is a pointer target the grid's
  // Tab never reaches. On every menu, as Go to Row… is; drawn only for a workbook of more than one sheet.
  const sheets = args.sheets ?? [];
  if (sheets.length > 1 && a.showSheet) {
    const show = a.showSheet;
    items.push({
      label: 'Sheet',
      icon: 'previewSpreadsheet',
      section: 'navigate',
      submenu: sheets.map((s) => ({ label: s.name, section: 'navigate' as const, checked: s.current, onClick: () => show(s.name) })),
    });
  }
  items.push(...gridViewToggleRows(args.toggles));
  return items;
}

/**
 * The sheet `step` places from `current`, wrapping from the last sheet to the first and back, as Next Tab does on the
 * tab strip. Null with no sheet shown, or with one sheet, where there is nowhere to go.
 */
export function stepSheet(sheets: readonly { name: string }[], current: string | null, step: 1 | -1): string | null {
  const at = sheets.findIndex((s) => s.name === current);
  if (at === -1 || sheets.length < 2) return null;
  return sheets[(at + step + sheets.length) % sheets.length]!.name;
}
