/**
 * What a workbook reads as (073 FR-050 – FR-053, FR-056, data-model §6; research R6).
 *
 * Runs inside the spreadsheet worker (FR-055), never on the renderer's main thread. SheetJS reads the
 * bytes with everything that could act on the content switched off:
 *
 * - `bookVBA: false` — a macro project is not even extracted, let alone run (FR-054, SC-007);
 * - `cellFormula: false` — a formula's text is not kept, and nothing is recalculated: a cell shows the
 *   value the file stored (FR-052);
 * - `cellHTML: false`, `cellStyles: false` — no rich text markup and no styles; a cell is text (FR-005,
 *   FR-053).
 *
 * SheetJS has no network code, and the worker could not fetch anything past the renderer's CSP if it
 * did. A cell shows its formatted text (`w`) where the file holds one, an ISO 8601 date for a date
 * without one, and its raw value otherwise.
 */
import * as XLSX from 'xlsx';
import { logExpected } from '@throng/core';

/**
 * 082 FR-057: the most cells one sheet may hold for the preview. Held in proportion to the cells a sheet stores, never to
 * its rows times its furthest column; a sheet past it is handed over as a count and shown as a notice. The bound holds a
 * densified hostile workbook out and leaves a real hundred-thousand-row sheet usable.
 */
export const WORKBOOK_CELL_MAX = 2_000_000;

/** One sheet, sparse: only the cells that hold text (FR-057). Row and column are zero-based. */
export interface WorkbookSheet {
  name: string;
  hidden: boolean;
  cells: Array<[row: number, col: number, value: string]>;
  /** One past the last row that holds a cell. */
  rowCount: number;
  /** One past the last column that holds a cell. */
  colCount: number;
}

/** A sheet whose cells exceed the bound, in place of its cells (FR-057, FR-058). */
export interface OverBoundSheet {
  name: string;
  hidden: boolean;
  overBound: true;
  cellCount: number;
  /** The bound the sheet exceeded, so the notice names it without importing the reader. */
  cellMax: number;
}

export type WorkbookSheetRead = WorkbookSheet | OverBoundSheet;

/** `reader` (073 FR-056, T092): the reader itself could not start or stopped, which says nothing about the file. */
export type WorkbookRefusal = 'password' | 'malformed' | 'unsupported' | 'reader';

export type WorkbookRead =
  | { ok: true; sheets: WorkbookSheetRead[] }
  | { ok: false; reason: WorkbookRefusal; detail: string };

/** The options every read uses — exported so a test can pin them (SC-007). */
export const WORKBOOK_READ_OPTIONS: XLSX.ParsingOptions = {
  type: 'array',
  dense: true,
  cellDates: true,
  cellFormula: false,
  cellHTML: false,
  cellStyles: false,
  bookVBA: false,
  WTF: false,
};

function isoDate(d: Date): string {
  const iso = d.toISOString();
  // A date with no time of day reads as a date; one with a time keeps it.
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.replace(/\.000Z$/, 'Z');
}

/** A cell's display text (FR-053). Exported for its test. */
export function cellDisplay(cell: XLSX.CellObject | undefined): string {
  if (cell === undefined || cell === null) return '';
  if (typeof cell.w === 'string') return cell.w;
  const v = cell.v;
  if (v === undefined || v === null) return '';
  if (v instanceof Date) return isoDate(v);
  return String(v);
}

function refusalOf(error: unknown): { reason: WorkbookRefusal; detail: string } {
  const detail = error instanceof Error ? error.message : String(error);
  if (/password/i.test(detail)) return { reason: 'password', detail };
  // A truncated or corrupt zip reads as "Unsupported ZIP encryption": damage, not a password.
  if (/zip encryption/i.test(detail)) return { reason: 'malformed', detail };
  if (/encrypt/i.test(detail)) return { reason: 'password', detail };
  if (/unsupported|not supported/i.test(detail)) return { reason: 'unsupported', detail };
  return { reason: 'malformed', detail };
}

/**
 * A sheet's text cells, sparse. Visits only the entries the file stored, so a stored cell in the last column costs one
 * entry, not a row of empty strings. Counting continues past the bound so the notice can name the sheet's size, but
 * nothing more is kept.
 */
