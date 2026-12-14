import { describe, expect, it } from 'vitest';
import { watchEventLoopStalls } from '../../src/event-loop-stall.js';

/** #860 — a late tick is a blocked loop, and only a long one is worth a line in the log. */
function harness(thresholdMs = 1_000): { tickAt: (ms: number) => void; lines: string[] } {
  let clock = 0;
  let tick: () => void = () => {};
  const lines: string[] = [];
  watchEventLoopStalls({
    warn: (line) => lines.push(line),
    thresholdMs,
    intervalMs: 500,
    now: () => clock,
    setInterval: (run) => {
      tick = run;
      return {};
    },
  });
  return {
    tickAt: (ms) => {
      clock = ms;
      tick();
    },
    lines,
  };
}

describe('watchEventLoopStalls', () => {
  it('says nothing while the ticks come on time', () => {
    const h = harness();
    h.tickAt(500);
    h.tickAt(1_010);
    h.tickAt(1_600);
    expect(h.lines).toEqual([]);
  });

  it('reports how long the loop was blocked when a tick comes late', () => {
    const h = harness();
    h.tickAt(500);
    h.tickAt(3_300); // due at 1 000: 2.3 s late
    expect(h.lines).toEqual(['event loop was blocked for 2.3 s']);
  });

  it('stays quiet below the threshold', () => {
    const h = harness();
    h.tickAt(1_400); // 900 ms late
    expect(h.lines).toEqual([]);
  });
});
