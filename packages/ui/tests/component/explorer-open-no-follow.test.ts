/**
 * #800 — a file opened FROM the File Explorer leaves the tree where it is. Follow the active file scrolls a row to
 * the middle and flashes it (081 FR-061a) only when the active panel changes from outside the tree.
 *
 * Layer: component — the follow is `useFollowActiveFile` feeding `revealInTree` in the real `FileTree`; jsdom has no
 * layout, but react-window sets the list's `scrollTop` from its `height` prop, so "the rows moved" is arithmetic over
 * attributes jsdom holds (`explorer-reveal-centre-flash.test.ts` measures the same way). The editor landing on a file
 * is simulated: the active editor's path is a test-controlled store, set when the tree raises its open.
 */
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const active = vi.hoisted(() => {
  let path: string | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => path,
    set(next: string | null) {
      path = next;
      for (const l of listeners) l();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
});

vi.mock('../../src/renderer/editor/active-editor-file.js', () => ({
  useActiveEditorFilePath: () => useSyncExternalStore(active.subscribe, active.get),
}));

const { entry, installResizeObserver, mountExplorer, standardHost, uninstallResizeObserver } = await import(
  './helpers/explorer-harness.js'
);

beforeAll(installResizeObserver);
afterAll(uninstallResizeObserver);
beforeEach(() => {
  localStorage.clear();
  active.set(null);
});
afterEach(() => {
  localStorage.clear();
  Reflect.deleteProperty(window, 'throng');
  active.set(null);
});

const ROOT = 'C:/projects/demo';
const files = Array.from({ length: 120 }, (_, i) => entry(`f${String(i).padStart(3, '0')}.md`, 'file'));

const row = (tree: HTMLElement, name: string): HTMLElement =>
  within(tree).getByText(name).closest('.tree-row') as HTMLElement;
const selected = (tree: HTMLElement): string[] =>
  [...tree.querySelectorAll('.tree-row--selected .tree-label')].map((el) => el.textContent ?? '');
const flashing = (tree: HTMLElement): string[] =>
  [...tree.querySelectorAll('.tree-row--flash .tree-label')].map((el) => el.textContent ?? '');

/** The react-window list the rows scroll in. */
function list(tree: HTMLElement): HTMLElement {
  const el = [...tree.querySelectorAll<HTMLElement>('div')].find((d) => d.style.overflow === 'auto');
  if (!el) throw new Error('no react-window list');
  return el;
}

/** Every open the tree raises, in order; the test lands them on the editor when it chooses. */
function captureOpens(): string[] {
  const opens: string[] = [];
  window.addEventListener('throng:open-file', (e) => opens.push((e as CustomEvent<{ absPath: string }>).detail.absPath));
  return opens;
}

/** Let any reveal the follow started run to its end. */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 50)));

describe('a file opened from the File Explorer leaves the tree where it is (#800)', () => {
  it('does not scroll or flash the row the user clicked once its editor shows it', async () => {
    const opens = captureOpens();
    const m = await mountExplorer(standardHost, { listing: { '': files } });
    const before = list(m.tree).scrollTop;

    fireEvent.click(row(m.tree, 'f020.md'));
    expect(opens.at(-1)).toBe(`${ROOT}/f020.md`);
    act(() => active.set(`${ROOT}/f020.md`)); // the editor lands on the file
    await settle();

    expect(list(m.tree).scrollTop).toBe(before);
    expect(flashing(m.tree)).toEqual([]);
    expect(selected(m.tree)).toEqual(['f020.md']);
  });

  it('keeps the second of two quick clicks selected when the first file lands after it', async () => {
    const opens = captureOpens();
    const m = await mountExplorer(standardHost, { listing: { '': files } });

    fireEvent.click(row(m.tree, 'f010.md'));
    fireEvent.click(row(m.tree, 'f012.md'));
    expect(opens.slice(-2)).toEqual([`${ROOT}/f010.md`, `${ROOT}/f012.md`]);
    act(() => active.set(`${ROOT}/f010.md`)); // the first open lands after the second click
    await settle();

    expect(selected(m.tree)).toEqual(['f012.md']);
    expect(flashing(m.tree)).toEqual([]);

    act(() => active.set(`${ROOT}/f012.md`));
    await settle();
    expect(selected(m.tree)).toEqual(['f012.md']);
  });

  it('still follows a panel made active from outside the tree: the row is centred and flashes (081 FR-061a)', async () => {
    const m = await mountExplorer(standardHost, { listing: { '': files } });

    act(() => active.set(`${ROOT}/f060.md`));

    await waitFor(() => expect(selected(m.tree)).toEqual(['f060.md']));
    await waitFor(() => expect(list(m.tree).scrollTop).toBeGreaterThan(0));
    expect(flashing(m.tree)).toEqual(['f060.md']);
  });
});
