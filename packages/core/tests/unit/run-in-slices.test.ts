/**
 * Long work done in pieces, so the thread that does it can answer input between them (#922).
 */
import { describe, expect, it } from 'vitest';
import { runInSlices, SliceQueue } from '../../src/work/run-in-slices.js';

/** A clock each item moves by `cost`, and the turns taken, each recorded as how much was done before it. */
function rig(cost: number) {
  const done: number[] = [];
  const turns: number[] = [];
  const waiting: (() => void)[] = [];
  let now = 0;
  return {
    done,
    turns,
    /** Take every turn asked for. */
    settle: (): void => {
      while (waiting.length > 0) waiting.shift()!();
    },
    work: (n: number): void => {
      done.push(n);
      now += cost;
    },
    options: {
      budgetMs: 10,
      now: () => now,
      defer: (resume: () => void) => {
        turns.push(done.length);
        waiting.push(resume);
      },
    },
  };
}

const fail = (error: unknown): void => {
  throw error;
};

describe('SliceQueue', () => {
  it('has done work that fits one piece before run returns, and can be run again at once', () => {
    const r = rig(1);
    const queue = new SliceQueue(r.work, fail, r.options);
    queue.add([1, 2, 3]);
    queue.run();
    expect(r.done).toEqual([1, 2, 3]);
    queue.add([4]);
    queue.run();
    expect(r.done).toEqual([1, 2, 3, 4]);
    expect(r.turns).toEqual([]);
  });

  it('gives the thread a turn each time the budget is spent, and none after the last item', () => {
    const r = rig(5);
    const queue = new SliceQueue(r.work, fail, r.options);
    queue.add([1, 2, 3, 4]);
    queue.run();
    expect(r.done).toEqual([1, 2]);
    r.settle();
    expect(r.done).toEqual([1, 2, 3, 4]);
    expect(r.turns).toEqual([2]);
  });

  it('does one item per piece when each spends the whole budget', () => {
    const r = rig(50);
    const queue = new SliceQueue(r.work, fail, r.options);
    queue.add([1, 2, 3]);
    queue.run();
    r.settle();
    expect(r.turns).toEqual([1, 2]);
  });

  it('does items the work itself adds, and items added between pieces', () => {
    const r = rig(5);
    const queue: SliceQueue<number> = new SliceQueue((n) => {
      r.work(n);
      if (n < 4) queue.add([n + 1]);
    }, fail, r.options);
    queue.add([1]);
    queue.run();
    queue.add([9]);
    queue.run();
    r.settle();
    expect(r.done).toEqual([1, 2, 3, 9, 4]);
  });

  it('forgets what is queued when cleared part-way', () => {
    const r = rig(5);
    const queue = new SliceQueue(r.work, fail, r.options);
    queue.add([1, 2, 3, 4]);
    queue.run();
    queue.clear();
    r.settle();
    expect(r.done).toEqual([1, 2]);
  });

  it('reports a throw, drops the rest and can be used again', () => {
    const r = rig(1);
    const errors: unknown[] = [];
    const queue = new SliceQueue<number>((n) => {
      if (n === 2) throw new Error('two');
      r.work(n);
    }, (error) => errors.push(error), r.options);
    queue.add([1, 2, 3]);
    queue.run();
    queue.add([4]);
    queue.run();
    expect(errors).toHaveLength(1);
    expect(r.done).toEqual([1, 4]);
  });
});

describe('runInSlices', () => {
  it('resolves true once every item is done', async () => {
    const r = rig(5);
    const finished = runInSlices([1, 2, 3], r.work, r.options);
    r.settle();
    expect(await finished).toBe(true);
    expect(r.done).toEqual([1, 2, 3]);
  });

  it('stops at the next item once cancelled, and says it did not finish', async () => {
    const r = rig(5);
    let cancelled = false;
    const finished = runInSlices([1, 2, 3, 4], r.work, { ...r.options, cancelled: () => cancelled });
    cancelled = true;
    r.settle();
    expect(await finished).toBe(false);
    expect(r.done).toEqual([1, 2]);
  });

  it('rejects with what the work threw', async () => {
    const r = rig(1);
    await expect(runInSlices([1], () => { throw new Error('broken'); }, r.options)).rejects.toThrow('broken');
  });
});
