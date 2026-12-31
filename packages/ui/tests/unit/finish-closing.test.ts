import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShutdownDriver, STEP_LIMIT_MS } from '../../src/main/shutdown-driver.js';
import { EXIT_LIMIT_MS, finishClosing, RECOVERY_FLUSH_LIMIT_MS, type FinishClosingDeps } from '../../src/main/finish-closing.js';

const never = (): Promise<void> => new Promise<void>(() => {});

function setup(overrides: Partial<FinishClosingDeps> = {}) {
  const did: string[] = [];
  const said: string[] = [];
  const deps: FinishClosingDeps = {
    flushRecovery: async () => void did.push('flush'),
    pointOfNoReturn: () => void did.push('no return'),
    releaseLock: async () => void did.push('release'),
    close: () => void did.push('close'),
    exit: () => void did.push('exit'),
    log: (message) => void said.push(message),
    ...overrides,
  };
  const driver = new ShutdownDriver(() => {}, () => Date.now(), undefined, (message) => void said.push(message));
  return { did, said, driver, close: (delayMs: number) => finishClosing(driver, [], deps, delayMs) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('finishClosing (#933)', () => {
  it('saves, passes the point of no return, releases the lock and closes, in that order, after the delay', async () => {
    const { did, close } = setup();
    void close(250);
    await vi.advanceTimersByTimeAsync(249);
    expect(did).toEqual(['flush', 'no return', 'release']);
    await vi.advanceTimersByTimeAsync(1);
    expect(did).toEqual(['flush', 'no return', 'release', 'close']);
  });

  it('closes when the recovery snapshots never finish writing, and says so', async () => {
    const { did, said, close } = setup({ flushRecovery: never });
    void close(0);
    await vi.advanceTimersByTimeAsync(RECOVERY_FLUSH_LIMIT_MS - 1);
    expect(did).toEqual([]);
    await vi.advanceTimersByTimeAsync(1); // the limit
    await vi.advanceTimersByTimeAsync(1); // the close it leads to
    expect(did).toEqual(['no return', 'release', 'close']);
    expect(said).toContain(`app-close: recovery snapshots abandoned after ${RECOVERY_FLUSH_LIMIT_MS} ms`);
  });

  it('closes when a file being saved in place never finishes, once the snapshots are written, and says so', async () => {
    const { did, said, close } = setup({ savesEnded: never });
    void close(0);
    await vi.advanceTimersByTimeAsync(STEP_LIMIT_MS - 1);
    expect(did).toEqual(['flush']);
    await vi.advanceTimersByTimeAsync(1); // the limit
    await vi.advanceTimersByTimeAsync(1); // the close it leads to
    expect(did).toEqual(['flush', 'no return', 'release', 'close']);
    expect(said).toContain(`app-close: saves abandoned after ${STEP_LIMIT_MS} ms`);
  });

  it('stays open when the user cancels while a file is being saved', async () => {
    let saved!: () => void;
    const { did, driver, close } = setup({ savesEnded: () => new Promise<void>((resolve) => (saved = resolve)) });
    const ended = close(0);
    await vi.advanceTimersByTimeAsync(1_000);
    driver.cancel();
    saved();
    await vi.advanceTimersByTimeAsync(EXIT_LIMIT_MS);
    expect(did).toEqual(['flush']);
    expect(await ended).toBe('cancelled');
  });

  it('closes when writing the recovery snapshots fails', async () => {
    const { did, close } = setup({ flushRecovery: () => Promise.reject(new Error('disk full')) });
    void close(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(did).toEqual(['no return', 'release', 'close']);
  });

  it('ends the process when the close did not', async () => {
    const { did, said, close } = setup();
    void close(0);
    await vi.advanceTimersByTimeAsync(EXIT_LIMIT_MS - 1);
    expect(did).not.toContain('exit');
    await vi.advanceTimersByTimeAsync(1);
    expect(did.at(-1)).toBe('exit');
    expect(said.at(-1)).toContain('still open');
  });

  it('ends the process when the close itself throws', async () => {
    const { did, close } = setup({
      close: () => {
        throw new Error('window gone');
      },
    });
    void close(0);
    await vi.advanceTimersByTimeAsync(EXIT_LIMIT_MS);
    expect(did.at(-1)).toBe('exit');
  });
});
