/**
 * 032 T024a / SC-008 — FR-004's 100 ms bound, MEASURED (not asserted in prose).
 *
 * An FR with a number that nothing reads is the old unbounded wording wearing a figure. This is the
 * measurement that gives it a referent — and it is also what says whether the deferred cross-window
 * write broadcast (T048) is needed to meet the bound, or whether the existing watcher path already
 * does.
 *
 * ══ WHAT IS AND IS NOT MEASURED ══
 *
 * The interval measured is **write completes → payload available to a subscriber**: the config
 * watcher's own debounce plus the re-read. It deliberately excludes Electron's IPC hop and the
 * renderer's React render, which cannot be observed from this layer and are not where the time
 * goes.
 *
 * The threshold is generous relative to the observed value on purpose. This is a WALL-CLOCK test on
 * a machine that may be running an E2E suite on every other core, and a latency assertion tuned to
 * the median is a flake generator. It is here to catch a regression from milliseconds to seconds —
 * a synchronous re-read, an unbounded retry, a debounce someone raised — not to police jitter.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '@throng/core';
import { FileConfigStore } from '../../src/main/config-store.js';
import { readConfigWithRetry } from '../../src/main/config-watcher.js';
import { writeConfigPatch } from '../../src/main/config-write-ipc.js';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';

/** FR-004's bound. */
const FR004_BOUND_MS = 100;

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function freshRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'throng-broadcast-latency-'));
  tempDirs.push(root);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'settings.json'), JSON.stringify(DEFAULT_APP_SETTINGS, null, 2), 'utf8');
  return root;
}

describe('FR-004 / SC-008 — an accepted change is observable within the bound', () => {
  it('stays inside the bound across ten consecutive changes', async () => {
    // One sample can be lucky. Ten in a row catches a path that is fast when warm and slow on every
    // subsequent read — a cache that is not being invalidated, for instance.
    const root = freshRoot();
    const store = new FileConfigStore(root, NOTHING_TO_PROTECT);
    const timings: number[] = [];

    for (let i = 0; i < 10; i += 1) {
      const started = Date.now();
      await writeConfigPatch(store, { kind: 'settings' }, [
        { path: ['appearance', 'theme'], value: `theme-${i}` },
      ]);
      const result = await readConfigWithRetry(store);
      timings.push(Date.now() - started);
      expect(result.payload.settings.appearance.theme).toBe(`theme-${i}`);
    }

    // FR-004 binds "under normal load"; a gate runner is not that. One sample in ten may stall: a Linux
    // gate once measured 6, 4, 3, 2, 105, 5, 2, 3, 2, 2 (#574) — the runner pausing the process, not the
    // path. A regression from milliseconds to seconds, or a read that is slow every time after the first,
    // moves most of the ten, so two over the bound still fails.
    const over = timings.filter((t) => t >= FR004_BOUND_MS);
    expect(over.length, `${over.length} of ten at or over ${FR004_BOUND_MS} ms (all: ${timings.join(', ')})`).toBeLessThanOrEqual(1);
  });

  // The unreadable-document case, where the bound is legitimately exceeded, is the ceiling asserted in
  // config-watcher-retry.test.ts ('spends the whole budget before giving up').
});
