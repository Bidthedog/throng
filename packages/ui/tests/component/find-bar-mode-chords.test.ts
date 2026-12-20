/**
 * Match case and Whole word from the keyboard (083 re-plan row 19): `search.toggleCaseSensitive` (`Alt+C`) and
 * `search.toggleWholeWord` (`Alt+W`) flip the find bar's toggles while focus is inside the bar, on an editor, a preview
 * and a terminal alike, and do nothing anywhere else, so a shell keeps the keys. The toggles' hover titles name them.
 *
 * Layer: component — the rule is about where focus is when the key lands, which needs the rendered bar and real
 * keydown events; the store's `toggleMode` alone cannot show it.
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FindBar } from '../../src/renderer/search/find-bar.js';
import {
  registerPanelSearch,
  unregisterPanelSearch,
  type SearchController,
} from '../../src/renderer/search/search-controller.js';
import { __resetFindState, openFind, type FindPanelKind } from '../../src/renderer/search/search-store.js';

const PANEL = 'panel-1';
const NONE = { current: 0, total: 0 };

function controller(kind: FindPanelKind): SearchController {
  const base = {
    seedFromSelection: () => '',
    restore: () => NONE,
    refresh: () => NONE,
    currentFrom: () => null,
    setQuery: () => NONE,
    findNext: () => NONE,
    findPrevious: () => NONE,
    close: () => {},
  };
  if (kind === 'editor') {
    return { ...base, panelKind: 'editor', replaceCurrent: () => NONE, replaceAll: () => NONE, isReadOnly: () => false };
  }
  if (kind === 'terminal') {
    return {
      ...base,
      panelKind: 'terminal',
      scrollLines: () => {},
      scrollPages: () => {},
      scrollToTop: () => {},
      scrollToLiveBottom: () => {},
      onCountChange: () => () => {},
    };
  }
  return { ...base, panelKind: 'preview' };
}

beforeEach(() => {
  __resetFindState();
});

afterEach(() => {
  unregisterPanelSearch(PANEL);
  __resetFindState();
});

/** The bar open on `kind`, with a text box beside it standing in for the panel's content. */
function mount(kind: FindPanelKind) {
  registerPanelSearch(PANEL, controller(kind));
  render(
    createElement(
      'div',
      null,
      createElement('textarea', { 'data-testid': 'content', key: 'content' }),
      createElement(FindBar, { panelId: PANEL, key: 'bar' }),
    ),
  );
  act(() => openFind(PANEL, kind));
  return userEvent.setup({ delay: null });
}

const pressed = (testId: string): string | null => screen.getByTestId(testId).getAttribute('aria-pressed');

describe.each<FindPanelKind>(['editor', 'preview', 'terminal'])('a %s find bar', (kind) => {
  it('Alt+C flips Match case and Alt+W flips Whole word while focus is in the find box', async () => {
    const user = mount(kind);
    screen.getByTestId('find-input').focus();
    await user.keyboard('{Alt>}c{/Alt}');
    expect([pressed('find-match-case'), pressed('find-whole-word')]).toEqual(['true', 'false']);
    await user.keyboard('{Alt>}w{/Alt}');
    expect([pressed('find-match-case'), pressed('find-whole-word')]).toEqual(['true', 'true']);
    await user.keyboard('{Alt>}c{/Alt}');
    expect(pressed('find-match-case')).toBe('false');
  });

  it('works from a toggle button too: anywhere inside the bar', async () => {
    const user = mount(kind);
    screen.getByTestId('find-next').focus();
    await user.keyboard('{Alt>}w{/Alt}');
    expect(pressed('find-whole-word')).toBe('true');
  });
});

describe('outside the find bar the keys reach the content', () => {
  it('leaves both toggles alone and the keydown unconsumed while focus is in the content', async () => {
    const user = mount('terminal');
    const content = screen.getByTestId('content');
    content.focus();
    const seen: boolean[] = [];
    content.addEventListener('keydown', (e) => {
      // Read once every handler has had the event: a bubbling window listener runs last.
      window.addEventListener('keydown', () => seen.push(e.defaultPrevented), { once: true });
    });
    await user.keyboard('{Alt>}c{/Alt}{Alt>}w{/Alt}');
    expect([pressed('find-match-case'), pressed('find-whole-word')]).toEqual(['false', 'false']);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((prevented) => !prevented)).toBe(true);
  });
});

describe('the toggles’ hover titles name their chords', () => {
  it('reads “Match case (Alt+C)” and “Whole word (Alt+W)” with the shipped bindings', () => {
    mount('editor');
    expect(screen.getByTestId('find-match-case').getAttribute('title')).toBe('Match case (Alt+C)');
    expect(screen.getByTestId('find-whole-word').getAttribute('title')).toBe('Whole word (Alt+W)');
  });
});
