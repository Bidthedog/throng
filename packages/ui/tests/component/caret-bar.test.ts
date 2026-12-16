/**
 * Caret Selection Mode's caret: a bar in the highlight colour, a few pixels wide, standing in the panel frame and
 * following the caret, in every form of the mode. The engine's own caret was a pixel wide and, in a PDF, nearly lost.
 *
 * Layer: component — jsdom has the panel frame, the editable root, focus and the selection; it lays nothing out, so
 * the boxes the bar is placed from are stubbed.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CARET_BAR_CLASS, showCaretBar } from '../../src/renderer/common/caret-bar.js';
import { caretBrowse } from '../../src/renderer/preview/caret-browsing.js';

const box = (left: number, top: number, width: number, height: number): DOMRect => new DOMRect(left, top, width, height);

function stubBox(el: Element, rect: DOMRect): void {
  el.getBoundingClientRect = () => rect;
}

let host: HTMLDivElement;
let root: HTMLDivElement;

function mount(): void {
  host = document.createElement('div');
  host.setAttribute('data-panel-host', 'p1');
  root = document.createElement('div');
  root.tabIndex = -1;
  root.innerHTML = '<p>Some body text</p>';
  host.appendChild(root);
  document.body.appendChild(host);
  stubBox(host, box(100, 50, 400, 300));
  stubBox(root, box(101, 51, 398, 298));
}

afterEach(() => {
  host.remove();
});

const bars = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(`.${CARET_BAR_CLASS}`)];

describe('the caret bar', () => {
  it('stands in the panel frame at the caret, a line high, while its owner has focus', () => {
    mount();
    root.focus();
    const bar = showCaretBar(root, () => ({ x: 140, top: 80, height: 18 }));
    const [el] = bars();
    expect(el).toBeDefined();
    expect(el!.hidden).toBe(false);
    expect(el!.style.left).toBe('40px');
    expect(el!.style.top).toBe('30px');
    expect(el!.style.height).toBe('18px');
    expect(el!.getAttribute('aria-hidden')).toBe('true');
    bar.remove();
    expect(bars()).toHaveLength(0);
  });

  it('hides while focus is elsewhere and while the caret is scrolled out of view', () => {
    mount();
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    let at = { x: 140, top: 80, height: 18 };
    root.focus();
    const bar = showCaretBar(root, () => at);
    outside.focus();
    bar.refresh();
    expect(bars()[0]!.hidden).toBe(true);
    root.focus();
    bar.refresh();
    expect(bars()[0]!.hidden).toBe(false);
    at = { x: 140, top: 400, height: 18 };
    bar.refresh();
    expect(bars()[0]!.hidden).toBe(true);
    bar.remove();
    outside.remove();
  });
});

describe('the caret bar in a preview’s caret browsing', () => {
  it('is drawn while the caret is on, over a native caret made transparent, and goes with it', () => {
    mount();
    root.style.caretColor = 'red';
    const off = caretBrowse(root);
    expect(bars()).toHaveLength(1);
    expect(root.style.caretColor).toBe('transparent');
    off();
    expect(bars()).toHaveLength(0);
    expect(root.style.caretColor).toBe('red');
  });
});

describe('the caret bar’s style', () => {
  const css = readFileSync(resolve(__dirname, '../../src/renderer/theme.css'), 'utf8');
  const rule = new RegExp(`^\\.${CARET_BAR_CLASS} \\{([^}]*)\\}`, 'm').exec(css)?.[1] ?? '';

  it('is a solid bar in the highlight colour, wider than the engine’s one-pixel caret', () => {
    expect(rule).toMatch(/background:\s*var\(--throng-colour-activePanelBorder/);
    const width = /(?:^|\s)width:\s*(\d+)px/.exec(rule);
    expect(Number(width?.[1])).toBeGreaterThanOrEqual(2);
    expect(Number(width?.[1])).toBeLessThanOrEqual(3);
    expect(rule).toMatch(/pointer-events:\s*none/);
    expect(rule).not.toMatch(/animation/);
  });
});
