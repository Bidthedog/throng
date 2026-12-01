/**
 * 082 FR-110 — every quit path writes what the debounces still hold before the process goes: the attention sync and an
 * edit typed inside the recovery debounce.
 *
 * Layer: unit — the decision `will-quit` takes, over fakes; the coordinator's own flush is editor-recovery-flush.test.ts.
 */
import { describe, expect, it, vi } from 'vitest';
import { onWillQuit } from '../../src/main/exit-flush.js';

function deps(over: Partial<Parameters<typeof onWillQuit>[1]> = {}) {
  return {
    attention: { hasPendingSync: () => false, flush: vi.fn(() => Promise.resolve()) },
    recovery: { hasPendingRecovery: () => false, flushRecovery: vi.fn(() => Promise.resolve()) },
    stop: vi.fn(),
    exit: vi.fn(),
    timeoutMs: 50,
    ...over,
  };
}

describe('will-quit', () => {
  it('stops at once and holds nothing back when nothing is pending', () => {
    const d = deps();
    const event = { preventDefault: vi.fn() };

    onWillQuit(event, d);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(d.stop).toHaveBeenCalledTimes(1);
    expect(d.exit).not.toHaveBeenCalled();
  });

  it('holds the quit until a pending recovery write has landed, then exits', async () => {
    let written = false;
    const d = deps({
      recovery: {
        hasPendingRecovery: () => true,
        flushRecovery: vi.fn(async () => {
          await new Promise((r) => setTimeout(r, 5));
          written = true;
        }),
      },
    });
    d.stop.mockImplementation(() => expect(written, 'stopped before the edit was written').toBe(true));
    const event = { preventDefault: vi.fn() };

    onWillQuit(event, d);
    expect(event.preventDefault).toHaveBeenCalled();
    await vi.waitFor(() => expect(d.exit).toHaveBeenCalledWith(0));

    expect(d.recovery.flushRecovery).toHaveBeenCalled();
    expect(d.stop).toHaveBeenCalled();
  });

  it('does not wait past its bound for a write that never finishes', async () => {
    const d = deps({
      recovery: { hasPendingRecovery: () => true, flushRecovery: vi.fn(() => new Promise<void>(() => undefined)) },
    });

    onWillQuit({ preventDefault: vi.fn() }, d);

    await vi.waitFor(() => expect(d.exit).toHaveBeenCalledWith(0), { timeout: 1000 });
  });

  it('flushes the attention sync as well when one is pending', async () => {
    const d = deps({ attention: { hasPendingSync: () => true, flush: vi.fn(() => Promise.resolve()) } });

    onWillQuit({ preventDefault: vi.fn() }, d);
    await vi.waitFor(() => expect(d.exit).toHaveBeenCalled());

    expect(d.attention.flush).toHaveBeenCalled();
  });
});
