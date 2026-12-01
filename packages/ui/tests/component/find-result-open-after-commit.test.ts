/**
 * 082 FR-144, SC-056 — opening a result row selects the row's text at its current position after every commit this panel
 * has made in that file. A pending row selects its match where the panel's own earlier commits moved it; a committed row
 * selects the whole replacement text the commit wrote.
 *
 * Layer: component — the panel hands the opener the range it computed from its own ledger; the reveal itself is
 * `find-in-files-open-result.test.ts`'s.
 */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '@throng/core';
import { __resetFindInFilesState, markFindInFilesCommitted } from '../../src/renderer/find-in-files/find-in-files-store.js';
import { registerResultOpener, type ResultOpenRequest } from '../../src/renderer/find-in-files/result-open.js';
import { PANEL_ID, installFileSearchStub, removeFileSearchStub, renderFindInFilesPanel, resultRow, type FileSearchStub } from './helpers/find-in-files.js';

const config = vi.hoisted(() => ({ settings: null as unknown as AppSettings }));

vi.mock('../../src/renderer/config/config-store.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/renderer/config/config-store.js')>();
  return { ...actual, useAppSettings: () => config.settings };
});

let bridge: FileSearchStub;
const row = (from: number): HTMLElement => screen.getByTestId(`fif-row-src/app.ts-${from}`);

beforeEach(() => {
  config.settings = DEFAULT_APP_SETTINGS;
  __resetFindInFilesState();
  bridge = installFileSearchStub();
  renderFindInFilesPanel();
  // `needle` (6 characters) at 3, 120 and 400 in one file.
  bridge.emit({
    panelId: PANEL_ID,
    generation: 1,
    status: 'complete',
    rows: [resultRow('src/app.ts', 3, 3), resultRow('src/app.ts', 9, 120), resultRow('src/app.ts', 12, 400)],
    totalMatches: 3,
    filesScanned: 1,
  });
});

afterEach(() => {
  registerResultOpener(null);
  __resetFindInFilesState();
  removeFileSearchStub();
});

/** The panel committed row 1 (at 3) with a replacement 4 characters longer than the match. */
function commitFirst(): void {
  act(() => markFindInFilesCommitted(PANEL_ID, [{ relPath: 'src/app.ts', from: 3, shift: 4, replacement: 'longer-text' }]));
}

function open(from: number): ResultOpenRequest {
  const opened: ResultOpenRequest[] = [];
  registerResultOpener((r) => opened.push(r));
  fireEvent.doubleClick(row(from));
  return opened[0] as ResultOpenRequest;
}

describe('opening a row after a commit that changed the text’s length (FR-144)', () => {
  it('selects a pending row where the panel’s own commit moved it', () => {
    commitFirst();
    const request = open(120);
    expect({ from: request.from, to: request.to }).toEqual({ from: 124, to: 130 });
  });

  it('selects the whole replacement for a committed row', () => {
    commitFirst();
    const request = open(3);
    expect({ from: request.from, to: request.to }).toEqual({ from: 3, to: 3 + 'longer-text'.length });
  });

  // 082 FR-144 (T277): a replacement with line breaks moves the lines after it, and a committed row is searched for as written.
  it('rebases a pending row’s line by the lines earlier commits added, and sends the written text for a committed row', () => {
    act(() => markFindInFilesCommitted(PANEL_ID, [{ relPath: 'src/app.ts', from: 3, shift: 4, replacement: 'a\nb\nc', lineShift: 2 }]));
    const pending = open(120);
    expect(pending.line).toBe(9 - 1 + 2);
    expect(pending.text).toBe('needle');
    const committed = open(3);
    expect(committed.line).toBe(3 - 1);
    expect(committed.text).toBe('a\nb\nc');
  });

  it('moves a later pending row by every commit before it and none after it', () => {
    act(() =>
      markFindInFilesCommitted(PANEL_ID, [
        { relPath: 'src/app.ts', from: 3, shift: 4, replacement: 'longer-text' },
        { relPath: 'src/app.ts', from: 400, shift: -6, replacement: '' },
      ]),
    );
    const request = open(120);
    expect({ from: request.from, to: request.to }).toEqual({ from: 124, to: 130 });
  });

  it('leaves a row alone when the panel has committed nothing before it', () => {
    act(() => markFindInFilesCommitted(PANEL_ID, [{ relPath: 'src/app.ts', from: 400, shift: 5, replacement: 'xxxxxxxxxxx' }]));
    const request = open(120);
    expect({ from: request.from, to: request.to }).toEqual({ from: 120, to: 126 });
  });
});
