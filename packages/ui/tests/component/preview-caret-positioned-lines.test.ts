/**
 * MT-11 feedback — in a PDF's Caret Selection Mode it was not clear where the caret was or what was selected. Measured
 * in the built app: a PDF's text layer is one absolutely positioned span per line, with a positioned `<br>` between,
 * and the engine's caret keys stopped between the span and the `<br>` (no box, so no caret drawn) at every line's end,
 * while Up and Down never reached another line's text at all.
 *
 * Layer: component — the caret's root, its selection and the keys, over a text layer shaped as PDF.js draws it. jsdom
 * lays nothing out, so each span's box (and a caret's, ten pixels a character) is given here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerCaretBrowsing, toggleCaretBrowsing } from '../../src/renderer/preview/caret-browsing.js';

let unregister: (() => void) | null = null;
let root: HTMLDivElement;

const CHAR = 10;
const LINE = 20;

/** Three lines, as PDF.js draws a page's text: a positioned span each, a `<br>` between. */
function mountTextLayer(): HTMLDivElement {
  root = document.createElement('div');
  root.tabIndex = 0;
  root.innerHTML = [
    '<div class="layer" style="position: absolute">',
    '<span style="position: absolute" data-x="100" data-y="100">First line</span><br style="position: absolute">',
    '<span style="position: absolute" data-x="100" data-y="140">Second line</span><br style="position: absolute">',
    '<span style="position: absolute" data-x="100" data-y="180">Third</span>',
    '</div>',
  ].join('');
  document.body.appendChild(root);
  unregister = registerCaretBrowsing('pdf', () => root);
  return root;
}

const spanBox = (el: Element): DOMRect => {
  const x = Number(el.getAttribute('data-x'));
  const y = Number(el.getAttribute('data-y'));
  return new DOMRect(x, y, (el.textContent ?? '').length * CHAR, LINE);
};

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute('data-x') ? spanBox(this) : new DOMRect(0, 0, 0, 0);
  });
  // A collapsed range in a span's text: the caret's box, a character's width per offset.
  Range.prototype.getBoundingClientRect = function (this: Range): DOMRect {
    const el = this.startContainer.parentElement;
    if (el === null || !el.hasAttribute('data-x')) return new DOMRect(0, 0, 0, 0);
    const box = spanBox(el);
    return new DOMRect(box.left + this.startOffset * CHAR, box.top, 0, LINE);
  };
});

afterEach(() => {
  unregister?.();
  unregister = null;
  root.remove();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
});

const line = (n: number): Text => root.querySelectorAll('span')[n]!.firstChild as Text;
const caretAt = (text: Text, offset: number): void => void document.getSelection()!.collapse(text, offset);
const press = (key: string, shiftKey = false): boolean =>
  root.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
const focus = (): [Node | null, number] => [document.getSelection()!.focusNode, document.getSelection()!.focusOffset];

