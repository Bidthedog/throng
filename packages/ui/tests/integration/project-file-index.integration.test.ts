/**
 * 033 T014 — `ProjectFileIndexService` over a REAL temp tree and a REAL `NodeFileWatcher`
 * (contracts/file-index.md §2, S1–S11, and SC-005's two-second currency).
 *
 * Why this layer and not a unit test with a fake watcher: the two mechanisms the index is built
 * from (research R5) only exist because of how the REAL watcher behaves. It reports ONE COALESCED
 * PATH PER BURST, so a targeted rescan repairs one directory and cannot repair a `git checkout`;
 * and a debounce with only a quiet period never fires at all under sustained churn (#186, measured
 * at 180 events over 3 s producing zero reports). A fake watcher would let both bugs pass.
 *
 * Nothing here sleeps for an outcome. Every assertion polls for the CONDITION and reports how long
 * it took, which is also how SC-005's ceiling is measured rather than assumed.
 */
import { mkdtemp, mkdir, rm, rename, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { DEFAULT_APP_SETTINGS, type Disposable, type IFileWatcher, type WatchOptions } from '@throng/core';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { NodeFileWatcher } from '../../src/main/node-file-watcher.js';
import { SharedFileWatcher } from '../../src/main/shared-file-watcher.js';
import {
  ProjectFileIndexService,
  type FileIndexUpdate,
} from '../../src/main/project-file-index.js';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';

/** SC-005: a create, a rename or a delete is reflected within two seconds. */
const CURRENCY_BUDGET_MS = 2000;
/** Faster than the watcher's own debounce — the condition that starves a quiet-period-only wait. */
const CHURN_INTERVAL_MS = 50;

/** Poll for a condition rather than sleeping for it, and say how long it took. */
async function waitFor<T>(
  what: string,
  probe: () => T | undefined,
  budgetMs = CURRENCY_BUDGET_MS,
): Promise<{ value: T; elapsedMs: number }> {
  const started = Date.now();
  for (;;) {
    const value = probe();
    if (value !== undefined) return { value, elapsedMs: Date.now() - started };
    if (Date.now() - started > budgetMs) throw new Error(`timed out after ${budgetMs}ms: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** Churn a directory the way a build or an install does, until stopped. */
function startChurn(dir: string): () => void {
  let n = 0;
  const timer = setInterval(() => {
    void writeFile(join(dir, `churn-${n++ % 40}.tmp`), String(n)).catch(() => {
      /* the tree may be being torn down — churn is noise, never an assertion */
    });
  }, CHURN_INTERVAL_MS);
  return () => clearInterval(timer);
}

/**
 * The real watcher, with a count of the watches still live. "The last unsubscribe disposes the watch" is
 * then asserted on the disposal itself, immediately, instead of sleeping to see that nothing arrives.
 */
class SpyWatcher implements IFileWatcher {
  private readonly inner = new NodeFileWatcher(150);
  private active = 0;
  get live(): number {
    return this.active;
  }
  watch(dir: string, onChange: (p: string) => void, options?: WatchOptions): Disposable {
    const sub = this.inner.watch(dir, onChange, options);
    this.active += 1;
    let disposed = false;
    return {
      dispose: () => {
        if (!disposed) {
          disposed = true;
          this.active -= 1;
        }
        sub.dispose();
      },
    };
  }
}

/**
 * A watcher that cannot name what changed. Linux reports every churned file by name, a COMPLETE batch, which by #482
 * earns no reconcile, and unlike Windows it does not also report the parent folder (which re-lists the root). So S6's
 * route, an incomplete report under churn, has to be made on Linux.
 */
class NamelessWatcher implements IFileWatcher {
  private readonly inner = new NodeFileWatcher(150);
  watch(dir: string, onChange: (p: string) => void, options?: WatchOptions): Disposable {
    return this.inner.watch(dir, (p) => onChange(p), options);
  }
}

interface Sent {
  id: number;
  payload: FileIndexUpdate;
}

/** One temp project, one service, and a record of every push it made and to whom. */
class Harness {
  readonly sent: Sent[] = [];

  globs: string[] = [];

  /**
   * The per-project hidden set (004, "Hide in this project"), keyed by root — FR-069a.
   *
   * Mutable, and read by the service AT WALK TIME rather than captured, exactly as `globs` is (S10).
   * That symmetry is the requirement: the two inputs the tree obeys must behave identically here, or
   * FR-069c's "the same glob list and the same hidden set" is false for one of them.
   */
  hidden = new Map<string, string[]>();

  /** The project's own Find in Files list ("Hidden to Find & Replace"), keyed by root, read live like `hidden` (#827). */
  searchExcludes = new Map<string, string[]>();

  /** Assigned immediately after construction — the service's `push` closes over this harness. */
  service!: ProjectFileIndexService;

  private constructor(readonly root: string) {}

  static async create(options?: {
    quietMs?: number;
    reconcileMaxWaitMs?: number;
    globs?: string[];
    watcher?: IFileWatcher;
    keeps?: (root: string) => boolean;
  }): Promise<Harness> {
    const root = await mkdtemp(join(tmpdir(), 'throng-file-index-'));
    const harness = new Harness(root);
    harness.globs = [...(options?.globs ?? [])];
    harness.service = new ProjectFileIndexService(
      new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT),
      options?.watcher ?? new NodeFileWatcher(150),
      () => harness.globs,
      (root) => harness.hidden.get(root) ?? [],
      (root) => harness.searchExcludes.get(root) ?? [],
      (id, payload) => harness.sent.push({ id, payload }),
      {
        quietMs: options?.quietMs ?? 750,
        reconcileMaxWaitMs: options?.reconcileMaxWaitMs ?? 10_000,
        ...(options?.keeps ? { keeps: options.keeps } : {}),
      },
    );
    return harness;
  }

  /** Everything pushed to `id` since (and including) index `from`. */
  to(id: number, from = 0): FileIndexUpdate[] {
    return this.sent.slice(from).filter((s) => s.id === id).map((s) => s.payload);
  }

  /** The set `id` believes in, rebuilt from what it was actually sent (S8's invariant). */
  view(id: number, seeded: readonly string[]): string[] {
    const set = new Set(seeded);
    for (const p of this.to(id)) {
      if (p.paths) {
        set.clear();
        for (const x of p.paths) set.add(x);
      }
      for (const x of p.removed ?? []) set.delete(x);
      for (const x of p.added ?? []) set.add(x);
    }
    return [...set].sort();
  }

  async destroy(): Promise<void> {
    this.service.dispose();
    await rm(this.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
  }
}

/** Wait until the initial walk for `root` has been delivered to `id`, and return its paths. */
async function waitForReady(h: Harness, id: number): Promise<string[]> {
  const { value } = await waitFor(
    `the initial walk to reach webContents ${id}`,
    () => h.to(id).find((p) => p.status === 'ready' && p.paths !== undefined),
    10_000,
  );
  return [...(value.paths ?? [])];
}

/**
 * The same wait, but for ONE of the two indices a root can have (FR-069, plan D2).
 *
 * The exclusion state joins the subscription key, so a window may hold two subscriptions to one
 * root. Every push therefore carries `includeHidden` as well as `root` — without it a renderer with
 * both subscriptions could not tell which set it had just been handed, and would mix them.
 */
async function waitForReadyAt(h: Harness, id: number, includeHidden: boolean): Promise<string[]> {
  const { value } = await waitFor(
    `the walk at includeHidden=${includeHidden} to reach webContents ${id}`,
    () =>
      h
        .to(id)
        .find(
          (p) => p.status === 'ready' && p.paths !== undefined && p.includeHidden === includeHidden,
        ),
    10_000,
  );
  return [...(value.paths ?? [])];
}

/**
 * Prove the recursive watch is LIVE before timing anything against it.
 *
 * `fs.watch({ recursive: true })` arms asynchronously and nothing reports when it has, so a timed
 * assertion started too early measures the arming rather than the index. This waits on the
 * CONDITION — a throwaway file's delta actually arriving — and then removes the evidence.
 */
async function armWatch(h: Harness, id: number): Promise<void> {
  const probe = 'watch-armed.probe';
  const mark = h.sent.length;
  await writeFile(join(h.root, probe), 'x');
  await waitFor(
    'the watch to report a probe file',
    () => h.to(id, mark).find((p) => (p.added ?? []).includes(probe)),
    10_000,
  );
  const mark2 = h.sent.length;
  await unlink(join(h.root, probe));
  await waitFor(
    'the watch to report the probe removed',
    () => h.to(id, mark2).find((p) => (p.removed ?? []).includes(probe)),
    10_000,
  );
}

async function seedProject(root: string): Promise<void> {
  await mkdir(join(root, 'src'));
  await mkdir(join(root, 'src', 'deep'));
  await mkdir(join(root, 'node_modules'));
  await mkdir(join(root, 'noise'));
  await writeFile(join(root, 'readme.md'), '#');
  await writeFile(join(root, 'src', 'a.ts'), 'a');
  await writeFile(join(root, 'src', 'deep', 'b.ts'), 'b');
  await writeFile(join(root, 'node_modules', 'junk.js'), 'j');
}

describe('ProjectFileIndexService over a real tree and a real watcher (033, §2)', () => {
  it('S2/S3/S4 — the walk starts on the first subscribe; both subscribers get building, then ready with paths', async () => {
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      // Both subscribes happen in ONE synchronous turn, so the walk cannot have completed between
      // them: that is what makes the 'building' answer deterministic rather than a race.
      const first = h.service.subscribe(1, h.root);
      const second = h.service.subscribe(2, h.root);
      expect(first).toEqual({ status: 'building' });
      expect(first.paths, 'S3 — building must carry NO paths, or a partial list reads as whole')
        .toBeUndefined();
      expect(second).toEqual({ status: 'building' });

      const one = await waitForReady(h, 1);
      const two = await waitForReady(h, 2);
      expect(one).toEqual(['node_modules/junk.js', 'readme.md', 'src/a.ts', 'src/deep/b.ts']);
      expect(two).toEqual(one); // S4 — every subscriber of the root, not just the one that asked
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('S1 — two windows on one root share one walk and one watch, and a third root is separate', async () => {
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root);
      h.service.subscribe(2, h.root);
      await waitForReady(h, 1);
      await waitForReady(h, 2);
      // One walk: the two subscribers were answered from the same array, so the second subscribe
      // produced no second 'ready' beyond its own delivery.
      expect(h.to(1).filter((p) => p.paths).length).toBe(1);
      expect(h.to(2).filter((p) => p.paths).length).toBe(1);

      // A SECOND root, subscribed by a third window, never reaches the first two (FR-017).
      const other = await mkdtemp(join(tmpdir(), 'throng-file-index-other-'));
      try {
        await writeFile(join(other, 'elsewhere.txt'), 'x');
        h.service.subscribe(3, other);
        const three = await waitForReady(h, 3);
        expect(three).toEqual(['elsewhere.txt']);
        expect(h.to(1).flatMap((p) => p.paths ?? [])).not.toContain('elsewhere.txt');
        expect(h.to(2).flatMap((p) => p.paths ?? [])).not.toContain('elsewhere.txt');
      } finally {
        await rm(other, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
      }
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('S5 + SC-005 — a create, a rename and a delete each reach the subscriber as a delta within two seconds', async () => {
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root);
      await waitForReady(h, 1);
      await armWatch(h, 1);

      // CREATE
      let mark = h.sent.length;
      await writeFile(join(h.root, 'src', 'created.ts'), 'c');
      const created = await waitFor(
        'the created file to arrive as a delta',
        () => h.to(1, mark).find((p) => (p.added ?? []).includes('src/created.ts')),
      );
      expect(created.elapsedMs).toBeLessThan(CURRENCY_BUDGET_MS);
      expect(created.value.paths, 'I2 — after the first snapshot everything is a delta')
        .toBeUndefined();
      expect(created.value.status).toBe('ready');

      // RENAME — one removal and one addition, and they must arrive together or the view diverges.
      mark = h.sent.length;
      await rename(join(h.root, 'src', 'created.ts'), join(h.root, 'src', 'renamed.ts'));
      const renamed = await waitFor('the rename to arrive as a delta', () => {
        const added = h.to(1, mark).some((p) => (p.added ?? []).includes('src/renamed.ts'));
        const removed = h.to(1, mark).some((p) => (p.removed ?? []).includes('src/created.ts'));
        return added && removed ? true : undefined;
      });
      expect(renamed.elapsedMs).toBeLessThan(CURRENCY_BUDGET_MS);

      // DELETE
      mark = h.sent.length;
      await unlink(join(h.root, 'src', 'renamed.ts'));
      const deleted = await waitFor(
        'the delete to arrive as a delta',
        () => h.to(1, mark).find((p) => (p.removed ?? []).includes('src/renamed.ts')),
      );
      expect(deleted.elapsedMs).toBeLessThan(CURRENCY_BUDGET_MS);
    } finally {
      await h.destroy();
    }
  }, 40_000);

  it('S6 + S10 — a full reconcile is FORCED under sustained churn, and re-reads the exclude globs', async () => {
    /*
     * The assertion a targeted rescan cannot pass.
     *
     * `vendor/` is excluded when the walk runs, so its file is absent from the index. Nothing then
     * happens on disk inside `vendor/` — only the SETTING changes. The watcher's signals all name
     * `noise/`, so a targeted re-list of the signalled directory can never produce `vendor/lib.txt`:
     * the only route is the trailing full reconcile, re-reading `excludeGlobs()` (S10).
     *
     * And the QUIET PERIOD is deliberately set far longer than the interval at which a churned
     * watch actually signals (`NodeFileWatcher`'s own ceiling reports roughly once a second), so a
     * quiet-period-only debounce would be cleared and re-armed forever and would never fire at
     * all. The ONLY route left is the maximum wait — which is exactly #186's measured bug, here in
     * a component whose staleness nobody can see (R5).
     */
    const quietMs = 2500;
    const reconcileMaxWaitMs = 1000;
    const h = await Harness.create({
      quietMs,
      reconcileMaxWaitMs,
      globs: ['**/vendor'],
      ...(process.platform === 'win32' ? {} : { watcher: new NamelessWatcher() }),
    });
    let stopChurn = (): void => {};
    try {
      await seedProject(h.root);
      await mkdir(join(h.root, 'vendor'));
      await writeFile(join(h.root, 'vendor', 'lib.txt'), 'v');
      h.service.subscribe(1, h.root);
      const ready = await waitForReady(h, 1);
      expect(ready, 'the excluded folder is not walked into').not.toContain('vendor/lib.txt');
      await armWatch(h, 1);

      const mark = h.sent.length;
      stopChurn = startChurn(join(h.root, 'noise'));
      h.globs = []; // the setting changed; nothing on disk did
      const arrived = await waitFor(
        'the forced reconcile to bring the newly-included file in while the churn continues',
        () => h.to(1, mark).find((p) => (p.added ?? []).includes('vendor/lib.txt')),
        8000,
      );
      // The churn is STILL RUNNING at this point — that is the whole point of the ceiling, and
      // this budget is well inside the quiet period that a debounce-only implementation would be
      // waiting for and never reaching.
      expect(arrived.elapsedMs).toBeLessThan(5000);
    } finally {
      stopChurn();
      await h.destroy();
    }
  }, 40_000);

  /*
   * 033 AS-12 / FR-006 at the SHIPPED setting — moved here from `quick-open.e2e.ts` (044 T226).
   *
   * The E2E typed `quarantined` into a real Quick Open over the deep tree and expected no rows, because
   * the only two files carrying that word sit under `.git` and `node_modules`. Every hop of that is
   * cheaper than a window: main hands this service `currentSettings.explorer.excludeGlobs`
   * (`main.ts`), the shipped value of that setting is pinned in `app-settings.explorer.test.ts`, and
   * Quick Open lists only what this service pushes. The one thing no test here said was that the
   * SHIPPED list, applied by a real walk, keeps both folders out — every case above passes its own
   * globs. So this one passes the shipped setting and the deep tree's two files, at their paths.
   *
   * `quick-open-target.e2e.ts` (SC-018) still types the same query into a real modal, at the same
   * default, alongside the toggle that brings the files back.
   */
  it('AS-12 — at the SHIPPED exclude globs, nothing under .git or node_modules is listed (FR-006, FR-070)', async () => {
    const h = await Harness.create({ globs: [...DEFAULT_APP_SETTINGS.explorer.excludeGlobs] });
    try {
      await mkdir(join(h.root, '.git'));
      await writeFile(join(h.root, '.git', 'quarantined-object.txt'), 'x');
      await mkdir(join(h.root, 'node_modules', 'quarantined-pkg'), { recursive: true });
      await writeFile(join(h.root, 'node_modules', 'quarantined-pkg', 'quarantined-module.ts'), 'x');
      await mkdir(join(h.root, 'src'));
      await writeFile(join(h.root, 'src', 'kept.ts'), 'k');
      h.service.subscribe(1, h.root);
      const paths = await waitForReady(h, 1);
      // A positive result beside the absence, so an empty walk cannot pass for an excluding one.
      expect(paths).toEqual(['src/kept.ts']);
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('S7 — a reconcile that finds no difference sends nothing at all', async () => {
    const h = await Harness.create({ quietMs: 100, reconcileMaxWaitMs: 300 });
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root);
      await waitForReady(h, 1);
      await armWatch(h, 1);

      const mark = h.sent.length;
      // A CONTENT change: the watcher signals, both the rescan and the reconcile run, and the set
      // of files is identical. A quiescent project must cost no messages.
      await writeFile(join(h.root, 'src', 'a.ts'), 'a much longer body than before');
      // Absence window: longer than the watcher's 150 ms debounce plus both ceilings (100 ms quiet, 300 ms max wait).
      await new Promise((r) => setTimeout(r, 700));
      expect(h.sent.slice(mark), 'no path set changed, so nothing may be sent').toEqual([]);
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('S8 — deltas are computed against the snapshot each subscriber was SENT, so no view diverges', async () => {
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root);
      const seededOne = await waitForReady(h, 1);
      await armWatch(h, 1);

      // A change that only subscriber 1 is present for.
      let mark = h.sent.length;
      await writeFile(join(h.root, 'src', 'early.ts'), 'e');
      await waitFor(
        'the early file to reach subscriber 1',
        () => h.to(1, mark).find((p) => (p.added ?? []).includes('src/early.ts')),
      );

      // Subscriber 2 arrives LATE and is handed the set as it stands now — a different starting
      // point from subscriber 1's. Everything after must be relative to each one's own.
      const late = h.service.subscribe(2, h.root);
      expect(late.status).toBe('ready');
      const seededTwo = [...(late.paths ?? [])];
      expect(seededTwo).toContain('src/early.ts');
      const twoFrom = h.sent.length;

      mark = h.sent.length;
      await unlink(join(h.root, 'src', 'early.ts'));
      await writeFile(join(h.root, 'src', 'later.ts'), 'l');
      await waitFor('both later changes to settle for both subscribers', () => {
        const ok = (id: number, from: number): boolean =>
          h
            .to(id, from)
            .some((p) => (p.added ?? []).includes('src/later.ts')) &&
          h.to(id, from).some((p) => (p.removed ?? []).includes('src/early.ts'));
        return ok(1, mark) && ok(2, twoFrom) ? true : undefined;
      }, 5000);

      const truth = ['node_modules/junk.js', 'readme.md', 'src/a.ts', 'src/deep/b.ts', 'src/later.ts'];
      expect(h.view(1, seededOne)).toEqual(truth);
      // Rebuilt from the LATE subscriber's own seed plus only what it was sent.
      const twoView = new Set(seededTwo);
      for (const p of h.to(2, twoFrom)) {
        for (const x of p.removed ?? []) twoView.delete(x);
        for (const x of p.added ?? []) twoView.add(x);
      }
      expect([...twoView].sort()).toEqual(truth);
    } finally {
      await h.destroy();
    }
  }, 40_000);

  it('S9 — the LAST unsubscribe disposes the watch; an unsubscribe with no root leaves every root', async () => {
    const spy = new SpyWatcher();
    const h = await Harness.create({ watcher: spy });
    const other = await mkdtemp(join(tmpdir(), 'throng-file-index-second-'));
    try {
      await seedProject(h.root);
      await writeFile(join(other, 'elsewhere.txt'), 'x');
      h.service.subscribe(1, h.root);
      h.service.subscribe(2, h.root);
      h.service.subscribe(1, other);
      await waitForReady(h, 1);
      await waitForReady(h, 2);
      await armWatch(h, 2);

      // One of two goes away: the watch survives for the other.
      h.service.unsubscribe(1, h.root);
      const mark = h.sent.length;
      await writeFile(join(h.root, 'still-watched.txt'), 'x');
      await waitFor(
        'the surviving subscriber to still receive deltas',
        () => h.to(2, mark).find((p) => (p.added ?? []).includes('still-watched.txt')),
      );
      expect(h.to(1, mark), 'an unsubscribed window receives nothing').toEqual([]);

      // The LAST one goes away: the watch is disposed (asserted on the disposal, not on an absence window).
      expect(spy.live, 'both roots are watched until their last subscriber goes').toBe(2);
      h.service.unsubscribe(2, h.root);
      expect(spy.live, "the last unsubscribe disposed that root's watch, and only that one").toBe(1);

      // A destroyed webContents unsubscribes from EVERY root (no root argument).
      h.service.unsubscribe(1);
      expect(spy.live, 'the remaining root was released too').toBe(0);
    } finally {
      await rm(other, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
      await h.destroy();
    }
  }, 40_000);

  it('S11 — a watch that fails permanently marks the root building again and re-walks on the next subscribe', async () => {
    /*
     * The ONE case a real `NodeFileWatcher` cannot be asked to produce on demand: it retries, and
     * it waits indefinitely for a path that is merely absent, so `onFailed` fires only after the
     * whole ancestor chain has gone. The tree is still real; only the failure is injected.
     */
    let fail: ((reason: string) => void) | undefined;
    const watcher: IFileWatcher = {
      watch(_dir: string, _onChange: (p: string) => void, options?: WatchOptions): Disposable {
        fail = (reason) => options?.onFailed?.(reason);
        return { dispose: () => {} };
      },
    };
    const h = await Harness.create({ watcher });
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root);
      await waitForReady(h, 1);

      const mark = h.sent.length;
      expect(fail, 'the service must pass an onFailed to the watcher').toBeTypeOf('function');
      fail?.('EPERM');
      await waitFor(
        'the root to be marked building again',
        () => h.to(1, mark).find((p) => p.status === 'building'),
        5000,
      );
      expect(
        h.to(1, mark).at(-1)?.paths,
        'a set it can no longer maintain must not still be served',
      ).toBeUndefined();

      // The next subscribe re-walks rather than answering from the stale array.
      const again = h.service.subscribe(2, h.root);
      expect(again).toEqual({ status: 'building' });
      const rewalked = await waitForReady(h, 2);
      expect(rewalked).toContain('src/a.ts');
    } finally {
      await h.destroy();
    }
  }, 30_000);

  /* ──────────────────────────────────────────────────────────────────────────────────────────────
   * FR-069a — the per-project hidden set, enforced HERE rather than in the renderer (plan D3)
   *
   * The defect this closes (baseline F1) was not "the index applies the wrong rules". It was that
   * the index applied ONE of the project's two hiding mechanisms and the tree applied both, so a
   * file the user had chosen "Hide in this project" for was absent from the tree and offered by
   * Quick Open — the two-mechanisms-two-answers outcome FR-006 exists to forbid.
   * ────────────────────────────────────────────────────────────────────────────────────────────── */

  it('FR-069a — a hidden FILE is omitted from the walk', async () => {
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      h.hidden.set(h.root, ['src/a.ts']);
      h.service.subscribe(1, h.root);
      const paths = await waitForReady(h, 1);
      expect(paths).not.toContain('src/a.ts');
      expect(paths, 'its siblings are untouched').toContain('src/deep/b.ts');
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('FR-069a — a hidden FOLDER omits everything beneath it, not just itself', async () => {
    /*
     * The flat-index trap the plan names (D3.5). The tree hides a folder by removing its node, so
     * its descendants vanish implicitly; a flat path index doing `hidden.has(rel)` would hide `src`
     * — which is not even in the index, because the index holds FILES — and go on listing
     * `src/a.ts`. Hence `p` AND `p/**`, through the same excluder.
     */
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      h.hidden.set(h.root, ['src']);
      h.service.subscribe(1, h.root);
      const paths = await waitForReady(h, 1);
      expect(paths.filter((p) => p.startsWith('src/'))).toEqual([]);
      expect(paths).toContain('readme.md');
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('FR-069c — the globs and the hidden set compose in ONE walk', async () => {
    const h = await Harness.create({ globs: ['**/node_modules'] });
    try {
      await seedProject(h.root);
      h.hidden.set(h.root, ['src/deep']);
      h.service.subscribe(1, h.root);
      const paths = await waitForReady(h, 1);
      expect(paths).toEqual(['readme.md', 'src/a.ts']);
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('FR-069a — changing the hidden set re-walks the root and pushes the difference', async () => {
    /*
     * Nothing on the filesystem changed, so no watch signal is coming. Without a push from the
     * composition root when `projects.setHidden` lands, a quiescent project would serve the stale
     * candidate set indefinitely — the tree re-filters immediately, and the two would disagree for
     * as long as nobody touched the disk.
     */
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root);
      expect(await waitForReady(h, 1)).toContain('src/a.ts');

      const mark = h.sent.length;
      h.hidden.set(h.root, ['src/a.ts']);
      h.service.refresh(h.root);
      await waitFor(
        'the hidden file to be reported removed',
        () => h.to(1, mark).find((p) => (p.removed ?? []).includes('src/a.ts')),
        10_000,
      );
      expect(h.view(1, []), 'and nothing else moved').toEqual([
        'node_modules/junk.js',
        'readme.md',
        'src/deep/b.ts',
      ]);
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('S10 twice over — a GLOB change re-walks on request, without waiting for a disk event', async () => {
    // The other half of the same gap (plan D3.7): the index read its globs at walk time but nothing
    // asked it to walk when they changed, so one input was live and the other stale.
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root);
      expect(await waitForReady(h, 1)).toContain('node_modules/junk.js');

      const mark = h.sent.length;
      h.globs = ['**/node_modules'];
      h.service.refresh();
      await waitFor(
        'the newly-excluded file to be reported removed',
        () => h.to(1, mark).find((p) => (p.removed ?? []).includes('node_modules/junk.js')),
        10_000,
      );
    } finally {
      await h.destroy();
    }
  }, 30_000);

  /* ──────────────────────────────────────────────────────────────────────────────────────────────
   * #827 — the project's Find in Files list ("Hidden to Find & Replace") leaves Quick Open too.
   * ────────────────────────────────────────────────────────────────────────────────────────────── */

  it('#827 — a folder on the project search list is omitted, with everything beneath it', async () => {
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      h.searchExcludes.set(h.root, ['src/deep']);
      h.service.subscribe(1, h.root);
      const paths = await waitForReady(h, 1);
      expect(paths.filter((p) => p.startsWith('src/deep/'))).toEqual([]);
      expect(paths).toContain('src/a.ts');
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('#827 — the search list is a glob list: a pattern entry matches as a glob', async () => {
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      h.searchExcludes.set(h.root, ['**/*.js']);
      h.service.subscribe(1, h.root);
      const paths = await waitForReady(h, 1);
      expect(paths).not.toContain('node_modules/junk.js');
      expect(paths).toContain('src/a.ts');
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('#827 — changing the search list re-walks the root, both ways, with no disk event', async () => {
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root);
      expect(await waitForReady(h, 1)).toContain('src/deep/b.ts');

      let mark = h.sent.length;
      h.searchExcludes.set(h.root, ['src/deep']);
      h.service.refresh(h.root);
      await waitFor(
        'the search-excluded file to be reported removed',
        () => h.to(1, mark).find((p) => (p.removed ?? []).includes('src/deep/b.ts')),
        10_000,
      );

      mark = h.sent.length;
      h.searchExcludes.set(h.root, []);
      h.service.refresh(h.root);
      await waitFor(
        'the file to come back once the entry is removed',
        () => h.to(1, mark).find((p) => (p.added ?? []).includes('src/deep/b.ts')),
        10_000,
      );
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('#827 — show hidden brings back what both project lists leave out', async () => {
    const h = await Harness.create();
    try {
      await seedProject(h.root);
      h.hidden.set(h.root, ['src/a.ts']);
      h.searchExcludes.set(h.root, ['src/deep']);
      h.service.subscribe(1, h.root, false);
      h.service.subscribe(1, h.root, true);
      expect(await waitForReadyAt(h, 1, false)).toEqual(['node_modules/junk.js', 'readme.md']);
      expect(await waitForReadyAt(h, 1, true)).toEqual([
        'node_modules/junk.js',
        'readme.md',
        'src/a.ts',
        'src/deep/b.ts',
      ]);
    } finally {
      await h.destroy();
    }
  }, 30_000);

  /* ──────────────────────────────────────────────────────────────────────────────────────────────
   * FR-069 / D2 — the exclusion state joins the SUBSCRIPTION KEY
   *
   * Widening the key ADDS an index rather than changing what one is, so every guarantee the service
   * already makes is untouched: they are all stated per index.
   * ────────────────────────────────────────────────────────────────────────────────────────────── */

  it('two subscriptions to one root at different includeHidden values get DIFFERENT sets', async () => {
    const h = await Harness.create({ globs: ['**/node_modules'] });
    try {
      await seedProject(h.root);
      h.hidden.set(h.root, ['src/deep']);

      h.service.subscribe(1, h.root, false);
      h.service.subscribe(1, h.root, true);

      const excluding = await waitForReadyAt(h, 1, false);
      const including = await waitForReadyAt(h, 1, true);
      expect(excluding).toEqual(['readme.md', 'src/a.ts']);
      // "Show hidden" means EVERYTHING the project hides — the globs as well as the hidden set.
      // There is one excluder and the flag chooses whether to build it or the empty one.
      expect(including).toEqual([
        'node_modules/junk.js',
        'readme.md',
        'src/a.ts',
        'src/deep/b.ts',
      ]);
    } finally {
      await h.destroy();
    }
  }, 30_000);

  it('each of the two indices is disposed on its OWN last unsubscribe (S9)', async () => {
    const spy = new SpyWatcher();
    const h = await Harness.create({ globs: ['**/node_modules'], watcher: spy });
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root, false);
      h.service.subscribe(1, h.root, true);
      await waitForReadyAt(h, 1, false);
      await waitForReadyAt(h, 1, true);
      await armWatch(h, 1);

      // Leaving the flipped index must not take the standing one down with it.
      // #274 — the two indices hold the root's ONE watch; leaving the flipped one keeps it for the standing one.
      expect(spy.live, 'both indices share the root’s one watch').toBe(1);
      h.service.unsubscribe(1, h.root, true);
      expect(spy.live).toBe(1);
      const mark = h.sent.length;
      await writeFile(join(h.root, 'still-watched.txt'), 'x');
      const { value } = await waitFor(
        'the surviving subscription to still receive deltas',
        () => h.to(1, mark).find((p) => (p.added ?? []).includes('still-watched.txt')),
      );
      expect(value.includeHidden, 'and only the surviving one').toBe(false);
      expect(
        h.to(1, mark).filter((p) => p.includeHidden === true),
        'the disposed index sends nothing',
      ).toEqual([]);

      h.service.unsubscribe(1, h.root, false);
      expect(spy.live, 'the last index released its watch').toBe(0);
    } finally {
      await h.destroy();
    }
  }, 40_000);

  /*
   * #274 — flipping the exclusion toggle opens no second watch on the root. Each index still asks
   * for one at the service seam (above); as main wires it, both reach the OS through the ONE shared
   * project watch, so the flipped index costs a walk and nothing that stays armed.
   */
  it('both exclusion states of one root share ONE underlying watch, as main wires them (#274)', async () => {
    const spy = new SpyWatcher();
    const h = await Harness.create({ globs: ['**/node_modules'], watcher: new SharedFileWatcher(spy) });
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root, false);
      await waitForReadyAt(h, 1, false);
      expect(spy.live).toBe(1);

      h.service.subscribe(1, h.root, true); // the toggle flipped
      await waitForReadyAt(h, 1, true);
      expect(spy.live, 'the flipped index opened a watch of its own').toBe(1);

      h.service.unsubscribe(1, h.root, true); // and flipped back
      expect(spy.live, 'flipping back took the standing index’s watch with it').toBe(1);
    } finally {
      await h.destroy();
    }
  }, 30_000);

  /*
   * #274, at the service's OWN seam — "flipping the exclusion toggle creates no additional IFileWatcher.watch on the
   * root". The test above holds only because main hands the service a SharedFileWatcher; given a plain watcher, each
   * exclusion state asked for a recursive watch of its own. The service now keeps one watch per root, shared by both
   * of its candidate sets, whatever watcher it is given.
   */
  it('a flip of the exclusion toggle, and back, asks the watcher for no second watch of the root (#274)', async () => {
    const spy = new SpyWatcher();
    const calls: string[] = [];
    const counting: IFileWatcher = {
      watch: (dir, onChange, options) => {
        calls.push(dir);
        return spy.watch(dir, onChange, options);
      },
    };
    const h = await Harness.create({ globs: ['**/node_modules'], watcher: counting });
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root, false);
      const standing = await waitForReadyAt(h, 1, false);
      expect(calls).toHaveLength(1);

      h.service.subscribe(1, h.root, true); // the toggle flipped
      await waitForReadyAt(h, 1, true);
      h.service.unsubscribe(1, h.root, true); // and flipped back
      h.service.subscribe(1, h.root, true); // and again
      await waitForReadyAt(h, 1, true);
      h.service.unsubscribe(1, h.root, true);

      expect(calls, 'a flip asked for a watch of its own').toHaveLength(1);
      expect(spy.live).toBe(1);
      // FR-013 — the standing index outlived both flips: a re-subscribe answers ready at once, with no re-walk.
      const again = h.service.subscribe(2, h.root, false);
      expect(again.status).toBe('ready');
      expect(again.paths).toEqual(standing);

      h.service.unsubscribe(1, h.root, false);
      h.service.unsubscribe(2, h.root, false);
      expect(spy.live, 'the last view of the root released the watch').toBe(0);
    } finally {
      await h.destroy();
    }
  }, 40_000);

  /*
   * 062 FR-051 — "Ignored folders should not be indexed (unless they are unignored by the user)" (the maintainer,
   * 2026-11-21). The default index never watches into what it ignores; "show hidden" widens the one watch to it.
   */
  it('the default index does not watch into an ignored folder, and show hidden widens the one watch to it (062 FR-051)', async () => {
    const heard: string[] = [];
    let opened = 0;
    const inner = new NodeFileWatcher(150);
    const listening: IFileWatcher = {
      watch: (dir, onChange, options) => {
        opened += 1;
        return inner.watch(dir, (p, batch) => {
          heard.push(...(batch?.paths ?? [p]));
          onChange(p, batch);
        }, options);
      },
    };
    const h = await Harness.create({ globs: ['**/node_modules'], watcher: listening });
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root, false);
      await waitForReadyAt(h, 1, false);
      await armWatch(h, 1);
      const ignored = join(h.root, 'node_modules', 'ignored.js');
      await writeFile(ignored, 'x');
      const mark = h.sent.length;
      await writeFile(join(h.root, 'src', 'after.ts'), 'x');
      await waitFor('the change after it to reach the index', () =>
        h.to(1, mark).find((p) => (p.added ?? []).includes('src/after.ts')),
      );
      expect(heard, 'the watch reported from inside node_modules').not.toContain(ignored);

      h.service.subscribe(1, h.root, true); // show hidden
      await waitForReadyAt(h, 1, true);
      const flipMark = h.sent.length;
      await writeFile(join(h.root, 'node_modules', 'shown.js'), 'x');
      await waitFor('a new file inside node_modules to reach the show-hidden set', () =>
        h.to(1, flipMark).find((p) => p.includeHidden && (p.added ?? []).includes('node_modules/shown.js')),
      );
      expect(opened, 'the flip opened a watch of its own').toBe(1);
    } finally {
      await h.destroy();
    }
  }, 40_000);

  it('refresh after an edited glob list widens and narrows the one watch (062 FR-051)', async () => {
    const heard: string[] = [];
    let opened = 0;
    const inner = new NodeFileWatcher(150);
    const listening: IFileWatcher = {
      watch: (dir, onChange, options) => {
        opened += 1;
        return inner.watch(dir, (p, batch) => {
          heard.push(...(batch?.paths ?? [p]));
          onChange(p, batch);
        }, options);
      },
    };
    const h = await Harness.create({ globs: ['**/node_modules'], watcher: listening });
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root, false);
      await waitForReadyAt(h, 1, false);
      await armWatch(h, 1);

      h.globs = []; // node_modules taken off the list
      h.service.refresh();
      await waitFor('the reconcile to add what was ignored', () =>
        h.to(1, 0).find((p) => (p.added ?? []).includes('node_modules/junk.js')),
      );
      const mark = h.sent.length;
      await writeFile(join(h.root, 'node_modules', 'widened.js'), 'x');
      await waitFor('a new file inside node_modules to reach the index', () =>
        h.to(1, mark).find((p) => (p.added ?? []).includes('node_modules/widened.js')),
      );

      h.globs = ['**/node_modules']; // and put back
      h.service.refresh();
      await waitFor('the reconcile to drop it again', () =>
        h.to(1, mark).find((p) => (p.removed ?? []).includes('node_modules/widened.js')),
      );
      const narrowed = join(h.root, 'node_modules', 'narrowed.js');
      await writeFile(narrowed, 'x');
      const after = h.sent.length;
      await writeFile(join(h.root, 'src', 'sentinel.ts'), 'x');
      await waitFor('the sentinel to reach the index', () =>
        h.to(1, after).find((p) => (p.added ?? []).includes('src/sentinel.ts')),
      );
      expect(heard, 'the narrowed watch still reported inside node_modules').not.toContain(narrowed);
      expect(opened, 'an edited list opened a second watch').toBe(1);
    } finally {
      await h.destroy();
    }
  }, 40_000);

  it('the delta protocol is unchanged for each index (I2, S7, S8)', async () => {
    const h = await Harness.create({ globs: ['**/node_modules'] });
    try {
      await seedProject(h.root);
      h.service.subscribe(1, h.root, false);
      h.service.subscribe(1, h.root, true);
      await waitForReadyAt(h, 1, false);
      await waitForReadyAt(h, 1, true);
      await armWatch(h, 1);

      const mark = h.sent.length;
      await writeFile(join(h.root, 'src', 'fresh.ts'), 'f');
      // A file OUTSIDE the excluded folder reaches both, as a delta and not a whole set (I2).
      for (const flag of [false, true]) {
        const { value } = await waitFor(
          `the new file to reach the includeHidden=${flag} subscription`,
          () =>
            h
              .to(1, mark)
              .find((p) => p.includeHidden === flag && (p.added ?? []).includes('src/fresh.ts')),
        );
        expect(value.paths, 'the whole set is sent AT MOST ONCE per subscription (I2)').toBeUndefined();
      }

      // …and a file INSIDE it reaches only the one that is not excluding it.
      const mark2 = h.sent.length;
      await writeFile(join(h.root, 'node_modules', 'extra.js'), 'e');
      await waitFor(
        'the excluded file to reach the includeHidden subscription',
        () =>
          h
            .to(1, mark2)
            .find((p) => p.includeHidden === true && (p.added ?? []).includes('node_modules/extra.js')),
      );
      expect(
        h.to(1, mark2).filter((p) => p.includeHidden === false && (p.added ?? []).length > 0),
        'an excluded file is not a change to the excluding set (S7)',
      ).toEqual([]);
    } finally {
      await h.destroy();
    }
  }, 40_000);
});

