/**
 * While the link prompt asks over the Help window, main hides the guide and sends the toolbar page a
 * still to show in its place. A click on the guide can come before that page has subscribed (the guide view loads on
 * its own, and the toolbar page's React tree mounts after it), so a cover sent then was dropped: the guide was hidden
 * and nothing stood in its place (`help-window.e2e.ts`, pipeline run 49228781287 on macOS: main sent the still, the
 * page never drew it). The preload holds the latest cover and hands it to every page subscriber that comes after.
 *
 * Layer: unit — the preload loaded over a mocked Electron, its `ipcRenderer` an event emitter.
 */
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const exposed: Record<string, unknown> = {};
const ipc = Object.assign(new EventEmitter(), { send: vi.fn(), invoke: vi.fn(), sendSync: vi.fn() });

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: (key: string, api: unknown) => (exposed[key] = api) },
  ipcRenderer: ipc,
  webUtils: { getPathForFile: () => '' },
}));

type Help = { onCover: (cb: (png: Uint8Array | null) => void) => () => void };
const help = (): Help => (exposed.throng as { help: Help }).help;
const cover = (png: Uint8Array | null): void => {
  ipc.emit('throng:help:cover', {}, png);
};

describe('a cover sent before the Help page subscribes still covers the guide', () => {
  beforeAll(async () => {
    // Vitest does not transform `.cts`: load the same source as a `.ts` copy.
    const dir = mkdtempSync(join(tmpdir(), 'throng-preload-'));
    const copy = join(dir, 'preload.ts');
    writeFileSync(copy, readFileSync(fileURLToPath(new URL('../../src/preload/preload.cts', import.meta.url)), 'utf8'));
    try {
      await import(/* @vite-ignore */ pathToFileURL(copy).href);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('hands a still sent before the page subscribed to the page when it does', () => {
    const still = new Uint8Array([1, 2, 3]);
    cover(still);
    const page = vi.fn();
    const stop = help().onCover(page);
    expect(page).toHaveBeenCalledWith(still);
    stop();
    cover(null);
  });

  it('hands the plain cover sent before the page subscribed to the page when it does', () => {
    cover(new Uint8Array(0));
    const page = vi.fn();
    const stop = help().onCover(page);
    expect(page).toHaveBeenCalledTimes(1);
    expect(page.mock.calls[0]?.[0]).toHaveLength(0);
    stop();
    cover(null);
  });

  it('hands nothing to a page that subscribes after the guide is back', () => {
    cover(new Uint8Array([4]));
    cover(null);
    const page = vi.fn();
    help().onCover(page)();
    expect(page).not.toHaveBeenCalled();
  });

  it('delivers a cover straight to a page already subscribed, once', () => {
    const page = vi.fn();
    const stop = help().onCover(page);
    const still = new Uint8Array([5]);
    cover(still);
    cover(null);
    expect(page.mock.calls).toEqual([[still], [null]]);
    stop();
  });
});
