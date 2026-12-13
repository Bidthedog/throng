/**
 * #849 — Refresh for every preview from the keyboard: `preview.refresh` (Ctrl+F5) in a focused preview asks main to
 * re-read it, through the same function the title menu's Refresh row runs. Bare F5 is not taken.
 *
 * Layer: component — the chord resolves through the real `PreviewCommands` listener over a mounted preview panel in
 * the workspace; the scope and the default are unit-tested in core.
 */
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { COLD, mountMarkdownPreview, type MountedPreviewWindow } from './helpers/mount-preview-panel.js';

let pv: MountedPreviewWindow | null = null;

afterEach(() => {
  pv?.unmount();
  pv = null;
});

describe('preview.refresh (#849)', () => {
  it('Ctrl+F5 in the active preview asks main to refresh that panel, and takes the key', async () => {
    pv = await mountMarkdownPreview('# Title\n\nBody text\n');
    await screen.findByText('Body text', {}, COLD);
    const refresh = window.throng!.preview!.refresh;
    const before = (refresh as unknown as { mock: { calls: unknown[][] } }).mock.calls.length;

    const allowed = fireEvent.keyDown(screen.getByTestId(`preview-body-${pv.id}`), { key: 'F5', code: 'F5', ctrlKey: true });

    expect(allowed, 'the chord is consumed, never reaching the page').toBe(false);
    const calls = (refresh as unknown as { mock: { calls: unknown[][] } }).mock.calls.slice(before);
    expect(calls).toEqual([[pv.id]]);
  });

  it('leaves bare F5 alone', async () => {
    pv = await mountMarkdownPreview('# Title\n\nBody text\n');
    await screen.findByText('Body text', {}, COLD);
    const refresh = window.throng!.preview!.refresh;
    const before = (refresh as unknown as { mock: { calls: unknown[][] } }).mock.calls.length;

    const allowed = fireEvent.keyDown(screen.getByTestId(`preview-body-${pv.id}`), { key: 'F5', code: 'F5' });

    expect(allowed).toBe(true);
    expect((refresh as unknown as { mock: { calls: unknown[][] } }).mock.calls.length).toBe(before);
  });
});
