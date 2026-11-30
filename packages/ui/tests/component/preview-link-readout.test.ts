/**
 * 044 T195 (3) — the link target in a mounted preview panel (iteration 2026-09-15, FR-118;
 * contracts/menus-and-controls.md §8), drawn since #755 in the panel's link popup rather than its status bar.
 *
 * The body reports hover and focus separately (`onLinkTarget`); the chrome resolves them — the hovered link
 * wins, the focused one is the fallback — and the popup at the panel's bottom-left shows the result. Only a
 * mounted panel holds both halves, so this mounts one with the shipped Markdown view.
 *
 * Pointer events are dispatched as `MouseEvent`s under their pointer names: React listens by event name, and
 * a `MouseEvent` carries the `relatedTarget` the "moved inside the same link" case turns on, where jsdom's
 * fallback for a missing `PointerEvent` constructor would drop it.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HELD_TITLE } from '../../src/renderer/common/title-tooltips.js';
import { COLD, ROOT, mountMarkdownPreview, previewUpdate, type MountedPreviewWindow } from './helpers/mount-preview-panel.js';

const DOC = [
  '# Links',
  '',
  'Plain words, then [Site](https://example.com/) and [Setup](docs/setup.md#install).',
  '',
  '[Picture ![logo](logo.png)](https://example.com/pictures)',
].join('\n');

let m: MountedPreviewWindow | undefined;

afterEach(() => {
  m?.unmount();
  m = undefined;
  document.body.replaceChildren();
});

function pointer(type: 'pointerover' | 'pointerout', target: Element, relatedTarget: Element | null = null): void {
  act(() => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, relatedTarget }));
  });
}

const linkEl = (name: string): HTMLElement => screen.getByText(name).closest<HTMLElement>('[data-throng-link]')!;

/** The link popup's text while it is shown, or `null` while it is not (#755). */
function readout(id: string): string | null {
  const el = screen.getByTestId(`link-target-popover-${id}`);
  return el.classList.contains('link-target-popover--shown') ? el.textContent : null;
}

/** The status bar never names a link target (#755). */
function barNames(id: string, target: string): boolean {
  return (screen.queryByTestId(`preview-status-bar-${id}`)?.textContent ?? '').includes(target);
}

async function mount(settings?: Record<string, unknown>): Promise<MountedPreviewWindow> {
  m = await mountMarkdownPreview(DOC, `${ROOT}/README.md`, settings ? { settings } : {});
  await screen.findByText('Site', {}, COLD);
  return m;
}

describe('the link popup names the hovered or focused link (FR-118, #755)', () => {
  it('pointer over a link shows its target; pointer out clears it', async () => {
    const { id } = await mount();
    await screen.findByTestId(`preview-status-bar-${id}`);
    // #637 (FR-118a): the bar also carries the document's counts, which settle after a debounce. Wait for them, so
    // the link readout is asserted beside them every time rather than only on a machine fast enough to beat them.
    await screen.findByTestId(`preview-status-lines-${id}`);
    expect(readout(id)).toBeNull();

    const site = linkEl('Site');
    pointer('pointerover', site);
    await waitFor(() => expect(readout(id)).toBe('https://example.com/'));
    expect(barNames(id, 'https://example.com/'), 'the status bar carries no link target').toBe(false);
    expect(screen.getByTestId(`link-target-popover-${id}`)).toHaveClass('link-target-popover--above-bar');

    pointer('pointerout', site, screen.getByText(/Plain words/));
    await waitFor(() => expect(readout(id)).toBeNull());
  });

  it('keyboard focus on a link shows its target; focus leaving clears it', async () => {
    const { id } = await mount();
    const setup = linkEl('Setup');
    act(() => setup.focus());
    await waitFor(() => expect(readout(id)).toBe('docs/setup.md#install'));

    act(() => setup.blur());
    await waitFor(() => expect(readout(id)).toBeNull());
  });

  it('hover wins over focus, and focus shows again when the pointer leaves', async () => {
    const { id } = await mount();
    const site = linkEl('Site');
    const setup = linkEl('Setup');

    act(() => site.focus());
    await waitFor(() => expect(readout(id)).toBe('https://example.com/'));

    pointer('pointerover', setup);
    await waitFor(() => expect(readout(id)).toBe('docs/setup.md#install'));

    pointer('pointerout', setup, screen.getByText(/Plain words/));
    await waitFor(() => expect(readout(id)).toBe('https://example.com/'));
  });

  it('an image inside a link names the link, and moving from its text onto the image does not clear it', async () => {
    const { id } = await mount();
    const picture = linkEl('Picture');
    const image = picture.querySelector('img');
    expect(image).not.toBeNull();

    pointer('pointerover', image!);
    await waitFor(() => expect(readout(id)).toBe('https://example.com/pictures'));
    pointer('pointerout', image!, screen.getByText(/Plain words/));
    await waitFor(() => expect(readout(id)).toBeNull());

    const text = screen.getByText(/Picture/);
    pointer('pointerover', text);
    await waitFor(() => expect(readout(id)).toBe('https://example.com/pictures'));
    // Leaving the text FOR the image: the pointer is still over the same link.
    pointer('pointerout', text, image!);
    pointer('pointerover', image!);
    expect(readout(id)).toBe('https://example.com/pictures');
  });

  it('is cleared when the panel’s file changes', async () => {
    const mounted = await mount();
    const { id } = mounted;
    pointer('pointerover', linkEl('Site'));
    await waitFor(() => expect(readout(id)).toBe('https://example.com/'));

    mounted.push(
      previewUpdate({
        panelId: id,
        filePath: `${ROOT}/docs/other.md`,
        content: { kind: 'text', text: '# Other\n\nNo links here.\n' },
        revision: 2,
      }),
    );
    await screen.findByText('No links here.', {}, COLD);
    await waitFor(() => expect(readout(id)).toBeNull());
  });

  it('with editor.showStatusBar off, no bar is rendered — the popup still shows, at the panel edge', async () => {
    const { id } = await mount({ editor: { showStatusBar: false } });
    const site = linkEl('Site');
    pointer('pointerover', site);
    fireEvent.focus(site);
    await waitFor(() => expect(screen.queryByTestId(`preview-status-bar-${id}`)).toBeNull());
    expect(document.querySelector('.editor-status-strip__readout')).toBeNull();
    expect(site.getAttribute(HELD_TITLE)).toBe('https://example.com/');
    await waitFor(() => expect(readout(id)).toBe('https://example.com/'));
    expect(screen.getByTestId(`link-target-popover-${id}`)).toHaveClass('link-target-popover--at-edge');
  });
});
