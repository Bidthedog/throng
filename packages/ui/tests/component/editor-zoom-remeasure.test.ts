/**
 * A panel zoom changes the editor's font size through a CSS variable alone, which CodeMirror cannot see: its caret and
 * selection stayed where the old metrics put them until the next input event (releasing the chord's keys). The editor
 * panel asks its view to measure again whenever its zoom factor changes.
 *
 * Layer: component — the hook over the real view registry, with a stand-in view that records the request.
 */
import { cleanup, renderHook } from '@testing-library/react';
import type { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerEditorView, unregisterEditorView } from '../../src/renderer/editor/editor-views.js';
import { useRemeasureOnZoom } from '../../src/renderer/editor/use-remeasure-on-zoom.js';

afterEach(() => {
  cleanup();
  unregisterEditorView('p1');
});

describe('an editor panel zoomed from the keyboard', () => {
  it('asks its view to measure again each time the zoom factor changes, and not otherwise', () => {
    const requestMeasure = vi.fn();
    registerEditorView('p1', { requestMeasure } as unknown as EditorView);
    const { rerender } = renderHook(({ factor }) => useRemeasureOnZoom('p1', factor), { initialProps: { factor: 1 } });
    requestMeasure.mockClear();
    rerender({ factor: 1.1 });
    expect(requestMeasure).toHaveBeenCalledTimes(1);
    rerender({ factor: 1.1 });
    expect(requestMeasure).toHaveBeenCalledTimes(1);
    rerender({ factor: 1 });
    expect(requestMeasure).toHaveBeenCalledTimes(2);
  });

  it('does nothing before the view exists', () => {
    expect(() => renderHook(() => useRemeasureOnZoom('p1', 1.2))).not.toThrow();
  });
});
