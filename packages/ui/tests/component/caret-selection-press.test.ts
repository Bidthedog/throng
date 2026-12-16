/**
 * MT-11 feedback — a mouse press anywhere in a panel leaves its Caret Selection Mode, as Esc does, and clears the
 * selection. An HTML preview's caret is in its frame's document, and a press in the page reaches the window only as
 * the `pointerdown` `frame-input.ts` replays on the frame element.
 *
 * Layer: component — jsdom has the same-origin frame, its document's selection and the events.
 */
import { withHostTraits } from '@throng/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARET_SELECTION_ATTR, enterCaretSelection } from '../../src/renderer/common/caret-selection.js';

afterEach(() => {
  document.body.innerHTML = '';
});

const press = (el: Element, init: MouseEventInit = {}): void =>
  void el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, ...init }));

/** The press's `mousedown`, answering whether its default (the browser moving the caret and focus) was prevented. */
const mouseDown = (el: Element, init: MouseEventInit = {}): boolean =>
  !el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...init }));

/** A panel with the mode on in its body and a word selected; `leave` turns it off. */
function selecting(): { root: HTMLElement; exit: ReturnType<typeof vi.fn>; leave: () => void } {
  document.body.innerHTML = '<div data-panel-host="p1"><header><button>Menu</button></header><div id="root"><p>Some text</p></div></div>';
  const root = document.getElementById('root')!;
  const exit = vi.fn();
  const leave = enterCaretSelection(root, exit);
  const text = root.querySelector('p')!.firstChild!;
  document.getSelection()!.setBaseAndExtent(text, 0, text, 4);
  return { root, exit, leave };
}

describe('a mouse press in Caret Selection Mode', () => {
  it('in the panel, outside the caret’s own element, leaves the mode', () => {
    document.body.innerHTML = '<div data-panel-host="p1"><header><button>Menu</button></header><div id="root"><p>Some text</p></div></div>';
    const root = document.getElementById('root')!;
    const exit = vi.fn();
    const leave = enterCaretSelection(root, exit);
    const text = root.querySelector('p')!.firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 0, text, 4);

    press(document.querySelector('button')!);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(document.getSelection()!.toString()).toBe('');
    leave();
  });

  it('is not heard once the mode was left, though the page redrawn under it had lost its mark', () => {
    const { root, exit, leave } = selecting();
    root.removeAttribute(CARET_SELECTION_ATTR);
    leave();
    const text = root.querySelector('p')!.firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 0, text, 4);
    press(document.querySelector('p')!);
    expect(exit).not.toHaveBeenCalled();
    expect(document.getSelection()!.toString()).toBe('Some');
  });

  it('outside the panel changes nothing', () => {
    document.body.innerHTML = '<div data-panel-host="p1"><div id="root"><p>Some text</p></div></div><div id="elsewhere"></div>';
    const root = document.getElementById('root')!;
    const exit = vi.fn();
    const leave = enterCaretSelection(root, exit);
    press(document.getElementById('elsewhere')!);
    expect(exit).not.toHaveBeenCalled();
    leave();
  });

  it('in an HTML page, replayed on its frame element, leaves the caret in the frame’s document', () => {
    document.body.innerHTML = '<div data-panel-host="p1"><iframe></iframe></div>';
    const frame = document.querySelector('iframe')!;
    const doc = frame.contentDocument!;
    doc.body.innerHTML = '<p>Page text</p>';
    const root = doc.body;
    const exit = vi.fn();
    const leave = enterCaretSelection(root, exit);
    const text = root.querySelector('p')!.firstChild!;
    doc.getSelection()!.setBaseAndExtent(text, 0, text, 4);
    expect(root.hasAttribute(CARET_SELECTION_ATTR)).toBe(true);

    press(frame);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(doc.getSelection()!.toString()).toBe('');
    leave();
  });

  it('with the middle button leaves the mode too', () => {
    const { exit, leave } = selecting();
    press(document.querySelector('p')!, { button: 1 });
    expect(exit).toHaveBeenCalledTimes(1);
    expect(document.getSelection()!.toString()).toBe('');
    leave();
  });

  /*
   * The maintainer, on MT-11: "right-click should keep the mode and selection". The press opens the body menu, whose
   * rows (Copy, Leave Caret Selection Mode) act on the mode and the selection, so it leaves both alone, and the browser
   * may not move the caret for it either: the root is editable while the mode is on, and Chromium puts the caret at a
   * right-click there.
   */
  it('with the right button keeps the mode and the selection, and the browser moves no caret for it', () => {
    const { exit, leave } = selecting();
    const away = document.querySelector('button')!;
    press(away, { button: 2 });
    expect(mouseDown(away, { button: 2 }), 'the press moves no caret').toBe(true);
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
    away.dispatchEvent(menu);
    expect(menu.defaultPrevented, 'the menu event itself is left to the panel').toBe(false);
    expect(exit).not.toHaveBeenCalled();
    expect(document.getSelection()!.toString()).toBe('Some');
    expect(mouseDown(away, { button: 0 }), 'a left press is the browser’s as ever').toBe(false);
    leave();
  });

  it('with Ctrl and the primary button keeps the mode on macOS, where that press opens the menu, and only there', () => {
    withHostTraits('macos', () => {
      const { exit, leave } = selecting();
      const at = document.querySelector('p')!;
      press(at, { button: 0, ctrlKey: true });
      expect(mouseDown(at, { button: 0, ctrlKey: true })).toBe(true);
      expect(exit).not.toHaveBeenCalled();
      expect(document.getSelection()!.toString()).toBe('Some');
      leave();
    });
    withHostTraits('linux', () => {
      const { exit, leave } = selecting();
      press(document.querySelector('p')!, { button: 0, ctrlKey: true });
      expect(exit).toHaveBeenCalledTimes(1);
      leave();
    });
  });

  it('with the right button in an HTML page keeps the mode, and the page moves no caret for it', () => {
    document.body.innerHTML = '<div data-panel-host="p1"><iframe></iframe></div>';
    const frame = document.querySelector('iframe')!;
    const doc = frame.contentDocument!;
    doc.body.innerHTML = '<p>Page text</p><p id="away">More</p>';
    const exit = vi.fn();
    const leave = enterCaretSelection(doc.body, exit);
    const text = doc.querySelector('p')!.firstChild!;
    doc.getSelection()!.setBaseAndExtent(text, 0, text, 4);

    press(frame, { button: 2 }); // the replay `frame-input.ts` makes of the page's press
    expect(mouseDown(doc.getElementById('away')!, { button: 2 }), 'the page’s own press moves no caret').toBe(true);
    expect(exit).not.toHaveBeenCalled();
    expect(doc.getSelection()!.toString()).toBe('Page');
    leave();
    expect(mouseDown(doc.getElementById('away')!, { button: 2 }), 'out of the mode the page is left alone').toBe(false);
  });

  it('stops listening once the mode is left', () => {
    document.body.innerHTML = '<div data-panel-host="p1"><div id="root"><p>Some text</p></div></div>';
    const root = document.getElementById('root')!;
    const exit = vi.fn();
    enterCaretSelection(root, exit)();
    press(root);
    expect(exit).not.toHaveBeenCalled();
  });
});
