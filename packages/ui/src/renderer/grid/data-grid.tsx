/**
 * The shared data grid (073 FR-001 – FR-010, FR-024, FR-025, FR-036 – FR-039, FR-042, FR-059).
 *
 * ONE grid draws two bodies: the CSV Preview Editor (`editable`) and the spreadsheet preview (read-only).
 * It owns rendering, virtualisation (rows AND columns), selection, keyboard navigation, the in-cell editor,
 * the column-resize drag and the clipboard / history key handling. It owns NO data: the parent supplies
 * cell text through `getCell` and receives intents (`onCommitEdit`, `onClear`, `onPaste`, …). Every edit is
 * the parent's to apply, so undo, dirty state and persistence stay where documents already live.
 *
 * ══ TEXT, NEVER MARKUP (FR-005) ══
 *
 * A cell value is rendered as a React text node. There is no `innerHTML` anywhere in this file, so a value
 * such as `<img src=x onerror=alert(1)>` is drawn as those characters and creates no element.
 *
 * ══ CLIPBOARD IS EVENTS, NOT KEYS ══
 *
 * Ctrl/Cmd+C, X and V are the platform's own `copy` / `cut` / `paste` DOM events on the focused grid root,
 * so the menu's Copy item, the chord and the OS agree on one path. The keydown for those chords is left
 * alone. Undo/redo chords ARE keydowns (the text editor's own fixed chords, FR-035) and are not offered
 * while the cell editor is open: there the textarea's native undo applies.
 *
 * ══ NO SORT, FILTER, REORDER, FORMAT OR FROZEN PANES (FR-039) ══
 *
 * Deliberately absent; do not add them here.
 *
 * Scrolling is native: a `position: sticky` header strip and gutter sit inside one scroller, and
 * `@tanstack/react-virtual` supplies the window of rows and columns to draw.
 */
