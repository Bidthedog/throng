// @vitest-environment-options { "url": "throng-help://app/guide/" }
/**
 * The guide page's half of the Help window's keyboard (083 slice 1 row 3): `site/assets/site.js`, run in a page served
 * from the guide's scheme, tells throng (on its console) when Tab leaves its edges or an Esc is left unused, and focuses
 * its own first or last stop when the toolbar hands the keyboard over. Layer: component — the shipped script in a
 * document.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const SCRIPT = readFileSync(resolve(__dirname, '../../../../site/assets/site.js'), 'utf8');
let said: string[] = [];
let realRects: PropertyDescriptor | undefined;

beforeAll(() => {
  // jsdom lays nothing out, so every element reports no boxes; a browser reports one for each shown stop.
  realRects = Object.getOwnPropertyDescriptor(Element.prototype, 'getClientRects');
  Element.prototype.getClientRects = function (this: Element) {
    return [{}] as unknown as DOMRectList;
  };
  vi.spyOn(console, 'info').mockImplementation((line: unknown) => {
    said.push(String(line));
  });
  document.body.innerHTML =
    '<a href="/guide/a/" id="a">A</a><input id="search" type="search"><a href="/guide/b/" id="b">B</a>';
  new Function(SCRIPT)();
});

afterAll(() => {
  if (realRects) Object.defineProperty(Element.prototype, 'getClientRects', realRects);
  vi.restoreAllMocks();
});

function key(target: Element, init: KeyboardEventInit): KeyboardEvent {
  said = [];
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}

const el = (id: string): HTMLElement => document.getElementById(id)!;

describe("the guide page's keys in the Help window", () => {
  it('runs on the guide scheme', () => {
    expect(window.location.protocol).toBe('throng-help:');
  });

  it('Tab past its last stop hands the keyboard to the toolbar', () => {
    el('b').focus();
    const e = key(el('b'), { key: 'Tab' });
    expect(e.defaultPrevented).toBe(true);
    expect(said).toEqual(['throng-help:key:toolbar-first']);
  });

  it('Shift+Tab before its first stop hands it to the toolbar, at its last', () => {
    el('a').focus();
    key(el('a'), { key: 'Tab', shiftKey: true });
    expect(said).toEqual(['throng-help:key:toolbar-last']);
  });

  it('Tab between stops is the page\'s own', () => {
    el('a').focus();
    const e = key(el('a'), { key: 'Tab' });
    expect(e.defaultPrevented).toBe(false);
    expect(said).toEqual([]);
  });

  it('an unused Esc closes the window, but a search box holding text keeps it', () => {
    el('a').focus();
    key(el('a'), { key: 'Escape' });
    expect(said).toEqual(['throng-help:key:close']);
    const search = el('search') as HTMLInputElement;
    search.value = 'tabs';
    search.focus();
    key(search, { key: 'Escape' });
    expect(said).toEqual([]);
  });

  it('the toolbar handing the keyboard over lands on the first or last stop', () => {
    const focusEdge = (window as unknown as { __throngFocusEdge: (edge: string) => void }).__throngFocusEdge;
    focusEdge('last');
    expect(document.activeElement).toBe(el('b'));
    focusEdge('first');
    expect(document.activeElement).toBe(el('a'));
  });
});