describe('the index of a loaded project left for another (#922)', () => {
  it('is ready at once on the way back, holds what changed meanwhile, and goes when it is released', async () => {
    const spy = new SpyWatcher();
    const h = await Harness.create({ watcher: spy, keeps: () => true });
    try {
      await writeFile(join(h.root, 'before.ts'), 'x');
      h.service.subscribe(1, h.root);
      await waitForReady(h, 1);
      await armWatch(h, 1);

      h.service.unsubscribe(1, h.root);
      expect(spy.live, 'the loaded project lost its watch').toBe(1);
      await writeFile(join(h.root, 'while-away.ts'), 'x');
      // Asked again until the change is in: subscribing is what a window coming back does.
      await waitFor('the change made meanwhile', () => {
        const back = h.service.subscribe(1, h.root);
        expect(back.status, 'coming back started a new walk').toBe('ready');
        h.service.unsubscribe(1, h.root);
        return back.paths?.includes('while-away.ts') ? true : undefined;
      });

      h.service.release(h.root);
      expect(spy.live).toBe(0);
      expect(h.service.subscribe(1, h.root).status).toBe('building');
    } finally {
      await h.destroy();
    }
  });

  it('stays while a window is subscribed, whatever is released', async () => {
    const h = await Harness.create({ keeps: () => true });
    try {
      h.service.subscribe(1, h.root);
      await waitForReady(h, 1);
      h.service.release(h.root);
      expect(h.service.subscribe(1, h.root).status).toBe('ready');
    } finally {
      await h.destroy();
    }
  });
});