import { columnLabel, formatGrouped, isLongCell, logExpected } from '@throng/core';
import {
  observeElementRect,
  useVirtualizer,
  type Rect,
  type VirtualItem,
  type Virtualizer,
} from '@tanstack/react-virtual';
import { flushSync } from 'react-dom';
import {
  forwardRef,
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  memo,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from 'react';
import {
  afterCommit,
  type CommitMove,
  cell as mkCell,
  clampSelection,
  coversColumn,
  coversRow,
  indexAtOffset,
  inRange,
  isPrintableKey,
  moveSelection,
  rangeOf,
  selectAll,
  selectColumn,
  selectedColumns,
  selectRow,
  single,
  type GridCell,
  type GridMoveKey,
  type GridRange,
  type GridSelection,
} from './grid-selection.js';
import { CELL_PADDING_X, fitColumnWidth, wrappedLineCount, type MeasureText } from './fit.js';
import { primaryModifierHeld } from '../config/host-modifiers.js';
import { showInCell } from './found-text.js';
import { registerNodeScroller } from '../preview/node-reveal.js';
import { registerTextSource, type TextSource } from '../preview/text-source.js';
import type { TextModelNode } from '../preview/preview-search-model.js';
import { isKeyboardMenu } from '../workspace/keyboard-menu.js';
import './grid.css';

export type { GridRange, GridSelection };

/** Row height at zoom 1, in px. */
export const GRID_ROW_HEIGHT = 22;
/** Column width at zoom 1 when the parent has stored none, in px. */
export const GRID_DEFAULT_COLUMN_WIDTH = 120;
/** Narrowest and widest a column may be made, at zoom 1. */
export const GRID_MIN_COLUMN_WIDTH = 40;
export const GRID_MAX_COLUMN_WIDTH = 2000;

const HEADER_HEIGHT = 24;
const MIN_GUTTER_WIDTH = 40;
/** What jsdom, or a not-yet-laid-out pane, reports as the viewport: enough to draw a window of cells. */
const FALLBACK_RECT: Rect = { width: 800, height: 600 };
/** A cell's display text is cut here; the CSS ellipsis and the tooltip carry the rest. */
const MAX_DISPLAY_CHARS = 1000;

export type GridMenuTarget =
  | { kind: 'cell'; row: number; col: number }
  /** The top-left corner: everything is selected, and its menu offers only what acts on all of it (T13). */
  | { kind: 'corner' }
  | { kind: 'row'; row: number }
  | { kind: 'column'; col: number };

export interface DataGridHandle {
  focus(): void;
  selectAll(): void;
  /** The whole rows the selection spans, as Shift+Space selects them. */
  selectRows(): void;
  /** The whole columns the selection spans, as Ctrl+Space selects them. */
  selectColumns(): void;
  getSelection(): GridSelection;
  setSelection(sel: GridSelection): void;
  selectedRange(): GridRange;
  scrollToCell(row: number, col: number): void;
  getScroll(): { top: number; left: number };
  setScroll(pos: { top: number; left: number }): void;
  /** Opens the in-cell editor on the active cell (editable only). */
  beginEdit(initial?: string, selectAllText?: boolean): void;
  /** Goes to a row (0-based): its cell in the active column becomes the active cell and the row scrolls to the top (FR-043a). */
  goToRow(row: number): void;
  /**
   * 073 FR-033c — the first row a reader can see in full at the top: the row under the locked one when the first row is
   * locked, read from each row's own height (wrap). 0 at the very top of the grid.
   */
  topRow(): number;
  /**
   * 073 FR-033e — the row under the vertical centre of the visible rows (below the header and past a locked row, each
   * row at its own height). For the sync mark only; sync keys on {@link DataGridHandle.topRow}.
   */
  centreRow(): number;
  /** 073 FR-033c — scrolls `row` to the top (below the locked row) WITHOUT touching the selection; scroll sync's. */
  scrollRowToTop(row: number): void;
  /** FR-011, #769 — fits each of `cols` to its widest value, as a double-click on a resize edge does. */
  fitColumns(cols: readonly number[]): void;
}

export interface DataGridProps {
  /** Root `data-testid`. */
  testId: string;
  /** >= 0; the grid always shows at least one row and one column (an empty cell) when 0. */
  rowCount: number;
  colCount: number;
  /** '' for missing. */
  getCell(row: number, col: number): string;
  /** Header strip label for a column. Default: `columnLabel(col)` (A, B, … Z, AA). */
  columnHeader?(col: number): string;
  editable: boolean;
  /**
   * 073 FR-050b — a read-only grid's report that an edit was tried: a printable key, Enter, F2, a double-click on a
   * cell, Delete, Backspace, Cut, Paste, Undo or Redo. The grid edits nothing either way.
   */
  onEditAttempt?(): void;
  /** Missing = default width. Widths are at zoom 1. */
  columnWidths: Readonly<Record<number, number>>;
  /** On resize-drag end, with the width at zoom 1 clamped to 40–2000: once for each column the drag sizes. */
  onColumnWidthChange(col: number, width: number): void;
  /** Multiplies row height, widths and font size. */
  zoom: number;
  /** Commit from the in-cell editor, only when the value changed. `move` is where the active cell goes next. */
  onCommitEdit?(row: number, col: number, value: string, move: CommitMove): void;
  /** Delete on a selection (editable only). */
  onClear?(range: GridRange): void;
  /** `copy` / `cut` / `paste` DOM events on the focused grid root. Cut and paste only when editable. */
  onCopy?(sel: GridSelection, range: GridRange): void;
  onCut?(sel: GridSelection, range: GridRange): void;
  /** `at` is the selection's top-left (FR-037f); `range` is the whole selection, for a single value that fills it. */
  onPaste?(text: string, at: { row: number; col: number }, range: GridRange): void;
  /** Ctrl/Cmd+Z → undo; Ctrl/Cmd+Y and Ctrl/Cmd+Shift+Z → redo. Editable only, never while the cell editor is open. */
  onHistory?(step: 'undo' | 'redo'): void;
  /** Right-click, or the keyboard menu (`menu.open`, Shift+F10 and the ContextMenu key as shipped). The target is selected first when outside the selection. */
  onContextMenu?(target: GridMenuTarget, point: { x: number; y: number }): void;
  onSelectionChange?(sel: GridSelection): void;
  onScrollChange?(pos: { top: number; left: number }): void;
  /**
   * 073 FR-036a — with both given, F2, Enter and a double-click on a cell of MORE than `longCellThreshold` characters
   * call `onEditInDialog` instead of opening the in-cell editor; a typed character still edits in place. Absent
   * `longCellThreshold` (the dialog is off for this panel) edits every cell in place.
   */
  longCellThreshold?: number;
  /** 073 FR-036c, FR-060c — a cell holding a line break goes to the dialog too, whatever its length. Default true. */
  multiLineInDialog?: boolean;
  onEditInDialog?(row: number, col: number): void;
  /** 073 FR-037i — Esc with no cell editor open; `true` when the owner acted on it (the key is then consumed). */
  onEscape?(): boolean;
  /**
   * 073 FR-013 — wrap cells: every cell shows its whole value, line breaks kept and wrapped to its column's width, and
   * every row is as tall as its tallest cell, with no line cap. Heights are worked out lazily for the rows near the
   * window and cached until a width, the zoom or the content changes (SC-009). Absent or false: one line per row.
   */
  wrap?: boolean;
  /**
   * 073 FR-039a — lock the first row and/or the first column: row 0 stays directly under the header strip whatever the
   * vertical scroll, column 0 stays beside the row numbers whatever the horizontal one, and A1 stays under both. They
   * are ordinary cells (selection, editing, menus), set apart by a theme-token separator. Absent or false: no lock.
   */
  lockFirstRow?: boolean;
  lockFirstColumn?: boolean;
  /**
   * 073 FR-033d — the row Synchronise Scrolling has in step with the linked editor, softly highlighted while `on` and
   * fading once it is not. Wherever the row sits in the viewport; the highlight touches no selection, focus or scroll.
   */
  syncMarkRow?: { row: number; on: boolean } | null;
  /**
   * 081 FR-080, FR-083 — draw one empty row after the last data row, at index `rowCount`, with no row number. It is
   * a view-only place to type: the grid selects, moves through and edits it as any row, and the owner decides what
   * writing into it means. Absent or false: no entry row.
   */
  entryRow?: boolean;
  /**
   * 081 FR-085, FR-088 (#791) — the column twin of `entryRow`: one empty column after the last, at index `colCount`,
   * with an empty letter and no resize edge. The grid selects, moves through and edits it as any column, and the owner
   * decides what writing into it means; Select All, whole-row ranges, copies and column fits leave it out. An editable
   * grid only: a read-only one never draws it.
   */
  entryColumn?: boolean;
}

interface EditingState {
  row: number;
  col: number;
  /** What the cell held when the editor opened: a commit of the same text is not a change. */
  original: string;
  /** The editor's starting text (the typed character, or the cell's value). */
  text: string;
  /** Opened by a double-click (FR-043): the whole text starts selected instead of the caret at its end. */
  selectAll: boolean;
}

/** A wrapped cell shows at most this many characters, so one pathological value cannot stall the layout. */
const MAX_WRAP_CHARS = 50_000;
/** A paste this soon after a middle press or release is the primary selection (Linux), not the reader's (FR-008f). */
const MIDDLE_PASTE_WINDOW_MS = 500;

/**
 * Pixel widths of a text in `el`'s computed font, from one canvas context (no DOM, no layout per text): `measure` at the
 * element's own weight, `measureBold` at the weight an active column's letter is drawn in (#770). The two share the
 * context and set its font only when the weight they need differs from the last one set.
 */
function makeMeasures(el: Element): { measure: MeasureText; measureBold: MeasureText } {
  const cs = getComputedStyle(el);
  const size = Number.parseFloat(cs.fontSize) || 13;
  let ctx: CanvasRenderingContext2D | null;
  try {
    ctx = document.createElement('canvas').getContext('2d');
  } catch (error) {
    logExpected('grid: measure text', 'with no canvas the fit falls back to a per-character estimate', error);
    ctx = null;
  }
  if (ctx) {
    const context = ctx;
    const fontAt = (weight: string): string =>
      `${cs.fontStyle || 'normal'} ${weight} ${cs.fontSize || '13px'} ${cs.fontFamily || 'sans-serif'}`;
    const plain = fontAt(cs.fontWeight || 'normal');
    const bold = fontAt('600');
    let set = '';
    const at = (font: string): MeasureText => (text) => {
      if (set !== font) {
        context.font = font;
        set = font;
      }
      return context.measureText(text).width;
    };
    return { measure: at(plain), measureBold: at(bold) };
  }
  const estimate: MeasureText = (text) => text.length * size * 0.6;
  return { measure: estimate, measureBold: estimate };
}

function makeMeasure(el: Element): MeasureText {
  return makeMeasures(el).measure;
}

/**
 * How far a selection drag held `past` pixels beyond an edge scrolls in `elapsedMs`: 200 px a second at the edge, faster
 * the further out, to 4,000. A late frame counts as 50 ms, so a stall never throws the selection down the sheet.
 */
const dragScrollStep = (past: number, elapsedMs: number): number =>
  Math.sign(past) * Math.ceil((Math.min(4000, 200 + Math.abs(past) * 12) * Math.min(50, elapsedMs)) / 1000);

const clampWidth = (w: number): number =>
  Math.round(Math.min(GRID_MAX_COLUMN_WIDTH, Math.max(GRID_MIN_COLUMN_WIDTH, w)));

/** A newline in a value is shown as a visible marker, in the DISPLAY only. */
export function displayText(value: string): string {
  const cut = value.length > MAX_DISPLAY_CHARS ? value.slice(0, MAX_DISPLAY_CHARS) : value;
  return cut.replace(/\r\n|\r|\n/g, '⏎');
}

const sameCell = (a: GridCell, b: GridCell): boolean => a.row === b.row && a.col === b.col;
const sameSel = (a: GridSelection, b: GridSelection): boolean =>
  sameCell(a.anchor, b.anchor) && sameCell(a.active, b.active) && !!a.rows === !!b.rows;

function numAttr(el: Element | null, name: string): number | null {
  const raw = el?.getAttribute(name);
  if (raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isInteger(n) ? n : null;
}

/** The in-cell editor: a textarea laid over the cell. Enter / Tab / Esc / blur are decided here. */
function CellEditor(props: {
  initial: string;
  style: CSSProperties;
  minHeight: number;
  selectAll: boolean;
  onDone(value: string | null, move: CommitMove, refocus: boolean): void;
}): ReactElement {
  const { initial, style, minHeight, selectAll, onDone } = props;
  const ref = useRef<HTMLTextAreaElement>(null);
  const finished = useRef(false);

  const grow = useCallback((): void => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(minHeight, el.scrollHeight)}px`;
  }, [minHeight]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    if (selectAll) el.select();
    else el.setSelectionRange(el.value.length, el.value.length);
    grow();
  }, [grow, selectAll]);

  const finish = (value: string | null, move: CommitMove, refocus: boolean): void => {
    if (finished.current) return;
    finished.current = true;
    onDone(value, move, refocus);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    // Nothing typed in the editor reaches the grid's own key handling.
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.altKey || e.shiftKey) {
        // Shift+Enter or Alt+Enter inserts a line break (the browser does nothing for Alt+Enter).
        e.currentTarget.setRangeText('\n', e.currentTarget.selectionStart, e.currentTarget.selectionEnd, 'end');
        grow();
      } else {
        finish(e.currentTarget.value, 'down', true);
      }
    } else if (e.key === 'Tab') {
      // T6 — Tab commits and moves on, Shift+Tab back, wrapping between rows; focus stays in the grid.
      e.preventDefault();
      finish(e.currentTarget.value, e.shiftKey ? 'left' : 'right', true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(null, 'none', true);
    }
  };

  return (
    <textarea
      ref={ref}
      className="data-grid__editor"
      style={style}
      defaultValue={initial}
      rows={1}
      spellCheck={false}
      aria-label="Cell value"
      onKeyDown={onKeyDown}
      onInput={grow}
      onBlur={(e) => finish(e.currentTarget.value, 'none', false)}
    />
  );
}

interface CellProps {
  row: number;
  col: number;
  size: number;
  /** False outside the data (the phantom empty row / column): drawn empty, never asked of `getCell`. */
  valid: boolean;
  getCell(row: number, col: number): string;
  selected: boolean;
  active: boolean;
  wrap: boolean;
  /** Line height of a wrapped cell, in px. */
  lineH: number;
  /** FR-039a — the cell is the locked first column's: sticky beside the row numbers, at this `left`. Null: an ordinary cell. */
  stickyLeft: number | null;
}

/** One cell. Memoised on primitives, so a scroll step rebuilds only the cells that entered the window (SC-009). */
const GridCell = memo(function GridCell(p: CellProps): ReactElement {
  const value = p.valid ? p.getCell(p.row, p.col) : '';
  return (
    <div
      role="gridcell"
      aria-colindex={p.col + 1}
      aria-selected={p.selected}
      data-grid-cell=""
      data-row={p.row}
      data-col={p.col}
      data-held={p.stickyLeft !== null ? 'left' : undefined}
      className={
        'data-grid__cell' +
        (p.wrap ? ' data-grid__cell--wrap' : '') +
        (p.stickyLeft !== null ? ' data-grid__cell--locked-col' : '') +
        (p.selected ? ' data-grid__cell--selected' : '') +
        (p.active ? ' data-grid__cell--active' : '')
      }
      style={{
        width: p.size,
        ...(p.wrap ? { lineHeight: `${p.lineH}px` } : {}),
        ...(p.stickyLeft !== null ? { position: 'sticky' as const, left: p.stickyLeft, zIndex: 2 } : {}),
      }}
      title={value === '' ? undefined : value}
    >
      {/* FR-004 (T080) — the text in an element of its own: the cell is a flex container, on which no ellipsis is drawn. */}
      <span className="data-grid__cell-text">
        {p.wrap ? (value.length > MAX_WRAP_CHARS ? value.slice(0, MAX_WRAP_CHARS) : value) : displayText(value)}
      </span>
    </div>
  );
});

interface RowProps {
  row: number;
  start: number;
  size: number;
  totalW: number;
  colItems: ReadonlyArray<VirtualItem>;
  getCell(row: number, col: number): string;
  rowCount: number;
  colCount: number;
  /** The selected columns on this row; `selLeft > selRight` when the row holds none of the selection. */
  selLeft: number;
  selRight: number;
  /** The active column when the active cell is on this row, else -1. */
  activeCol: number;
  wrap: boolean;
  lineH: number;
  /** FR-039a — this is the locked first row: sticky under the header strip, at this `top`. Null: an ordinary row. */
  stickyTop: number | null;
  /** FR-039a — the locked first column's `left` and width; null with no locked column. */
  stickyLeft: number | null;
  lockSize: number;
  /** The cell editor, when it edits a locked cell and so lives inside the strip it stays with. */
  editor: ReactElement | null;
  /** FR-033d — this row is the sync mark: 0 no, 1 fading out, 2 shown. */
  mark: 0 | 1 | 2;
}

/** One row of cells. A vertical scroll leaves every unchanged row's props equal, so those rows do not re-render. */
const GridRow = memo(function GridRow(p: RowProps): ReactElement {
  return (
    <div
      role="row"
      aria-rowindex={p.row + 2}
      data-held={p.stickyTop !== null ? 'top' : undefined}
      className={
        'data-grid__row' +
        (p.stickyTop !== null ? ' data-grid__row--locked' : '') +
        (p.mark !== 0 ? ' data-grid__row--sync-mark' : '') +
        (p.mark === 2 ? ' data-grid__row--sync-mark-on' : '')
      }
      style={
        p.stickyTop !== null
          ? { position: 'sticky', top: p.stickyTop, height: p.size, width: p.totalW }
          : { top: p.start, height: p.size, width: p.totalW }
      }
    >
      {p.stickyLeft !== null ? (
        <>
          {/* The locked first column: drawn first, in the row's flow, and held beside the row numbers by `sticky`. */}
          {p.editor !== null && p.editor.key === 'sticky-col-editor' ? p.editor : null}
          <GridCell
            row={p.row}
            col={0}
            size={p.lockSize}
            valid={p.row < p.rowCount && 0 < p.colCount}
            getCell={p.getCell}
            selected={0 >= p.selLeft && 0 <= p.selRight}
            active={p.activeCol === 0}
            wrap={p.wrap}
            lineH={p.lineH}
            stickyLeft={p.stickyLeft}
          />
        </>
      ) : null}
      {p.editor !== null && p.editor.key !== 'sticky-col-editor' ? p.editor : null}
      <div
        className="data-grid__row-spacer"
        style={{ width: Math.max(0, (p.colItems[0]?.start ?? 0) - (p.stickyLeft !== null ? p.lockSize : 0)) }}
        aria-hidden="true"
      />
      {p.colItems.map((c) => (
        <GridCell
          key={c.key}
          row={p.row}
          col={c.index}
          size={c.size}
          valid={p.row < p.rowCount && c.index < p.colCount}
          getCell={p.getCell}
          selected={c.index >= p.selLeft && c.index <= p.selRight}
          active={c.index === p.activeCol}
          wrap={p.wrap}
          lineH={p.lineH}
          stickyLeft={null}
        />
      ))}
    </div>
  );
});

export const DataGrid = forwardRef<DataGridHandle, DataGridProps>(function DataGrid(props, handleRef) {
  const {
    testId,
    rowCount,
    colCount,
    getCell,
    columnHeader,
    editable,
    onEditAttempt,
    columnWidths,
    onColumnWidthChange,
    zoom,
    onCommitEdit,
    onClear,
    onCopy,
    onCut,
    onPaste,
    onHistory,
    onContextMenu,
    onSelectionChange,
    onScrollChange,
    longCellThreshold,
    multiLineInDialog = true,
    onEditInDialog,
    onEscape,
    wrap = false,
    lockFirstRow = false,
    syncMarkRow = null,
    lockFirstColumn = false,
    entryRow = false,
    entryColumn = false,
  } = props;

  // 081 FR-080 — with an entry row, one more row is drawn and reachable than the data holds. Select All and a column
  // selection still cover the data rows only (`dataRows`); with no data at all they cover the entry row alone.
  const dataRows = Math.max(1, rowCount);
  const rows = entryRow ? rowCount + 1 : dataRows;
  // FR-085 — the entry column likewise: Select All and a whole-row range cover the data columns only (`dataCols`).
  const entryCol = entryColumn && editable;
  const dataCols = Math.max(1, colCount);
  const cols = entryCol ? colCount + 1 : dataCols;
  const rowH = GRID_ROW_HEIGHT * zoom;
  const headerH = HEADER_HEIGHT * zoom;
  const gutterW = Math.max(MIN_GUTTER_WIDTH, (formatGrouped(rows).length + 2) * 8) * zoom;

  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [rawSel, setRawSel] = useState<GridSelection>(() => single(0, 0));
  const [editing, setEditing] = useState<EditingState | null>(null);
  const [preview, setPreview] = useState<{ col: number; width: number } | null>(null);
  const [resizing, setResizing] = useState<{ col: number; startX: number; startWidth: number } | null>(null);
  const [dragging, setDragging] = useState<{ mode: 'cells' | 'rows' | 'cols'; anchor: GridCell } | null>(null);
  const lastKeyboardMenu = useRef(0);
  // FR-008f — the middle button pans. `pan` is the drag in progress (where it began and the scroll it began at).
  const [panning, setPanning] = useState(false);
  /** Where the pointer last was in a selection drag; `null` until it moves. */
  const dragPoint = useRef<{ x: number; y: number } | null>(null);
  const pan = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  // When a middle button was last pressed or released here, for `onPasteEvent`: Linux pastes the PRIMARY selection on
  // a middle click, and that paste must not land in the grid.
  const lastMiddle = useRef(0);
  // FR-011: per column, the width a fit replaced and the width it set, so a second fit can undo the first.
  const fitMemo = useRef(new Map<number, { before: number; fitted: number }>());
  const fitColumnsRef = useRef<(cols: readonly number[]) => void>(() => {});

  // FR-025: kept across a content update, clamped to the data that remains.
  const sel = useMemo(() => clampSelection(rawSel, rows, cols), [rawSel, rows, cols]);
  const selRef = useRef(sel);
  selRef.current = sel;

  const widthOf = useCallback(
    (col: number): number => {
      const w = preview && preview.col === col ? preview.width : (columnWidths[col] ?? GRID_DEFAULT_COLUMN_WIDTH);
      return clampWidth(w) * zoom;
    },
    [columnWidths, preview, zoom],
  );

  // jsdom (and a pane not yet laid out) reports a 0x0 viewport; a fallback keeps a window of cells drawn.
  const observeRect = useCallback(
    (instance: Virtualizer<HTMLDivElement, Element>, cb: (rect: Rect) => void) =>
      observeElementRect(instance, (r) => cb(r.width > 0 && r.height > 0 ? r : FALLBACK_RECT)),
    [],
  );

  // FR-013: with wrap on, a row is as tall as its tallest cell's wrapped line count, computed from the canvas font
  // rather than measured from the DOM. The virtualiser is given a constant estimate, and only the rows it has
  // laid out near the window are sized (the layout effect below), so 100,000 rows never cost 100,000 measures (R12).
  // The cache is keyed by (row) within one (content, widths, zoom, wrap) and is dropped whenever any of them changes.
  const wrapCache = useMemo(
    () => (wrap ? new Map<number, number>() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the cache is dropped when its inputs change, not read here
    [wrap, getCell, widthOf, cols, colCount, rowCount, rowH],
  );
  const rowSize = useCallback((): number => rowH, [rowH]);
  // The canvas font is read from the DOM once per cache, not once per frame that sizes a row: getComputedStyle after
  // React has written a frame's rows is a forced style recalculation. The cache is dropped whenever its inputs change,
  // and the font is not one of them (a row cached at the old font is stale already), so the two live and die together.
  const measureOf = useRef<{ cache: Map<number, number>; measure: MeasureText } | null>(null);
  /** The height of `index`, worked out (and cached) on first ask. */
  const wrapHeight = (cache: Map<number, number>, root: Element, index: number): number => {
    let height = cache.get(index);
    if (height === undefined) {
      if (measureOf.current?.cache !== cache) measureOf.current = { cache, measure: makeMeasure(root) };
      const { measure } = measureOf.current;
      let lines = 1;
      if (index < rowCount) {
        for (let col = 0; col < Math.min(cols, colCount); col++) {
          const value = getCell(index, col);
          if (value === '') continue;
          const text = value.length > MAX_WRAP_CHARS ? value.slice(0, MAX_WRAP_CHARS) : value;
          lines = Math.max(lines, wrappedLineCount(text, widthOf(col) - CELL_PADDING_X, measure));
        }
      }
      height = lines * rowH;
      cache.set(index, height);
    }
    return height;
  };
  /** Sizes the `items` that are not at their height yet; true when it changed one. */
  const sizeRows = (v: Virtualizer<HTMLDivElement, Element>, items: ReadonlyArray<VirtualItem>): boolean => {
    const root = rootRef.current;
    if (wrapCache === null || !root) return false;
    let changed = false;
    for (const item of items) {
      const height = wrapHeight(wrapCache, root, item.index);
      if (item.size !== height) {
        v.resizeItem(item.index, height);
        changed = true;
      }
    }
    return changed;
  };
  /** Set while `presize` is sizing rows: each resize notifies the virtualiser again, and that notice must not re-enter. */
  const presizing = useRef(false);
  /**
   * The virtualiser's change notice, which runs in the scroll event BEFORE React renders the frame it asked for: the rows
   * about to enter are sized here, so the frame is drawn once, at their heights. Left to the layout effect below, a row
   * entering at the estimated height was drawn, sized, and drawn again in a second commit that dropped the rows the
   * estimate had let in (SC-009; the maintainer's MT-10, scrolling a wrapped CSV).
   */
  const presize = (v: Virtualizer<HTMLDivElement, Element>): void => {
    if (wrapCache === null || presizing.current) return;
    presizing.current = true;
    try {
      // Sizing a row moves the rows below it, which can bring the window's end in or out: go on until it holds still.
      for (let pass = 0; pass < 8 && sizeRows(v, v.getVirtualItems()); pass += 1);
    } finally {
      presizing.current = false;
    }
  };

  /** The first and last row and column drawn, as of the last commit. */
  const drawnSpan = useRef({ rows: [0, -1], cols: [0, -1] });
  const [, drawNow] = useState(0);
  /**
   * The browser paints a scroll as soon as its event is handled. One that brings in rows or columns not drawn yet (the
   * scrollbar's thumb dragged, a jump) painted an empty grid until React's next turn, so it is drawn inside the event.
   */
  const drawJump = (v: Virtualizer<HTMLDivElement, Element>, axis: 'rows' | 'cols', scrolled: boolean): void => {
    if (!scrolled || presizing.current || v.range === null) return;
    const [first, last] = drawnSpan.current[axis];
    if (v.range.startIndex >= first! && v.range.endIndex <= last!) return;
    flushSync(() => drawNow((n) => n + 1));
  };

  // `useFlushSync: false` lets React batch the window update with the browser's own scroll instead of
  // flushing synchronously inside every scroll event (SC-009); `drawJump` flushes the ones that would show a gap.
  const rowV = useVirtualizer<HTMLDivElement, Element>({
    count: rows,
    getScrollElement: () => scrollRef.current,
    estimateSize: rowSize,
    overscan: 8,
    useFlushSync: false,
    initialRect: FALLBACK_RECT,
    observeElementRect: observeRect,
    onChange: (instance, scrolled) => {
      presize(instance);
      drawJump(instance, 'rows', scrolled);
    },
  });
  const colV = useVirtualizer<HTMLDivElement, Element>({
    horizontal: true,
    count: cols,
    getScrollElement: () => scrollRef.current,
    estimateSize: widthOf,
    overscan: 7,
    useFlushSync: false,
    initialRect: FALLBACK_RECT,
    observeElementRect: observeRect,
    onChange: (instance, scrolled) => drawJump(instance, 'cols', scrolled),
  });

  // The virtualisers cache item sizes; a new zoom, width or live resize preview invalidates them.
  useLayoutEffect(() => {
    rowV.measure();
  }, [rowV, rowSize, wrapCache]);
  // FR-013 — size the rows the virtualiser has laid out. Runs after every render and settles at once: a row already
  // at its height asks for nothing, and a cached row costs a map read.
  useLayoutEffect(() => {
    // FR-039a — a locked first row is drawn whatever the window holds, so it is sized whatever the window holds.
    const laidOut = rowV.getVirtualItems();
    const first = lockFirstRow && laidOut[0]?.index !== 0 ? rowV.measurementsCache[0] : undefined;
    sizeRows(rowV, first ? [first, ...laidOut] : laidOut);
  });
  useLayoutEffect(() => {
    colV.measure();
  }, [colV, widthOf]);

  const viewport = useCallback((): { w: number; h: number } => {
    const el = scrollRef.current;
    return {
      w: el && el.clientWidth > 0 ? el.clientWidth : FALLBACK_RECT.width,
      h: el && el.clientHeight > 0 ? el.clientHeight : FALLBACK_RECT.height,
    };
  }, []);

  /**
   * Scroll the least distance that brings the cell at `row`, `col` into view. A cell wider or taller than the view shows
   * its start, where its text begins, never its far end alone.
   */
  const ensureVisible = useCallback(
    (row: number, col: number): void => {
      const el = scrollRef.current;
      if (!el) return;
      const { w, h } = viewport();
      const bodyH = h - headerH;
      const bodyW = w - gutterW;
      // FR-039a — a locked first row / column covers the first `lockedH` / `lockedW` px of the window, so a cell is only
      // revealed once it is clear of them; the locked row and column themselves are always in view.
      const lockedH = lockFirstRow ? (rowV.measurementsCache[0]?.size ?? rowH) : 0;
      const lockedW = lockFirstColumn ? (colV.measurementsCache[0]?.size ?? widthOf(0)) : 0;
      const rm = rowV.measurementsCache[row];
      const top = rm ? rm.start : row * rowH;
      const bottom = rm ? rm.end : top + rowH;
      let st = el.scrollTop;
      if (!(lockFirstRow && row === 0)) {
        if (top - lockedH < st) st = top - lockedH;
        else if (bottom > st + bodyH) st = Math.min(bottom - bodyH, top - lockedH);
      }
      const m = colV.measurementsCache[col];
      let sl = el.scrollLeft;
      if (m && !(lockFirstColumn && col === 0)) {
        const left = m.start;
        const right = m.end;
        if (left - lockedW < sl) sl = left - lockedW;
        else if (right > sl + bodyW) sl = Math.min(right - bodyW, left - lockedW);
      }
      if (st !== el.scrollTop) el.scrollTop = Math.max(0, st);
      if (sl !== el.scrollLeft) el.scrollLeft = Math.max(0, sl);
    },
    [colV, gutterW, headerH, lockFirstColumn, lockFirstRow, rowH, rowV, viewport, widthOf],
  );

  /**
   * Scroll `part` of the cell at `row`, `col` (the whole cell when no part is given) to the middle of what the locked row
   * and column leave of the view, as Find does with its current match. Where that would hide the start of the cell and
   * the part shows beside the start too, the cell's start stays at the edge, so its text reads from the beginning. A
   * `null` row is a column letter's. The locked row and column never move.
   */
  const centreCellPart = useCallback(
    (row: number | null, col: number, part?: { top: number; bottom: number; left: number; right: number }): void => {
      const el = scrollRef.current;
      if (!el) return;
      const { w, h } = viewport();
      const lockedH = lockFirstRow ? (rowV.measurementsCache[0]?.size ?? rowH) : 0;
      const lockedW = lockFirstColumn ? (colV.measurementsCache[0]?.size ?? widthOf(0)) : 0;
      const offset = (cellStart: number, start: number, end: number, locked: number, view: number): number => {
        const centred = (start + end - view - locked) / 2;
        const atCell = cellStart - locked;
        // A part larger than the view shows its start.
        return Math.max(0, centred > atCell && end - atCell <= view ? atCell : Math.min(centred, start - locked));
      };
      const rm = row === null ? undefined : rowV.measurementsCache[row];
      if (rm && !(lockFirstRow && row === 0)) el.scrollTop = offset(rm.start, part?.top ?? rm.start, part?.bottom ?? rm.end, lockedH, h - headerH);
      const m = colV.measurementsCache[col];
      if (m && !(lockFirstColumn && col === 0)) el.scrollLeft = offset(m.start, part?.left ?? m.start, part?.right ?? m.end, lockedW, w - gutterW);
    },
    [colV, gutterW, headerH, lockFirstColumn, lockFirstRow, rowH, rowV, viewport, widthOf],
  );

  /**
   * Where `range` (or, with none, `el`) sits in the cell at `row`, `col`, in the cells' own coordinates and kept within
   * the cell (a `null` row is a column's name, and gives no place down the rows); undefined when it has no box on screen, which leaves the reveal to the whole cell.
   */
  const textPart = useCallback(
    (
      cellEl: Element,
      el: Element | null,
      range: Range | undefined,
      row: number | null,
      col: number,
    ): { top: number; bottom: number; left: number; right: number } | undefined => {
      const scroller = scrollRef.current;
      const box = (range ?? (el && el !== cellEl ? el : null))?.getBoundingClientRect();
      if (!scroller || !box || (box.width === 0 && box.height === 0)) return undefined;
      const rm = row === null ? { start: 0, end: 0 } : rowV.measurementsCache[row];
      const m = colV.measurementsCache[col];
      if (!rm || !m) return undefined;
      const origin = scroller.getBoundingClientRect();
      const x0 = origin.left + scroller.clientLeft - scroller.scrollLeft + gutterW;
      const y0 = origin.top + scroller.clientTop - scroller.scrollTop + headerH;
      const within = (a: number, lo: number, hi: number): number => Math.min(Math.max(a, lo), hi);
      const left = within(box.left - x0, m.start, m.end);
      const top = within(box.top - y0, rm.start, rm.end);
      return { left, right: within(box.right - x0, left, m.end), top, bottom: within(box.bottom - y0, top, rm.end) };
    },
    [colV, gutterW, headerH, rowV],
  );

  // #856 — a preview's Find (and a Find in Files match revealed) brings a cell's text to the middle of the view, clear of
  // the header, the row numbers and a locked first row or column.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    return registerNodeScroller(root, (node, range) => {
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
      // A column's name is always in view vertically, so it has no row to bring in.
      const cellEl = el?.closest<HTMLElement>('[data-grid-cell], [data-grid-colheader]');
      if (!cellEl || !root.contains(cellEl)) return false;
      const row = cellEl.hasAttribute('data-grid-colheader') ? null : Number(cellEl.dataset['row']);
      const col = Number(cellEl.dataset['col']);
      if ((row !== null && !Number.isInteger(row)) || !Number.isInteger(col)) return false;
      centreCellPart(row, col, textPart(cellEl, el, range, row, col));
      return true;
    });
  }, [centreCellPart, textPart]);

  /*
   * #875 — a preview's Find searches the grid's data, not the cells the virtualiser has drawn: every column label the
   * file supplies, then every cell row by row, each as its cell draws it. Text `i` is the label of column `i` while
   * `i < heads`, then the cell `(i - heads) / colCount`, `(i - heads) % colCount`. The source is one object for the
   * grid's life, reading the render's values through a ref, so a find session that holds it sees every later draw.
   */
  const heads = columnHeader === undefined ? 0 : colCount;
  const findTexts = useMemo(() => {
    let texts: string[] | null = null;
    return (): readonly string[] => {
      if (texts !== null) return texts;
      const out: string[] = [];
      for (let c = 0; c < heads; c++) {
        const label = columnHeader?.(c) ?? '';
        // A label the grid makes up (A, B, … where the file gives none) is chrome, not text of the file.
        out.push(label === columnLabel(c) ? '' : label);
      }
      for (let r = 0; r < rowCount; r++) {
        for (let c = 0; c < colCount; c++) {
          const value = getCell(r, c);
          out.push(value === '' ? '' : wrap ? (value.length > MAX_WRAP_CHARS ? value.slice(0, MAX_WRAP_CHARS) : value) : displayText(value));
        }
      }
      texts = out;
      return out;
    };
  }, [colCount, columnHeader, getCell, heads, rowCount, wrap]);
  const findState = useRef({ texts: findTexts, heads, colCount, rowCount, reveal: centreCellPart, wrap });
  findState.current = { texts: findTexts, heads, colCount, rowCount, reveal: centreCellPart, wrap };
  /** Puts back the text of the cell showing the current match from its middle (`showInCell`). */
  const putBackText = useRef<(() => void) | null>(null);
  /** The drawn text node of each text on screen, by text index; rebuilt on first ask after each draw. */
  const drawnTexts = useRef<Map<number, Node> | null>(null);
  const drawListeners = useRef(new Set<() => void>());
  const textSource = useMemo<TextSource>(() => {
    const drawnMap = (): Map<number, Node> => {
      let map = drawnTexts.current;
      if (map !== null) return map;
      map = new Map();
      const { heads: h, colCount: cc, rowCount: rc } = findState.current;
      const root = rootRef.current;
      for (const label of root?.querySelectorAll<HTMLElement>('[data-grid-colheader] .data-grid__colhead-label') ?? []) {
        const col = numAttr(label.parentElement, 'data-col');
        if (col !== null && col < h && label.firstChild) map.set(col, label.firstChild);
      }
      for (const text of root?.querySelectorAll<HTMLElement>('[data-grid-cell] .data-grid__cell-text') ?? []) {
        const row = numAttr(text.parentElement, 'data-row');
        const col = numAttr(text.parentElement, 'data-col');
        if (row === null || col === null || row >= rc || col >= cc || !text.firstChild) continue;
        map.set(h + row * cc + col, text.firstChild);
      }
      drawnTexts.current = map;
      return map;
    };
    return {
      texts: () => findState.current.texts(),
      nodeAt: (index) => (drawnMap().get(index) as unknown as TextModelNode | undefined) ?? null,
      drawn: () => drawnMap().keys(),
      reveal: (index) => {
        const { heads: h, colCount: cc, reveal } = findState.current;
        if (index < h) reveal(null, index);
        else if (cc > 0) reveal(Math.floor((index - h) / cc), (index - h) % cc);
      },
      showMatch: (match) => {
        putBackText.current?.();
        putBackText.current = null;
        if (match === null) return;
        // A wrapped cell shows all its text; a column letter never wraps.
        const node = findState.current.wrap && match.index >= findState.current.heads ? undefined : drawnMap().get(match.index);
        if (node !== undefined) putBackText.current = showInCell(node, match.from, match.to);
      },
      // The first cell of the selection: the selected cell, or a selected row's or block's first; a selected column starts
      // at its name. From the sheet's first cell the whole sheet is ahead, its column names included.
      startAt: () => {
        const { heads: h, colCount: cc, rowCount: rc } = findState.current;
        const { top, left } = rangeOf(selRef.current, cc);
        const columns = selectedColumns(selRef.current, rc, cc);
        if (columns !== null) return columns.left;
        return top === 0 && left === 0 ? 0 : h + top * cc + Math.min(left, cc);
      },
      selected: (index) => {
        const { heads: h, colCount: cc, rowCount: rc } = findState.current;
        const range = rangeOf(selRef.current, cc);
        if (index >= h) return inRange(range, Math.floor((index - h) / cc), (index - h) % cc);
        const columns = selectedColumns(selRef.current, rc, cc);
        if (columns !== null) return index >= columns.left && index <= columns.right;
        return range.top === 0 && range.left === 0;
      },
      onDrawn: (listener) => {
        drawListeners.current.add(listener);
        return () => void drawListeners.current.delete(listener);
      },
    };
  }, []);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    return registerTextSource(root, textSource);
  }, [textSource]);

  const commitSel = useCallback(
    (next: GridSelection, reveal = true): void => {
      if (sameSel(next, selRef.current)) return;
      selRef.current = next;
      setRawSel(next);
      if (reveal) ensureVisible(next.active.row, next.active.col);
      onSelectionChange?.(next);
    },
    [ensureVisible, onSelectionChange],
  );

  const rangeNow = (): GridRange => rangeOf(selRef.current, dataCols);

  // 083 slice 1 row 8 — the whole rows or columns the selection spans: Shift+Space, Ctrl+Space and the menu's Select ▸.
  // The cells selected before the last whole-row or whole-column pick, and what that pick made. While the selection is
  // still that pick, the other key works from those cells: a column spans every row, so Shift+Space on it selected the
  // whole sheet, and a row selection has lost the column it was in.
  const wholeFrom = useRef<{ before: GridSelection; made: GridSelection } | null>(null);
  const selectWhole = useCallback(
    (what: 'rows' | 'columns'): void => {
      const cur = selRef.current;
      const from = wholeFrom.current && sameSel(wholeFrom.current.made, cur) ? wholeFrom.current.before : cur;
      const next = what === 'rows' ? selectRow(from.active.row, from) : selectColumn(from.active.col, dataRows, from);
      wholeFrom.current = { before: from, made: next };
      commitSel(next, false);
    },
    [commitSel, dataRows],
  );

  const beginEdit = useCallback(
    (initial?: string, selectAllText = false): void => {
      if (!editable) return;
      const { row, col } = selRef.current.active;
      const original = getCell(row, col);
      ensureVisible(row, col);
      // FR-036a, FR-036c — F2, Enter and a double-click (no typed character) on a long or multi-line cell edit in the
      // dialog instead.
      if (initial === undefined && longCellThreshold !== undefined && onEditInDialog !== undefined && isLongCell(original, longCellThreshold, multiLineInDialog)) {
        onEditInDialog(row, col);
        return;
      }
      setEditing({ row, col, original, text: initial ?? original, selectAll: selectAllText && initial === undefined });
    },
    [editable, ensureVisible, getCell, longCellThreshold, multiLineInDialog, onEditInDialog],
  );

  const finishEdit = (value: string | null, move: CommitMove, refocus: boolean): void => {
    const ed = editing;
    setEditing(null);
    if (!ed) return;
    if (value !== null && value !== ed.original) onCommitEdit?.(ed.row, ed.col, value, move);
    if (move !== 'none') {
      const next = afterCommit(selRef.current.active, move, rows, cols);
      commitSel({ anchor: next, active: next });
    }
    if (refocus) rootRef.current?.focus();
  };

  useImperativeHandle(
    handleRef,
    () => ({
      focus: () => rootRef.current?.focus(),
      selectAll: () => commitSel(selectAll(dataRows, dataCols), false),
      selectRows: () => selectWhole('rows'),
      selectColumns: () => selectWhole('columns'),
      getSelection: () => selRef.current,
      setSelection: (s) => commitSel(clampSelection(s, rows, cols)),
      selectedRange: () => rangeOf(selRef.current, dataCols),
      scrollToCell: (row, col) => ensureVisible(row, col),
      getScroll: () => ({ top: scrollRef.current?.scrollTop ?? 0, left: scrollRef.current?.scrollLeft ?? 0 }),
      setScroll: (pos) => {
        const el = scrollRef.current;
        if (!el) return;
        el.scrollTop = pos.top;
        el.scrollLeft = pos.left;
      },
      beginEdit,
      goToRow: (row) => {
        // FR-043a — the active column stays; the row is selected and brought to the TOP (not merely revealed).
        const target = Math.min(rows - 1, Math.max(0, Math.floor(row)));
        commitSel(single(target, selRef.current.active.col), false);
        const el = scrollRef.current;
        // FR-039a — with the first row locked, the row lands just below it rather than under it.
        const locked = lockFirstRow && target > 0 ? (rowV.measurementsCache[0]?.size ?? rowH) : 0;
        if (el) el.scrollTop = Math.max(0, (rowV.measurementsCache[target]?.start ?? target * rowH) - locked);
      },
      topRow: () => {
        const el = scrollRef.current;
        if (!el || el.scrollTop <= 0) return 0;
        const locked = lockFirstRow ? (rowV.measurementsCache[0]?.size ?? rowH) : 0;
        return Math.min(rows - 1, indexAtOffset(rowV.measurementsCache, el.scrollTop + locked));
      },
      centreRow: () => {
        const el = scrollRef.current;
        if (!el) return 0;
        const lockedH = lockFirstRow ? (rowV.measurementsCache[0]?.size ?? rowH) : 0;
        const bodyH = viewport().h - headerH;
        return Math.min(rows - 1, Math.max(0, indexAtOffset(rowV.measurementsCache, el.scrollTop + lockedH + Math.max(0, bodyH - lockedH) / 2)));
      },
      scrollRowToTop: (row) => {
        const target = Math.min(rows - 1, Math.max(0, Math.floor(row)));
        const el = scrollRef.current;
        const locked = lockFirstRow && target > 0 ? (rowV.measurementsCache[0]?.size ?? rowH) : 0;
        if (el) el.scrollTop = Math.max(0, (rowV.measurementsCache[target]?.start ?? target * rowH) - locked);
      },
      fitColumns: (targets) => fitColumnsRef.current(targets),
    }),
    [beginEdit, cols, commitSel, dataCols, dataRows, ensureVisible, headerH, lockFirstRow, rowH, rowV, rows, selectWhole, viewport],
  );

  // ── Pointer: cell / row / column selection, drag, resize ─────────────────────────────────────────────

  const hit = (clientX: number, clientY: number): GridCell => {
    const el = scrollRef.current;
    if (!el) return mkCell(0, 0);
    const rect = el.getBoundingClientRect();
    // Where the point is inside the window (past the header strip and the row numbers), before the scroll is added.
    const xIn = clientX - rect.left - gutterW;
    const yIn = clientY - rect.top - headerH;
    const x = xIn + el.scrollLeft;
    const y = yIn + el.scrollTop;
    // FR-039a — the locked strip is drawn over whatever scrolled beneath it, so a point on it is row 0 / column 0.
    const inLockedRow = lockFirstRow && yIn < (rowV.measurementsCache[0]?.size ?? rowH);
    const inLockedCol = lockFirstColumn && xIn < (colV.measurementsCache[0]?.size ?? widthOf(0));
    // Rows can differ in height (FR-012), so a point maps through the virtualiser's measurements.
    return mkCell(
      inLockedRow || y <= 0 ? 0 : Math.min(rows - 1, indexAtOffset(rowV.measurementsCache, y)),
      inLockedCol || x <= 0 ? 0 : indexAtOffset(colV.measurementsCache, x),
    );
  };

  const onWindowMove = useEffectEvent((e: MouseEvent): void => {
    if (resizing) {
      setPreview({ col: resizing.col, width: clampWidth(resizing.startWidth + (e.clientX - resizing.startX) / zoom) });
      return;
    }
    if (!dragging) return;
    dragPoint.current = { x: e.clientX, y: e.clientY };
    dragSelectTo(e.clientX, e.clientY);
  });
  /** How far a point is past the edges of the cells' window, per axis: negative before it, 0 inside. A row drag has no sideways. */
  const pastEdge = (clientX: number, clientY: number): { dx: number; dy: number } => {
    const el = scrollRef.current;
    if (!el || !dragging) return { dx: 0, dy: 0 };
    const rect = el.getBoundingClientRect();
    const { w, h } = viewport();
    const past = (at: number, size: number): number => (at < 0 ? at : Math.max(0, at - size));
    return {
      dx: dragging.mode === 'rows' ? 0 : past(clientX - rect.left - gutterW, w - gutterW),
      dy: dragging.mode === 'cols' ? 0 : past(clientY - rect.top - headerH, h - headerH),
    };
  };
  /** Extend the selection drag to the cell at a point, or to the last one in view when the point is past an edge. */
  const dragSelectTo = (clientX: number, clientY: number): void => {
    const el = scrollRef.current;
    if (!dragging || !el) return;
    const { dx, dy } = pastEdge(clientX, clientY);
    // Before the start edge the first cell in view is the one past the locked row or column, until the start is reached.
    const lockedH = lockFirstRow && el.scrollTop > 0 ? (rowV.measurementsCache[0]?.size ?? rowH) : 0;
    const lockedW = lockFirstColumn && el.scrollLeft > 0 ? (colV.measurementsCache[0]?.size ?? widthOf(0)) : 0;
    const at = hit(
      dx === 0 ? clientX : clientX - dx + (dx < 0 ? lockedW : -1),
      dy === 0 ? clientY : clientY - dy + (dy < 0 ? lockedH : -1),
    );
    if (dragging.mode === 'cells') commitSel({ anchor: dragging.anchor, active: at }, false);
    else if (dragging.mode === 'rows') {
      commitSel(selectRow(at.row, { anchor: dragging.anchor, active: dragging.anchor, rows: true }), false);
    } else {
      commitSel(selectColumn(at.col, dataRows, { anchor: dragging.anchor, active: dragging.anchor }), false);
    }
  };
  /** One frame of a selection drag: past an edge, scroll that way and take in what came into view. */
  const onDragFrame = useEffectEvent((elapsedMs: number): void => {
    const el = scrollRef.current;
    const point = dragPoint.current;
    if (!el || point === null) return;
    const { dx, dy } = pastEdge(point.x, point.y);
    if (dx === 0 && dy === 0) return;
    const { scrollLeft, scrollTop } = el;
    if (dx !== 0) el.scrollLeft = Math.max(0, scrollLeft + dragScrollStep(dx, elapsedMs));
    if (dy !== 0) el.scrollTop = Math.max(0, scrollTop + dragScrollStep(dy, elapsedMs));
    if (el.scrollLeft !== scrollLeft || el.scrollTop !== scrollTop) dragSelectTo(point.x, point.y);
  });
  const selecting = dragging !== null;
  useEffect(() => {
    if (!selecting) return undefined;
    let last = performance.now();
    const step = (): void => {
      const now = performance.now();
      onDragFrame(now - last);
      last = now;
      frame = requestAnimationFrame(step);
    };
    let frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      dragPoint.current = null;
    };
  }, [selecting]);
  const onWindowUp = useEffectEvent((): void => {
    if (resizing) {
      if (preview && preview.col === resizing.col && preview.width !== resizing.startWidth) {
        // The dragged column follows the pointer; the rest of a selection takes its width here, so the edge stays under it.
        for (const col of columnsSizedWith(resizing.col)) onColumnWidthChange(col, preview.width);
      }
      setPreview(null);
      setResizing(null);
    }
    setDragging(null);
  });
  // FR-008f — while the middle button is held, the table follows the pointer. Release (anywhere) ends it.
  useEffect(() => {
    if (!panning) return undefined;
    const move = (e: MouseEvent): void => {
      const start = pan.current;
      const el = scrollRef.current;
      if (start === null || el === null) return;
      el.scrollLeft = start.left - (e.clientX - start.x);
      el.scrollTop = start.top - (e.clientY - start.y);
    };
    const up = (e: MouseEvent): void => {
      if (e.button !== 1) return;
      e.preventDefault();
      lastMiddle.current = Date.now();
      pan.current = null;
      setPanning(false);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  }, [panning]);
  // The release and the `auxclick` after it: Chromium's primary-selection paste and any follow-on are their default.
  const swallowMiddle = (e: ReactMouseEvent<HTMLDivElement>): void => {
    if (e.button !== 1 || primaryModifierHeld(e)) return;
    e.preventDefault();
    lastMiddle.current = Date.now();
  };

  const active = resizing !== null || dragging !== null;
  useEffect(() => {
    if (!active) return undefined;
    const move = (e: MouseEvent): void => onWindowMove(e);
    const up = (): void => onWindowUp();
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  }, [active]);

  const onMouseDown = (e: ReactMouseEvent<HTMLDivElement>): void => {
    if (e.button === 1) {
      // Ctrl+middle-click (Cmd on macOS, 070 FR-030) is the zoom-reset gesture: left alone, as the Mermaid pan leaves it.
      if (primaryModifierHeld(e)) return;
      // FR-008f — no autoscroll, no primary-selection paste, no selection change; the drag pans instead.
      e.preventDefault();
      lastMiddle.current = Date.now();
      const el = scrollRef.current;
      pan.current = { x: e.clientX, y: e.clientY, left: el?.scrollLeft ?? 0, top: el?.scrollTop ?? 0 };
      setPanning(true);
      return;
    }
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.tagName === 'TEXTAREA') return;

    const handle = target.closest('[data-grid-resize]');
    if (handle) {
      const col = numAttr(handle, 'data-col');
      if (col === null) return;
      e.preventDefault();
      e.stopPropagation();
      const startWidth = clampWidth(columnWidths[col] ?? GRID_DEFAULT_COLUMN_WIDTH);
      setResizing({ col, startX: e.clientX, startWidth });
      return;
    }

    // FR-008b — the corner selects everything, as Select All does, and never scrolls.
    if (target.closest('[data-grid-corner]')) {
      commitSel(selectAll(dataRows, dataCols), false);
      return;
    }
    const cur = selRef.current;
    const cellEl = target.closest('[data-grid-cell]');
    if (cellEl) {
      const row = numAttr(cellEl, 'data-row');
      const col = numAttr(cellEl, 'data-col');
      if (row === null || col === null) return;
      const anchor = e.shiftKey && !cur.rows ? cur.anchor : mkCell(row, col);
      commitSel({ anchor, active: mkCell(row, col) }, false);
      setDragging({ mode: 'cells', anchor });
      return;
    }
    const rowEl = target.closest('[data-grid-rowheader]');
    if (rowEl) {
      const row = numAttr(rowEl, 'data-row');
      if (row === null) return;
      const next = selectRow(row, e.shiftKey && cur.rows ? cur : undefined);
      commitSel(next, false);
      setDragging({ mode: 'rows', anchor: next.anchor });
      return;
    }
    const colEl = target.closest('[data-grid-colheader]');
    if (colEl) {
      const col = numAttr(colEl, 'data-col');
      if (col === null) return;
      const next = selectColumn(col, dataRows, e.shiftKey ? cur : undefined);
      commitSel(next, false);
      setDragging({ mode: 'cols', anchor: next.anchor });
    }
  };

  // ── Double-click: fit a column (FR-011), expand a row (FR-012), edit a cell (FR-043) ─────────────────

  /**
   * FR-011 — fit each of `targets` to its widest value. #769: several columns fit together, and a fit of columns that
   * are all at their fitted widths already restores the widths the last fit replaced, as one column's second fit does.
   */
  const fitColumns = (asked: readonly number[]): void => {
    const root = rootRef.current;
    // FR-088 — the entry column holds no values to fit.
    const targets = entryCol ? asked.filter((col) => col < colCount) : asked;
    if (!root || targets.length === 0) return;
    // The active column's letter is drawn bold (grid.css), so a header is measured at that weight.
    const { measure, measureBold: measureHeader } = makeMeasures(root);
    const plan = targets.map((col) => ({
      col,
      current: clampWidth(columnWidths[col] ?? GRID_DEFAULT_COLUMN_WIDTH),
      fitted: fitColumnWidth({
        count: col < colCount ? rowCount : 0,
        textAt: (i) => displayText(getCell(i, col)),
        header: columnHeader ? columnHeader(col) : columnLabel(col),
        measure,
        measureHeader,
        zoom,
      }),
    }));
    const restorable = plan.filter((p) => fitMemo.current.get(p.col)?.fitted === p.current);
    if (restorable.length > 0 && plan.every((p) => p.fitted === p.current || restorable.includes(p))) {
      for (const { col } of restorable) {
        const before = fitMemo.current.get(col)!.before;
        fitMemo.current.delete(col);
        onColumnWidthChange(col, before);
      }
      return;
    }
    for (const { col, current, fitted } of plan) {
      if (fitted === current) continue;
      fitMemo.current.set(col, { before: current, fitted });
      onColumnWidthChange(col, fitted);
    }
  };
  // The handle's fitColumns reads this render's widths and cells.
  fitColumnsRef.current = fitColumns;

  /**
   * #769 — the columns `col`'s resize edge sizes, by a double-click or a drag: every selected column when whole columns are selected
   * (a select-all included) and `col` is one of them, else `col` alone.
   */
  const columnsSizedWith = (col: number): number[] => {
    const span = selectedColumns(selRef.current, dataRows, dataCols);
    if (span === null || col < span.left || col > span.right) return [col];
    return Array.from({ length: span.right - span.left + 1 }, (_, i) => span.left + i);
  };

  const onDoubleClick = (e: ReactMouseEvent<HTMLDivElement>): void => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'TEXTAREA') return;
    const colEl = target.closest('[data-grid-colheader]');
    if (colEl) {
      const col = numAttr(colEl, 'data-col');
      // A click on a letter selects its column alone first, so only the resize edge, which leaves the selection be,
      // reaches several columns.
      if (col !== null) fitColumns(columnsSizedWith(col));
      return;
    }
    // FR-012a — a row number's double-click does nothing: there is no row resize.
    if (target.closest('[data-grid-rowheader]')) return;
    const cellEl = target.closest('[data-grid-cell]');
    // FR-050b — a read-only grid reports the attempt.
    if (cellEl && !editable) {
      onEditAttempt?.();
      return;
    }
    if (cellEl && editable) {
      const row = numAttr(cellEl, 'data-row');
      const col = numAttr(cellEl, 'data-col');
      if (row === null || col === null) return;
      const cur = selRef.current;
      if (cur.active.row !== row || cur.active.col !== col || cur.anchor.row !== row || cur.anchor.col !== col || cur.rows) {
        commitSel(single(row, col), false);
      }
      beginEdit(undefined, true);
    }
  };

  // ── Context menu ──────────────────────────────────────────────────────────────────────────────────────

  const openMenu = (target: GridMenuTarget, point: { x: number; y: number }): void => {
    const cur = selRef.current;
    if (target.kind === 'cell') {
      if (!inRange(rangeOf(cur, dataCols), target.row, target.col)) commitSel(single(target.row, target.col), false);
    } else if (target.kind === 'row') {
      if (!coversRow(cur, target.row)) commitSel(selectRow(target.row), false);
    } else if (target.kind === 'corner') {
      commitSel(selectAll(dataRows, dataCols), false);
    } else if (!coversColumn(cur, target.col, dataRows)) {
      commitSel(selectColumn(target.col, dataRows), false);
    }
    onContextMenu?.(target, point);
  };

  const openKeyboardMenu = (): void => {
    lastKeyboardMenu.current = Date.now();
    const cur = selRef.current;
    const { row, col } = cur.active;
    const near = (selector: string): { x: number; y: number } => {
      const r = (rootRef.current?.querySelector(selector) ?? rootRef.current)?.getBoundingClientRect();
      return { x: r?.left ?? 0, y: r?.bottom ?? 0 };
    };
    // 083 slice 1 row 8 — whole rows or whole columns selected (Shift+Space, Ctrl+Space, the gutter, the letters): the
    // keyboard opens their menu, as a right-click on their header does, so Delete Rows and Delete Columns are reachable.
    if (cur.rows) {
      openMenu({ kind: 'row', row }, near(`[data-grid-rowheader][data-row="${row}"]`));
      return;
    }
    const whole = selectedColumns(cur, dataRows, dataCols);
    if (whole && !(whole.left === 0 && whole.right >= dataCols - 1)) {
      openMenu({ kind: 'column', col }, near(`[data-grid-colheader][data-col="${col}"]`));
      return;
    }
    openMenu({ kind: 'cell', row, col }, near(`[data-grid-cell][data-row="${row}"][data-col="${col}"]`));
  };

  const onContextMenuEvent = (e: ReactMouseEvent<HTMLDivElement>): void => {
    const target = e.target as HTMLElement;
    if (target.tagName === 'TEXTAREA' || !onContextMenu) return;
    // The grid's menu is THE menu wherever the grid opens one: a panel around it (the preview body's own
    // menu) must not open its menu over this one, which is what hid Cut, Copy and Paste (073 FR-037e). Empty
    // grid space opens nothing here, so the panel's menu still answers there.
    const handled = (): void => {
      e.preventDefault();
      e.stopPropagation();
    };
    /*
     * 083 re-plan row 23 — the keyboard menu is the window's bindable `menu.open`, which re-dispatches a
     * `contextmenu` at the focused element (the grid root): it opens on the active cell, never at the stand-in
     * coordinates. The grid matches no key of its own, so a rebound `menu.open` reaches it and Shift+F10 then does not.
     */
    if (isKeyboardMenu()) {
      handled();
      openKeyboardMenu();
      return;
    }
    // The native contextmenu a keyboard chord raises right after keydown must not open a second menu.
    if (Date.now() - lastKeyboardMenu.current < 500) {
      handled();
      return;
    }
    const point = { x: e.clientX, y: e.clientY };
    if (target.closest('[data-grid-corner]')) {
      // FR-008b — everything selected, then the corner's own menu: what acts on every cell, and nothing that acts on
      // the active cell, a row or a column (T13).
      handled();
      openMenu({ kind: 'corner' }, point);
      return;
    }
    const cellEl = target.closest('[data-grid-cell]');
    const rowEl = target.closest('[data-grid-rowheader]');
    const colEl = target.closest('[data-grid-colheader]');
    const row = numAttr(cellEl ?? rowEl, 'data-row');
    const col = numAttr(cellEl ?? colEl, 'data-col');
    if (cellEl && row !== null && col !== null) {
      handled();
      openMenu({ kind: 'cell', row, col }, point);
    } else if (rowEl && row !== null) {
      handled();
      openMenu({ kind: 'row', row }, point);
    } else if (colEl && col !== null) {
      handled();
      openMenu({ kind: 'column', col }, point);
    } else if (target === rootRef.current) {
      handled();
      openKeyboardMenu();
    }
  };

  // ── Keyboard ──────────────────────────────────────────────────────────────────────────────────────────

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    if ((e.target as HTMLElement).tagName === 'TEXTAREA') return;
    lastMiddle.current = 0; // FR-008f — the reader's own key: a paste after it is theirs
    const ctrl = e.ctrlKey || e.metaKey;
    const consume = (): void => {
      e.preventDefault();
      e.stopPropagation();
    };

    if (ctrl && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'a') {
        consume();
        commitSel(selectAll(dataRows, dataCols), false);
        return;
      }
      // FR-050b — Undo and Redo on a read-only grid are edit attempts.
      if (!editable && (k === 'z' || k === 'y')) {
        consume();
        onEditAttempt?.();
        return;
      }
      if (editable && onHistory) {
        if (k === 'z' && !e.shiftKey) {
          consume();
          onHistory('undo');
          return;
        }
        if (k === 'y' || (k === 'z' && e.shiftKey)) {
          consume();
          onHistory('redo');
          return;
        }
      }
    }

    // 083 slice 1 row 8 — Excel's keys for the rows (Shift+Space) or the columns (Ctrl+Space) the selection spans. The
    // Control key on every platform: Cmd+Space is the system's.
    if (e.key === ' ' && !e.altKey && !e.metaKey && e.shiftKey !== e.ctrlKey) {
      consume();
      selectWhole(e.shiftKey ? 'rows' : 'columns');
      return;
    }

    let move: GridMoveKey | null = null;
    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowDown':
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'PageUp':
      case 'PageDown':
      case 'Home':
      case 'End':
        move = e.key;
        break;
      case 'Tab':
        move = e.shiftKey ? 'ShiftTab' : 'Tab';
        break;
    }
    if (move) {
      const { h } = viewport();
      const cur = selRef.current;
      const next = moveSelection(cur, move, {
        rowCount: rows,
        colCount: cols,
        pageRows: Math.max(1, Math.floor((h - headerH) / rowH)),
        extend: e.shiftKey,
        ctrl,
        lockedRow: lockFirstRow,
        lockedCol: lockFirstColumn,
      });
      // T11 — Tab at the grid's last cell stays there, as Shift+Tab at the first does: Tab never takes focus out of a
      // panel (the maintainer's v1 review, 2026-11-27; full keyboard navigation between panels is its own issue).
      consume();
      commitSel(next);
      return;
    }

    if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
      if (onEscape?.() === true) consume();
      return;
    }
    // FR-050b — on a read-only grid, every key that would edit is reported instead.
    if (!editable && (e.key === 'Enter' || e.key === 'F2' || e.key === 'Delete' || e.key === 'Backspace' || isPrintableKey(e))) {
      consume();
      onEditAttempt?.();
      return;
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      if (editable) {
        consume();
        beginEdit();
      }
      return;
    }
    if (e.key === 'Delete') {
      if (editable && onClear) {
        consume();
        onClear(rangeNow());
      }
      return;
    }
    if (editable && isPrintableKey(e)) {
      consume();
      beginEdit(e.key);
    }
  };

  // ── Clipboard events (platform chords and the menu's own Copy / Cut / Paste) ─────────────────────────

  const onCopyEvent = (e: ReactClipboardEvent<HTMLDivElement>): void => {
    if ((e.target as HTMLElement).tagName === 'TEXTAREA' || !onCopy) return;
    e.preventDefault();
    e.stopPropagation();
    onCopy(selRef.current, rangeNow());
  };
  const onCutEvent = (e: ReactClipboardEvent<HTMLDivElement>): void => {
    if ((e.target as HTMLElement).tagName === 'TEXTAREA') return;
    if (!editable) {
      // FR-050b — Cut on a read-only grid is an edit attempt; nothing is cut.
      e.preventDefault();
      e.stopPropagation();
      onEditAttempt?.();
      return;
    }
    if (!onCut) return;
    e.preventDefault();
    e.stopPropagation();
    onCut(selRef.current, rangeNow());
  };
  const onPasteEvent = (e: ReactClipboardEvent<HTMLDivElement>): void => {
    // FR-008f — a paste that follows a middle press is the primary selection, never the reader's own: dropped. The
    // reader's next key ends the latch (`onKeyDown`), so a Ctrl+V straight after is theirs.
    if (Date.now() - lastMiddle.current < MIDDLE_PASTE_WINDOW_MS) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if ((e.target as HTMLElement).tagName === 'TEXTAREA') return;
    if (!editable) {
      // FR-050b — Paste on a read-only grid is an edit attempt; nothing is pasted.
      e.preventDefault();
      e.stopPropagation();
      onEditAttempt?.();
      return;
    }
    if (!onPaste) return;
    e.preventDefault();
    e.stopPropagation();
    // FR-037f: a paste lands at the selection's top-left (column 0 for whole rows), never at its active cell.
    const range = rangeNow();
    onPaste(e.clipboardData.getData('text/plain'), { row: range.top, col: range.left }, range);
  };

  // The grid takes the document's selection along with the focus. A cell takes no text selection (`user-select:
  // none`), so a click on one leaves the selection wherever it was, and the platform's Ctrl+V pastes there, not into
  // the grid: the MT-04 walk-through (2026-11-21) selected two lines in an editor, clicked a cell and pressed Ctrl+V,
  // and the clipboard replaced the editor's two lines while the grid got nothing. Only a selection OUTSIDE the grid
  // is dropped: the cell editor's own text selection stays. An editor restores its selection from its own state when
  // it takes the focus back.
  const onFocusIn = (): void => {
    const selection = window.getSelection();
    if (selection === null || selection.rangeCount === 0) return;
    if (rootRef.current?.contains(selection.anchorNode) === true) return;
    selection.removeAllRanges();
  };

  const onScroll = (): void => {
    const el = scrollRef.current;
    if (el) onScrollChange?.({ top: el.scrollTop, left: el.scrollLeft });
  };

  // ── Render ────────────────────────────────────────────────────────────────────────────────────────────

  const range = rangeOf(sel, dataCols);
  const rowItems = rowV.getVirtualItems();
  const colItemsAll = colV.getVirtualItems();
  // FR-039a — the locked first row and column are drawn on their own, so the windows leave them out. Memoised, so a
  // scroll step that moves neither leaves every row's props equal (SC-009).
  const colItems = useMemo(() => (lockFirstColumn ? colItemsAll.filter((c) => c.index > 0) : colItemsAll), [colItemsAll, lockFirstColumn]);
  const rowItemsWindow = useMemo(() => (lockFirstRow ? rowItems.filter((r) => r.index > 0) : rowItems), [rowItems, lockFirstRow]);
  // #875 — a draw may replace any cell's text node, so the find source's map of drawn texts is rebuilt on its next ask;
  // a draw that changes which cells are drawn, where they stand (a column dragged wider, a row grown by its wrapped
  // text, a zoom) or what they show is reported to the find session holding the source. The virtualisers' lists are new
  // whenever an item's place or size is.
  useLayoutEffect(() => {
    drawnTexts.current = null;
    drawnSpan.current = {
      rows: [rowItems[0]?.index ?? 0, rowItems.at(-1)?.index ?? -1],
      cols: [colItemsAll[0]?.index ?? 0, colItemsAll.at(-1)?.index ?? -1],
    };
  });
  const drawnFirstRow = rowItemsWindow[0]?.index ?? -1;
  const drawnLastRow = rowItemsWindow.at(-1)?.index ?? -1;
  const drawnFirstCol = colItems[0]?.index ?? -1;
  const drawnLastCol = colItems.at(-1)?.index ?? -1;
  const lockedColSize = colV.measurementsCache[0]?.size ?? widthOf(0);
  // What the parts held still cover of the scroller's top and left: a match's outline is cut there (preview-search.ts).
  const coveredTop = headerH + (lockFirstRow ? (rowV.measurementsCache[0]?.size ?? rowH) : 0);
  const coveredLeft = gutterW + (lockFirstColumn ? lockedColSize : 0);
  useLayoutEffect(() => {
    for (const listener of [...drawListeners.current]) listener();
  }, [drawnFirstRow, drawnLastRow, drawnFirstCol, drawnLastCol, rowItems, colItemsAll, findTexts, coveredTop, coveredLeft]);
  const stickyLeft = lockFirstColumn ? gutterW : null;
  const totalW = colV.getTotalSize();
  const totalH = rowV.getTotalSize();
  const editM = editing ? colV.measurementsCache[editing.col] : undefined;
  const editRowM = editing ? rowV.measurementsCache[editing.row] : undefined;
  const editTop = editing ? (editRowM ? editRowM.start : editing.row * rowH) : 0;
  const editMinH = editRowM ? editRowM.size : rowH;

  const rootStyle = { ['--throng-grid-zoom']: String(zoom) } as CSSProperties;

  // A column letter. The locked first column's is held beside the row numbers (FR-039a), the others are placed. The
  // entry column (FR-085) has no letter and no resize edge: it is not a column of the file yet.
  const colHeadOf = (c: VirtualItem, locked: boolean): ReactElement => {
    const isEntry = entryCol && c.index === colCount;
    return (
    <div
      key={c.key}
      role="columnheader"
      aria-colindex={c.index + 1}
      data-grid-colheader=""
      data-col={c.index}
      data-held={locked ? 'left' : undefined}
      {...(isEntry ? { 'data-entry-column': '', 'aria-label': 'New column' } : {})}
      className={
        'data-grid__colhead' +
        (c.index === sel.active.col ? ' data-grid__colhead--active' : '') +
        (c.index >= range.left && c.index <= range.right ? ' data-grid__colhead--in-range' : '')
      }
      style={
        locked
          ? { position: 'sticky', left: gutterW, zIndex: 2, width: c.size, height: headerH }
          : { left: c.start, width: c.size, height: headerH }
      }
    >
      <span className="data-grid__colhead-label">{isEntry ? null : columnHeader ? columnHeader(c.index) : columnLabel(c.index)}</span>
      {isEntry ? null : <span className="data-grid__resize" data-grid-resize="" data-col={c.index} aria-hidden="true" />}
    </div>
    );
  };
  // A row number. The locked first row's is held under the header strip (FR-039a), the others are placed. The entry
  // row (081 FR-083) has none: it is not a line of the file yet.
  const rowHeadOf = (r: VirtualItem, locked: boolean): ReactElement => (
    <div
      key={r.key}
      role="rowheader"
      data-grid-rowheader=""
      data-row={r.index}
      {...(entryRow && r.index === rowCount ? { 'data-entry-row': '', 'aria-label': 'New row' } : {})}
      className={
        'data-grid__rowhead' +
        (r.index === sel.active.row ? ' data-grid__rowhead--active' : '') +
        (r.index >= range.top && r.index <= range.bottom ? ' data-grid__rowhead--in-range' : '')
      }
      style={
        locked
          ? { position: 'sticky', top: headerH, left: 'auto', right: 'auto', zIndex: 1, height: r.size }
          : { top: r.start, height: r.size }
      }
    >
      {entryRow && r.index === rowCount ? null : formatGrouped(r.index + 1)}
    </div>
  );
  // The cell editor. One that edits a locked cell lives inside the strip it stays with, so it is held there too.
  const editorInStrip = editing !== null && editM !== undefined && ((lockFirstRow && editing.row === 0) || (lockFirstColumn && editing.col === 0));
  const editorInLockedCol = editorInStrip && editing !== null && lockFirstColumn && editing.col === 0;
  const cellEditor =
    editing !== null && editM !== undefined ? (
      <CellEditor
        key={`${editing.row}:${editing.col}`}
        initial={editing.text}
        minHeight={editMinH}
        selectAll={editing.selectAll}
        style={{
          left: editorInLockedCol ? 0 : editM.start,
          top: editorInStrip ? 0 : editTop,
          width: editM.size,
          minHeight: editMinH,
        }}
        onDone={finishEdit}
      />
    ) : null;
  const rowEditor =
    editorInStrip && cellEditor !== null ? (
      editorInLockedCol ? (
        <div
          key="sticky-col-editor"
          style={{ position: 'sticky', left: gutterW, width: 0, height: 0, flex: '0 0 auto', zIndex: 5 }}
        >
          {cellEditor}
        </div>
      ) : (
        cellEditor
      )
    ) : null;
  // One row of cells; `locked` is the first row held under the header strip.
  const rowOf = (r: VirtualItem, locked: boolean): ReactElement => {
    const inRows = r.index >= range.top && r.index <= range.bottom;
    return (
      <GridRow
        key={r.key}
        row={r.index}
        start={r.start}
        size={r.size}
        totalW={totalW}
        colItems={colItems}
        getCell={getCell}
        rowCount={rowCount}
        colCount={colCount}
        selLeft={inRows ? range.left : 0}
        selRight={inRows ? range.right : -1}
        activeCol={r.index === sel.active.row ? sel.active.col : -1}
        wrap={wrap}
        lineH={rowH}
        stickyTop={locked ? headerH : null}
        stickyLeft={stickyLeft}
        lockSize={lockedColSize}
        editor={editing !== null && r.index === editing.row ? rowEditor : null}
        mark={syncMarkRow?.row === r.index ? (syncMarkRow.on ? 2 : 1) : 0}
      />
    );
  };

  return (
    <div
      ref={rootRef}
      className="data-grid"
      // FR-008e — a selection drag pins its pointer over the whole grid (grid.css), so crossing a header or a
      // resize edge does not flicker it.
      data-drag={panning ? 'pan' : dragging?.mode}
      data-testid={testId}
      role="grid"
      tabIndex={0}
      // Enter into Panel Body Mode lands here, on the active cell, so the arrows move it at once.
      data-panel-focus-first=""
      aria-rowcount={rows + 1}
      aria-colcount={cols}
      aria-multiselectable="true"
      aria-readonly={editable ? undefined : true}
      style={rootStyle}
      onKeyDown={onKeyDown}
      onFocus={onFocusIn}
      onMouseDown={onMouseDown}
      onMouseUp={swallowMiddle}
      onAuxClick={swallowMiddle}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenuEvent}
      onCopy={onCopyEvent}
      onCut={onCutEvent}
      onPaste={onPasteEvent}
    >
      <div ref={scrollRef} className="data-grid__scroller" data-covered-top={coveredTop} data-covered-left={coveredLeft} onScroll={onScroll}>
        <div className="data-grid__canvas" style={{ width: gutterW + totalW, height: headerH + totalH }}>
          <div className="data-grid__header" role="row" data-held="top" style={{ width: gutterW + totalW, height: headerH }}>
            <div
              className="data-grid__corner"
              data-grid-corner=""
              role="button"
              aria-label="Select all"
              title="Select all"
              style={{ width: gutterW, height: headerH }}
            />
            <div className="data-grid__header-cells" style={{ left: gutterW, width: totalW, height: headerH }}>
              {lockFirstColumn && colV.measurementsCache[0] ? colHeadOf(colV.measurementsCache[0], true) : null}
              {colItems.map((c) => colHeadOf(c, false))}
            </div>
          </div>
          <div className="data-grid__body" style={{ width: gutterW + totalW, height: totalH }}>
            <div className="data-grid__gutter" style={{ width: gutterW, height: totalH }}>
              {lockFirstRow && rowV.measurementsCache[0] ? rowHeadOf(rowV.measurementsCache[0], true) : null}
              {rowItemsWindow.map((r) => rowHeadOf(r, false))}
            </div>
            <div className="data-grid__cells" style={{ left: gutterW, width: totalW, height: totalH }}>
              {lockFirstRow && rowV.measurementsCache[0] ? rowOf(rowV.measurementsCache[0], true) : null}
              {rowItemsWindow.map((r) => rowOf(r, false))}
              {!editorInStrip ? cellEditor : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
