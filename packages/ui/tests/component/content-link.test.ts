/**
 * Constitution VI, *Every link acts the same* (#755): a link throng's own UI draws (the About window's licence and
 * package links, a notice's link) takes the shared gesture exactly as a terminal's, an editor's or a preview's does. A
 * plain click shows the plain-click hint and opens nothing; Ctrl+click and the key bound to `preview.followLink` open
 * it through the one external route; its hover says how.
 *
 * Layer: component — the gesture is the rendered link's own click and key handling.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentLink } from '../../src/renderer/links/content-link.js';
import { hideLinkHint, linkHintNow } from '../../src/renderer/links/link-hint-store.js';
import { HELD_TITLE } from '../../src/renderer/common/title-tooltips.js';

const URL = 'https://example.test/licence';
let openExternal: ReturnType<typeof vi.fn>;

beforeEach(() => {
  openExternal = vi.fn();
  Reflect.set(window, 'throng', { linkUri: { openExternal, refusedSchemes: () => Promise.resolve([]) } });
});

afterEach(() => {
  act(() => hideLinkHint());
  Reflect.deleteProperty(window, 'throng');
});

const link = (): HTMLElement => screen.getByTestId('link');

describe('a link throng’s own UI draws takes the shared link gesture', () => {
  it('a plain click shows the plain-click hint and opens nothing', () => {
    render(createElement(ContentLink, { href: URL, testId: 'link' }, 'Licence'));
    const e = fireEvent.click(link());
    expect(e, 'the click was not prevented').toBe(false);
    expect(linkHintNow()?.text).toBe('Ctrl+Click to open in system browser');
    expect(openExternal).not.toHaveBeenCalled();
  });

  it('Ctrl+click opens it through the one external route', () => {
    render(createElement(ContentLink, { href: URL, testId: 'link' }, 'Licence'));
    fireEvent.click(link(), { ctrlKey: true });
    expect(openExternal).toHaveBeenCalledWith(URL);
  });

  it('the key bound to preview.followLink opens it, and Enter alone does not', () => {
    render(createElement(ContentLink, { href: URL, testId: 'link' }, 'Licence'));
    fireEvent.keyDown(link(), { key: 'Enter', code: 'Enter' });
    expect(openExternal).not.toHaveBeenCalled();
    fireEvent.keyDown(link(), { key: 'Enter', code: 'Enter', ctrlKey: true });
    expect(openExternal).toHaveBeenCalledWith(URL);
  });

  it('says how to follow it on hover, and holds its target for the follow modifier', () => {
    render(createElement(ContentLink, { href: URL, testId: 'link' }, 'Licence'));
    expect(link()).toHaveAttribute('title', 'Ctrl+Click/Ctrl+Enter to follow (external)');
    expect(link()).toHaveAttribute(HELD_TITLE, URL);
  });

  it('an action link runs its action instead of opening its address', () => {
    const onFollow = vi.fn();
    render(createElement(ContentLink, { href: '#prefs', onFollow, destination: { kind: 'stays' }, testId: 'link' }, 'Prefs'));
    fireEvent.click(link(), { ctrlKey: true });
    expect(onFollow).toHaveBeenCalledTimes(1);
    expect(openExternal).not.toHaveBeenCalled();
  });
});
