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
  // The page's shape: the website's skip link, the site's header (its nav of links), the search box, the guide's page
  // list (the open page, a closed reference section), text, a link, a closed section (its summary is a stop, its links
  // are not until it opens), and a search clear control hidden while the box is empty, last.
  document.body.innerHTML =
    '<a class="skip" href="#main">Skip to content</a>' +
    '<a href="/guide/a/" id="a">A</a>' +
    '<header class="top"><nav aria-label="Site"><a href="/#features" id="n1">Features</a><a href="/#install" id="n2">Install</a>' +
    '<a href="/guide/" id="n3">Guide</a></nav></header>' +
    '<input id="search" type="search">' +
    '<nav class="guide-nav" aria-label="Guide"><ul><li><a href="/guide/" id="g1">Start</a></li>' +
    '<li><a href="/guide/layout/" id="g2" aria-current="page">Layout</a></li>' +
    '<li><details class="guide-nav__ref" id="gd"><summary id="gs">Reference</summary>' +
    '<ul><li><a href="/guide/ref/" id="g3">Overview</a></li></ul></details></li>' +
    '<li><a href="/guide/z/" id="g4">Last</a></li></ul></nav>' +
    '<p id="para">Some text</p><a href="/guide/b/" id="b">B</a>' +
    '<details id="det"><summary id="sum">Reference</summary><a href="/guide/c/" id="inner">C</a></details>' +
    '<button id="clear" style="visibility: hidden">Clear search</button>';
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
    el('sum').focus();
    const e = key(el('sum'), { key: 'Tab' });
    expect(e.defaultPrevented).toBe(true);
    expect(said).toEqual(['throng-help:key:toolbar-first']);
  });

  it("a closed section's summary is a stop, and its links and a hidden control are not (MT-02, #442)", () => {
    el('b').focus();
    expect(key(el('b'), { key: 'Tab' }).defaultPrevented).toBe(false);
    el('sum').focus();
    const back = key(el('sum'), { key: 'Tab', shiftKey: true });
    expect(back.defaultPrevented).toBe(false);
    expect(said).toEqual([]);
  });

  it('Shift+Tab after a click in the text is the page\'s own, as Tab is (MT-02, #442)', () => {
    (document.activeElement as HTMLElement | null)?.blur();
    el('para').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(document.activeElement).toBe(document.body);
    expect(key(document.body, { key: 'Tab', shiftKey: true }).defaultPrevented).toBe(false);
    expect(key(document.body, { key: 'Tab' }).defaultPrevented).toBe(false);
    expect(said).toEqual([]);
  });

  it("the site's nav is one Tab stop, walked with Left and Right, wrapping (MT-02, #442)", () => {
    const [n1, n2, n3] = ['n1', 'n2', 'n3'].map(el);
    expect([n1!.tabIndex, n2!.tabIndex, n3!.tabIndex]).toEqual([0, -1, -1]);
    n1!.focus();
    expect(key(n1!, { key: 'ArrowRight' }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(n2);
    expect([n1!.tabIndex, n2!.tabIndex]).toEqual([-1, 0]);
    key(n2!, { key: 'ArrowLeft' });
    key(n1!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(n3);
    key(n3!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(n1);
    key(n1!, { key: 'End' });
    expect(document.activeElement).toBe(n3);
    key(n3!, { key: 'Home' });
    expect(document.activeElement).toBe(n1);
  });

  it("the guide's page list is one Tab stop, the open page's entry, walked with Up and Down (MT-02, #442)", () => {
    const [g1, g2, gs, g3, g4] = ['g1', 'g2', 'gs', 'g3', 'g4'].map(el);
    expect([g1!.tabIndex, g2!.tabIndex, gs!.tabIndex, g3!.tabIndex, g4!.tabIndex]).toEqual([-1, 0, -1, -1, -1]);
    g2!.focus();
    expect(key(g2!, { key: 'ArrowDown' }).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(gs);
    // A closed section's pages are passed by, and the list stops at its ends.
    key(gs!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(g4);
    key(g4!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(g4);
    key(g4!, { key: 'Home' });
    expect(document.activeElement).toBe(g1);
    key(g1!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(g1);
    key(g1!, { key: 'End' });
    expect(document.activeElement).toBe(g4);
    key(g4!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(gs);
    // Right opens a section, so Down reaches its pages; Left closes it.
    key(gs!, { key: 'ArrowRight' });
    expect((el('gd') as HTMLDetailsElement).open).toBe(true);
    key(gs!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(g3);
    expect(document.querySelectorAll('.guide-nav [tabindex="0"]')).toHaveLength(1);
    expect(g3!.tabIndex).toBe(0);
  });

  it('Tab and Shift+Tab leave the page list from the entry last moved to, both ways (MT-02, #442)', () => {
    el('g3').focus();
    expect(key(el('g3'), { key: 'Tab' }).defaultPrevented).toBe(false);
    expect(key(el('g3'), { key: 'Tab', shiftKey: true }).defaultPrevented).toBe(false);
    expect(said).toEqual([]);
  });

  it('a section closed over the entry holding the stop hands it to its summary (MT-02, #442)', async () => {
    (el('gd') as HTMLDetailsElement).open = true;
    await new Promise((done) => setTimeout(done, 0));
    el('g3').focus();
    key(el('gs'), { key: 'ArrowLeft' });
    expect((el('gd') as HTMLDetailsElement).open).toBe(false);
    await new Promise((done) => setTimeout(done, 0));
    expect(el('gs').tabIndex).toBe(0);
    expect(el('g3').tabIndex).toBe(-1);
  });

  // 083 manual test — Enter on a page loads it, and the new page started with focus at its top.
  it('Enter on a page entry asks the page it loads to focus its own entry; Enter on a summary does not', () => {
    window.name = '';
    key(el('gs'), { key: 'Enter' });
    expect(window.name).toBe('');
    key(el('g4'), { key: 'Enter' });
    expect(window.name).toBe('throng-help:list-focus');
    window.name = '';
  });

  // 083 manual test — the header and the page list are sticky under a scroll padding, so the browser's own focus
  // scrolled the text up whenever Tab or an arrow reached a stop in them.
  it('moves focus into the sticky header and page list without scrolling the page; text links scroll as before', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    try {
      el('b').focus();
      focus.mockClear();
      const back = key(el('b'), { key: 'Tab', shiftKey: true });
      expect(back.defaultPrevented, 'Shift+Tab from the text into the page list').toBe(true);
      expect(document.activeElement?.closest('.guide-nav')).not.toBeNull();
      expect(focus.mock.calls.at(-1)?.[0]).toEqual({ preventScroll: true });

      el('n1').focus();
      focus.mockClear();
      key(el('n1'), { key: 'ArrowRight' });
      expect(document.activeElement).toBe(el('n2'));
      expect(focus.mock.calls.at(-1)?.[0]).toEqual({ preventScroll: true });

      el('b').focus();
      const forward = key(el('b'), { key: 'Tab' });
      expect(forward.defaultPrevented, 'a stop in the text is left to the browser').toBe(false);
    } finally {
      focus.mockRestore();
    }
  });

  it("drops the website's skip link, which in the Help window is one stop more (MT-02, #442)", () => {
    expect(document.querySelector('a.skip')).toBeNull();
  });

  it('Shift+Tab before its first stop hands it to the toolbar, at its last', () => {
    el('a').focus();
    key(el('a'), { key: 'Tab', shiftKey: true });
    expect(said).toEqual(['throng-help:key:toolbar-last']);
  });

  it('Tab between stops is the page\'s own', () => {
    el('b').focus();
    const e = key(el('b'), { key: 'Tab' });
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
    expect(document.activeElement).toBe(el('sum'));
    focusEdge('first');
    expect(document.activeElement).toBe(el('a'));
  });
});
