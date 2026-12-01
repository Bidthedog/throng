import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { mountEditor, type EditorHarness } from './helpers/mount-editor.js';

/**
 * 082 FR-102 and FR-103 — a document's language override and its indentation are one value for every view.
 *
 * Layer: component — a mounted view adopting what the authority relays is `useEditor`'s wiring; the
 * authority's side is the unit test beside it.
 */

const PLAIN = 'one\ntwo\n';

function pressTabAtStart(h: EditorHarness): void {
  h.view().dispatch({ selection: { anchor: 0 } });
  fireEvent.keyDown(h.content(), { key: 'Tab', code: 'Tab' });
}

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

describe('a mirrored view follows the document, not its own reading of it', () => {
  it('indents with the language another window chose, on its very next keystroke', async () => {
    const h = mountEditor({ doc: { text: PLAIN, version: 1, absPath: 'C:/proj/notes.txt' } });
    await waitFor(() => expect(h.text()).toContain('one'));

    act(() => h.pushSync({ language: { languageId: 'go', from: 'other-panel' } }));
    pressTabAtStart(h);

    expect(h.view().state.doc.toString().startsWith('\t'), 'Go means tabs').toBe(true);
  });

  it('mounts with the language another view had already chosen, and indents by it', async () => {
    const h = mountEditor({ doc: { text: PLAIN, version: 1, absPath: 'C:/proj/notes.txt', languageOverride: 'go' } });
    await waitFor(() => expect(h.text()).toContain('one'));

    pressTabAtStart(h);

    await waitFor(() => expect(h.view().state.doc.toString().startsWith('\t'), 'Go means tabs').toBe(true));
  });

  it('adopts the indentation the authority read, not one inferred from the text it received', async () => {
    const h = mountEditor({ doc: { text: PLAIN, version: 1, absPath: 'C:/proj/notes.txt' } });
    await waitFor(() => expect(h.text()).toContain('one'));

    // The text shows two-space lines; the authority read the document once and says tabs.
    act(() => h.pushReset({ text: 'a\n  b\n  c\n', version: 2, indent: { style: 'tabs' } }));
    await waitFor(() => expect(h.text()).toContain('a'));
    pressTabAtStart(h);

    expect(h.view().state.doc.toString().startsWith('\t')).toBe(true);
  });
});
