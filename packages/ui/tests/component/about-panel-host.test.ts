/**
 * 082 FR-170 — About throng as the shared modal inside the main window (native Wayland): it opens when main asks, blocks
 * the rest of the app while it is open, shows the same content as the About window, and Esc, the ✕ and Close return.
 *
 * Layer: component — the host over a stand-in for main's push and the About bridge.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigProvider } from '../../src/renderer/config/config-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { AboutPanelHost } from '../../src/renderer/about/about-panel-host.js';

let push: (() => void) | null = null;

beforeEach(() => {
  push = null;
  Reflect.set(window, 'throng', {
    config: { get: () => new Promise(() => undefined), onChange: () => () => undefined },
    onAboutPanel: (cb: () => void) => {
      push = cb;
      return () => {
        push = null;
      };
    },
    about: {
      get: () => Promise.resolve({ version: '9.9.9', author: 'A', repoUrl: 'https://example.test/repo', buildId: 'b123', licenseText: 'LICENCE' }),
      getThirdParty: () => Promise.resolve([{ name: 'pkg', version: '1', license: 'MIT', licenseUrl: '', projectUrl: '' }]),
    },
    openHelp: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'throng');
});

const mount = () =>
  render(
    createElement(
      ConfigProvider,
      null,
      createElement(
        NotificationProvider,
        null,
        createElement('div', { 'data-modal-inert-root': '', 'data-testid': 'app' }, createElement('button', { 'data-testid': 'behind' }, 'main content')),
        createElement(AboutPanelHost),
      ),
    ),
  );

describe('About as a modal in the main window (FR-170)', () => {
  it('is not there until main asks, then shows the About content in the shared modal', async () => {
    mount();
    expect(screen.queryByTestId('about-modal')).toBeNull();
    await act(async () => push?.());
    expect(await screen.findByTestId('about-modal')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('about-version').textContent).toBe('9.9.9'));
    expect((screen.getByTestId('about-licence-text') as HTMLTextAreaElement).value).toBe('LICENCE');
    await waitFor(() => expect(screen.getByTestId('about-thirdparty').textContent).toContain('pkg'));
  });

  it('blocks the rest of the app while it is open', async () => {
    mount();
    await act(async () => push?.());
    await screen.findByTestId('about-modal');
    expect(screen.getByTestId('app').hasAttribute('inert')).toBe(true);
    expect(screen.getByTestId('about-modal-overlay')).toBeInTheDocument();
  });

  it.each([
    ['Esc', () => fireEvent.keyDown(screen.getByTestId('about-modal'), { key: 'Escape' })],
    ['the ✕', () => fireEvent.click(screen.getByTestId('about-modal-close'))],
    ['Close', () => fireEvent.click(screen.getByTestId('about-close'))],
  ])('%s returns to the app, which is usable again', async (_name, act1) => {
    mount();
    await act(async () => push?.());
    await screen.findByTestId('about-close');
    act1();
    await waitFor(() => expect(screen.queryByTestId('about-modal')).toBeNull());
    expect(screen.getByTestId('app').hasAttribute('inert')).toBe(false);
  });
});