describe('the caret keys in a PDF’s text layer', () => {
  it('Right at a line’s end goes straight to the next line’s start, and Left back to its end', () => {
    mountTextLayer();
    toggleCaretBrowsing('pdf');
    caretAt(line(0), 10);
    expect(press('ArrowRight'), 'the key is taken').toBe(false);
    expect(focus()).toEqual([line(1), 0]);
    expect(press('ArrowLeft')).toBe(false);
    expect(focus()).toEqual([line(0), 10]);
  });

  it('leaves Right and Left inside a line to the engine', () => {
    mountTextLayer();
    toggleCaretBrowsing('pdf');
    caretAt(line(0), 3);
    expect(press('ArrowRight'), 'the engine moves it').toBe(true);
    expect(press('ArrowLeft')).toBe(true);
  });

  it('Down and Up go to the line below and above, keeping their place across past a shorter line', () => {
    mountTextLayer();
    toggleCaretBrowsing('pdf');
    caretAt(line(0), 4);
    expect(press('ArrowDown')).toBe(false);
    expect(focus()).toEqual([line(1), 4]);
    expect(press('ArrowUp')).toBe(false);
    expect(focus()).toEqual([line(0), 4]);

    caretAt(line(1), 9);
    press('ArrowDown');
    expect(focus(), '"Third" is shorter: its end').toEqual([line(2), 5]);
    expect(press('ArrowDown'), 'the last line keeps the caret').toBe(false);
    expect(focus()).toEqual([line(2), 5]);
    press('ArrowUp');
    expect(focus(), 'back to where it was across').toEqual([line(1), 9]);
  });

  it('Shift with them extends the selection from where it started', () => {
    mountTextLayer();
    toggleCaretBrowsing('pdf');
    caretAt(line(0), 6);
    press('ArrowDown', true);
    const selection = document.getSelection()!;
    expect([selection.anchorNode, selection.anchorOffset]).toEqual([line(0), 6]);
    expect(focus()).toEqual([line(1), 6]);
    expect(selection.toString()).toContain('line');
  });

  /*
   * Feedback on the multipage PDF in Two Pages: Up and Down went to whichever page's line lay nearest, so the caret
   * swapped between page 1 and page 2 beside it. Measured in the built app, Down from page 1's top:
   * p1 "Go to page 6" -> p2 "Page 2" -> p1 "Web link" -> p2 "Back to contents" -> p3.
   */
  describe('in a spread, two pages side by side', () => {
    /**
     * Page 1 at the left, page 2 at the right with its lines between page 1’s, and page 3 not drawn yet. Only a page’s
     * left edge counts: the caret keeps its place across from there.
     */
    function mountSpread(): void {
      root = document.createElement('div');
      root.tabIndex = 0;
      root.innerHTML = [
        '<div data-pdf-page="1" data-x="100" data-y="80"><canvas width="600"></canvas><div class="layer">',
        '<span style="position: absolute" data-x="100" data-y="100">First line</span><br style="position: absolute">',
        '<span style="position: absolute" data-x="100" data-y="140">Second line</span><br style="position: absolute">',
        '<span style="position: absolute" data-x="100" data-y="180">Third</span>',
        '</div></div>',
        '<div data-pdf-page="2" data-x="400" data-y="80"><canvas width="600"></canvas><div class="layer">',
        '<span style="position: absolute" data-x="400" data-y="120">Page two top</span><br style="position: absolute">',
        '<span style="position: absolute" data-x="400" data-y="160">Page two end</span>',
        '</div></div>',
        '<div data-pdf-page="3"><canvas width="0"></canvas><div class="layer"></div></div>',
      ].join('');
      document.body.appendChild(root);
      unregister = registerCaretBrowsing('pdf', () => root);
      toggleCaretBrowsing('pdf');
    }

    it('Down keeps to the page’s own lines, then goes to the next page’s first line', () => {
      mountSpread();
      caretAt(line(0), 4);
      const seen: [Node | null, number][] = [];
      for (let i = 0; i < 4; i++) {
        press('ArrowDown');
        seen.push(focus());
      }
      expect(seen).toEqual([
        [line(1), 4],
        [line(2), 4],
        [line(3), 4],
        [line(4), 4],
      ]);
    });

    it('Up past a page’s first line goes to the last line of the page before, though it sits beside it', () => {
      mountSpread();
      caretAt(line(4), 2);
      const seen: [Node | null, number][] = [];
      for (let i = 0; i < 4; i++) {
        press('ArrowUp');
        seen.push(focus());
      }
      expect(seen).toEqual([
        [line(3), 2],
        [line(2), 2],
        [line(1), 2],
        [line(0), 2],
      ]);
    });

    it('Shift with Down extends the selection to the next page in page order', () => {
      mountSpread();
      caretAt(line(1), 0);
      press('ArrowDown', true);
      press('ArrowDown', true);
      const selection = document.getSelection()!;
      expect([selection.anchorNode, selection.anchorOffset]).toEqual([line(1), 0]);
      expect(focus()).toEqual([line(3), 0]);
    });

    it('Right at a page’s last line goes to the next page’s first, and Left back', () => {
      mountSpread();
      caretAt(line(2), 5);
      press('ArrowRight');
      expect(focus()).toEqual([line(3), 0]);
      press('ArrowLeft');
      expect(focus()).toEqual([line(2), 5]);
    });

    it('past the last page drawn, Down brings the next page into view and keeps the caret', () => {
      mountSpread();
      const page3 = root.querySelector('[data-pdf-page="3"]') as HTMLElement;
      const shown = vi.fn();
      page3.scrollIntoView = shown;
      caretAt(line(4), 3);
      expect(press('ArrowDown'), 'the key is taken').toBe(false);
      expect(focus()).toEqual([line(4), 3]);
      expect(shown).toHaveBeenCalled();
    });
  });

  it('leaves text laid out in lines to the engine', () => {
    root = document.createElement('div');
    root.innerHTML = '<p>First line</p><p>Second line</p>';
    document.body.appendChild(root);
    unregister = registerCaretBrowsing('md', () => root);
    toggleCaretBrowsing('md');
    caretAt(root.querySelector('p')!.firstChild as Text, 10);
    expect(press('ArrowDown')).toBe(true);
    expect(press('ArrowRight')).toBe(true);
  });
});
