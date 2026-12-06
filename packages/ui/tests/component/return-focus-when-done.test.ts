/**
 * A toolbar control pressed from the keyboard (New folder, Delete, Quick Open) gets focus back once what it opened is
 * over: a name box in the tree, a confirmation dialog, Quick Open's input. Focus the user puts on another control is left
 * there. Layer: component — real DOM focus moves, the frames advanced by hand.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelReturnFocus, returnFocusWhenDone } from '../../src/renderer/common/return-focus-when-done.js';

const add = (tag: string, attrs: Record<string, string> = {}, parent: HTMLElement = document.body): HTMLElement => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (tag === 'div') el.tabIndex = -1;
  parent.append(el);
  return el;
};

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

const setup = () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'setTimeout', 'clearTimeout'] });
  const control = add('button');
  const tree = add('div', { 'data-testid': 'tree' });
  const other = add('button');
  control.focus();
  returnFocusWhenDone(control, '[data-testid="tree"]');
  return { control, tree, other };
};

describe('returnFocusWhenDone', () => {
  it('comes back when a name box in the tree ends and the tree takes focus', () => {
    const { control, tree } = setup();
    const box = add('input', {}, tree);
    box.focus(); // the box opens: the action is still running
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(box);
    box.remove();
    tree.focus(); // the box ends and the tree takes focus for itself
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(control);
  });

  it('comes back when a dialog closes and focus drops to the page', () => {
    const { control } = setup();
    const dialog = add('div', { role: 'dialog' });
    const accept = add('button', {}, dialog);
    accept.focus();
    accept.blur(); // the dialog closes: focus goes to the body with nothing to land on
    dialog.remove();
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(control);
  });

  it('leaves focus on another control the user moved to', () => {
    const { other, tree } = setup();
    other.focus();
    tree.focus();
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(tree);
  });

  // Quick Open hands focus back to its opener itself. Right then moves to the next toolbar button, which sits inside the
  // area the control serves: it stays there.
  it('leaves focus on another member of the control’s own group, inside the area', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'setTimeout', 'clearTimeout'] });
    const tree = add('div', { 'data-testid': 'tree' });
    const toolbar = add('div', { 'data-tab-group': 'toolbar' }, tree);
    const control = add('button', {}, toolbar);
    const next = add('button', {}, toolbar);
    control.focus();
    returnFocusWhenDone(control, '[data-testid="tree"]');
    const input = add('input');
    input.focus(); // Quick Open's input
    control.focus(); // Quick Open closes and returns focus to its opener
    next.focus(); // the toolbar's Right moves on
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(next);
  });

  // Find in Files opens its input in a panel; Escape there gives focus to the workspace. From the keyboard, it comes back.
  it('comes back when Escape in what it opened sends focus elsewhere', () => {
    const { control, other } = setup();
    const input = add('input');
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    other.focus(); // the app puts focus on a panel
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(control);
  });

  it('leaves a later move alone when Escape kept focus in the input', () => {
    const { control, other } = setup();
    const input = add('input');
    input.focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); // clears the term, stays put
    for (let i = 0; i < 5; i += 1) vi.advanceTimersToNextFrame();
    other.focus();
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).toBe(other);
    expect(document.activeElement).not.toBe(control);
  });

  // A file chosen in Quick Open takes focus to its panel: the toolbar button must not take it back on the way.
  it('stays out of it once called off, wherever focus then goes', () => {
    const { control } = setup();
    const input = add('input');
    input.focus(); // Quick Open's input
    cancelReturnFocus(); // a file was chosen
    input.blur(); // the modal closes: focus drops to the page while the file opens
    input.remove();
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    expect(document.activeElement).not.toBe(control);
  });
});
