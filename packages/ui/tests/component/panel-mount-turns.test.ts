/**
 * #922 — a tab's panels mount one at a time, the one in use first, so the window answers between them.
 *
 * Layer: component — which bodies are on the page after each turn is React's commit order over the real gate.
 */
import { act, render, screen } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountNow, useMountTurn } from '../../src/renderer/workspace/mount-turns.js';
import { focusPanel, registerPanelFocus, requestPanelFocus, unregisterPanelFocus } from '../../src/renderer/workspace/panel-focus.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { PanelErrorBoundary } from '../../src/renderer/workspace/panel-error-boundary.js';

const mounted: string[] = [];

function Body({ id, breaks }: { id: string; breaks?: boolean }): ReactElement {
  if (breaks) throw new Error('this panel cannot draw');
  mounted.push(id);
  return createElement('div', { 'data-testid': id });
}

function Panel({ id, active, breaks }: { id: string; active: boolean; breaks?: boolean }): ReactElement | null {
  return useMountTurn(active ? 'first' : 'inTurn', id) ? createElement(Body, { id, breaks }) : null;
}

const tab = (active: string, ids: string[], breaks?: string): ReactElement =>
  createElement(NotificationProvider, null, ids.map((id) =>
    createElement(PanelErrorBoundary, {
      key: id, panelId: id, subject: { kind: 'none' }, onClear: () => undefined,
      children: createElement(Panel, { id, active: id === active, breaks: id === breaks }),
    } as never)));

/** Let the window run until one more panel has mounted. */
const turn = (): void => {
  const before = mounted.length;
  for (let i = 0; i < 6 && mounted.length === before; i += 1) act(() => void vi.advanceTimersToNextTimer());
};

describe('mounting the panels of a tab', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mounted.length = 0;
  });

  afterEach(() => {
    act(() => void vi.runAllTimers());
    vi.useRealTimers();
  });

  it('mounts the panel in use first, wherever it stands, and each other one in a turn of its own', () => {
    render(tab('c', ['a', 'b', 'c']));
    expect(mounted, 'a view was built in the commit that takes the old tab down').toEqual([]);
    turn();
    expect(mounted).toEqual(['c']);
    turn();
    expect(mounted.filter((id) => id !== 'c')).toEqual(['a']);
    turn();
    expect(new Set(mounted)).toEqual(new Set(['a', 'b', 'c']));
  });

  it('lets the window draw between two panels, and does not wait for ever where it draws nothing', () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame));
    render(tab('a', ['a', 'b', 'c']));
    act(() => void vi.advanceTimersByTime(50));
    expect(mounted, 'the next panel was built before the first had been drawn').toEqual(['a']);
    act(() => {
      frames.shift()!(0);
      vi.advanceTimersByTime(1);
    });
    expect(mounted).toEqual(['a', 'b']);
    act(() => void vi.advanceTimersByTime(200));
    expect(mounted, 'a covered window never mounted the rest').toEqual(['a', 'b', 'c']);
    vi.restoreAllMocks();
  });

  it('mounts a panel that has the tab to itself with it', () => {
    const Alone = (): ReactElement | null => (useMountTurn('now', 'alone') ? createElement(Body, { id: 'alone' }) : null);
    render(createElement(Alone));
    expect(mounted).toEqual(['alone']);
  });

  it('mounts a waiting panel next when it becomes the one in use, and keeps the first mounted', () => {
    const { rerender } = render(tab('a', ['a', 'b', 'c']));
    turn();
    rerender(tab('c', ['a', 'b', 'c']));
    turn();
    expect(screen.queryByTestId('c')).not.toBeNull();
    expect(screen.queryByTestId('a')).not.toBeNull();
    expect(screen.queryByTestId('b')).toBeNull();
  });

  it('forgets panels that left before their turn, so the next tab does not wait for them', () => {
    const { rerender } = render(tab('a', ['a', 'b', 'c']));
    rerender(tab('x', ['x', 'y']));
    turn();
    turn();
    expect(screen.queryByTestId('y')).not.toBeNull();
    expect(mounted).not.toContain('b');
  });

  it('mounts a waiting panel at once when something needs it, and says whether it was waiting', () => {
    render(tab('a', ['a', 'b', 'c']));
    let was = false;
    act(() => void (was = mountNow('c')));
    expect(was).toBe(true);
    expect(mounted).toEqual(['c']);
    expect(mountNow('c'), 'it is mounted now').toBe(false);
    expect(mountNow('elsewhere')).toBe(false);
    turn();
    turn();
    expect(mounted).toEqual(['c', 'a', 'b']);
  });

  it('goes on past a panel that cannot draw', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(tab('a', ['a', 'b', 'c'], 'b'));
    turn();
    turn();
    turn();
    expect(screen.queryByTestId('c')).not.toBeNull();
  });

  it('gives a panel asked for focus while it waits that focus when it mounts', () => {
    const focused = vi.fn();
    render(tab('a', ['a', 'b']));
    requestPanelFocus('b');
    expect(focusPanel('b')).toBe(false);
    turn();
    turn();
    registerPanelFocus('b', focused); // what a view does as it mounts
    expect(focused).toHaveBeenCalledTimes(1);
    unregisterPanelFocus('b');
  });
});
