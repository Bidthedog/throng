/**
 * The CSV Preview Editor's body (073 FR-030 – FR-042, FR-046; research R1, R2, R4).
 *
 * An editable grid over the CSV's ONE document. The body holds no buffer: it draws the text the chrome
 * hands it (the document's, or the disk's until the first edit), and every grid action becomes a grid
 * operation sent to main (`throng:preview:gridEdit`), which resolves it against the document's current
 * text and applies it through the editor authority — one undo step, visible in every view. What comes
 * back is the next update's text, which this body parses and draws.
 *
 * ══ WHAT MAKES IT AN EDITOR ══
 *
 * - Undo / Redo: the editor's own chords in the grid, and the menu, performed by the document's authority.
 * - Save: `editor.save` reaches the active panel's `EditorActions`, which this body registers while the
 *   run owns its document (`ownsDocument`), so the CSV Preview Editor saves exactly as an editor does.
 * - Auto Save: scheduled after each applied edit from `editor.autoSave` / `editor.autoSaveDebounceMs`,
 *   as `use-editor.ts` schedules it.
 * - Unsaved changes: while the run owns its document, the body publishes `editor-state` (the tab, project
 *   and tree dots, the project-unload prompt) and `EditorActions.isDirty` (the panel-close prompt). While an
 *   editor holds the document it publishes neither, so the document is counted once (044 FR-044).
 *
 * ══ WHAT IT DRAWS ══
 *
 * Column letters and the first record as row 1, always (FR-042). A document with an unterminated quote is
 * not drawn as a grid — one inline notice names its first bad line, with Open in Editor (FR-046).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactElement } from 'react';
import {
  cellDialogOn,
  wrapCellsOn,
  lockFirstRowOn,
  lockFirstColumnOn,
  cellDialogText,
  columnLabel,
  flattenCellText,
  isJsonContainer,
  longCellThresholdOf,
  logCaught,
  checkTyped,
  typedProblem,
  type FieldDescriptor,
  logExpected,
  parseTsv,
  type PreviewCopyFormat,
} from '@throng/core';
import {
  cellValue,
  GRID_MAX_CELLS,
  GRID_MAX_ROW_COUNT,
  parseCsv,
  recordAtLine,
  recordFieldCount,
  type CsvGridOperation,
  type CsvModel,
} from '@throng/core/csv';
import type { PreviewBodyProps } from '../../provider-view.js';
import { PreviewBodyBanner } from '../../preview-banner-slot.js';
import { previewPanelTypeLabel, SHIPPED_PREVIEW_PROVIDERS, textFingerprint } from '@throng/core';
import { DataGrid, GRID_DEFAULT_COLUMN_WIDTH, GRID_MAX_COLUMN_WIDTH, GRID_MIN_COLUMN_WIDTH, type DataGridHandle, type GridMenuTarget } from '../../../grid/data-grid.js';
import { rangeOf, type GridRange, type GridSelection } from '../../../grid/grid-selection.js';
import { useCsvScrollSync } from './use-csv-scroll-sync.js';
import { csvGridMenu, type InsertManyKind } from './csv-menu.js';
import { useSyncMarkFrom } from '../../sync-mark-store.js';
import { useGridGoTo } from '../../../grid/use-grid-go-to.js';
import { useFilePlaces } from '../../../grid/use-file-places.js';
import { copyGridRange } from '../../../grid/grid-copy.js';
import { registerGridPrintSource, type GridPrintSource } from '../../../grid/grid-print.js';
import { CellDialog } from '../../../grid/cell-dialog.js';
import { GridNumberPrompt } from '../../../grid/grid-number-prompt.js';
import { copiedBlockFor, hasCopiedBlock, recordCopy, type CopiedBlock } from '../../../grid/copied-block.js';
import { createGridWorker } from '../../../grid/worker-factory.js';
import { useAppSettings, useKeybindings } from '../../../config/config-store.js';
import { useContextMenu } from '../../../context-menu-provider.js';
import { usePreviewState } from '../../preview-store.js';
import { registerEditorActions, unregisterEditorActions } from '../../../editor/editor-actions.js';
import { removeEditorState, setEditorState } from '../../../editor/editor-state.js';
import { reportSaveError } from '../../../editor/save-error-notice.js';
import { useGridColumnWidths, useProjectIdForRoot } from './column-widths.js';
import { WidthSteps, type WidthOp } from './width-steps.js';
import { registerCsvGridCommands, unregisterCsvGridCommands } from '../../../grid/grid-commands.js';
import type { CsvParseReply } from './csv-parse-handler.js';
import { Spinner } from '../../../common/loading.js';
import '../../../grid/grid.css';
import '../../loading-placeholder.css';

/** Research R4 — below this many characters a parse is cheaper in-thread than a worker round trip. */
export const CSV_WORKER_THRESHOLD = 512 * 1024;

type Parsed = { text: string; model: CsvModel };

