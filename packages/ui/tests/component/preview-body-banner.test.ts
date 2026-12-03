/**
 * #779 — a preview body's own notice draws through the shared banner, in the panel's banner position: first in the
 * panel, above the body and outside it, so it pushes the body down rather than scrolling with it.
 *
 * Layer: component — the real panel with the shipped CSV and HTML views; what each body says is its own test file's.
 */
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { COLD, ROOT, mountMarkdownPreview, type MountedPreviewWindow } from './helpers/mount-preview-panel.js';

let pv: MountedPreviewWindow | undefined;

afterEach(() => {
  pv?.unmount();
  pv = undefined;
  document.body.replaceChildren();
});

/** The banner is a child of the panel's banner slot, which sits before the body host in the panel. */
function expectInBannerSlot(banner: HTMLElement, panelId: string): void {
  const panel = screen.getByTestId(`preview-${panelId}`);
  const body = screen.getByTestId(`preview-body-${panelId}`);
  expect(body.contains(banner)).toBe(false);
  const slot = banner.parentElement!;
  expect(slot.parentElement).toBe(panel);
  expect(slot.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
}

describe('a body notice draws in the panel banner slot (#779)', () => {
  it('CSV malformed: an error banner with Open in Editor, above the body', async () => {
    pv = await mountMarkdownPreview('a,b\n1,"open\n2,3\n', `${ROOT}/data.csv`, { providerId: 'csv' });
    const banner = await screen.findByTestId(`csv-malformed-${pv.id}`, {}, COLD);
    expect(banner).toHaveClass('panel-failure');
    expect(banner.dataset.tone).toBe('error');
    expect(banner.querySelector('.panel-failure__headline')?.textContent).toContain('starting on line 2');
    expect(within(banner).getByRole('button', { name: 'Open in Editor' })).toBeTruthy();
    expectInBannerSlot(banner, pv.id);
  });

  it('HTML scripts off: an info banner with Dismiss, above the body', async () => {
    pv = await mountMarkdownPreview('<html><body><h1>Hi</h1><script>x()</script></body></html>', `${ROOT}/site/page.html`, {
      providerId: 'html',
    });
    const banner = await screen.findByTestId(`preview-html-scripts-${pv.id}`, {}, COLD);
    expect(banner).toHaveClass('panel-failure', 'panel-failure--info');
    expect(banner.dataset.tone).toBe('info');
    expect(within(banner).getAllByRole('button').map((b) => b.textContent)).toEqual(['Dismiss']);
    expectInBannerSlot(banner, pv.id);
  });

  it('HTML blocked resources: a warning banner with Preferences and Dismiss, its source list as details', async () => {
    pv = await mountMarkdownPreview(
      '<html><body><img src="https://img.example.test/a.png" alt="A"></body></html>',
      `${ROOT}/site/page.html`,
      { providerId: 'html' },
    );
    const banner = await screen.findByTestId(`preview-html-blocked-${pv.id}`, {}, COLD);
    expect(banner).toHaveClass('panel-failure', 'panel-failure--warning');
    expect(banner.querySelector('.panel-failure__headline')?.textContent).toBe(
      'This page uses 1 resource from a source that is not on the safe list; it was left out. To trust a source in every project, add it to HTML: Safe preview sources.',
    );
    const details = banner.querySelector<HTMLElement>('.panel-failure__details')!;
    expect(within(details).getByTestId(`preview-html-blocked-source-${pv.id}`).dataset.source).toBe('https://img.example.test');
    const actions = [...banner.querySelectorAll('.panel-failure__action')].map((b) => b.textContent);
    expect(actions).toEqual(['Preferences', 'Dismiss']);
    expectInBannerSlot(banner, pv.id);
  });
});
