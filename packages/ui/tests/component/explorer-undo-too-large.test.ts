/**
 * A paste too large to record an undo for holds the top of the undo stack: Undo does not reach past it and reverse
 * the older paste the user did not mean (082 FR-081).
 *
 * Layer: component — the explorer reads its persisted stack and presses Undo; main's applier is a double.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NOT_UNDOABLE_REASONS, type FileOpUndoEntry } from '@throng/core';
import {
  fakeDaemon,
  fakeFileClipboard,
  fakeTransfer,
  installResizeObserver,
  mountExplorer,
  standardHost,
  uninstallResizeObserver,
} from './helpers/explorer-harness.js';
import { resetFileClipboardStoreForTests } from '../../src/renderer/explorer/file-clipboard-store.js';
import { resetPendingRevealForTests } from '../../src/renderer/explorer/pending-reveal.js';

beforeAll(installResizeObserver);
afterAll(uninstallResizeObserver);
beforeEach(() => {
  localStorage.clear();
  resetPendingRevealForTests();
});
afterEach(() => {
  localStorage.clear();
  Reflect.deleteProperty(window, 'throng');
});

const A_PASTE: FileOpUndoEntry = {
  kind: 'paste',
  id: 'paste-a',
  moved: [],
  copied: [{ from: 'C:/projects/demo/a.txt', to: 'C:/projects/demo/Docs/a.txt' }],
  replaced: [{ path: 'C:/projects/demo/Docs/a.txt', trashedAt: 9 }],
  at: 5,
};
const B_TOO_LARGE: FileOpUndoEntry = { kind: 'notUndoable', id: 'paste-b', reason: 'tooLarge', at: 6 };

describe('Undo after a paste that is too large to undo', () => {
  it('leaves the older paste in place and says why, instead of undoing it', async () => {
    resetFileClipboardStoreForTests();
    const doubles = { clipboard: fakeFileClipboard(null), transfer: fakeTransfer(), daemon: fakeDaemon() };
    doubles.daemon.seedStack('project-a', { undo: [A_PASTE, B_TOO_LARGE], redo: [] });
    const m = await mountExplorer(standardHost, { projectId: 'project-a', rootFolder: 'C:/projects/demo', reuse: doubles });
    await waitFor(() => expect(m.daemon.calls.map((c) => c.method)).toContain('fileopUndo.get'));
    await new Promise((r) => setTimeout(r, 30));

    const pane = screen.getByTestId('file-explorer-tree');
    fireEvent.keyDown(pane.contains(document.activeElement) ? document.activeElement! : pane, { key: 'z', ctrlKey: true });
    await new Promise((r) => setTimeout(r, 50));

    expect(m.transfer.api.applyUndo).not.toHaveBeenCalled();
    expect(m.daemon.stack('project-a').undo.map((e) => e.id)).toEqual(['paste-a', 'paste-b']);
    expect(NOT_UNDOABLE_REASONS.tooLarge).toBe('This paste is too large to undo');
  });
});
