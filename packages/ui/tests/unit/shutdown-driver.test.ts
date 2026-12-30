import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShutdownView } from '@throng/core';
import { ShutdownDriver, STEP_LIMIT_MS, type ShutdownStep } from '../../src/main/shutdown-driver.js';

const step = (id: string, run: ShutdownStep['run'] = async () => {}): ShutdownStep => ({ id, summary: id, expectedMs: 100, run });

function setup() {
  const views: ShutdownView[] = [];
  return { views, driver: new ShutdownDriver((v) => views.push(v), () => Date.now()) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('ShutdownDriver (067 FR-037, FR-038, FR-043, SC-005)', () => {
  it('runs every step in order and completes', async () => {
    const order: string[] = [];
    const { driver } = setup();
    const result = await driver.run([step('a', async () => void order.push('a')), step('b', async () => void order.push('b'))]);
    expect(order).toEqual(['a', 'b']);
    expect(result).toBe('completed');
  });

  it('says when each step starts and how long it took, so a close that hangs names the step it hangs in', async () => {
    const said: string[] = [];
    const driver = new ShutdownDriver(() => {}, () => Date.now(), undefined, (message) => said.push(message));
    const running = driver.run([
      step('a', () => new Promise<void>((resolve) => setTimeout(resolve, 40))),
      step('stuck', () => new Promise<void>(() => {})),
    ]);
    void running;
    await vi.advanceTimersByTimeAsync(50);
    expect(said).toEqual(['app-close: a started', 'app-close: a ended after 40 ms', 'app-close: stuck started']);
  });

  it('a failing step does not stop the ones after it', async () => {
    const order: string[] = [];
    const { driver } = setup();
    const result = await driver.run([
      step('a', async () => {
        throw new Error('nope');
      }),
      step('b', async () => void order.push('b')),
    ]);
    expect(order).toEqual(['b']);
    expect(result).toBe('completed');
  });

  it('#933 abandons a step that never ends and runs the ones after it, so the close still finishes', async () => {
    const order: string[] = [];
    let signal!: AbortSignal;
    const { driver, views } = setup();
    let result: string | undefined;
    void driver
      .run([
        step('stuck', (s) => {
          signal = s;
          return new Promise<void>(() => {});
        }),
        step('b', async () => void order.push('b')),
      ])
      .then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(result).toBe('completed');
    expect(order).toEqual(['b']);
    expect(signal.aborted).toBe(true);
    expect(views.at(-1)!.tasks.map((t) => t.state)).toEqual(['cancelled', 'done']);
  });

  it('Cancel lets a finishing step finish and runs nothing further', async () => {
    const order: string[] = [];
    let finish!: () => void;
    const { driver } = setup();
    const running = driver.run([
      step('a', () => new Promise<void>((resolve) => (finish = resolve))),
      step('b', async () => void order.push('b')),
    ]);
    await vi.advanceTimersByTimeAsync(0);
    driver.cancel();
    finish();
    expect(await running).toBe('cancelled');
    expect(order).toEqual([]);
  });

  it('Cancel on a step that never settles returns within 5 seconds and aborts it', async () => {
    let signal!: AbortSignal;
    const { driver } = setup();
    const running = driver.run([
      step('stuck', (s) => {
        signal = s;
        return new Promise<void>(() => {});
      }),
      step('never'),
    ]);
    await vi.advanceTimersByTimeAsync(0);
    driver.cancel();
    await vi.advanceTimersByTimeAsync(4999);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await running).toBe('cancelled');
    expect(signal.aborted).toBe(true);
  });

  it('Cancel still waits only 5 seconds when an abandoned step ends during the one after it', async () => {
    const { driver } = setup();
    let endLate!: () => void;
    const running = driver.run([
      step('late', () => new Promise<void>((resolve) => (endLate = resolve))),
      step('stuck', () => new Promise<void>(() => {})),
      step('never'),
    ]);
    await vi.advanceTimersByTimeAsync(STEP_LIMIT_MS);
    endLate();
    await vi.advanceTimersByTimeAsync(0);
    driver.cancel();
    const result = vi.fn();
    void running.then(result);
    await vi.advanceTimersByTimeAsync(5000);
    expect(result).toHaveBeenCalledWith('cancelled');
  });

  it('Cancel before the run starts runs nothing', async () => {
    const order: string[] = [];
    const { driver } = setup();
    driver.cancel();
    expect(await driver.run([step('a', async () => void order.push('a'))])).toBe('cancelled');
    expect(order).toEqual([]);
  });

  it('Cancel after the point of no return does nothing', async () => {
    const { driver, views } = setup();
    await driver.run([step('a')]);
    driver.pointOfNoReturn();
    const published = views.length;
    driver.cancel();
    expect(views.length).toBe(published);
    expect(driver.cancelled).toBe(false);
  });

  it('publishes a view on every change', async () => {
    const { driver, views } = setup();
    await driver.run([step('a')]);
    expect(views.map((v) => v.tasks[0]!.state)).toEqual(['current', 'done']);
  });

  it('publishes views that can cross to the renderer, with no step function among them', async () => {
    const views: ShutdownView[] = [];
    const driver = new ShutdownDriver((view) => views.push(view), () => 0);
    await driver.run([{ id: 'a', summary: 'A', expectedMs: 1, terminals: { count: 2, projectName: 'P' }, run: () => Promise.resolve() }]);
    expect(views.length).toBeGreaterThan(0);
    for (const view of views) expect(() => structuredClone(view)).not.toThrow();
    expect(views[0]!.tasks[0]).toMatchObject({ id: 'a', summary: 'A', expectedMs: 1, terminals: { count: 2, projectName: 'P' } });
  });
});
