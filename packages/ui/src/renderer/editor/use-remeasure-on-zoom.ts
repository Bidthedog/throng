import { useLayoutEffect, useRef } from 'react';
import { getEditorView } from './editor-views.js';

/**
 * The panel zoom scales the editor's text through a CSS variable (`--throng-zoom-editor`), which CodeMirror cannot
 * observe: until something else made it measure, the caret and the selection stayed where the old font size put them,
 * which from the keyboard meant until the zoom chord's keys were released. Ask the panel's view to measure again
 * whenever the zoom factor changes, once the new variable is on the element.
 */
export function useRemeasureOnZoom(panelId: string, factor: number): void {
  const last = useRef(factor);
  useLayoutEffect(() => {
    if (last.current === factor) return;
    last.current = factor;
    getEditorView(panelId)?.requestMeasure();
  }, [panelId, factor]);
}
