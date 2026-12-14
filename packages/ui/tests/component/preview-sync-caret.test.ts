/**
 * #854 — with Synchronise Scrolling on, the line the caret is on anchors the preview while the caret is on screen in
 * the editor. The preview draws that line's block at the same height in its viewport as the line has in the editor's,
 * and keeps it there through edits and saves; once the caret is off screen, the preview follows the editor's top line.
 *
 * Layer: component — where a block lands is the Markdown body's draw and the panel chrome's wiring together; the
 * placement arithmetic itself is `scroll-sync-policy.test.ts`'s.
 *
 * The whole panel is mounted with the shipped Markdown body (`helpers/mount-preview-panel.ts`). The editor side is the
 * store: `publishEditorTopLine` and `publishEditorCaret` are what `editor-scroll-relay.ts` calls for an editor view in
 * this window, and a scroller registered through `registerEditorScroller` stands in for that view being asked to move.
 *
 * jsdom has no layout, so it is supplied here: the body host's viewport starts at client y 100 and is 400px tall, and
 * the top-level blocks are laid out one after another, 40px each, or 240px for a block whose text holds `TALL`. The
 * document is thirty paragraphs, `Pn` on source line `2n`, so with no tall block `Pn` starts `40n` px down the content.
 */
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetEditorScrollStore,
  publishEditorCaret,
  publishEditorTopLine,
  registerEditorScroller,
} from '../../src/renderer/editor/editor-scroll-store.js';
import { COLD, README, mountMarkdownPreview, previewUpdate, type MountedPreviewWindow } from './helpers/mount-preview-panel.js';

const paragraphs = (n: number, tall: number | null = null): string =>
  Array.from({ length: n }, (_, i) => (i === tall ? `P${i} TALL` : `P${i}`)).join('\n\n');
const DOC = paragraphs(30);
const PARENT = { panelId: 'ed-1', title: 'README.md' };
const VIEWPORT = 400;

let m: MountedPreviewWindow | undefined;
let ed1: ReturnType<typeof vi.fn<(line: number) => void>>;

const panel = (): MountedPreviewWindow => m!;
const host = (): HTMLElement => screen.getByTestId(`preview-body-${panel().id}`);
const blocks = (): HTMLElement[] => Array.from(host().querySelectorAll<HTMLElement>('[data-source-line]'));
const heightOf = (el: Element): number => (el.textContent?.includes('TALL') ? 240 : 40);

/** Where `el` starts down the content, laying the blocks out one after another. */
function contentTop(el: Element): number {
  let y = 0;
  for (const b of blocks()) {
    if (b === el) return y;
    y += heightOf(b);
  }
  return y;
}

/** Where the paragraph `Pn` sits in the preview's viewport, in px from its top edge. */
function offsetOf(n: number): number {
  const el = blocks().find((b) => b.getAttribute('data-source-line') === String(2 * n))!;
  return contentTop(el) - host().scrollTop;
}

function withGeometry(): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: Element) {
    const scroller = document.querySelector<HTMLElement>('.preview-panel__body');
    if (this === scroller) return { top: 100, height: VIEWPORT, left: 0, width: 400 } as DOMRect;
    if (!this.hasAttribute('data-source-line')) return { top: 0, height: 0, left: 0, width: 0 } as DOMRect;
    return { top: 100 + contentTop(this) - (scroller?.scrollTop ?? 0), height: heightOf(this), left: 0, width: 400 } as DOMRect;
  });
}

/** A real scroller's clamp of `scrollTop` to `[0, content - viewport]`. */
function clampHost(): void {
  const el = host();
  let value = el.scrollTop;
  const max = (): number => Math.max(0, blocks().reduce((sum, b) => sum + heightOf(b), 0) - VIEWPORT);
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get: () => value,
    set: (v: number) => {
      value = Math.min(Math.max(0, v), max());
    },
  });
  Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => VIEWPORT });
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => max() + VIEWPORT });
}

function editorAt(top: number, caret: { line: number; ratio: number } | null, fromSync = false): void {
  act(() => {
    publishEditorTopLine('ed-1', top, fromSync);
    publishEditorCaret('ed-1', caret === null ? null : { ...caret, fromSync });
  });
}

async function frames(n = 2): Promise<void> {
  for (let i = 0; i < n; i += 1) {
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }
}

async function mountParented(settings?: Record<string, unknown>): Promise<MountedPreviewWindow> {
  m = await mountMarkdownPreview(DOC, README, { settings, attach: { parent: PARENT } });
  await screen.findByText('P29', {}, COLD);
  m.push(previewUpdate({ panelId: m.id, revision: 2, content: null, parent: PARENT }));
  clampHost();
  return m;
}

