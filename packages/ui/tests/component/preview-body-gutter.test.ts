/**
 * The preview body keeps a scrollbar gutter only where it scrolls itself (the maintainer, 2026-12-07): a flowing
 * document such as Markdown. A CSV, PDF, HTML page or picture scrolls inside its own view, and the body's empty gutter
 * stood beside that view's scrollbar as a gap.
 *
 * Layer: component — the real panel; which rule the class turns on is `preview-body-resize-css.test.ts`.
 */
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ROOT, mountMarkdownPreview, type MountedPreviewWindow } from './helpers/mount-preview-panel.js';

let pv: MountedPreviewWindow | undefined;

afterEach(() => {
  pv?.unmount();
  pv = undefined;
  document.body.replaceChildren();
});

describe('the preview body’s scrollbar gutter', () => {
  it('is kept for a flowing document, which scrolls the body itself', async () => {
    pv = await mountMarkdownPreview('# Title\n\ntext\n');
    expect(screen.getByTestId(`preview-body-${pv.id}`)).toHaveClass('preview-panel__body--flowing');
  });

  it('is not kept for a view that scrolls itself: a CSV', async () => {
    pv = await mountMarkdownPreview('a,b\n1,2\n', `${ROOT}/data.csv`, { providerId: 'csv' });
    expect(screen.getByTestId(`preview-body-${pv.id}`)).not.toHaveClass('preview-panel__body--flowing');
  });
});