/** The grid model of `text`: in-thread below the threshold, else in the worker, keeping the last one shown. */
function useCsvModel(text: string): Parsed | null {
  const [parsed, setParsed] = useState<Parsed | null>(() =>
    text.length < CSV_WORKER_THRESHOLD ? { text, model: parseCsv(text) } : null,
  );
  const seq = useRef(0);
  useEffect(() => {
    const id = ++seq.current;
    if (text.length < CSV_WORKER_THRESHOLD) {
      setParsed((prev) => (prev?.text === text ? prev : { text, model: parseCsv(text) }));
      return;
    }
    let worker: ReturnType<typeof createGridWorker> | null = null;
    try {
      worker = createGridWorker('csv');
    } catch (error) {
      // No worker (a failed chunk): parse here rather than show nothing (FR-072 traces it).
      logCaught('csv-body: start the parse worker', error);
      setParsed({ text, model: parseCsv(text) });
      return;
    }
    worker.onmessage = (event: MessageEvent<CsvParseReply>) => {
      const reply = event.data;
      if (reply.id !== id || seq.current !== id) return;
      if (reply.ok) setParsed({ text, model: reply.model });
      else {
        logExpected('csv-body: parse in the worker', 'the worker could not parse the text, so it is parsed here instead', new Error(reply.error));
        setParsed({ text, model: parseCsv(text) });
      }
      worker?.terminate();
    };
    worker.onerror = (event) => {
      logCaught('csv-body: parse worker failed', event);
      if (seq.current === id) setParsed({ text, model: parseCsv(text) });
      worker?.terminate();
    };
    worker.postMessage({ id, text });
    return () => worker?.terminate();
  }, [text]);
  return parsed;
}


/**
 * T8 — why `text` is no count of rows or columns to insert, as Preferences' number fields name it; `null` when it is
 * one. The bound is the most one insert may name (GRID_MAX_ROW_COUNT), which main's validation enforces too.
 */
function insertCountField(noun: 'Rows' | 'Columns'): FieldDescriptor {
  return { key: 'grid.insertCount', label: noun, description: `${noun} to insert`, group: 'CSV grid', control: 'number', min: 1, max: GRID_MAX_ROW_COUNT };
}

/** Typed text is read as a number by the one parser for what a user types (040 FR-028): core's `typedProblem`. */
function insertCountProblem(text: string, noun: 'Rows' | 'Columns'): string | null {
  return typedProblem(text, insertCountField(noun));
}

/**
 * 081 FR-088 (#791) — `range` without the entry column: the clipboard holds the file's columns only. Null when the
 * range lies wholly in the entry column, which holds nothing to copy.
 */
function dataColumnsOf(range: GridRange, colCount: number): GridRange | null {
  const last = Math.max(1, colCount) - 1;
  return range.left > last ? null : { ...range, right: Math.min(range.right, last) };
}

type GridEditAnswer =Awaited<ReturnType<NonNullable<NonNullable<NonNullable<Window['throng']>['preview']>['gridEdit']>>>;

/** 074 FR-104 — the CSV provider's panel type label, as the panel title shows it ("CSV Preview"). */
const CSV_PREVIEW_LABEL = previewPanelTypeLabel(SHIPPED_PREVIEW_PROVIDERS.get('csv') ?? { displayName: 'CSV' });

