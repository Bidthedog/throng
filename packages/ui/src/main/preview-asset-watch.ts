/**
 * #848 — the images one preview run's page shows, followed on disk.
 *
 * The run learns each image from the asset route's request for it ({@link PreviewLookup.assetRequested}), so it
 * follows exactly what the page loaded: a remote image or one outside the project never reaches the route and is
 * never watched. Each image's folder is watched once. A report about that folder is compared against what each
 * image's file was (modified time and size, or missing), and only a real difference calls `changed`: a write to the
 * document beside the images, or a report that cannot name its paths, moves nothing.
 */
import { dirname } from 'node:path';
import { logExpected, normaliseForCompare, OWN_ENTRIES_ONLY, type Disposable, type IFileWatcher, type WatchBatch } from '@throng/core';
import { namesPath } from './shared-file-watcher.js';

/** What an image's file is now, for comparing with what it was: `mtime:size`, or `missing`. */
export type AssetSignature = (absPath: string) => Promise<string>;

interface Asset {
  absPath: string;
  dirKey: string;
  /** Read once when the image is first asked for, then after every change seen. */
  signature: Promise<string>;
}

export class PreviewAssetWatch {
  private readonly assets = new Map<string, Asset>();
  private readonly dirs = new Map<string, Disposable>();
  private disposed = false;

  constructor(
    private readonly watcher: IFileWatcher,
    private readonly signatureOf: AssetSignature,
    /** One or more shown images changed, appeared or went. Called once per report, never after `dispose`. */
    private readonly changed: () => void,
  ) {}

  /** Follow the image at `absPath`. Asking again for an image already followed changes nothing. */
  add(absPath: string): void {
    if (this.disposed) return;
    const key = normaliseForCompare(absPath);
    if (this.assets.has(key)) return;
    const dir = dirname(absPath);
    const dirKey = normaliseForCompare(dir);
    this.assets.set(key, { absPath, dirKey, signature: this.signatureOf(absPath) });
    if (this.dirs.has(dirKey)) return;
    this.dirs.set(dirKey, this.watcher.watch(dir, (_path, batch) => void this.report(dirKey, batch), { excluded: OWN_ENTRIES_ONLY }));
  }

  /** Stop following every image: the run moved to another file, or ended. */
  dispose(): void {
    this.disposed = true;
    for (const watch of this.dirs.values()) watch.dispose();
    this.dirs.clear();
    this.assets.clear();
  }

  private async report(dirKey: string, batch: WatchBatch | undefined): Promise<void> {
    const candidates = [...this.assets.values()].filter(
      (a) => a.dirKey === dirKey && !(batch?.complete === true && !namesPath(batch.paths, a.absPath)),
    );
    let differs = false;
    for (const asset of candidates) {
      const before = await asset.signature;
      const now = this.signatureOf(asset.absPath);
      asset.signature = now;
      if ((await now) !== before) differs = true;
    }
    if (differs && !this.disposed) this.changed();
  }
}

/** The signature {@link PreviewAssetWatch} compares, read through `modifiedAt`; any failure reads as missing. */
export function assetSignatureFrom(
  modifiedAt: ((path: string) => Promise<{ mtimeMs: number; size: number }>) | undefined,
): AssetSignature {
  // No way to ask: every report about an image counts as a change, which costs a fetch and loses nothing.
  if (modifiedAt === undefined) {
    let seq = 0;
    return () => Promise.resolve(`unknown:${++seq}`);
  }
  return async (path) => {
    try {
      const { mtimeMs, size } = await modifiedAt(path);
      return `${mtimeMs}:${size}`;
    } catch (error) {
      logExpected('preview-asset-watch: read an image', 'a shown image may be missing; the page shows its missing state', error);
      return 'missing';
    }
  };
}
