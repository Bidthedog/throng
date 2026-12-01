/**
 * 082 FR-106 — a cut removes exactly the text it placed on the clipboard, however slowly the clipboard
 * answers and whatever happens to the document meanwhile.
 *
 * Layer: unit — the cut's ordering and range arithmetic need an editor state and a clipboard stub, no DOM.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EditorSelection, EditorState, type Transaction, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { cutLineCommand } from '../../src/renderer/editor/commands.js';

/** A view reduced to what a cut reads and writes: a state and `dispatch`. */
class FakeView {
  state: EditorState;
  constructor(doc: string, caret: number) {
    this.state = EditorState.create({ doc, selection: EditorSelection.single(caret) });
  }
  dispatch(...specs: TransactionSpec[]): void {
    const tr: Transaction = this.state.update(...specs);
    this.state = tr.state;
  }
  get text(): string {
    return this.state.doc.toString();
  }
  asView(): EditorView {
    return this as unknown as EditorView;
  }
}

/** A clipboard whose every write waits for the test to let it finish. */
function slowClipboard() {
  const written: string[] = [];
  const gates: (() => void)[] = [];
  const write = (entry: { text: string }): Promise<void> => {
    written.push(entry.text);
    return new Promise<void>((resolve) => gates.push(resolve));
  };
  return {
    written,
    write,
    release: async (): Promise<void> => {
      gates.shift()?.();
      await new Promise((r) => setTimeout(r, 0));
    },
  };
}

let clip: ReturnType<typeof slowClipboard>;
const g = globalThis as unknown as { window?: unknown };

beforeEach(() => {
  clip = slowClipboard();
  g.window = { throng: { clipboard: { write: clip.write } } };
});
afterEach(() => {
  delete g.window;
});

const cut = cutLineCommand(() => 'lf');

describe('a cut with a slow clipboard', () => {
  it('removes line N and then line N+1 for two quick presses, leaving N+1 on the clipboard', async () => {
    const view = new FakeView('l1\nl2\nl3\nl4\n', 0);
    cut(view.asView());
    cut(view.asView());

    await clip.release();
    await clip.release();

    expect(view.text).toBe('l3\nl4\n');
    expect(clip.written).toEqual(['l1\n', 'l2\n']);
  });

  it('removes the copied line where it now is when a key is typed before the clipboard answers', async () => {
    const view = new FakeView('one\ntwo\nthree\n', 4); // caret on line 2
    cut(view.asView());
    view.dispatch({ changes: { from: 0, insert: 'X' } });

    await clip.release();

    expect(view.text).toBe('Xone\nthree\n');
    expect(clip.written).toEqual(['two\n']);
  });

  it('deletes nothing when the copied text changed underneath it', async () => {
    const view = new FakeView('l1\nl2\nl3\n', 0);
    view.dispatch({ selection: EditorSelection.single(3, 5) }); // "l2" selected
    cut(view.asView());
    view.dispatch({ changes: { from: 4, insert: '!' } }); // an edit lands inside the copied range

    await clip.release();

    expect(view.text).toBe('l1\nl!2\nl3\n');
  });
});
