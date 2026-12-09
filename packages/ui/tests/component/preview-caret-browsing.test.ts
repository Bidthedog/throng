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

  it('turns the caret off when the body unmounts', () => {
    mount();
    toggleCaretBrowsing('p1');
    unregister!();
    unregister = null;
    expect(root.hasAttribute(CARET_BROWSING_ATTR)).toBe(false);
    expect(toggleCaretBrowsing('p1')).toBe(false);
  });
});
