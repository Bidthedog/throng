/**
 * 083 slice 1 MT-11 — Caret Selection Mode in a Markdown preview: Ctrl+Shift+M, the terminal's Select Text chord, puts
 * a caret in the rendered document through the window's real `PreviewCommands`; the keyboard is then in Caret
 * Selection Mode, one below Panel Body Mode, and Esc puts the caret away, leaving focus in the body.
 *
 * Layer: component — the chord resolves through the mounted preview panel in the workspace.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { keyboardModeOf, stepOutOneMode } from '../../src/renderer/common/keyboard-mode.js';
import { CARET_BROWSING_ATTR } from '../../src/renderer/preview/caret-browsing.js';
import { asKeyboardMenu } from '../../src/renderer/workspace/keyboard-menu.js';
import { COLD, mountMarkdownPreview, type MountedPreviewWindow } from './helpers/mount-preview-panel.js';
import { takePreviewSelection } from '../../src/renderer/preview/preview-selection-store.js';

let pv: MountedPreviewWindow | null = null;

afterEach(() => {
  const id = pv?.id;
  pv?.unmount();
  pv = null;
  // Every test mounts the same panel id, and a closed preview keeps its selection for that panel's next view.
  if (id !== undefined) takePreviewSelection(id);
  // A copy's flyout stands on the document body for a second after its test.
  for (const flyout of document.querySelectorAll('[data-testid="copied-flyout"]')) flyout.remove();
  // A selection made in a test outlives its preview in the shared document, and the next test would copy it.
  document.getSelection()?.removeAllRanges();
});

const chord = { key: 'M', code: 'KeyM', ctrlKey: true, shiftKey: true };

/** The engine's `isContentEditable`, which jsdom lacks: true inside the nearest `contenteditable="true"`. */
function withContentEditableGetter(): () => void {
  const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'isContentEditable');
  Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
    configurable: true,
    get(this: HTMLElement): boolean {
      return this.closest('[contenteditable]')?.getAttribute('contenteditable') === 'true';
    },
  });
  return () => {
    if (own) Object.defineProperty(HTMLElement.prototype, 'isContentEditable', own);
    else delete (HTMLElement.prototype as { isContentEditable?: boolean }).isContentEditable;
  };
}