export function CsvBody(props: PreviewBodyProps): ReactElement {
  const { panelId, content, filePath, projectRoot, providerSettings, cellDialogChoice, wrapChoice, lockFirstRowChoice, lockFirstColumnChoice, registerGoTo, navigationSeq, syncLine, syncEcho, syncCaret, onTopLineChange, onTopLineRead, onLineClick, syncMark: syncMarkProp, syncMarkSource, onDrawn, onViewStateCapture, onOpenInEditor, onCopyCapped, gridToggles, zoom = 1 } = props;
  const text = content.kind === 'text' ? content.text : '';
  const parsed = useCsvModel(text);
  const run = usePreviewState(panelId);
  const ownsDocument = run?.ownsDocument === true;
  const dirty = run?.dirty === true;
  const settings = useAppSettings();
  const keybindings = useKeybindings();
  const { openMenu } = useContextMenu();
  const gridRef = useRef<DataGridHandle | null>(null);
  const [fault, setFault] = useState<number | null>(null);
  // #769 — Column Width… asks once and gives the width to every column in `cols`.
  const [widthPrompt, setWidthPrompt] = useState<{ cols: readonly number[]; value: string } | null>(null);
  const [insertPrompt, setInsertPrompt] = useState<{ kind: InsertManyKind; at: number; value: string } | null>(null);
  const { widths, setWidth, resetWidth, replaceWidths } = useGridColumnWidths(projectRoot, filePath);
  // 082 FR-066 — widths follow their columns through insert, delete, undo and redo.
  const widthSteps = useRef(new WidthSteps());
  const widthsNow = useRef(widths);
  widthsNow.current = widths;
  // The project dot and the unload prompt count an unsaved document by its project (006 US8).
  const ownerProjectId = useProjectIdForRoot(projectRoot);

  const model = parsed?.model ?? null;
  const modelText = parsed?.text ?? '';
  /*
   * 082 FR-065 — the grid shows `modelText`, and an edit names a row and a column of THAT reading. While the file's
   * newer text is still being parsed the two differ, and the same row and column can be another record in the file, so
   * an edit made now is refused with one notice.
   */
  const gridIsCurrent = parsed !== null && parsed.text === text;
  const [staleRefused, setStaleRefused] = useState(false);
  // The notice goes once the text the grid shows changes: the edit can then be made again against it.
  useEffect(() => {
    setStaleRefused(false);
  }, [modelText]);
  const malformedLine = model?.fault?.line ?? fault;
  // 073 FR-072 (T083) — the grid refused over a document it cannot parse without loss (FR-046) leaves a record, once
  // per file and line.
  useEffect(() => {
    if (malformedLine !== null) logExpected('csv-body: show the grid', `refused, the CSV cannot be parsed without loss from line ${malformedLine}: ${filePath}`);
  }, [malformedLine, filePath]);
  const rowCount = model?.records ?? 0;
  const colCount = model?.width ?? 0;

  const getCell = useCallback(
    (row: number, col: number): string => (model === null ? '' : cellValue(model, modelText, row, col)),
    [model, modelText],
  );

  // 075 FR-075b — what Print… prints: every row, read when it runs. With Lock first row on, the first row is the
  // table's header, repeated on every page.
  const printRead = useRef<() => GridPrintSource>(() => ({ rowCount: 0, colCount: 0, cell: () => '', header: null, width: () => undefined }));
  const headerRow = lockFirstRowOn(lockFirstRowChoice, providerSettings.lockFirstRow);
  printRead.current = () => {
    const skip = headerRow && rowCount > 0 ? 1 : 0;
    return {
      rowCount: rowCount - skip,
      colCount,
      cell: (row, col) => getCell(row + skip, col),
      header: skip === 1 ? Array.from({ length: colCount }, (_, c) => getCell(0, c)) : null,
      width: (col) => widths[col],
    };
  };
  const [printRoot, printRootRef] = useState<HTMLDivElement | null>(null);
  useEffect(() => (printRoot === null ? undefined : registerGridPrintSource(printRoot, () => printRead.current())), [printRoot]);

  // data-model §13 — every draw reports exactly one of onDrawn / onBodyFailure.
  const onDrawnRef = useRef(onDrawn);
  onDrawnRef.current = onDrawn;
  useEffect(() => {
    if (parsed !== null) onDrawnRef.current(filePath);
  }, [parsed, filePath]);

  // FR-008d — the selection and scroll belong to the file: a move to another CSV shows its own, A1 on a first visit.
  useFilePlaces(gridRef, filePath, navigationSeq, parsed !== null && parsed.text === text);

  // FR-025 — the place is the grid's scroll, kept across updates by the grid itself; this captures it for
  // the chrome's history entries.
  useEffect(() => {
    onViewStateCapture(() => gridRef.current?.getScroll() ?? null);
  }, [onViewStateCapture]);

  useEffect(() => {
    if (model !== null && model.fault === null) setFault(null);
  }, [model]);

  /* ── Edits ───────────────────────────────────────────────────────────────────────────────────── */

  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // `target` is a Save As location (FR-035a); without one the document is saved where it is.
  const writeDocument = useCallback(
    async (target?: string): Promise<boolean> => {
      const gridSave = window.throng?.preview?.gridSave;
      const answer = await (target === undefined ? gridSave?.(panelId) : gridSave?.(panelId, target));
      if (answer === undefined) return false;
      if (!answer.ok) {
        logExpected('csv-body: save', `the save was refused (${answer.reason}): ${answer.error}`, new Error(answer.reason));
        // A CSV preview's document always belongs to a project.
        reportSaveError(answer, 'project');
        return false;
      }
      return true;
    },
    [panelId],
  );
  const save = useCallback((): Promise<boolean> => writeDocument(), [writeDocument]);

  // FR-035a — Save As asks with the editor's own dialog (`use-editor.ts` `chooseLocation`), then writes through
  // the same one save path; main re-points the preview, which follows the file at its new path.
  const filePathRef = useRef(filePath);
  filePathRef.current = filePath;
  const projectRootRef = useRef(projectRoot);
  projectRootRef.current = projectRoot;
  const saveAs = useCallback(async (): Promise<boolean> => {
    const current = filePathRef.current;
    const cut = Math.max(current.lastIndexOf('/'), current.lastIndexOf('\\'));
    const chosen = await window.throng?.editor?.chooseSavePath?.({
      defaultDir: cut > 0 ? current.slice(0, cut) : projectRootRef.current,
      defaultName: current.slice(cut + 1),
    });
    if (chosen === undefined || chosen === null) return false;
    return writeDocument(chosen);
  }, [writeDocument]);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const shownText = useRef(modelText);
  shownText.current = modelText;
  const gridIsCurrentRef = useRef(gridIsCurrent);
  gridIsCurrentRef.current = gridIsCurrent;
  /** Ask main to apply `operation`; resolves `true` when it did. */
  const send = useCallback(
    async (operation: CsvGridOperation): Promise<boolean> => {
      const gridEdit = window.throng?.preview?.gridEdit;
      if (gridEdit === undefined) return false;
      if (!gridIsCurrentRef.current) {
        setStaleRefused(true);
        return false;
      }
      const widthOp: WidthOp | null =
        operation.kind === 'insertColumn'
          ? { kind: 'insert', at: operation.at, count: operation.count ?? 1 }
          : operation.kind === 'deleteColumns'
            ? { kind: 'delete', from: operation.from, count: operation.count }
            : null;
      const textBefore = textNow.current;
      const widthsAfter = widthOp === null ? null : widthSteps.current.record(textBefore, widthOp, widthsNow.current);
      let answer: GridEditAnswer;
      try {
        // 082 FR-065: main applies the edit only to the text the grid is showing.
        answer = await gridEdit({ panelId, filePath, operation, textFingerprint: textFingerprint(shownText.current) });
      } catch (error) {
        if (widthOp !== null) widthSteps.current.discard(textBefore);
        logCaught('csv-body: grid edit', error);
        return false;
      }
      if (widthOp !== null && !answer.ok) widthSteps.current.discard(textBefore);
      if (widthsAfter !== null && answer.ok) replaceWidths(widthsAfter);
      if (!answer.ok) {
        if (answer.reason === 'stale') setStaleRefused(true);
        else if (answer.reason === 'malformed') setFault(answer.line);
        else logExpected('csv-body: grid edit', `main refused the edit (${answer.reason})`, new Error(answer.reason));
        return false;
      }
      // Auto Save, exactly as an editor schedules it (use-editor.ts).
      const editor = settingsRef.current.editor;
      if (editor.autoSave && answer.dirty) {
        if (autoSaveTimer.current !== null) clearTimeout(autoSaveTimer.current);
        autoSaveTimer.current = setTimeout(() => void save(), editor.autoSaveDebounceMs);
      }
      return true;
    },
    [panelId, filePath, save, replaceWidths],
  );
  useEffect(
    () => () => {
      if (autoSaveTimer.current !== null) clearTimeout(autoSaveTimer.current);
    },
    [],
  );

  const setCells = useCallback(
    (cells: { row: number; col: number; value: string }[]) => {
      if (cells.length > 0) void send({ kind: 'setCells', cells });
    },
    [send],
  );

  const clearRange = useCallback(
    /** Empties the range's cells; `false` when every one was empty already, so nothing was sent. */
    (range: GridRange): boolean => {
      const cells: { row: number; col: number; value: string }[] = [];
      if (model === null) return false;
      for (let r = range.top; r <= Math.min(range.bottom, rowCount - 1); r++) {
        const reach = Math.min(range.right, recordFieldCount(model, r) - 1);
        for (let c = range.left; c <= reach; c++) if (getCell(r, c) !== '') cells.push({ row: r, col: c, value: '' });
      }
      setCells(cells);
      return cells.length > 0;
    },
    [getCell, model, rowCount, setCells],
  );

  const paste = useCallback(
    (pasted: string, at: { row: number; col: number }, range?: GridRange) => {
      // Pasting nothing changes nothing, as in Excel: an empty clipboard blanked the cell (MT walk-through, 2026-11-21).
      if (pasted === '') return;
      const rows = parseTsv(pasted);
      const cells: { row: number; col: number; value: string }[] = [];
      const single = rows.length === 1 && rows[0]?.length === 1 ? (rows[0][0] as string) : null;
      if (single !== null && range !== undefined && (range.bottom > range.top || range.right > range.left)) {
        // FR-037f: one value onto a selection of several cells fills every one of them (bounded like a paste).
        const width = range.right - range.left + 1;
        const lastRow = Math.min(range.bottom, range.top + Math.max(1, Math.floor(GRID_MAX_CELLS / width)) - 1);
        for (let r = range.top; r <= lastRow; r++) {
          for (let c = range.left; c <= range.right; c++) cells.push({ row: r, col: c, value: single });
        }
      } else {
        const total = rows.reduce((n, row) => n + row.length, 0);
        // Main refuses a paste past the cell bound: say so here rather than send what changes nothing.
        if (total > GRID_MAX_CELLS) {
          onCopyCapped?.(0, total, GRID_MAX_CELLS, 'paste');
          return;
        }
        rows.forEach((row, r) => row.forEach((value, c) => cells.push({ row: at.row + r, col: at.col + c, value })));
      }
      setCells(cells);
    },
    [setCells, onCopyCapped],
  );

  /** The menu's Paste: reads the clipboard and lands it at the selection's top-left, as the chord does (FR-037f). */
  const pasteFromMenu = useCallback(() => {
    const grid = gridRef.current;
    void window.throng?.clipboard
      ?.paste()
      .then((clip) => {
        const range = grid?.selectedRange() ?? { top: 0, left: 0, bottom: 0, right: 0 };
        paste(clip.text, { row: range.top, col: range.left }, range);
      })
      .catch((error: unknown) => logCaught('csv-body: paste from the menu', error));
  }, [paste]);

  const copyFormat = settings.editor.previews.copyFormat;
  // FR-038a — what a copy or cut held, when it was whole rows or whole columns, for Insert Copied Rows / Columns.
  const copy = useCallback(
    (selected: GridRange, format: PreviewCopyFormat = copyFormat) => {
      const sel = gridRef.current?.getSelection();
      const range = dataColumnsOf(selected, colCount);
      if (range === null) return;
      void copyGridRange(range, getCell, format, (copied, selected) => onCopyCapped?.(copied, selected, GRID_MAX_CELLS, 'copy')).then((ok) => {
        if (ok && sel !== undefined) recordCopy(sel, range, rowCount, getCell);
      });
    },
    [colCount, copyFormat, getCell, onCopyCapped, rowCount],
  );

  /*
   * FR-037i — Esc straight after a Cut undoes it, once. The mark is armed with the text the document held before the
   * cut; the first different text to arrive is what the cut produced, and Esc undoes only while the document still
   * holds exactly that — any later change, from this grid or a text editor on the file, leaves it unequal.
   */
  const cutMark = useRef<{ before: string; after: string | null } | null>(null);
  const textNow = useRef(text);
  textNow.current = text;
  // FR-066: the file's text coming back to one a column edit held (undo, redo) brings that edit's widths back with it.
  useEffect(() => {
    const restored = widthSteps.current.observe(text, widthsNow.current);
    if (restored !== null) replaceWidths(restored);
  }, [text, replaceWidths]);
  useEffect(() => {
    const mark = cutMark.current;
    if (mark === null) return;
    if (mark.after === null) {
      if (text !== mark.before) mark.after = text;
      return;
    }
    // T087 — any change after the cut's own disarms it, even an undo and a redo that bring the cut's text back.
    if (text !== mark.after) cutMark.current = null;
  }, [text]);
  const escapeCut = useCallback((): boolean => {
    const mark = cutMark.current;
    cutMark.current = null;
    if (mark === null || mark.after === null || mark.after !== textNow.current) return false;
    void window.throng?.preview?.gridUndo?.(panelId);
    return true;
  }, [panelId]);

  const cut = useCallback(
    (sel: GridSelection, selected: GridRange) => {
      // FR-088 — the entry column holds nothing to cut.
      const range = dataColumnsOf(selected, colCount);
      if (range === null) return;
      // FR-024 (T082) — a cut past the cell bound copies what it can and removes nothing: never cells the clipboard lacks.
      let capped = false;
      void copyGridRange(range, getCell, copyFormat, (copied, selected) => {
        capped = true;
        onCopyCapped?.(copied, selected, GRID_MAX_CELLS, 'cut');
      }).then((ok) => {
        if (!ok || capped) return;
        const before = textNow.current;
        // Recorded before the rows go: the record holds the values the cut took.
        recordCopy(sel, range, rowCount, getCell);
        // T103 — armed only when the cut changed the document: otherwise the next edit, whatever made it, would be
        // taken for the cut's and undone by Esc. A row cut is armed before main answers (its text may arrive first)
        // and disarmed if main refused it.
        if (sel.rows === true) {
          // 081 FR-082 — the entry row alone holds no record to remove.
          if (range.top >= rowCount) return;
          const mark = { before, after: null };
          cutMark.current = mark;
          void send({ kind: 'deleteRows', from: range.top, count: Math.min(range.bottom, rowCount - 1) - range.top + 1 }).then((applied) => {
            if (!applied && cutMark.current === mark) cutMark.current = null;
          });
        } else {
          cutMark.current = clearRange(range) ? { before, after: null } : null;
        }
      });
    },
    [clearRange, colCount, copyFormat, getCell, onCopyCapped, rowCount, send],
  );

  const history = useCallback(
    (step: 'undo' | 'redo') => void (step === 'undo' ? window.throng?.preview?.gridUndo?.(panelId) : window.throng?.preview?.gridRedo?.(panelId)),
    [panelId],
  );

  const activeCell = useCallback(() => gridRef.current?.getSelection().active ?? { row: 0, col: 0 }, []);
  const insertRows = useCallback(
    (at: number, values?: string[][]) =>
      void send(
        values === undefined
          ? { kind: 'insertRows', at: Math.min(at, rowCount), count: 1 }
          : { kind: 'insertRows', at: Math.min(at, rowCount), count: values.length, values },
      ),
    [send, rowCount],
  );
  const insertColumn = useCallback(
    (at: number, columns?: string[][]) =>
      void send(columns === undefined ? { kind: 'insertColumn', at } : { kind: 'insertColumn', at, count: columns.length, columns }),
    [send],
  );

  // T8 — Insert Rows Above… and the rest ask how many, then insert that many as one operation (one undo step).
  const askInsertMany = useCallback((kind: InsertManyKind, at: number) => setInsertPrompt({ kind, at, value: '1' }), []);
  const insertMany = useCallback(
    (kind: InsertManyKind, at: number, count: number) =>
      void send(
        kind === 'rowsAbove' || kind === 'rowsBelow'
          ? { kind: 'insertRows', at: Math.min(at, rowCount), count }
          : { kind: 'insertColumn', at, count },
      ),
    [send, rowCount],
  );

  // T4 — Delete Row / Delete Column remove whole records or whole fields; each is one operation, so one undo step.
  const deleteRows = useCallback(
    (range: GridRange) => {
      const last = Math.min(range.bottom, rowCount - 1);
      if (last >= range.top) void send({ kind: 'deleteRows', from: range.top, count: last - range.top + 1 });
    },
    [send, rowCount],
  );
  const deleteColumns = useCallback(
    (range: GridRange) => {
      const last = Math.min(range.right, colCount - 1);
      // A CSV keeps at least one column: the menu draws this disabled, and the command does nothing.
      if (range.left === 0 && last >= colCount - 1) return;
      if (last >= range.left) void send({ kind: 'deleteColumns', from: range.left, count: last - range.left + 1 });
    },
    [send, colCount],
  );

  // FR-038 — the bindable commands act on the active cell of this panel; T4's deletes on the rows or columns the
  // selection spans.
  const selectedRange = useCallback((): GridRange | null => {
    const sel = gridRef.current?.getSelection();
    return sel === undefined ? null : rangeOf(sel, colCount);
  }, [colCount]);
  useEffect(() => {
    registerCsvGridCommands(panelId, {
      insertRowAbove: () => insertRows(activeCell().row),
      insertRowBelow: () => insertRows(activeCell().row + 1),
      insertColumnLeft: () => insertColumn(activeCell().col),
      insertColumnRight: () => insertColumn(activeCell().col + 1),
      insertRowsAbove: () => askInsertMany('rowsAbove', activeCell().row),
      insertRowsBelow: () => askInsertMany('rowsBelow', activeCell().row + 1),
      insertColumnsLeft: () => askInsertMany('columnsLeft', activeCell().col),
      insertColumnsRight: () => askInsertMany('columnsRight', activeCell().col + 1),
      deleteRows: () => {
        const range = selectedRange();
        if (range !== null) deleteRows(range);
      },
      deleteColumns: () => {
        const range = selectedRange();
        if (range !== null) deleteColumns(range);
      },
    });
    return () => unregisterCsvGridCommands(panelId);
  }, [panelId, insertRows, insertColumn, activeCell, askInsertMany, deleteRows, deleteColumns, selectedRange]);

  /* ── The document's unsaved state, counted once (FR-033, 044 FR-044) ─────────────────────────── */

  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const ownsRef = useRef(ownsDocument);
  ownsRef.current = ownsDocument;
  // Registered always, so Ctrl+S saves the document whichever document it is; but the panel-close prompt
  // (isDirty) asks only while this panel holds the document alone — an editor showing it still has it.
  useEffect(() => {
    registerEditorActions(panelId, {
      save,
      saveAs,
      saveForClose: save,
      isDirty: () => ownsRef.current && dirtyRef.current,
      openFile: async () => {},
      revert: () => {},
      reloadFromDisk: async () => false,
    });
    return () => unregisterEditorActions(panelId);
  }, [panelId, save, saveAs]);
  useEffect(() => {
    if (!ownsDocument) return;
    return () => removeEditorState(panelId);
  }, [ownsDocument, panelId]);
  useEffect(() => {
    if (!ownsDocument) return;
    const name = filePath.slice(Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\')) + 1);
    setEditorState(panelId, {
      panelId,
      filePath,
      // FR-033 (T090) — named as the panel title names it (074 FR-104), so the unsaved-changes prompt matches the tab.
      displayName: `${name} - ${CSV_PREVIEW_LABEL}`,
      ownerRoot: projectRoot,
      ownerKind: 'project',
      dirty,
      fileMissing: false,
      unloadable: false,
      openPending: false,
      preview: true,
      ...(ownerProjectId !== undefined ? { ownerProjectId } : {}),
    });
  }, [ownsDocument, panelId, filePath, projectRoot, dirty, ownerProjectId]);

  /* ── The cell dialog (FR-036a, FR-036b, FR-060a) ─────────────────────────────────────────────── */

  // Offered by the panel's own choice (its status-bar toggle), else by the setting. Off means NO dialog at all:
  // no routing of long cells and no menu item.
  const cellDialogAvailable = cellDialogOn(cellDialogChoice, providerSettings.editLongCellsInDialog);
  const longCellThreshold = longCellThresholdOf(providerSettings.longCellThreshold);
  const [cellDialog, setCellDialog] = useState<{ row: number; col: number; initial: string } | null>(null);

  const openCellDialog = useCallback(
    (row: number, col: number): void => {
      setCellDialog({ row, col, initial: cellDialogText(getCell(row, col)) });
    },
    [getCell],
  );
  // The dialog hands the keyboard back to the grid itself, once it has unmounted (`returnFocus`).
  const closeCellDialog = useCallback((): void => {
    setCellDialog(null);
  }, []);
  const focusGrid = useCallback((): void => gridRef.current?.focus(), []);
  // Saving writes the flattened text as one edit (one undo step); text unchanged from what the dialog opened with
  // writes nothing.
  const saveCellDialog = (text: string): void => {
    const open = cellDialog;
    closeCellDialog();
    if (open === null || text === open.initial) return;
    setCells([{ row: open.row, col: open.col, value: flattenCellText(text) }]);
  };

  // FR-043a — Ctrl+G and the menus' Go to Row… open the shared Go to dialog for rows.
  // 073 FR-033c — scroll in step with the linked text editor, as a Markdown preview does.
  const gridSync = useCsvScrollSync(gridRef, parsed, { syncLine, syncEcho, syncCaret, onTopLineChange, onTopLineRead });
  const syncMark = useSyncMarkFrom(syncMarkSource, syncMarkProp);
  const markedRow = useMemo(
    () => {
      const starts = syncMark === null ? null : gridSync.starts();
      return syncMark === null || starts === null ? null : { row: recordAtLine(starts, syncMark.line), on: syncMark.on };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `parsed` stands for the starts it keys
    [syncMark, parsed, gridSync.starts],
  );
  // A plain click on a row: a press and release on one cell or row number. A drag over several sends its click to
  // neither, and Shift or Ctrl (Cmd) extends a selection or follows a link.
  const onRowClick = (e: ReactMouseEvent<HTMLDivElement>): void => {
    if (onLineClick === undefined || syncLine === null || syncLine === undefined) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).tagName === 'TEXTAREA') return;
    const row = (e.target as HTMLElement).closest('[data-grid-cell], [data-grid-rowheader]')?.getAttribute('data-row');
    const line = row === null || row === undefined ? undefined : gridSync.starts()?.[Number(row)];
    if (line !== undefined && Number(row) < rowCount) onLineClick(line);
  };
  const goTo = useGridGoTo(panelId, gridRef, rowCount, registerGoTo);

  /* ── Menus (contracts/grid-ui.md) ────────────────────────────────────────────────────────────── */

  const buildMenu = useCallback(
    (target: GridMenuTarget, point: { x: number; y: number }, copied: CopiedBlock | null) => {
      const grid = gridRef.current;
      if (grid === null) return;
      const sel = grid.getSelection();
      const range = rangeOf(sel, colCount);
      const items = csvGridMenu({
        target,
        copyFormat,
        sel,
        range,
        rowCount,
        colCount,
        copied,
        keybindings,
        cellDialogAvailable,
        ...(gridToggles !== undefined ? { toggles: gridToggles } : {}),
        actions: {
          insertRows,
          insertColumn,
          askInsertMany,
          clearRange: (r) => void clearRange(r),
          cut,
          copy,
          paste: pasteFromMenu,
          selectAll: () => grid.selectAll(),
          selectRows: () => grid.selectRows(),
          selectColumns: () => grid.selectColumns(),
          history,
          goToRow: goTo.open,
          deleteRows,
          deleteColumns,
          columnWidth: (cols) => setWidthPrompt({ cols, value: String(widths[cols[0] ?? 0] ?? GRID_DEFAULT_COLUMN_WIDTH) }),
          resetWidth: (cols) => cols.forEach(resetWidth),
          fitColumns: (cols) => grid.fitColumns(cols),
          openCellDialog,
        },
      });
      openMenu(point.x, point.y, items);
    },
    [askInsertMany, cellDialogAvailable, goTo.open, clearRange, colCount, copy, copyFormat, cut, deleteColumns, deleteRows, gridToggles, history, insertColumn, insertRows, keybindings, openCellDialog, openMenu, pasteFromMenu, resetWidth, rowCount, widths],
  );

  // FR-038a — a header menu adds Insert Copied Rows / Columns while whole rows / columns are what the clipboard
  // still holds. The clipboard is read as the menu opens, as Paste reads it; every other menu opens at once.
  const onContextMenu = useCallback(
    (target: GridMenuTarget, point: { x: number; y: number }) => {
      const kind = target.kind === 'row' ? 'rows' : target.kind === 'column' ? 'columns' : null;
      const readClipboard = window.throng?.clipboard?.paste;
      if (kind === null || !hasCopiedBlock(kind) || readClipboard === undefined) {
        buildMenu(target, point, null);
        return;
      }
      void readClipboard()
        .then((clip) => buildMenu(target, point, copiedBlockFor(kind, clip.text)))
        .catch((error: unknown) => {
          logCaught('csv-body: read the clipboard for the menu', error);
          buildMenu(target, point, null);
        });
    },
    [buildMenu],
  );

  const submitWidth = (): void => {
    if (widthPrompt === null) return;
    const n = Number(widthPrompt.value);
    if (Number.isFinite(n)) {
      const width = Math.min(GRID_MAX_COLUMN_WIDTH, Math.max(GRID_MIN_COLUMN_WIDTH, Math.round(n)));
      for (const col of widthPrompt.cols) setWidth(col, width);
    }
    setWidthPrompt(null);
    gridRef.current?.focus();
  };

  const insertNoun = insertPrompt === null ? 'Rows' : insertPrompt.kind.startsWith('rows') ? 'Rows' : 'Columns';
  const insertProblem = insertPrompt === null ? null : insertCountProblem(insertPrompt.value, insertNoun);
  const submitInsert = (): void => {
    const open = insertPrompt;
    const check = open === null ? null : checkTyped(open.value, insertCountField(insertNoun));
    const n = check?.ok ? check.value : null;
    setInsertPrompt(null);
    if (open !== null && n !== null) insertMany(open.kind, open.at, n);
    gridRef.current?.focus();
  };
  const cancelInsert = (): void => {
    setInsertPrompt(null);
    gridRef.current?.focus();
  };

  if (malformedLine !== null) {
    // #779 — in the panel's banner slot; the body under it stays empty, as no grid can be drawn without loss.
    return (
      <PreviewBodyBanner
        panelId={panelId}
        testId={`csv-malformed-${panelId}`}
        headline={`This CSV has a quote that never closes, starting on line ${malformedLine}. It cannot be shown as a grid without losing data.`}
        actions={onOpenInEditor !== undefined ? [{ label: 'Open in Editor', type: 'confirm', onClick: onOpenInEditor }] : []}
        copyable
      />
    );
  }

  if (parsed === null) {
    // 075 FR-043a — the placeholder everything in a preview shows while it loads, until the worker's first parse lands.
    // (Nothing to print yet: the print source registers on the grid body below.)
    return (
      <div className="preview-loading preview-loading--block" data-testid={`csv-loading-${panelId}`} aria-busy="true">
        <Spinner label="Loading CSV" />
        <span>Loading CSV…</span>
      </div>
    );
  }

  return (
    <div className="preview-grid-body" data-testid={`csv-body-${panelId}`} ref={printRootRef} onClick={onRowClick}>
      <DataGrid
        longCellThreshold={cellDialogAvailable ? longCellThreshold : undefined}
        multiLineInDialog={providerSettings.multiLineCellsInDialog !== false}
        onEditInDialog={openCellDialog}
        wrap={wrapCellsOn(wrapChoice, providerSettings.wrapCells)}
        lockFirstRow={lockFirstRowOn(lockFirstRowChoice, providerSettings.lockFirstRow)}
        lockFirstColumn={lockFirstColumnOn(lockFirstColumnChoice, providerSettings.lockFirstColumn)}
        ref={gridRef}
        testId={`csv-grid-${panelId}`}
        rowCount={rowCount}
        // 081 FR-080 — one empty row to type into after the last record; the document gains it only when a value is
        // written there (setCells at row `rowCount`, padded to the file's width by csvSetCells).
        entryRow
        // 081 FR-085 (#791) — one empty column to type into after the last; a value written there widens every record
        // of the file's width by one field (csvSetCells), as one undo step.
        entryColumn
        colCount={colCount}
        getCell={getCell}
        editable
        columnWidths={widths}
        onColumnWidthChange={setWidth}
        zoom={zoom}
        onCommitEdit={(row, col, value) => setCells([{ row, col, value }])}
        onClear={clearRange}
        onCopy={(_sel, range) => copy(range)}
        onCut={cut}
        onPaste={paste}
        onHistory={history}
        onEscape={escapeCut}
        onContextMenu={onContextMenu}
        onScrollChange={gridSync.schedule}
        syncMarkRow={markedRow}
      />
      {goTo.dialog}
      {staleRefused ? (
        // FR-065: one notice for however many edits were refused while the grid caught up.
        <PreviewBodyBanner
          panelId={panelId}
          testId={`csv-stale-${panelId}`}
          tone="warning"
          headline="This file changed, and the grid is still catching up, so that edit was not applied. Make it again in a moment."
          actions={[]}
        />
      ) : null}
      {cellDialog !== null ? (
        <CellDialog
          panelId={panelId}
          returnFocus={focusGrid}
          cellLabel={`${columnLabel(cellDialog.col)}${cellDialog.row + 1}`}
          initial={cellDialog.initial}
          json={isJsonContainer(cellDialog.initial)}
          onSave={saveCellDialog}
          onCancel={closeCellDialog}
        />
      ) : null}
      {widthPrompt !== null ? (
        <GridNumberPrompt
          panelId={panelId}
          testId={`csv-width-${panelId}`}
          label="Column width (pixels)"
          min={GRID_MIN_COLUMN_WIDTH}
          max={GRID_MAX_COLUMN_WIDTH}
          value={widthPrompt.value}
          submitLabel="Set Width"
          onChange={(value) => setWidthPrompt({ cols: widthPrompt.cols, value })}
          onSubmit={submitWidth}
          onCancel={() => setWidthPrompt(null)}
        />
      ) : null}
      {insertPrompt !== null ? (
        <GridNumberPrompt
          panelId={panelId}
          testId={`csv-insert-${panelId}`}
          type="text"
          label={`${insertNoun} to insert`}
          value={insertPrompt.value}
          submitLabel="Insert"
          problem={insertProblem}
          onChange={(value) => setInsertPrompt({ ...insertPrompt, value })}
          onSubmit={submitInsert}
          onCancel={cancelInsert}
        />
      ) : null}
    </div>
  );
}
