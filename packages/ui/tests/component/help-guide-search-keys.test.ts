// @vitest-environment-options { "url": "throng-help://app/guide/" }
/**
 * 083 manual test — the Help window's search, while its results are open: Esc closed the whole window, Tab ran on out
 * of the results into the page, and Load more left focus on its button. Layer: component — the shipped script over the
 * markup Pagefind's UI draws (its class names, as `site.css` styles them).
 *
 * Pagefind draws each result Load more adds as an empty placeholder, then fills each in as its data arrives, last
 * first in the built app; a filled result holds its title link and a link for each heading under it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const SCRIPT = readFileSync(resolve(__dirname, '../../../../site/assets/site.js'), 'utf8');
let said: string[] = [];
let pagefindOptions: { translations?: Record<string, string> } | undefined;
let realRects: PropertyDescriptor | undefined;

const RESULT = (n: number): string =>
  `<li class="pagefind-ui__result"><a class="pagefind-ui__result-link" id="r${n}" href="/guide/p${n}/">Result ${n}</a></li>`;

const PLACEHOLDER = (n: number): string =>
  `<li class="pagefind-ui__result" id="li${n}"><div class="pagefind-ui__result-inner"></div></li>`;
/** Fills in a placeholder as Pagefind does when its data arrives: the title link, then one per heading under it. */
function fill(n: number): void {
  el(`li${n}`).innerHTML =
    `<div class="pagefind-ui__result-inner"><p class="pagefind-ui__result-title"><a class="pagefind-ui__result-link" id="r${n}" href="/guide/p${n}/">Result ${n}</a></p>` +
    `<div class="pagefind-ui__result-nested"><p class="pagefind-ui__result-title"><a class="pagefind-ui__result-link" id="r${n}a" href="/guide/p${n}/#a">A</a></p></div></div>`;
}

function draw(open: boolean): void {
  document.getElementById('search')!.innerHTML =
    '<form class="pagefind-ui__form"><input class="pagefind-ui__search-input" id="box" type="text" value="tab">' +
    '<button class="pagefind-ui__search-clear" id="x" type="button">Clear</button>' +
    `<div class="pagefind-ui__drawer${open ? '' : ' pagefind-ui__hidden'}" id="drawer"><ol class="pagefind-ui__results" id="results">` +
    // jsdom lays nothing out, so a closed drawer holds nothing here, as a hidden one shows nothing in a browser.
    (open ? RESULT(1) + RESULT(2) + '</ol><button class="pagefind-ui__button" id="more" type="button">Load more results</button>' : '</ol>') +
    '</div></form>';
  document.getElementById('x')!.addEventListener('click', () => {
    (document.getElementById('box') as HTMLInputElement).value = '';
    document.getElementById('drawer')!.classList.add('pagefind-ui__hidden');
  });
}

beforeAll(() => {
  realRects = Object.getOwnPropertyDescriptor(Element.prototype, 'getClientRects');
  Element.prototype.getClientRects = function (this: Element) {
    return [{}] as unknown as DOMRectList;
  };
  vi.spyOn(console, 'info').mockImplementation((line: unknown) => {
    said.push(String(line));
  });
  document.body.innerHTML =
    '<header class="top"><nav aria-label="Site"><a href="/#features" id="n1">Features</a></nav>' +
    '<div class="guide-search"><div id="search"></div></div></header>' +
    '<p>Text</p><a href="/guide/b/" id="b">B</a>';
  (window as unknown as { PagefindUI: unknown }).PagefindUI = function (options: typeof pagefindOptions) {
    pagefindOptions = options;
  };
  new Function(SCRIPT)();
});

beforeEach(() => {
  draw(true);
  said = [];
});

afterAll(() => {
  if (realRects) Object.defineProperty(Element.prototype, 'getClientRects', realRects);
  vi.restoreAllMocks();
});

function key(target: Element, init: KeyboardEventInit): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
}
const el = (id: string): HTMLElement => document.getElementById(id)!;

describe('the Help window search, while its results are open', () => {
  it('Esc closes the results and empties the box, keeping the window; a second Esc closes the window', () => {
    el('r1').focus();
    key(el('r1'), { key: 'Escape' });
    expect(said).toEqual([]);
    expect(el('drawer').classList.contains('pagefind-ui__hidden')).toBe(true);
    expect(document.activeElement).toBe(el('box'));
    key(el('box'), { key: 'Escape' });
    expect(said).toEqual(['throng-help:key:close']);
  });

  it('Tab goes round the box, its clear control, the results and Load more, and back to the box', () => {
    el('box').focus();
    const order = ['x', 'r1', 'r2', 'more', 'box'];
    for (const id of order) {
      key(document.activeElement!, { key: 'Tab' });
      expect(document.activeElement, `Tab to ${id}`).toBe(el(id));
    }
    key(el('box'), { key: 'Tab', shiftKey: true });
    expect(document.activeElement, 'Shift+Tab wraps back to Load more').toBe(el('more'));
    expect(said).toEqual([]);
  });

  it('Enter on Load more focuses the first result it adds, though Pagefind fills them in last first', async () => {
    el('more').focus();
    key(el('more'), { key: 'Enter' });
    const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
    el('results').insertAdjacentHTML('beforeend', PLACEHOLDER(3) + PLACEHOLDER(4) + PLACEHOLDER(5));
    await tick();
    for (const n of [5, 4, 3]) {
      fill(n);
      await tick();
    }
    expect(document.activeElement?.id).toBe('r3');
  });

  it('Esc with focus on the page, after a click in the results, closes the results and keeps the window', () => {
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    const e = key(document.body, { key: 'Escape' });
    expect(said).toEqual([]);
    expect(e.defaultPrevented).toBe(true);
    expect(el('drawer').classList.contains('pagefind-ui__hidden')).toBe(true);
    expect(document.activeElement).toBe(el('box'));
  });

  it('Esc with focus on the page and no search open closes the window', () => {
    draw(false);
    (el('box') as HTMLInputElement).value = '';
    (document.activeElement as HTMLElement | null)?.blur();
    key(document.body, { key: 'Escape' });
    expect(said).toEqual(['throng-help:key:close']);
  });

  it('with the results closed, Tab and Esc are the page\'s as before', () => {
    draw(false);
    el('x').focus();
    const tab = key(el('x'), { key: 'Tab' });
    expect(tab.defaultPrevented, 'Tab leaves the search for the text').toBe(false);
    key(el('box'), { key: 'Escape' });
    expect(said, 'the first Esc empties a box holding text').toEqual([]);
    expect((el('box') as HTMLInputElement).value).toBe('');
    key(el('box'), { key: 'Escape' });
    expect(said).toEqual(['throng-help:key:close']);
  });
});

describe("the search's result count", () => {
  // Pagefind writes the count and the typed text into these strings the way `text` does.
  const text = (name: string, count: number): string =>
    (pagefindOptions?.translations?.[name] ?? '').replace('[COUNT]', String(count)).replace(/\[SEARCH_TERM\]/, 'the');

  it('puts the typed text in single quotes', () => {
    expect(text('many_results', 66)).toBe("66 results for 'the'");
    expect(text('one_result', 1)).toBe("1 result for 'the'");
    expect(text('zero_results', 0)).toBe("No results for 'the'");
  });
});
