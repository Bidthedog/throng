/**
 * A click on a line of an editor is reported to the preview beside it, which flashes the line's counterpart. A drag that
 * selects text, a Ctrl or Cmd click (it follows a link) and a caret moved with the keyboard report nothing.
 *
 * Layer: component — a real CodeMirror view and real DOM clicks. What the preview draws is `preview-sync-mark.test.ts`'s.
 */
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { attachEditorScrollRelay, type EditorScrollRelay } from '../../src/renderer/editor/editor-scroll-relay.js';
import { __resetEditorScrollStore, revealEditorLine, subscribeEditorClicked } from '../../src/renderer/editor/editor-scroll-store.js';

let view: EditorView;
let relay: EditorScrollRelay;
const heard = vi.fn<(line: number) => void>();

beforeEach(() => {
  __resetEditorScrollStore();
  heard.mockReset();
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc: 'zero\none\ntwo\nthree', extensions: EditorState.allowMultipleSelections.of(true) }),
  });
  // jsdom lays nothing out; which line is at the top is not what these tests ask.
  vi.spyOn(view, 'posAtCoords').mockReturnValue(0);
  vi.spyOn(view, 'coordsAtPos').mockReturnValue(null);
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] }); // jsdom has none
  relay = attachEditorScrollRelay(view, 'ed-1', { raf: () => 1, caf: () => {} });
  subscribeEditorClicked('ed-1', heard);
});
afterEach(() => {
  relay.dispose();
  view.destroy();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Range.prototype, 'getClientRects');
});

const caretOn = (line: number): void => view.dispatch({ selection: { anchor: view.state.doc.line(line + 1).from } });
/**
 * A press, what it does to the selection, and the release. No `click` follows: the press moves the active line, whose
 * element the editor draws again, and the browser sends none for an element that has gone.
 */
const click = (select: () => void, init: MouseEventInit = {}): void => {
  const send = (type: string): boolean =>
    view.contentDOM.querySelector('.cm-line')!.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
  send('mousedown');
  select();
  send('mouseup');
};

it('reports the 0-based line the click put the caret on, and again for a second click on it', () => {
  click(() => caretOn(2));
  click(() => caretOn(2));
  expect(heard.mock.calls).toEqual([[2], [2]]);
});

it('reports nothing for a keyboard move, a drag selection, several carets, or a Ctrl or Cmd click', () => {
  caretOn(2);
  expect(heard).not.toHaveBeenCalled();
  click(() => caretOn(2), { ctrlKey: true });
  click(() => caretOn(2), { metaKey: true });
  click(() => view.dispatch({ selection: { anchor: 0, head: 6 } }));
  click(() => view.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(6)]) }));
  expect(heard).not.toHaveBeenCalled();
});

it('scrolls to a line a preview asks to have shown only while that line is out of view', () => {
  vi.spyOn(view.scrollDOM, 'getBoundingClientRect').mockReturnValue({ top: 100, bottom: 160, height: 60 } as DOMRect);
  vi.spyOn(view, 'documentTop', 'get').mockReturnValue(100);
  vi.spyOn(view, 'defaultLineHeight', 'get').mockReturnValue(20);
  // Four lines of 20px; the view shows the first three.
  vi.spyOn(view, 'lineBlockAt').mockImplementation((pos) => {
    const top = (view.state.doc.lineAt(pos).number - 1) * 20;
    return { top, bottom: top + 20 } as ReturnType<EditorView['lineBlockAt']>;
  });
  relay.ready();
  const dispatch = vi.spyOn(view, 'dispatch').mockImplementation(() => {});
  revealEditorLine('ed-1', 2);
  expect(dispatch).not.toHaveBeenCalled();
  revealEditorLine('ed-1', 3);
  expect(dispatch).toHaveBeenCalledTimes(1);
});

it('reports nothing once the view is gone', () => {
  relay.dispose();
  click(() => caretOn(2));
  expect(heard).not.toHaveBeenCalled();
});
