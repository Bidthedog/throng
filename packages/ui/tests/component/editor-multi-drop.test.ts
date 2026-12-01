/**
 * 082 FR-129, FR-130, FR-131 — a drop of several files on an editor panel opens every one: the first in the target,
 * each further one in its own new editor in the same tab, in the order dropped; the rejected ones come in a single
 * notice and the rest still open.
 *
 * Layer: component — the drop target judges each path through main's bridge and raises the notice; the order and
 * the first-file-only rule belong to `openDroppedFiles`, driven here over recording openers because opening into a
 * real panel is `openFileInPanel`'s own, already covered claim.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { OS_DROP_EVENT, PanelDropTarget, type DropContext } from '../../src/renderer/editor/drop-target.js';
import { openDroppedFiles } from '../../src/renderer/editor/open-dropped-files.js';

const ctx: DropContext = {
  panelId: 'p1',
  tabId: 't1',
  projectRoot: 'C:/projects/demo',
  rootless: false,
  ownerProjectId: 'demo',
  allProjectRoots: ['C:/projects/demo'],
};

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

function mount(onDropAll: (paths: string[]) => void): void {
  const tree: ReactElement = createElement(
    NotificationProvider,
    null,
    createElement(PanelDropTarget, { ctx, onOpen: () => undefined, onDropAll }, createElement('div', null, 'body')),
  );
  render(tree);
}

function drop(paths: string[]): void {
  act(() => {
    window.dispatchEvent(new CustomEvent(OS_DROP_EVENT, { detail: { panelId: 'p1', paths } }));
  });
}

describe('judging a drop of several files', () => {
  it('hands the accepted ones over once, in the order dropped, and says nothing about them', async () => {
    Reflect.set(window, 'throng', {
      editor: { resolveDrop: (r: { absPath: string }) => Promise.resolve({ ok: true, absPath: r.absPath }) },
    });
    const onDropAll = vi.fn();
    mount(onDropAll);

    drop(['C:/projects/demo/b.txt', 'C:/projects/demo/a.txt', 'C:/projects/demo/c.txt']);

    await waitFor(() => expect(onDropAll).toHaveBeenCalledTimes(1));
    expect(onDropAll).toHaveBeenCalledWith(['C:/projects/demo/b.txt', 'C:/projects/demo/a.txt', 'C:/projects/demo/c.txt']);
  });

  it('puts every rejected file in ONE notice and still hands the others over', async () => {
    Reflect.set(window, 'throng', {
      editor: {
        resolveDrop: (r: { absPath: string }) =>
          Promise.resolve(
            r.absPath.includes('outside') ? { ok: false, error: 'It is outside the project.' } : { ok: true, absPath: r.absPath },
          ),
      },
    });
    const onDropAll = vi.fn();
    mount(onDropAll);

    drop(['C:/projects/demo/a.txt', 'D:/outside/x.txt', 'D:/outside/y.txt', 'C:/projects/demo/b.txt']);

    await waitFor(() => expect(onDropAll).toHaveBeenCalledTimes(1));
    expect(onDropAll).toHaveBeenCalledWith(['C:/projects/demo/a.txt', 'C:/projects/demo/b.txt']);
    const notices = await screen.findAllByTestId('os-drop-rejected');
    expect(notices).toHaveLength(1);
    expect(notices[0]!.textContent).toContain('x.txt');
    expect(notices[0]!.textContent).toContain('y.txt');
  });
});

describe('opening a dropped batch', () => {
  it('opens the first in the target and each further one in a new editor, in order', async () => {
    const calls: string[] = [];
    await openDroppedFiles(['a', 'b', 'c'], {
      first: (p) => {
        calls.push(`first:${p}`);
        return Promise.resolve();
      },
      further: (p) => {
        calls.push(`further:${p}`);
        return Promise.resolve();
      },
    });
    expect(calls).toEqual(['first:a', 'further:b', 'further:c']);
  });

  it('opens the rest even when the first file was cancelled at the unsaved-changes prompt', async () => {
    const calls: string[] = [];
    await openDroppedFiles(['a', 'b'], {
      first: () => Promise.reject(new Error('cancelled')),
      further: (p) => {
        calls.push(p);
        return Promise.resolve();
      },
    });
    expect(calls).toEqual(['b']);
  });

  it('waits for the first before opening the next, so the prompt is answered once and first', async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const firstDone = new Promise<void>((resolve) => {
      release = resolve;
    });
    const running = openDroppedFiles(['a', 'b'], {
      first: async () => {
        order.push('first-start');
        await firstDone;
        order.push('first-end');
      },
      further: (p) => {
        order.push(`further:${p}`);
        return Promise.resolve();
      },
    });
    await Promise.resolve();
    expect(order).toEqual(['first-start']);
    release();
    await running;
    expect(order).toEqual(['first-start', 'first-end', 'further:b']);
  });

  it('does nothing for an empty drop', async () => {
    const first = vi.fn();
    await openDroppedFiles([], { first, further: vi.fn() });
    expect(first).not.toHaveBeenCalled();
  });
});
