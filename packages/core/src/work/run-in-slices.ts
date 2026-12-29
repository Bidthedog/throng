/**
 * Long work in pieces, on a thread that must also answer input (#922).
 *
 * UI main delivers every window's clicks and keys, and a renderer draws its own window, so neither may be held while
 * thousands of folders are watched or a long document is prepared. The work runs until its budget is spent, gives the
 * thread a turn, and goes on.
 */

import { logExpected } from '../diagnostics/caught.js';

/** How long one piece may run. Well under a frame, so the input and the drawing beside it keep up. */
export const SLICE_BUDGET_MS = 10;

export interface SliceOptions {
  /** Call `resume` in a later turn of the thread, once whatever else is waiting has run. */
  defer: (resume: () => void) => void;
  budgetMs?: number;
  now?: () => number;
}

/** Work items done in order, a piece at a time. Items may be added at any moment, by the work itself included. */
export class SliceQueue<T> {
  private items: T[] = [];
  private next = 0;
  private running = false;

  constructor(
    private readonly work: (item: T) => void,
    /** `work` threw: the rest of the queue is dropped. */
    private readonly onError: (error: unknown) => void,
    private readonly options: SliceOptions,
  ) {}

  add(items: Iterable<T>): void {
    for (const item of items) this.items.push(item);
  }

  /** Start on what is queued. The first piece runs before this returns, so work that fits it is already done. */
  run(): void {
    if (this.running) return;
    this.running = true;
    this.piece();
  }

  /** Forget everything still queued. */
  clear(): void {
    this.items = [];
    this.next = 0;
  }

  private piece(): void {
    const { budgetMs = SLICE_BUDGET_MS, now = () => performance.now(), defer } = this.options;
    const started = now();
    let worked = false;
    try {
      while (this.next < this.items.length) {
        if (worked && now() - started >= budgetMs) {
          defer(() => this.piece());
          return;
        }
        worked = true;
        this.next += 1;
        this.work(this.items[this.next - 1]!);
      }
    } catch (error) {
      logExpected('run-in-slices: a piece of work', 'handed to whoever queued the work, which reports it', error);
      this.running = false;
      this.clear();
      this.onError(error);
      return;
    }
    this.running = false;
    this.clear();
  }
}

/**
 * Do `work` for each item. Resolves true when all of it was done, false when `cancelled` (asked before every item) said
 * to abandon the rest. A throw from `work` rejects.
 */
export function runInSlices<T>(
  items: readonly T[],
  work: (item: T) => void,
  options: SliceOptions & { cancelled?: () => boolean },
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const cancelled = options.cancelled ?? (() => false);
    const queue = new SliceQueue<() => void>((job) => job(), reject, options);
    const guarded = (item: T) => (): void => {
      if (!cancelled()) {
        work(item);
        return;
      }
      queue.clear();
      resolve(false);
    };
    queue.add(items.map(guarded));
    queue.add([() => resolve(!cancelled())]);
    queue.run();
  });
}
