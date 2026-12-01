/**
 * 082 T365 — the first time About or the in-window Preferences panel opens in a session, its chunk may not have loaded. The
 * dialog's frame (a small empty box in the middle of the window, with a title and a ✕ and nothing in it) must not be drawn
 * until the content is there to fill it.
 *
 * Layer: component — each host, with the content module held back by a promise the test releases.
 *
 * ANTI-VACUITY: each case asserts the frame is absent while the chunk is pending AND present once it resolves, so a host
 * that never opens fails the second half, and one that draws the frame early fails the first.
 */
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const gates = vi.hoisted(() => {
  const make = () => {
    let release: () => void = () => undefined;
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { promise, release: () => release() };
  };
  return { about: make(), prefs: make() };
});

vi.mock('../../src/renderer/about/about-app.js', async () => {
  await gates.about.promise;
  const { createElement: h } = await import('react');
  return { AboutContent: () => h('div', { 'data-testid': 'about-content' }, 'about') };
});
vi.mock('../../src/renderer/preferences/preferences-app.js', async () => {
  await gates.prefs.promise;
  const { createElement: h } = await import('react');
  return { PreferencesPanelContent: () => h('div', { 'data-testid': 'prefs-content' }, 'prefs') };
});

import { AboutPanelHost } from '../../src/renderer/about/about-panel-host.js';
import { PreferencesPanelHost } from '../../src/renderer/preferences/preferences-panel-host.js';

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'throng');
});

describe('a dialog opened before its content has loaded draws nothing, then draws whole', () => {
  it('About', async () => {
    let push: (() => void) | null = null;
    Reflect.set(window, 'throng', { onAboutPanel: (cb: () => void) => ((push = cb), () => undefined) });
    render(createElement(AboutPanelHost));
    await act(async () => push?.());
    expect(screen.queryByTestId('about-modal'), 'no empty frame while the content is loading').toBeNull();
    expect(document.querySelector('.throng-modal')).toBeNull();
    gates.about.release();
    expect(await screen.findByTestId('about-modal')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('about-content')).toBeInTheDocument());
  });

  it('the in-window Preferences panel', async () => {
    let push: ((r: { tab: 'settings' }) => void) | null = null;
    Reflect.set(window, 'throng', {
      onPreferencesPanel: (cb: (r: { tab: 'settings' }) => void) => ((push = cb), () => undefined),
      takePreferencesPanelRequest: () => Promise.resolve(null),
    });
    render(createElement(PreferencesPanelHost));
    await act(async () => push?.({ tab: 'settings' }));
    expect(screen.queryByTestId('prefs-panel'), 'no empty frame while the content is loading').toBeNull();
    gates.prefs.release();
    expect(await screen.findByTestId('prefs-panel')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('prefs-content')).toBeInTheDocument());
  });
});
