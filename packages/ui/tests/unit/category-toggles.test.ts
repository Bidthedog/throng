/** #924 — a category's toggle shows at once and is saved afterwards, whatever order the answers come in. */
import { describe, expect, it, vi } from 'vitest';
import { CategoryToggles } from '../../src/renderer/state/category-toggles.js';

const list = (a: boolean, b = false) => [{ id: 'a', minimised: a }, { id: 'b', minimised: b }];

function rig() {
  const saves: { id: string; minimised: boolean; ok: () => Promise<void>; fail: () => Promise<void> }[] = [];
  const options = {
    save: vi.fn((id: string, minimised: boolean) => new Promise<void>((resolve, reject) => {
      const settled = async (end: () => void): Promise<void> => {
        end();
        await new Promise((r) => setTimeout(r, 0));
      };
      saves.push({ id, minimised, ok: () => settled(resolve), fail: () => settled(() => reject(new Error('refused'))) });
    })),
    changed: vi.fn(),
    saved: vi.fn(),
    failed: vi.fn(),
  };
  return { saves, options, toggles: new CategoryToggles(options) };
}

describe('CategoryToggles', () => {
  it('shows the new state before the save is answered, and only for that category', () => {
    const { toggles } = rig();
    void toggles.set('a', true);
    expect(toggles.shown(list(false))).toEqual(list(true));
  });

  it('hands back the very same list when nothing is unsaved', () => {
    const { toggles } = rig();
    const read = list(false);
    expect(toggles.shown(read)).toBe(read);
  });

  it('goes back to the saved state and reports once when the save fails', async () => {
    const { toggles, saves, options } = rig();
    const result = toggles.set('a', true);
    await saves[0]!.fail();
    expect(await result).toBe(false);
    expect(toggles.shown(list(false))).toEqual(list(false));
    expect(options.failed).toHaveBeenCalledTimes(1);
  });

  it('saves one state at a time and ends with the last one asked for', async () => {
    const { toggles, saves, options } = rig();
    void toggles.set('a', true);
    void toggles.set('a', false);
    void toggles.set('a', true);
    void toggles.set('a', false);
    expect(saves).toHaveLength(1);
    await saves[0]!.ok();
    expect(saves.map((s) => s.minimised)).toEqual([true, false]);
    expect(toggles.shown(list(true))).toEqual(list(false));
    await saves[1]!.ok();
    expect(options.saved.mock.calls).toEqual([['a', true], ['a', false]]);
  });

  it('goes back to the last state that WAS saved when only the newest save fails', async () => {
    const { toggles, saves, options } = rig();
    void toggles.set('a', true);
    void toggles.set('a', false);
    await saves[0]!.ok();
    await saves[1]!.fail();
    expect(options.saved, 'nobody was told what the daemon now holds').toHaveBeenCalledExactlyOnceWith('a', true);
    expect(toggles.shown(list(true))).toEqual(list(true));
    expect(options.failed).toHaveBeenCalledTimes(1);
  });

  it('does not save again when the toggles end where the save under way already is', async () => {
    const { toggles, saves } = rig();
    void toggles.set('a', true);
    void toggles.set('a', false);
    void toggles.set('a', true);
    await saves[0]!.ok();
    expect(saves).toHaveLength(1);
  });

  it('saves the newer state although the one before it failed, and reports nothing', async () => {
    const { toggles, saves, options } = rig();
    void toggles.set('a', true);
    const last = toggles.set('a', false);
    await saves[0]!.fail();
    await saves[1]!.ok();
    expect(await last).toBe(true);
    expect(options.failed).not.toHaveBeenCalled();
  });

  it('puts right a list read that began before the save finished', async () => {
    const { toggles, saves } = rig();
    void toggles.set('a', true);
    const read = toggles.beginRead();
    await saves[0]!.ok();
    expect(toggles.correct(list(false), read)).toEqual(list(true));
  });

  it('believes a list read that began after the save, such as another window’s later toggle', async () => {
    const { toggles, saves } = rig();
    void toggles.set('a', true);
    await saves[0]!.ok();
    expect(toggles.correct(list(false), toggles.beginRead())).toEqual(list(false));
  });

  it('keeps categories apart', async () => {
    const { toggles, saves } = rig();
    void toggles.set('a', true);
    void toggles.set('b', true);
    expect(saves).toHaveLength(2);
    await saves[1]!.fail();
    expect(toggles.shown(list(false))).toEqual(list(true, false));
  });
});