describe('Caret Selection Mode in a Markdown preview (MT-11)', () => {
  it('Ctrl+Shift+M gives the document a caret and the mode its name; Esc leaves it for Panel Body Mode', async () => {
    pv = await mountMarkdownPreview('# Title\n\nBody text\n');
    await screen.findByText('Body text', {}, COLD);
    const doc = screen.getByTestId(`preview-markdown-${pv.id}`);

    expect(fireEvent.keyDown(screen.getByTestId(`preview-body-${pv.id}`), chord), 'the chord is taken').toBe(false);
    await waitFor(() => expect(doc.hasAttribute(CARET_BROWSING_ATTR)).toBe(true));
    expect(document.activeElement).toBe(doc);
    expect(keyboardModeOf(document.activeElement)).toBe('caretSelection');

    expect(fireEvent.keyDown(doc, { key: 'Escape', code: 'Escape' }), 'Esc is used by the mode').toBe(false);
    expect(doc.hasAttribute(CARET_BROWSING_ATTR)).toBe(false);
    expect(doc.getAttribute('contenteditable')).toBeNull();
    expect(document.activeElement).toBe(doc);
    expect(keyboardModeOf(document.activeElement)).toBe('panelBody');
  });

  /*
   * MT-11 retest — in the built app a second Ctrl+Shift+M left the Markdown caret on: the caret makes the document
   * editable, and the window's guard read an editable focus as a text box, which withholds every preview command.
   * jsdom has no `isContentEditable`, so the guard never saw it here; the engine's getter is put back for this test.
   */
  it('a second Ctrl+Shift+M puts the caret away, the document being editable while it is on', async () => {
    const restore = withContentEditableGetter();
    try {
      pv = await mountMarkdownPreview('# Title\n\nBody text\n');
      await screen.findByText('Body text', {}, COLD);
      const doc = screen.getByTestId(`preview-markdown-${pv.id}`);
      fireEvent.keyDown(screen.getByTestId(`preview-body-${pv.id}`), chord);
      await waitFor(() => expect(doc.hasAttribute(CARET_BROWSING_ATTR)).toBe(true));
      expect(doc.isContentEditable, 'the caret makes the document editable').toBe(true);

      expect(fireEvent.keyDown(doc, chord), 'the second press is taken').toBe(false);
      expect(doc.hasAttribute(CARET_BROWSING_ATTR), 'the caret is put away').toBe(false);
      expect(keyboardModeOf(document.activeElement)).toBe('panelBody');
    } finally {
      restore();
    }
  });

  // MT-11 feedback — Ctrl+C copied the caret's selection and Ctrl+Shift+C, the terminal's copy key, did nothing.
  it('Ctrl+Shift+C copies the selection, through the copy Ctrl+C makes', async () => {
    pv = await mountMarkdownPreview('# Title\n\nBody text\n');
    await screen.findByText('Body text', {}, COLD);
    const doc = screen.getByTestId(`preview-markdown-${pv.id}`);
    fireEvent.keyDown(screen.getByTestId(`preview-body-${pv.id}`), chord);
    await waitFor(() => expect(keyboardModeOf(document.activeElement)).toBe('caretSelection'));
    const text = screen.getByText('Body text').firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 0, text, 4);

    expect(fireEvent.keyDown(doc, { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true }), 'the key is taken').toBe(false);
    await waitFor(() => expect(pv!.writeRich).toHaveBeenCalledTimes(1));
    expect((pv.writeRich.mock.calls[0] as unknown as [{ text: string }])[0].text).toBe('Body');
    expect(keyboardModeOf(document.activeElement), 'a copy keeps the caret').toBe('caretSelection');
  });

  // MT-11 feedback — a copy from the caret said nothing; the Copy buttons' flyout now says it was copied.
  it('a copy from the caret shows Copied to clipboard, and only when something was selected', async () => {
    pv = await mountMarkdownPreview('# Title\n\nBody text\n');
    await screen.findByText('Body text', {}, COLD);
    const doc = screen.getByTestId(`preview-markdown-${pv.id}`);
    fireEvent.keyDown(screen.getByTestId(`preview-body-${pv.id}`), chord);
    await waitFor(() => expect(keyboardModeOf(document.activeElement)).toBe('caretSelection'));

    fireEvent.keyDown(doc, { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true });
    await act(async () => {});
    expect(screen.queryByTestId('copied-flyout'), 'a caret with nothing selected copies nothing').toBeNull();

    const text = screen.getByText('Body text').firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 0, text, 4);
    // Ctrl+C: the engine raises the copy event at the caret's root.
    fireEvent.copy(doc);
    expect(await screen.findByTestId('copied-flyout')).toHaveTextContent('Copied to clipboard');
  });

  it('a copy outside the mode shows no flyout', async () => {
    pv = await mountMarkdownPreview('# Title\n\nBody text\n');
    await screen.findByText('Body text', {}, COLD);
    const text = screen.getByText('Body text').firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 0, text, 4);
    fireEvent.copy(screen.getByTestId(`preview-markdown-${pv.id}`));
    await waitFor(() => expect(pv!.writeRich).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(screen.queryByTestId('copied-flyout')).toBeNull();
  });

  // MT-11 feedback — a click in the panel left the caret on and the keyboard's selection highlighted.
  it('a left press in the panel leaves the mode for Panel Body Mode and clears the selection', async () => {
    pv = await mountMarkdownPreview('# Title\n\nBody text\n');
    await screen.findByText('Body text', {}, COLD);
    const doc = screen.getByTestId(`preview-markdown-${pv.id}`);
    fireEvent.keyDown(screen.getByTestId(`preview-body-${pv.id}`), chord);
    await waitFor(() => expect(keyboardModeOf(document.activeElement)).toBe('caretSelection'));
    const text = screen.getByText('Body text').firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 0, text, 4);

    fireEvent.pointerDown(screen.getByText('Title'), { button: 0 });
    expect(doc.hasAttribute(CARET_BROWSING_ATTR), 'the caret is put away').toBe(false);
    expect(doc.getAttribute('contenteditable')).toBeNull();
    expect(document.getSelection()!.toString(), 'nothing is left selected').toBe('');
    expect(keyboardModeOf(document.activeElement)).toBe('panelBody');
  });

  /*
   * The maintainer, on MT-11: "right-click should keep the mode and selection". The right-click's menu then reads
   * Leave Caret Selection Mode, and its Copy copies what the caret selected, with no flyout: the menu's Copy shows none
   * anywhere else either.
   */
  it('a right-click keeps the mode and the selection, and its menu copies the selection and offers Leave', async () => {
    pv = await mountMarkdownPreview('# Title\n\nBody text\n');
    await screen.findByText('Body text', {}, COLD);
    const doc = screen.getByTestId(`preview-markdown-${pv.id}`);
    fireEvent.keyDown(screen.getByTestId(`preview-body-${pv.id}`), chord);
    await waitFor(() => expect(keyboardModeOf(document.activeElement)).toBe('caretSelection'));
    const text = screen.getByText('Body text').firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 0, text, 4);

    const away = screen.getByText('Title');
    fireEvent.pointerDown(away, { button: 2 });
    expect(fireEvent.mouseDown(away, { button: 2 }), 'the browser puts no caret at the press').toBe(false);
    expect(document.getSelection()!.toString()).toBe('Body');
    fireEvent.contextMenu(away, { button: 2, clientX: 5, clientY: 5 });
    expect(doc.hasAttribute(CARET_BROWSING_ATTR), 'the caret stays').toBe(true);

    expect(await screen.findByTestId('menu-item-Leave Caret Selection Mode')).toBeInTheDocument();
    expect(screen.queryByTestId('menu-item-Enter Caret Selection Mode')).toBeNull();
    fireEvent.click(screen.getByTestId('menu-item-Copy as'));
    fireEvent.click(await screen.findByTestId('menu-item-Copy as Rich Text'));
    await waitFor(() => expect(pv!.writeRich).toHaveBeenCalledTimes(1));
    expect((pv.writeRich.mock.calls[0] as unknown as [{ text: string }])[0].text).toBe('Body');
    await act(async () => {});
    expect(screen.queryByTestId('copied-flyout'), 'the menu’s Copy shows no flyout').toBeNull();
    expect(doc.hasAttribute(CARET_BROWSING_ATTR), 'a copy keeps the caret, as the copy keys do').toBe(true);
    // The menu took focus, and the selection with it; the panel puts it back when focus returns, as after any menu.
    await waitFor(() => expect(document.getSelection()!.toString()).toBe('Body'));
    expect(keyboardModeOf(document.activeElement)).toBe('caretSelection');
  });

  it('Select panel steps out of the mode, as Esc does', async () => {
    pv = await mountMarkdownPreview('# Title\n\nBody text\n');
    await screen.findByText('Body text', {}, COLD);
    const doc = screen.getByTestId(`preview-markdown-${pv.id}`);
    fireEvent.keyDown(screen.getByTestId(`preview-body-${pv.id}`), chord);
    await waitFor(() => expect(keyboardModeOf(document.activeElement)).toBe('caretSelection'));

    expect(stepOutOneMode()).toBe(true);
    expect(doc.hasAttribute(CARET_BROWSING_ATTR)).toBe(false);
    expect(keyboardModeOf(document.activeElement)).toBe('panelBody');
  });
  /*
   * MT-10/11 feedback — the body menu is the mouse's route into the mode: Enter Caret Selection Mode runs the chord's
   * own toggle, the caret starting where the menu was opened; while the mode is on, the row leaves it as Esc does.
   */
  it('the body menu enters the mode, at the place the menu was opened, and shows the chord', async () => {
    pv = await mountMarkdownPreview('# Title\n\nBody text\n');
    const text = (await screen.findByText('Body text', {}, COLD)).firstChild!;
    const doc = screen.getByTestId(`preview-markdown-${pv.id}`);
    // jsdom draws no text: the engine's point lookup answers with the third character of "Body text".
    const own = (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint;
    const asked: [number, number][] = [];
    (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint = (x: number, y: number): Range => {
      asked.push([x, y]);
      const r = document.createRange();
      r.setStart(text, 2);
      r.collapse(true);
      return r;
    };
    try {
      fireEvent.contextMenu(text.parentElement!, { clientX: 40, clientY: 30 });
      expect(await screen.findByTestId('menu-shortcut-Enter Caret Selection Mode')).toHaveTextContent('Ctrl+Shift+M');
      fireEvent.click(screen.getByTestId('menu-item-Enter Caret Selection Mode'));

      await waitFor(() => expect(doc.hasAttribute(CARET_BROWSING_ATTR)).toBe(true));
      expect(keyboardModeOf(document.activeElement)).toBe('caretSelection');
      expect(asked).toContainEqual([40, 30]);
      const selection = document.getSelection()!;
      expect(selection.anchorNode, 'the caret starts where the menu was opened').toBe(text);
      expect(selection.anchorOffset).toBe(2);
    } finally {
      (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint = own;
    }
  });

  it('while the mode is on, the body menu reads Leave Caret Selection Mode, which leaves it as Esc does', async () => {
    pv = await mountMarkdownPreview('# Title\n\nBody text\n');
    await screen.findByText('Body text', {}, COLD);
    const doc = screen.getByTestId(`preview-markdown-${pv.id}`);
    fireEvent.keyDown(screen.getByTestId(`preview-body-${pv.id}`), chord);
    await waitFor(() => expect(keyboardModeOf(document.activeElement)).toBe('caretSelection'));
    const text = screen.getByText('Body text').firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 0, text, 4);

    // The keyboard's menu (`menu.open`); a right-click's is the test above.
    asKeyboardMenu(() => fireEvent.contextMenu(doc, { clientX: 5, clientY: 5 }));
    expect(await screen.findByTestId('menu-item-Leave Caret Selection Mode')).toBeInTheDocument();
    expect(screen.queryByTestId('menu-item-Enter Caret Selection Mode')).toBeNull();
    fireEvent.click(screen.getByTestId('menu-item-Leave Caret Selection Mode'));

    expect(doc.hasAttribute(CARET_BROWSING_ATTR), 'the caret is put away').toBe(false);
    // The menu took focus, and the selection with it; the panel puts it back when focus returns, as after any menu.
    await waitFor(() => expect(document.getSelection()!.toString(), 'the selection is kept, as Esc keeps it').toBe('Body'));
    expect(keyboardModeOf(document.activeElement)).toBe('panelBody');
  });
});
