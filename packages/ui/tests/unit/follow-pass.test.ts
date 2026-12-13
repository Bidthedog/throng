/**
 * #852 — the pass a close from outside the workspace gives Follow active file covers one change, and lapses, so a
 * close that leaves the same file active cannot swallow the next change the user makes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOLLOW_PASS_MS, passNextActiveFileChange, takeActiveFileChangePass } from '../../src/renderer/explorer/follow-pass.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  takeActiveFileChangePass();
  vi.useRealTimers();
});

describe('the Follow active file pass (#852)', () => {
  it('stands for exactly one change', () => {
    passNextActiveFileChange();
    expect(takeActiveFileChangePass()).toBe(true);
    expect(takeActiveFileChangePass()).toBe(false);
  });

  it('is not there unless a close gave it', () => {
    expect(takeActiveFileChangePass()).toBe(false);
  });

  it('lapses when no change takes it in time', () => {
    passNextActiveFileChange();
    vi.advanceTimersByTime(FOLLOW_PASS_MS + 1);
    expect(takeActiveFileChangePass()).toBe(false);
  });
});
