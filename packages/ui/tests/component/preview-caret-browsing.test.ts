/**
 * Caret browsing in a preview's body (083 slice 1 row 13, D2): only Select All could select a preview's text from the
 * keyboard. Layer: component — jsdom has the editable root, the selection and the input events the module relies on.
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  CARET_BROWSING_ATTR,
  caretBrowsingOn,
  registerCaretBrowsing,
  toggleCaretBrowsing,
} from '../../src/renderer/preview/caret-browsing.js';

let unregister: (() => void) | null = null;
let root: HTMLDivElement;

function mount(): HTMLDivElement {
  root = document.createElement('div');
  root.tabIndex = -1;
  root.innerHTML = '<h1>Title</h1><p>Some body text</p>';
  document.body.appendChild(root);
  unregister = registerCaretBrowsing('p1', () => root);
  return root;
}

afterEach(() => {
  unregister?.();
  unregister = null;
  root.remove();
});

describe('caret browsing in a preview', () => {
  it('F7’s toggle makes the body hold a caret at its first text, focused, and refuses every edit', () => {
    mount();
    expect(toggleCaretBrowsing('p1')).toBe(true);
    expect(caretBrowsingOn('p1')).toBe(true);
    expect(root.isContentEditable || root.getAttribute('contenteditable') === 'true').toBe(true);
    expect(root.hasAttribute(CARET_BROWSING_ATTR)).toBe(true);
    expect(root.getAttribute('aria-readonly')).toBe('true');
    expect(document.activeElement).toBe(root);
    const sel = document.getSelection()!;
    expect(sel.anchorNode?.textContent).toBe('Title');
    expect(sel.anchorOffset).toBe(0);
    for (const type of ['beforeinput', 'paste', 'drop', 'cut']) {
      const e = new Event(type, { bubbles: true, cancelable: true });
      root.querySelector('p')!.dispatchEvent(e);
      expect(e.defaultPrevented, type).toBe(true);
    }
  });

  it('a second toggle turns it off, keeps the selection, and lets input events through again', () => {
    mount();
    toggleCaretBrowsing('p1');
    const text = root.querySelector('p')!.firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 0, text, 4);
    expect(toggleCaretBrowsing('p1')).toBe(true);
    expect(caretBrowsingOn('p1')).toBe(false);
    expect(root.hasAttribute('contenteditable')).toBe(false);
    expect(root.hasAttribute(CARET_BROWSING_ATTR)).toBe(false);
    expect(document.getSelection()!.toString()).toBe('Some');
    const e = new Event('beforeinput', { bubbles: true, cancelable: true });
    root.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  it('keeps a selection the reader already made inside the body', () => {
    mount();
    const text = root.querySelector('p')!.firstChild!;
    document.getSelection()!.setBaseAndExtent(text, 5, text, 9);
    toggleCaretBrowsing('p1');
    expect(document.getSelection()!.toString()).toBe('body');
  });

  it('leaves the key alone for a panel that offers no caret', () => {
    expect(toggleCaretBrowsing('nobody')).toBe(false);
    root = document.createElement('div');
  });

  /*
   * MT-10/11 feedback — the body menu's Enter Caret Selection Mode starts the caret where the menu was opened. An HTML
   * page's caret lives in its frame's document, which reads the window's point offset by the frame.
   */
  it('starts the caret at a point in the window, read through a frame for a page in one', () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      doc.body.innerHTML = '<p>Page text</p>';
      root = doc.body as HTMLDivElement;
      frame.getBoundingClientRect = () => new DOMRect(100, 50, 400, 300);
      const text = doc.querySelector('p')!.firstChild!;
      const asked: [number, number][] = [];
      (doc as { caretRangeFromPoint?: unknown }).caretRangeFromPoint = (x: number, y: number): Range => {
        asked.push([x, y]);
        const r = doc.createRange();
        r.setStart(text, 5);
        r.collapse(true);
        return r;
      };
      unregister = registerCaretBrowsing('p1', () => root);

      expect(toggleCaretBrowsing('p1', { x: 130, y: 70 })).toBe(true);
      expect(asked[0], 'the frame reads the point in its own coordinates').toEqual([30, 20]);
      const sel = doc.getSelection()!;
      expect(sel.anchorNode).toBe(text);
      expect(sel.anchorOffset).toBe(5);
    } finally {
      unregister?.();
      unregister = null;
      frame.remove();
      root = document.createElement('div');
    }
  });

  /*
   * A menu opened over an HTML page (a right-click, which keeps the mode, or the keyboard's) takes focus from the page's
   * root, and closing it focuses the frame element, which in Chromium gives the frame's window focus but no element in
   * it: the caret keys then moved nothing. The frame's focus puts it back on the root, the selection kept.
   */
  it('focuses a page’s root again, its selection kept, when the frame gets focus back', () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    try {
      const doc = frame.contentDocument!;
      doc.body.innerHTML = '<p>Page text</p>';
      root = doc.body as HTMLDivElement;
      unregister = registerCaretBrowsing('p1', () => root);
      toggleCaretBrowsing('p1');
      const text = doc.querySelector('p')!.firstChild!;
      doc.getSelection()!.setBaseAndExtent(text, 0, text, 4);
      const focused: number[] = [];
      const own = root.focus.bind(root);
      root.focus = (options?: FocusOptions) => {
        focused.push(1);
        own(options);
      };

      frame.dispatchEvent(new FocusEvent('focus'));
      expect(focused.length, 'the root is focused again').toBe(1);
      expect(doc.getSelection()!.toString()).toBe('Page');

      toggleCaretBrowsing('p1');
      frame.dispatchEvent(new FocusEvent('focus'));
      expect(focused.length, 'out of the mode the frame is left alone').toBe(1);
    } finally {
      unregister?.();
      unregister = null;
      frame.remove();
      root = document.createElement('div');
    }
  });

  it('turns the caret off when the body unmounts', () => {
    mount();
    toggleCaretBrowsing('p1');
    unregister!();
    unregister = null;
    expect(root.hasAttribute(CARET_BROWSING_ATTR)).toBe(false);
    expect(toggleCaretBrowsing('p1')).toBe(false);
  });
});