function sheetCells(
  sheet: XLSX.WorkSheet | undefined,
  cellMax: number,
): { cells: Array<[number, number, string]>; rowCount: number; colCount: number; cellCount: number } {
  const none = { cells: [], rowCount: 0, colCount: 0, cellCount: 0 };
  if (sheet === undefined) return none;
  const ref = sheet['!ref'];
  if (ref === undefined) return none;
  const range = XLSX.utils.decode_range(ref);
  const data = (sheet['!data'] ?? []) as (XLSX.CellObject[] | undefined)[];
  const cells: Array<[number, number, string]> = [];
  let rowCount = 0;
  let colCount = 0;
  let cellCount = 0;
  const lastRow = Math.min(range.e.r, data.length - 1);
  for (let r = 0; r <= lastRow; r++) {
    const source = data[r];
    if (source === undefined) continue;
    source.forEach((cell, c) => {
      if (c > range.e.c) return;
      const text = cellDisplay(cell);
      if (text === '') return;
      cellCount++;
      if (cellCount <= cellMax) {
        cells.push([r, c, text]);
        if (r + 1 > rowCount) rowCount = r + 1;
        if (c + 1 > colCount) colCount = c + 1;
      }
    });
  }
  return { cells, rowCount, colCount, cellCount };
}

/**
 * Whether `bytes` open as one of the formats the Spreadsheet provider claims: a ZIP container (.xlsx, .xlsm, .xlsb,
 * .ods, .numbers), a compound file (.xls from Excel 97 on, and an encrypted workbook), an older BIFF stream (.xls before
 * Excel 97), or XML or HTML (.fods, SpreadsheetML and the HTML some programs save as .xls).
 *
 * The reader would otherwise read ANY text as CSV: the MT-05 walk-through (2026-11-21) saw a plain-text fake.xlsx drawn
 * as a one-row grid, where FR-056 calls for the "not a workbook" notice.
 */
function looksLikeWorkbook(bytes: Uint8Array): boolean {
  const at = (i: number): number => bytes[i] ?? -1;
  if (at(0) === 0x50 && at(1) === 0x4b && at(2) === 0x03 && at(3) === 0x04) return true; // PK\x03\x04
  if ([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((v, i) => at(i) === v)) return true; // compound file
  if (at(0) === 0x09 && [0x00, 0x02, 0x04].includes(at(1))) return true; // BIFF2 – BIFF4 BOF record
  let i = at(0) === 0xef && at(1) === 0xbb && at(2) === 0xbf ? 3 : 0; // UTF-8 BOM
  while (i < bytes.length && i < 1024 && [0x20, 0x09, 0x0a, 0x0d].includes(at(i))) i++;
  return at(i) === 0x3c; // '<'
}

/** Read `bytes` as a workbook. Never throws: every failure is a named refusal (FR-056). */
export function readWorkbook(bytes: ArrayBuffer, options: { cellMax?: number } = {}): WorkbookRead {
  const cellMax = options.cellMax ?? WORKBOOK_CELL_MAX;
  if (!looksLikeWorkbook(new Uint8Array(bytes))) {
    logExpected('workbook-read: read', 'a file that is not in any workbook format is refused, not read as text', 'no workbook signature');
    return { ok: false, reason: 'malformed', detail: 'The file is not in any workbook format.' };
  }
  let book: XLSX.WorkBook;
  try {
    book = XLSX.read(new Uint8Array(bytes), WORKBOOK_READ_OPTIONS);
  } catch (error) {
    logExpected('workbook-read: read', 'a protected, damaged or unsupported workbook is refused with its reason', error);
    return { ok: false, ...refusalOf(error) };
  }
  if (book.SheetNames.length === 0) return { ok: false, reason: 'malformed', detail: 'The workbook has no sheets.' };
  const props = book.Workbook?.Sheets ?? [];
  const sheets: WorkbookSheetRead[] = book.SheetNames.map((name, i) => {
    const hidden = (props[i]?.Hidden ?? 0) !== 0;
    const { cells, rowCount, colCount, cellCount } = sheetCells(book.Sheets[name], cellMax);
    if (cellCount > cellMax) return { name, hidden, overBound: true as const, cellCount, cellMax };
    return { name, hidden, cells, rowCount, colCount };
  });
  return { ok: true, sheets };
}
