/**
 * #848 — `PreviewAssetWatch` decides from what each image's file IS whether a report changed a shown image.
 *
 * A report that cannot name its paths (`complete: false`, the shape macOS and Windows overflow reports take) skips the
 * name filter, so only the signature read decides. The integration test's real watcher sends complete batches and
 * never reaches that path, so the class's own comparison is driven here by a hand-fed watcher.
 */
import { describe, expect, it, vi } from 'vitest';
import type { IFileWatcher, WatchBatch } from '@throng/core';
import { PreviewAssetWatch } from '../../src/main/preview-asset-watch.js';

type Listener = (path: string, batch?: WatchBatch) => void;

function handFedWatcher(): { watcher: IFileWatcher; report: (batch?: WatchBatch) => void } {
  const listeners: Listener[] = [];
  const watcher = {
    watch: (_dir: string, onChange: Listener) => {
      listeners.push(onChange);
      return { dispose: () => {} };
    },
  } as unknown as IFileWatcher;
  return { watcher, report: (batch) => listeners.forEach((l) => l('/proj/img', batch)) };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('a report that cannot name its paths is decided by the image file itself (#848)', () => {
  it('moves nothing when the shown image is unchanged', async () => {
    const { watcher, report } = handFedWatcher();
    const changed = vi.fn();
    const watch = new PreviewAssetWatch(watcher, async () => '10:5', changed);
    watch.add('/proj/img/a.png');
    await flush();

    report({ paths: [], complete: false });
    await flush();

    expect(changed).not.toHaveBeenCalled();
  });

  it('reports a change when the shown image was rewritten, then deleted', async () => {
    const { watcher, report } = handFedWatcher();
    const changed = vi.fn();
    const states = ['10:5', '20:7', 'missing'];
    const watch = new PreviewAssetWatch(watcher, async () => states.shift() ?? 'missing', changed);
    watch.add('/proj/img/a.png');
    await flush();

    report({ paths: [], complete: false });
    await flush();
    expect(changed).toHaveBeenCalledTimes(1);

    report(undefined);
    await flush();
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('ignores a complete report that names only the document beside the image', async () => {
    const { watcher, report } = handFedWatcher();
    const changed = vi.fn();
    const signature = vi.fn(async () => '10:5');
    const watch = new PreviewAssetWatch(watcher, signature, changed);
    watch.add('/proj/img/a.png');
    await flush();

    report({ paths: ['/proj/img/README.md'], complete: true });
    await flush();

    expect(changed).not.toHaveBeenCalled();
    expect(signature, 'the name filter drops it before any read').toHaveBeenCalledTimes(1);
  });
});
