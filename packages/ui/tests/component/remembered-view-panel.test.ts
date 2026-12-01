/**
 * 082 FR-178, FR-179 — a preview panel that carries its view in the layout (CSV: zoom, wrap, lock choices; HTML: zoom)
 * records a change for its type and starts a NEW panel from it. Driven through `usePanelViewMemory` over a tiny stand-in
 * for the workspace, with a real remembered-view store behind it.
 *
 * Layer: component — the hook and the store; the file main keeps is `remembered-views-store.test.ts`'s, a real window's
 * persistence is the E2E's.
 *
 * ANTI-VACUITY: every positive (B starts from A) has its negative beside it (C, already open, did not move; setting off, nothing
 * recorded and the default start), so a hook that always seeds, never seeds, or records on a seed fails one of them.
 */
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { panelZoomLevel, type Panel, type PreviewPanelConfig } from '@throng/core';
import { usePanelViewMemory } from '../../src/renderer/preview/use-panel-view-memory.js';
import { loadRememberedViews, rememberedViewOf, resetRememberedViewsForTest } from '../../src/renderer/preview/remembered-view-store.js';

interface Fake {
  panel: Panel;
  bumpZoom: (panelId: string, presses: number) => void;
  updatePanelConfig: (panelId: string, config: Partial<PreviewPanelConfig>) => void;
}

/** A panel and the two workspace operations the hook uses, applied to it as the workspace applies them. */
function makePanel(id: string, config: PreviewPanelConfig | undefined = {}, zoom?: number): { fake: Fake; set: (next: () => void) => void } {
  const fake: Fake = {
    panel: { type: 'panel', id, kind: 'preview', config: config as Panel['config'], ...(zoom !== undefined ? { zoom } : {}) } as Panel,
    bumpZoom: (_id, presses) => {
      fake.panel = { ...fake.panel, zoom: (fake.panel.zoom ?? 0) + presses };
    },
    updatePanelConfig: (_id, patch) => {
      fake.panel = { ...fake.panel, config: { ...(fake.panel.config as object), ...patch } as Panel['config'] };
    },
  };
  return { fake, set: (next) => next() };
}

const put = vi.fn(() => Promise.resolve(true));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  resetRememberedViewsForTest();
  put.mockClear();
  Reflect.set(window, 'throng', { previewViews: { get: () => Promise.resolve({}), set: put } });
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'throng');
});

function mountPanel(providerId: string, fake: Fake, enabled = true) {
  return renderHook(
    ({ f, on }: { f: Fake; on: boolean }) =>
      usePanelViewMemory({
        providerId,
        enabled: on,
        panel: f.panel,
        config: f.panel.config as PreviewPanelConfig | undefined,
        bumpZoom: f.bumpZoom,
        updatePanelConfig: f.updatePanelConfig,
      }),
    { initialProps: { f: fake, on: enabled } },
  );
}

/** Lets the store's first read and the effects that wait on it settle. */
const settle = async (): Promise<void> => {
  await act(async () => {
    await loadRememberedViews();
  });
};

