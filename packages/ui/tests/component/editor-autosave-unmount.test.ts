/**
 * 082 FR-109 — an edit still reaches disk one debounce after the user stops editing when its editor stops showing first.
 *
 * Layer: component — the auto-save timer lives in the editor hook, and what ends it is the view unmounting, which a
 * unit test cannot do. The harness's bridge counts the writes the hook asks main for.
 */
import { act, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { mountEditor } from './helpers/mount-editor.js';
import { disposeEditor } from '../../src/renderer/editor/use-editor.js';

const PANEL = 'autosave-unmount-panel';
const DEBOUNCE_MS = 60;
const DOC = 'alpha\n';

afterEach(() => {
  disposeEditor(PANEL);
});

async function mountedDirty() {
  const h = mountEditor({
    panelId: PANEL,
    doc: { text: DOC, version: 1, absPath: 'C:/proj/note.txt', dirty: true },
    settings: { editor: { autoSave: true, autoSaveDebounceMs: DEBOUNCE_MS } },
  });
  await waitFor(() => expect(h.view().state.doc.toString()).toBe(DOC));
  await waitFor(() => expect(h.settingsLoaded()).toBe(true));
  return h;
}

describe('an auto-save pending when the view goes away', () => {
  it('still writes the edit when the editor unmounts inside the debounce', async () => {
    const h = await mountedDirty();
    act(() => {
      h.view().dispatch({ changes: { from: 0, insert: 'x' } });
    });

    h.unmount();

    await waitFor(() => expect(h.calls.save).toHaveBeenCalled(), { timeout: 2000 });
  });

  it('never writes twice when the panel moves: unmounts and mounts again inside the debounce', async () => {
    const first = await mountedDirty();
    act(() => {
      first.view().dispatch({ changes: { from: 0, insert: 'x' } });
    });
    first.unmount();

    const second = await mountedDirty();
    act(() => {
      second.view().dispatch({ changes: { from: 0, insert: 'y' } });
    });
    await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS * 6));

    // The mounted harness never acknowledges a change, so a live view's own save waits on it; what is claimed here is only
    // that the timer the first view left behind does not add a second write.
    expect(first.calls.save.mock.calls.length + second.calls.save.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('writes the pending edit at once when the window holding it is closing, without waiting out the debounce', async () => {
    const h = mountEditor({
      panelId: PANEL,
      doc: { text: DOC, version: 1, absPath: 'C:/proj/note.txt', dirty: true },
      settings: { editor: { autoSave: true, autoSaveDebounceMs: 3000 } },
    });
    await waitFor(() => expect(h.view().state.doc.toString()).toBe(DOC));
    await waitFor(() => expect(h.settingsLoaded()).toBe(true));
    act(() => {
      h.view().dispatch({ changes: { from: 0, insert: 'x' } });
    });
    expect(h.calls.save).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('beforeunload'));

    await waitFor(() => expect(h.calls.save).toHaveBeenCalled(), { timeout: 1000 });
  });

  it('writes nothing once the panel is destroyed inside the debounce', async () => {
    const h = await mountedDirty();
    act(() => {
      h.view().dispatch({ changes: { from: 0, insert: 'x' } });
    });

    h.unmount();
    disposeEditor(PANEL);
    await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS * 4));

    expect(h.calls.save).not.toHaveBeenCalled();
  });
});
