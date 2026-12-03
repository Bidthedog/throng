// Layer: component — the state comes from the real `use-editor` mount and the scan runs on a real tab change.
import { act, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getEditorActions } from '../../src/renderer/editor/editor-actions.js';
import { getEditorState } from '../../src/renderer/editor/editor-state.js';
import { useWorkspace } from '../../src/renderer/state/workspace-store.js';
import { mountEditor } from './helpers/mount-editor.js';

/**
 * #781 (006 FR-105a) — an editor whose file is missing raises no notification.
 *
 * The maintainer's report: an editor whose file went with a removed worktree showed its banner, and a "Couldn't
 * open <Project>" notification listed it on every return to the project. The banner, the remembered buffer and
 * the save path already report the condition, so the notification was a second surface for it. A refusal of a
 * file that is there (binary, folder, too large) keeps its notification: no banner of its own replaced it.
 */

interface Reported {
  panelId: string;
  message: string;
}

const reported = vi.hoisted(() => ({ calls: [] as Reported[] }));

vi.mock('../../src/renderer/workspace/panel-failure-notice.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useReportPanelFailure: () => (entry: Reported) => void reported.calls.push(entry),
}));

/** Past the scan's own 300 ms delay, so it has sampled. */
const PAST_THE_SCAN_MS = 400;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const ws: { current: ReturnType<typeof useWorkspace> | null } = { current: null };
function GrabWorkspace(): null {
  ws.current = useWorkspace();
  return null;
}

/** Leave the editor's tab and come back, letting the scan run on each activation. */
async function leaveAndReturn(): Promise<void> {
  let other = '';
  act(() => {
    other = ws.current!.addTab();
  });
  act(() => ws.current!.setActiveTab(other));
  await sleep(PAST_THE_SCAN_MS);
  act(() => ws.current!.setActiveTab('t1'));
  await sleep(PAST_THE_SCAN_MS);
}

afterEach(() => {
  reported.calls = [];
  ws.current = null;
  Reflect.deleteProperty(window, 'throng');
});

describe('a missing file’s editor banner cannot be dismissed (#784)', () => {
  it('offers Try again and Copy details, and no X', async () => {
    const h = mountEditor({
      doc: { text: '', version: 1, absPath: 'C:/proj/worktree/gone.txt', fileMissing: false, unloadable: false },
    });
    await waitFor(() => expect(h.calls.verifyPath).toHaveBeenCalled());
    h.pushSync({ unloadable: true });
    const banner = await screen.findByTestId('panel-failure-p-ed');
    const names = Array.from(banner.querySelectorAll('button')).map((b) => b.getAttribute('title') ?? b.textContent);
    expect(names).toEqual(['Try again', 'Copy details']);
  });
});

describe('an editor whose file is missing raises no notification (#781)', () => {
  it('a restore the authority finds unreadable: banner shown, no notification, nor on returning to the tab', async () => {
    // The verdict carries no reason, so a path that is gone and one that became a folder arrive alike. The banner
    // shows either way, so the panel reports its own condition and the notification stays out of it.
    const h = mountEditor({
      doc: { text: '', version: 1, absPath: 'C:/proj/worktree/gone.txt', fileMissing: false, unloadable: false },
      withMissingFileWatcher: true,
      extras: [createElement(GrabWorkspace, { key: 'grab' })],
    });
    await waitFor(() => expect(h.calls.verifyPath).toHaveBeenCalled());
    h.pushSync({ unloadable: true }); // the verdict: the path is gone
    await waitFor(() => expect(screen.queryByTestId('panel-failure-p-ed'), 'the banner shows').not.toBeNull());
    await sleep(PAST_THE_SCAN_MS);

    await leaveAndReturn();
    await leaveAndReturn();

    expect(reported.calls).toEqual([]);
  });

  it('a restore whose own load finds nothing there raises no notification', async () => {
    const h = mountEditor({
      doc: { text: '', version: 1, absPath: 'C:/proj/gone.txt' },
      restoreByLoad: true,
      withMissingFileWatcher: true,
      extras: [createElement(GrabWorkspace, { key: 'grab' })],
    });
    h.calls.load.mockImplementation(() => Promise.resolve({ ok: false, reason: 'not-found' }));
    await waitFor(() => expect(h.calls.load).toHaveBeenCalled());
    await waitFor(() => expect(getEditorState('p-ed')?.fileMissing, 'precondition: the load said missing').toBe(true));
    await sleep(PAST_THE_SCAN_MS);

    await leaveAndReturn();

    expect(reported.calls).toEqual([]);
  });

  /*
   * The one route where the panel does NOT show the condition: a deliberate open of a missing path into an editor
   * already holding a file. Main keeps the document it had, so the previous file stays on screen with no banner,
   * and the notification is the only report the open failed (constitution XIII: a failure is never silent).
   */
  it('opening a file that is not there into an editor holding another still reports it', async () => {
    const h = mountEditor({
      doc: { text: 'a\n', version: 1, absPath: 'C:/proj/a.txt' },
      withMissingFileWatcher: true,
    });
    await waitFor(() => expect(h.calls.verifyPath).toHaveBeenCalled());
    h.pushSync({ verified: true });

    // The harness answers a load of a path it holds nothing for with `io`, a missing reason.
    await act(() => getEditorActions('p-ed')!.openFile('C:/proj/gone.txt'));
    expect(getEditorState('p-ed')?.fileMissing, 'precondition: the open was refused as missing').toBe(true);
    expect(screen.queryByTestId('panel-failure-p-ed'), 'precondition: no banner names the requested path').toBeNull();

    expect(reported.calls.map((c) => c.panelId)).toEqual(['p-ed']);
    expect(reported.calls[0].message).toContain('moved, renamed or deleted');
  });
});

describe('a refusal of a file that is there keeps its notification (#781 leaves it alone)', () => {
  it('opening a binary file still reports it', async () => {
    const h = mountEditor({
      doc: { text: 'a\n', version: 1, absPath: 'C:/proj/a.txt' },
      withMissingFileWatcher: true,
    });
    await waitFor(() => expect(h.calls.verifyPath).toHaveBeenCalled());
    h.pushSync({ verified: true });
    h.calls.load.mockImplementation(() => Promise.resolve({ ok: false, reason: 'binary' }));

    await act(() => getEditorActions('p-ed')!.openFile('C:/proj/logo.bin'));

    expect(reported.calls.map((c) => c.panelId)).toEqual(['p-ed']);
  });

  it('a restore onto a folder is still reported on returning to the tab', async () => {
    const h = mountEditor({
      doc: { text: '', version: 1, absPath: 'C:/proj/src' },
      restoreByLoad: true,
      withMissingFileWatcher: true,
      extras: [createElement(GrabWorkspace, { key: 'grab' })],
    });
    h.calls.load.mockImplementation(() => Promise.resolve({ ok: false, reason: 'folder' }));
    await waitFor(() => expect(h.calls.load).toHaveBeenCalled());
    await sleep(PAST_THE_SCAN_MS);
    await waitFor(() => expect(reported.calls).toHaveLength(1));

    await leaveAndReturn();

    expect(reported.calls.map((c) => c.panelId)).toEqual(['p-ed', 'p-ed']);
  });
});