function edit(revision: number, text: string): void {
  panel().push(previewUpdate({ panelId: panel().id, revision, content: { kind: 'text', text }, parent: PARENT }));
}

beforeEach(() => {
  __resetEditorScrollStore();
  withGeometry();
  ed1 = vi.fn<(line: number) => void>();
  registerEditorScroller('ed-1', ed1);
});

afterEach(() => {
  m?.unmount();
  m = undefined;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the caret’s line anchors a synchronised preview (#854)', () => {
  it('brings the caret’s block to the height the caret’s line has in the editor', async () => {
    await mountParented();
    // The editor shows line 10 at its top and the caret on line 30 (P15), halfway down its viewport. Following the top
    // line alone puts P15 at the preview's bottom edge, out of sight.
    editorAt(10, { line: 30, ratio: 0.5 });
    await waitFor(() => expect(offsetOf(15)).toBe(200));
  });

  it('holds the caret’s block where it is when the editor’s top line moves under an edit or a save', async () => {
    await mountParented();
    // Line 10 (P5) at the editor's top, the caret on line 24 (P12) 70% down it: P12 is 280px down the preview too.
    editorAt(10, { line: 24, ratio: 0.7 });
    await waitFor(() => expect(offsetOf(12)).toBe(280));

    // A save makes the editor republish its top line two lines on; the caret is where it was on screen.
    editorAt(12, { line: 24, ratio: 0.7 });
    await frames();
    expect(offsetOf(12)).toBe(280);
    expect(ed1).not.toHaveBeenCalled();
  });

  it('holds the caret’s block where it is when a block above it grows in a live update', async () => {
    await mountParented();
    editorAt(10, { line: 24, ratio: 0.7 });
    await waitFor(() => expect(offsetOf(12)).toBe(280));

    // P8, between the preview's top (P5) and the caret (P12), draws 200px taller in the next update.
    edit(3, paragraphs(30, 8));
    await screen.findByText('P8 TALL');
    expect(offsetOf(12)).toBe(280);
    await frames();
    expect(ed1).not.toHaveBeenCalled();
  });

  it('re-anchors on the caret’s new line when the caret moves', async () => {
    await mountParented();
    editorAt(10, { line: 30, ratio: 0.5 });
    await waitFor(() => expect(offsetOf(15)).toBe(200));

    editorAt(10, { line: 20, ratio: 0.25 });
    await waitFor(() => expect(offsetOf(10)).toBe(100));
  });

  it('follows the editor’s top line once the caret is off screen', async () => {
    await mountParented();
    editorAt(10, { line: 30, ratio: 0.5 });
    await waitFor(() => expect(offsetOf(15)).toBe(200));

    editorAt(36, null);
    await waitFor(() => expect(host().scrollTop).toBe(720));
  });

  it('returns to the editor’s top line when the caret leaves the screen without that line moving', async () => {
    await mountParented();
    editorAt(10, null);
    await waitFor(() => expect(host().scrollTop).toBe(200));
    editorAt(10, { line: 30, ratio: 0.5 });
    await waitFor(() => expect(offsetOf(15)).toBe(200));

    // A splitter drag, a zoom or an unfold takes the caret off screen; line 10 stays at the editor's top.
    editorAt(10, null);
    await waitFor(() => expect(host().scrollTop).toBe(200));
  });

  it('a reader’s scroll of the preview still drives the editor, and the caret it moves on screen moves nothing back', async () => {
    await mountParented();
    editorAt(10, { line: 30, ratio: 0.5 });
    await waitFor(() => expect(offsetOf(15)).toBe(200));

    host().scrollTop = 480; // P12 (line 24) at the top
    host().dispatchEvent(new Event('scroll'));
    await frames();
    expect(ed1).toHaveBeenCalledWith(24);

    // The editor follows: line 24 at its top, the caret now near its top, both published as the echo.
    editorAt(24, { line: 30, ratio: 0.15 }, true);
    await frames();
    expect(host().scrollTop).toBe(480);
    // The echo lapses with the same values: still nothing moves.
    editorAt(24, { line: 30, ratio: 0.15 });
    await frames();
    expect(host().scrollTop).toBe(480);
  });

  it('does nothing while the setting is off', async () => {
    await mountParented({ editor: { previews: { syncScroll: false } } });
    editorAt(10, { line: 30, ratio: 0.5 });
    await frames();
    expect(host().scrollTop).toBe(0);
  });
});