describe('a panel that carries its view in the layout (CSV)', () => {
  it('records a change in panel A; a new panel B starts from it; an open panel C is not moved', async () => {
    const a = makePanel('a', {}).fake;
    const c = makePanel('c', {}).fake;
    const viewA = mountPanel('csv', a);
    const viewC = mountPanel('csv', c);
    await settle();
    expect(a.panel.config).toMatchObject({ viewSeeded: true });
    expect(c.panel.config).toMatchObject({ viewSeeded: true });
    viewA.rerender({ f: a, on: true });
    viewC.rerender({ f: c, on: true });

    // The user zooms A twice and turns Wrap on.
    act(() => {
      a.bumpZoom('a', 2);
      a.updatePanelConfig('a', { wrapCells: true });
    });
    viewA.rerender({ f: { ...a }, on: true });
    expect(rememberedViewOf('csv')).toEqual({ zoom: 2, wrapCells: true });

    // B opens with no view of its own.
    const b = makePanel('b', {}).fake;
    const viewB = mountPanel('csv', b);
    await settle();
    viewB.rerender({ f: b, on: true });
    expect(panelZoomLevel(b.panel)).toBe(2);
    expect(b.panel.config).toMatchObject({ wrapCells: true, viewSeeded: true });

    // C, open all along, kept its own view.
    viewC.rerender({ f: c, on: true });
    expect(panelZoomLevel(c.panel)).toBe(0);
    expect((c.panel.config as PreviewPanelConfig).wrapCells).toBeUndefined();
  });

  it('seeding is not a change: B opening from A\'s view records nothing of its own', async () => {
    const a = makePanel('a', {}).fake;
    const viewA = mountPanel('csv', a);
    await settle();
    viewA.rerender({ f: a, on: true });
    act(() => a.bumpZoom('a', 3));
    viewA.rerender({ f: { ...a }, on: true });
    await vi.advanceTimersByTimeAsync(500);
    put.mockClear();

    const b = makePanel('b', {}).fake;
    const viewB = mountPanel('csv', b);
    await settle();
    viewB.rerender({ f: b, on: true });
    await vi.advanceTimersByTimeAsync(500);
    expect(put).not.toHaveBeenCalled();
  });

  it('a panel with a view of its own keeps it: its own zoom and wrap are not replaced', async () => {
    const a = makePanel('a', {}).fake;
    const viewA = mountPanel('csv', a);
    await settle();
    viewA.rerender({ f: a, on: true });
    act(() => {
      a.bumpZoom('a', 4);
      a.updatePanelConfig('a', { wrapCells: true, lockFirstRow: true });
    });
    viewA.rerender({ f: { ...a }, on: true });

    const restored = makePanel('r', { wrapCells: false }, 1).fake;
    const viewR = mountPanel('csv', restored);
    await settle();
    viewR.rerender({ f: restored, on: true });
    expect(panelZoomLevel(restored.panel)).toBe(1);
    expect((restored.panel.config as PreviewPanelConfig).wrapCells).toBe(false);
    // What it had no choice of takes the remembered one.
    expect((restored.panel.config as PreviewPanelConfig).lockFirstRow).toBe(true);
  });

  it('a panel already seeded is never seeded again, even when the remembered view has changed since', async () => {
    const a = makePanel('a', {}).fake;
    const viewA = mountPanel('csv', a);
    await settle();
    viewA.rerender({ f: a, on: true });
    const old = makePanel('old', { viewSeeded: true }).fake;
    const viewOld = mountPanel('csv', old);
    await settle();
    act(() => a.bumpZoom('a', 5));
    viewA.rerender({ f: { ...a }, on: true });
    viewOld.rerender({ f: old, on: true });
    expect(panelZoomLevel(old.panel)).toBe(0);
  });

  it('with the setting off, records nothing and starts new panels at the default; the stored view is kept', async () => {
    const a = makePanel('a', {}).fake;
    const viewA = mountPanel('csv', a);
    await settle();
    viewA.rerender({ f: a, on: true });
    act(() => a.bumpZoom('a', 2));
    viewA.rerender({ f: { ...a }, on: true });
    expect(rememberedViewOf('csv')).toEqual({ zoom: 2 });

    // Off: B opens at the default, and a change in it records nothing.
    const b = makePanel('b', {}).fake;
    const viewB = mountPanel('csv', b, false);
    await settle();
    viewB.rerender({ f: b, on: false });
    expect(panelZoomLevel(b.panel)).toBe(0);
    expect(b.panel.config).toMatchObject({ viewSeeded: true });
    act(() => b.bumpZoom('b', 7));
    viewB.rerender({ f: { ...b }, on: false });
    expect(rememberedViewOf('csv')).toEqual({ zoom: 2 });
  });
});

describe('HTML keeps only its zoom', () => {
  it('records the zoom, and a new HTML panel starts at it', async () => {
    const a = makePanel('a', {}).fake;
    const viewA = mountPanel('html', a);
    await settle();
    viewA.rerender({ f: a, on: true });
    act(() => a.bumpZoom('a', -2));
    viewA.rerender({ f: { ...a }, on: true });
    expect(rememberedViewOf('html')).toEqual({ zoom: -2 });
    const b = makePanel('b', {}).fake;
    const viewB = mountPanel('html', b);
    await settle();
    viewB.rerender({ f: b, on: true });
    expect(panelZoomLevel(b.panel)).toBe(-2);
  });
});

describe('what a panel without remembered views is', () => {
  it('a type that keeps nothing at panel level (PDF, Image, SVG) is left alone by this hook', async () => {
    const p = makePanel('p', {}).fake;
    const view = mountPanel('pdf', p);
    await settle();
    view.rerender({ f: p, on: true });
    expect(p.panel.config).toEqual({});
  });

  it('writes the remembered view to main after a pause, once for a run of changes', async () => {
    const a = makePanel('a', {}).fake;
    const view = mountPanel('html', a);
    await settle();
    view.rerender({ f: a, on: true });
    for (const n of [1, 1, 1]) {
      act(() => a.bumpZoom('a', n));
      view.rerender({ f: { ...a }, on: true });
    }
    expect(put).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith('html', { zoom: 3 });
  });
});
