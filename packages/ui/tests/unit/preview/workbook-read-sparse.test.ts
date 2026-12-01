import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { readWorkbook, WORKBOOK_CELL_MAX } from '../../../src/renderer/preview/providers/spreadsheet/workbook-read.js';

/**
 * 082 FR-057, FR-058, SC-024 — a workbook is held in proportion to the cells its sheets store, never to rows times the
 * furthest column, and a sheet past the cell bound is handed over as a count, not as cells.
 *
 * Layer: unit — `readWorkbook` over workbooks written with the same library, so each is a real file image.
 */
function workbook(cells: Record<string, string | number>, ref: string): ArrayBuffer {
  const sheet: XLSX.WorkSheet = {};
  for (const [address, value] of Object.entries(cells)) {
    sheet[address] = typeof value === 'number' ? { t: 'n', v: value } : { t: 's', v: value };
  }
  sheet['!ref'] = ref;
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Wide');
  return XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
}

describe('a sparse wide workbook (FR-057, FR-058)', () => {
  it('reads as the cells it stores, with its row and column counts', () => {
    const result = readWorkbook(workbook({ A1: 'first', XFD3: 'far', C50: 7 }, 'A1:XFD50'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const sheet = result.sheets[0]!;
    if ('overBound' in sheet) throw new Error('the sheet is within the bound');
    expect(sheet.cells).toEqual(
      expect.arrayContaining([
        [0, 0, 'first'],
        [2, 16383, 'far'],
        [49, 2, '7'],
      ]),
    );
    expect(sheet.cells).toHaveLength(3);
    expect(sheet.rowCount).toBe(50);
    expect(sheet.colCount).toBe(16384);
  });

  it('holds nothing for the empty columns between the stored cells', () => {
    const result = readWorkbook(workbook({ A1: 'a', XFD1: 'z' }, 'A1:XFD1'));
    if (!result.ok) throw new Error('the workbook reads');
    const sheet = result.sheets[0]!;
    if ('overBound' in sheet) throw new Error('the sheet is within the bound');
    expect(sheet.cells).toHaveLength(2);
  });
});

describe('a sheet over the cell bound (FR-057)', () => {
  it('is replaced by its count and no cells', () => {
    const cells: Record<string, string | number> = {};
    for (let i = 1; i <= 25; i++) cells[`A${i}`] = i;
    const result = readWorkbook(workbook(cells, 'A1:A25'), { cellMax: 10 });
    if (!result.ok) throw new Error('the workbook reads');
    expect(result.sheets[0]).toMatchObject({ name: 'Wide', overBound: true, cellCount: expect.any(Number) });
    expect(result.sheets[0]).not.toHaveProperty('cells');
  });

  it('keeps a sheet exactly at the bound', () => {
    const cells: Record<string, string | number> = {};
    for (let i = 1; i <= 10; i++) cells[`A${i}`] = i;
    const result = readWorkbook(workbook(cells, 'A1:A10'), { cellMax: 10 });
    if (!result.ok) throw new Error('the workbook reads');
    expect(result.sheets[0]).not.toHaveProperty('overBound');
  });

  it('names a bound that leaves a real hundred-thousand-row sheet usable', () => {
    expect(WORKBOOK_CELL_MAX).toBe(2_000_000);
  });
});
