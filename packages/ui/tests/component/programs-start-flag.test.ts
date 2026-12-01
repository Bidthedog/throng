/**
 * 082 FR-166 — the External programs row's standard Reset and Revert act on the show-at-start flag.
 *
 * Reset sets the flag (enabled only while it is not set); Revert puts it back to what it was when Preferences opened
 * (enabled only while it differs). Neither confirms anything or touches a stored path.
 *
 * Layer: component — the hook over a stand-in for main's bridge.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProgramsStartFlag } from '../../src/renderer/preferences/programs-start-flag.js';

let shows = false;
let pushed: Array<() => void> = [];
const bridge = {
  state: vi.fn(async () => ({ problems: [], unavailable: [], unconfirmed: [], all: [], showsAtStartup: shows })),
  confirm: vi.fn(async () => undefined),
  setShowAtStart: vi.fn(async (show: boolean) => {
    shows = show;
  }),
  onChanged: vi.fn((cb: () => void) => {
    pushed.push(cb);
    return () => undefined;
  }),
};

beforeEach(() => {
  shows = false;
  pushed = [];
  for (const fn of Object.values(bridge)) fn.mockClear();
  (window as unknown as { throng: unknown }).throng = { externalPrograms: bridge };
});

afterEach(() => {
  delete (window as unknown as { throng?: unknown }).throng;
});

const mount = async () => {
  const view = renderHook(() => useProgramsStartFlag());
  await waitFor(() => expect(view.result.current.atEntry).not.toBeNull());
  return view;
};

/** Main pushes a change after a write; the renderer asks again. */
const push = async (view: Awaited<ReturnType<typeof mount>>, expected: boolean) => {
  await act(async () => pushed.forEach((cb) => cb()));
  await waitFor(() => expect(view.result.current.shows).toBe(expected));
};

describe('Reset and Revert on the External programs row (FR-166)', () => {
  it('opened with the flag off: Reset can set it, Revert has nothing to put back', async () => {
    const { result } = await mount();
    expect(result.current.rowActions.overridden).toBe(true);
    expect(result.current.rowActions.changed).toBe(false);
  });

  it('Reset sets the flag, then Revert is enabled and puts it back to off; Reset is idle meanwhile', async () => {
    const view = await mount();
    act(() => view.result.current.rowActions.onReset());
    expect(bridge.setShowAtStart).toHaveBeenLastCalledWith(true);
    await push(view, true);
    expect(view.result.current.rowActions).toMatchObject({ overridden: false, changed: true });

    act(() => view.result.current.rowActions.onRevert());
    expect(bridge.setShowAtStart).toHaveBeenLastCalledWith(false);
    await push(view, false);
    expect(view.result.current.rowActions).toMatchObject({ overridden: true, changed: false });
  });

  it('opened with the flag already on: Reset is idle, and Revert restores "on" after a change to off', async () => {
    shows = true;
    const view = await mount();
    expect(view.result.current.rowActions).toMatchObject({ overridden: false, changed: false });
    shows = false;
    await push(view, false);
    expect(view.result.current.rowActions).toMatchObject({ overridden: true, changed: true });
    act(() => view.result.current.rowActions.onRevert());
    expect(bridge.setShowAtStart).toHaveBeenLastCalledWith(true);
  });

  it('touches no stored path or denial', async () => {
    const view = await mount();
    act(() => view.result.current.rowActions.onReset());
    act(() => view.result.current.rowActions.onRevert());
    expect(bridge.confirm).not.toHaveBeenCalled();
  });
});
