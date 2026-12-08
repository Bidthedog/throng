/**
 * The control focus settled on last, kept so a dialog or toast closing with nowhere else to go can return there
 * (`common/settled-focus.ts`). Layer: component — focus events in a document.
 *
 * Its memory of earlier controls must never keep a removed one alive. It held the last eight focused elements, and
 * one of them is routinely an editor's text, which a re-render replaces: the removed element kept its whole editor
 * reachable, document and history included. A 1 MB Markdown file open in an editor beside its preview held a second
 * copy of the file this way (pipeline 48154410020, Windows memory calibration: the renderer's share doubled).
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  __resetSettledFocus,
  __settledCount,
  installSettledFocusTracker,
  settledFocus,
} from '../../src/renderer/common/settled-focus.js';

function button(label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  document.body.appendChild(b);
  return b;
}

beforeAll(() => installSettledFocusTracker(document));
afterEach(() => {
  __resetSettledFocus();
  document.body.replaceChildren();
});

describe('settled focus', () => {
  it('returns the last focused control still in the document', () => {
    const a = button('a');
    const b = button('b');
    a.focus();
    b.focus();
    expect(settledFocus()).toBe(b);
    b.remove();
    expect(settledFocus()).toBe(a);
  });

  it('lets go of a control once it has left the document', () => {
    const a = button('a');
    const b = button('b');
    a.focus();
    b.focus();
    a.remove();
    button('c').focus();
    // a is gone from the page, so it is gone from the list: only b and c are held.
    expect(__settledCount()).toBe(2);
  });
});
