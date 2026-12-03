/**
 * #790 (044 FR-026c) — one condition, one notice: a preview whose file is gone shows the file banner and nothing
 * else about it, even after the panel remounts (a project switch away and back) and its body tries to load the
 * missing bytes again. A body raises its own failure only when the file is there and the body cannot show it.
 *
 * Layer: component — the real panel and the shipped spreadsheet, PDF and image views; which banners the panel draws
 * is visible in jsdom. jsdom decodes no image, so the browser picture loader is stood in for, failing as a URL with
 * no file behind it does.
 */
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserPictureLoader } from '../../src/renderer/preview/blocks/picture.js';
import { COLD, ROOT, mountMarkdownPreview, type MountedPreviewWindow } from './helpers/mount-preview-panel.js';

let pv: MountedPreviewWindow | undefined;

beforeEach(() => {
  // A `throng-preview://source` URL whose file is gone answers no picture.
  vi.spyOn(browserPictureLoader, 'load').mockRejectedValue(new Error('404'));
  vi.spyOn(browserPictureLoader, 'measure').mockRejectedValue(new Error('404'));
});

afterEach(() => {
  vi.restoreAllMocks();
  pv?.unmount();
  pv = undefined;
  document.body.replaceChildren();
});

const banners = (): Element[] => [...document.querySelectorAll('.panel-failure')];

describe.each([
  { file: 'book.xlsx', providerId: 'spreadsheet' },
  { file: 'manual.pdf', providerId: 'pdf' },
  { file: 'shot.png', providerId: 'image' },
])('a deleted $file, its panel remounted (#790)', ({ file, providerId }) => {
  it('shows the file banner alone, with no banner from the body for the same missing file', async () => {
    const filePath = `${ROOT}/${file}`;
    const content = { kind: 'resource' as const, url: 'throng-preview://source/p1?rev=1' };
    const first = await mountMarkdownPreview('', filePath, { providerId, attach: { content } });
    // The watch finds the file gone: the notice, with content `null` ("unchanged"), so the document stays (#778).
    first.push({
      panelId: first.id,
      revision: 2,
      filePath,
      providerId,
      content: null,
      dirty: false,
      parent: null,
      notice: { kind: 'deleted' },
      navigationSeq: 0,
    });
    first.unmount();
    document.body.replaceChildren();

    // Back to the project: the panel mounts again over the window's store, and main's attach still says deleted.
    pv = await mountMarkdownPreview('', filePath, {
      providerId,
      keepPreviewStore: true,
      attach: { content, revision: 2, notice: { kind: 'deleted' } },
    });
    // The file is gone, so the source route answers 404 to the remounted body's read.
    const readSource = vi.fn(() => Promise.resolve({ ok: false as const, status: 404 }));
    Reflect.set(pv.preview, 'readSource', readSource);
    await screen.findByText(/could not be read or does not exist/i, {}, COLD);
    // The remounted body has tried its load and settled: it asked for the bytes (a picture, for its URL) and stopped.
    await waitFor(() => expect(providerId === 'image' ? browserPictureLoader.measure : readSource).toHaveBeenCalled(), COLD);
    await waitFor(() => expect(document.querySelector('.preview-loading')).toBeNull(), COLD);

    expect(banners().map((b) => b.querySelector('.panel-failure__headline')?.textContent)).toEqual([
      expect.stringMatching(/could not be read or does not exist/i),
    ]);
    // Nor any notice of the body's own markup, the picture's "could not be drawn" included.
    expect(screen.queryAllByText(/could not be drawn|not an image/i)).toHaveLength(0);
  });
});

/*
 * The other half of the rule: with the file there (no file notice), a body that cannot show it still raises its own
 * banner, in the panel's slot, through the shared banner.
 */
describe('a file that is there but cannot be shown (#790)', () => {
  it('a corrupt workbook shows the body’s banner', async () => {
    const content = { kind: 'resource' as const, url: 'throng-preview://source/p1?rev=1' };
    pv = await mountMarkdownPreview('', `${ROOT}/broken.xlsx`, { providerId: 'spreadsheet', attach: { content } });
    Reflect.set(pv.preview, 'readSource', () => Promise.resolve({ ok: true as const, bytes: new Uint8Array([1, 2, 3, 4]), mime: 'application/octet-stream' }));

    const banner = await screen.findByTestId(`spreadsheet-notice-${pv.id}`, {}, COLD);
    expect(banner).toHaveClass('panel-failure');
    expect(banners()).toHaveLength(1);
  });

  it('a file that is not a picture shows the image body’s banner, in the shared banner', async () => {
    const content = { kind: 'resource' as const, url: 'throng-preview://source/p1?rev=1' };
    pv = await mountMarkdownPreview('', `${ROOT}/fake.png`, { providerId: 'image', attach: { content } });
    // The bytes are there; they are just not a picture.
    Reflect.set(pv.preview, 'readSource', () => Promise.resolve({ ok: true as const, bytes: new Uint8Array([1, 2, 3]), mime: 'image/png' }));

    const banner = await screen.findByTestId(`preview-image-notice-${pv.id}`, {}, COLD);
    expect(banner).toHaveClass('panel-failure');
    expect(banner.querySelector('.panel-failure__headline')?.textContent).toBe('This picture could not be drawn.');
    expect(banner.querySelector('.panel-failure__note')?.textContent).toBe('This file is not an image throng can show.');
    expect(banner.closest('.preview-panel__banners')).not.toBeNull();
    expect(document.querySelector('.preview-diagram__notice')).toBeNull();
  });
});

/*
 * #790 follow-up — every panel-level error draws in the shared banner. A Mermaid or SVG FILE that cannot be drawn is
 * the panel's failure, so it shows there; only a diagram embedded in a Markdown document keeps its notice inline.
 */
describe.each([
  { file: 'broken.mmd', providerId: 'mermaid', text: 'INVALID\n', name: 'preview-mermaid', noun: 'diagram' },
  { file: 'broken.svg', providerId: 'svg', text: '<svg xmlns="http://www.w3.org/2000/svg"><g></svg>', name: 'preview-svg', noun: 'SVG' },
])('a $file preview that cannot be drawn (#790)', ({ file, providerId, text, name, noun }) => {
  it('shows one shared banner and no inline notice', async () => {
    pv = await mountMarkdownPreview(text, `${ROOT}/${file}`, { providerId });
    // The drawing has been tried and has settled: it stopped showing its spinner.
    await waitFor(() => {
      expect(screen.getByTestId(`diagram-${pv!.id}-diagram-0`)).toBeInTheDocument();
      expect(document.querySelector('.preview-loading')).toBeNull();
    }, COLD);

    const banner = screen.getByTestId(`${name}-notice-${pv.id}`);
    expect(banner).toHaveClass('panel-failure');
    expect(banner.querySelector('.panel-failure__headline')?.textContent).toBe(`This ${noun} could not be drawn.`);
    expect(banner.closest('.preview-panel__banners')).not.toBeNull();
    expect(banners()).toHaveLength(1);
    expect(document.querySelector('.preview-diagram__notice')).toBeNull();
  });
});
