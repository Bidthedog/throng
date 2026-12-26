/**
 * A Markdown preview in step with its editor while its panel is dragged to another width. The text wraps again, so every
 * block moves under the scroll position; the preview puts its place back, and the editor is never asked to move.
 *
 * Layer: component — the decision is the body's, over a supplied layout. That the engine's own scroll anchoring does not
 * move the view again afterwards shows only in the built app.
 *
 * The layout: thirty paragraphs, `Pn` on line `2n`, each `lineHeight` px per source line; a narrower panel makes them
 * taller. jsdom has no `ResizeObserver`, so the test fires the recorded ones.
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

const DOC = Array.from({ length: 30 }, (_, i) => `P${i}`).join('\n\n');
const PARENT = { panelId: 'ed-1', title: 'README.md' };
const observers = new Set<{ callback: ResizeObserverCallback; targets: Set<Element> }>();

let m: MountedPreviewWindow | undefined;
let ed1: ReturnType<typeof vi.fn<(line: number) => void>>;
let width = 400;
let lineHeight = 20;

const host = (): HTMLElement => screen.getByTestId(`preview-body-${m!.id}`);
const markdown = (): HTMLElement => host().querySelector('[data-source-line]')!.parentElement!;

async function frames(n = 2): Promise<void> {
  for (let i = 0; i < n; i += 1) await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
}

async function scrolledTo(top: number): Promise<void> {
  host().scrollTop = top;
  host().dispatchEvent(new Event('scroll'));
  await frames();
}

/** The engine tells everything observing the document's element that it was laid out. */
function laidOut(): void {
  act(() => {
    for (const o of observers) if (o.targets.has(markdown())) o.callback([], {} as ResizeObserver);
  });
}

/** The panel takes `w`: the text is laid out again, and the engine says so before it paints. */
async function resizeTo(w: number, perLine: number): Promise<void> {
  width = w;
  lineHeight = perLine;
  laidOut();
  host().dispatchEvent(new Event('scroll'));
  await frames();
}

beforeEach(async () => {
  width = 400;
  lineHeight = 20;
  observers.clear();
  __resetEditorScrollStore();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly entry: { callback: ResizeObserverCallback; targets: Set<Element> };
      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, targets: new Set() };
        observers.add(this.entry);
      }
      observe(el: Element): void {
        this.entry.targets.add(el);
      }
      unobserve(el: Element): void {
        this.entry.targets.delete(el);
      }
      disconnect(): void {
        observers.delete(this.entry);
      }
    },
  );
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: Element) {
    const scroller = document.querySelector<HTMLElement>('.preview-panel__body');
    if (this === scroller) return { top: 100, height: 400, left: 0, width } as DOMRect;
    const line = Number(this.getAttribute('data-source-line'));
    return { top: 100 + line * lineHeight - (scroller?.scrollTop ?? 0), height: lineHeight * 2, left: 0, width } as DOMRect;
  });
  ed1 = vi.fn<(line: number) => void>();
  registerEditorScroller('ed-1', ed1);
  m = await mountMarkdownPreview(DOC, README, { attach: { parent: PARENT } });
  await screen.findByText('P29', {}, COLD);
  m.push(previewUpdate({ panelId: m.id, revision: 2, content: null, parent: PARENT }));
  laidOut(); // an engine reports the size an element has when it is first observed
});

afterEach(() => {
  m?.unmount();
  m = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('a synchronised preview whose panel changes width', () => {
  it('keeps the editor’s top line at its top through a drag and back, and never moves the editor', async () => {
    act(() => publishEditorTopLine('ed-1', 20, false));
    await waitFor(() => expect(host().scrollTop).toBe(400));
    await frames();

    await resizeTo(300, 30);
    expect(host().scrollTop).toBe(600);
    await resizeTo(200, 50);
    expect(host().scrollTop).toBe(1000);
    await resizeTo(400, 20);
    expect(host().scrollTop).toBe(400);
    expect(ed1).not.toHaveBeenCalled();
  });

  it('keeps the part of a block the reader scrolled to', async () => {
    act(() => publishEditorTopLine('ed-1', 20, false));
    await waitFor(() => expect(host().scrollTop).toBe(400));
    await frames();
    await scrolledTo(410); // a quarter of the way through P10: the same block, so the editor stays
    await resizeTo(300, 40);
    expect(host().scrollTop).toBe(820);
    expect(ed1).not.toHaveBeenCalled();
  });

  it('keeps the caret’s block at the caret’s height while the caret is on screen', async () => {
    act(() => {
      publishEditorTopLine('ed-1', 20, false);
      publishEditorCaret('ed-1', { line: 30, ratio: 0.5, fromSync: false });
    });
    await waitFor(() => expect(host().scrollTop).toBe(400));
    await frames();
    await resizeTo(300, 30);
    expect(host().scrollTop).toBe(700); // line 30 at 900px, 200px below the top
    expect(ed1).not.toHaveBeenCalled();
  });

  it('leaves the reader where they scrolled to after the drag', async () => {
    act(() => publishEditorTopLine('ed-1', 20, false));
    await waitFor(() => expect(host().scrollTop).toBe(400));
    await frames();
    await resizeTo(300, 30);
    await scrolledTo(900);
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));
    expect(host().scrollTop).toBe(900);
  });
});
