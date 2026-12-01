/**
 * 082 FR-041, SC-019 — terminal output batching and terminal attention timing measure intervals with a clock the system
 * time does not move: a step of the system clock either way neither delays output beyond the batching bound, nor
 * suppresses Unseen output, nor shifts Output went quiet.
 *
 * Layer: unit — the real publisher and the real producer over fake timers, with the system time stepped between events.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TERMINAL_BATCH_INTERVAL_MS } from '@throng/core';
import { TerminalEvents } from '../../src/terminal-events.js';
import { config, makeHarness, type AttentionHarness } from './attention-harness.js';

const HOUR = 3_600_000;
const stepClock = (ms: number): void => vi.setSystemTime(Date.now() + ms);
const sleep = (ms: number): Promise<void> => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('output batching under a stepped system clock', () => {
  function publisher() {
    const frames: { data: string }[] = [];
    const events = new TerminalEvents();
    events.addSink({ write: (frame) => frames.push((JSON.parse(frame) as { params: { data: string } }).params) });
    let end = 0;
    const chunk = (data: string): void => {
      end += data.length;
      events.publishOutput('p', 1, data, end);
    };
    return { frames, chunk };
  }

  it.each([
    ['back', -HOUR],
    ['forward', HOUR],
  ])('delivers a held chunk within the batching interval after the clock steps %s', (_name, step) => {
    const { frames, chunk } = publisher();
    chunk('a'); // sent at once
    stepClock(step);
    chunk('b');
    vi.advanceTimersByTime(TERMINAL_BATCH_INTERVAL_MS);
    expect(frames.map((f) => f.data)).toEqual(['a', 'b']);
  });

  it('still holds a chunk that follows another inside the interval when the clock steps forward', () => {
    const { frames, chunk } = publisher();
    chunk('a');
    stepClock(HOUR);
    chunk('b');
    expect(frames.map((f) => f.data)).toEqual(['a']);
  });
});

describe('attention timing under a stepped system clock', () => {
  const live: AttentionHarness[] = [];
  afterEach(async () => {
    for (const h of live.splice(0)) await h.stop();
  });
  async function harness(): Promise<AttentionHarness> {
    const h = makeHarness({});
    live.push(h);
    await h.attach();
    return h;
  }

  it('raises Unseen output after a real gap even when the clock steps back', async () => {
    const h = await harness();
    await h.rpc('terminal.attentionConfig', config({}, { unseenOutput: true }));
    h.host.emit('prompt> ');
    await sleep(1100);
    stepClock(-HOUR);
    h.host.emit('late output');
    expect(h.signals.map((s) => s.signal)).toEqual(['unseenOutput']);
  });

  it('raises no Unseen output for a chunk that follows closely when the clock steps forward', async () => {
    const h = await harness();
    await h.rpc('terminal.attentionConfig', config({}, { unseenOutput: true }));
    h.host.emit('prompt> ');
    await sleep(50);
    stepClock(HOUR);
    h.host.emit('more');
    expect(h.signals).toEqual([]);
  });

  it('raises Output went quiet at its time when the clock steps back', async () => {
    const h = await harness();
    await h.rpc('terminal.attentionConfig', config({ quietMs: 200 }, { outputQuiet: true }));
    h.host.emit('output');
    stepClock(-HOUR);
    await sleep(250);
    expect(h.signals.map((s) => s.signal)).toEqual(['outputQuiet']);
  });

  it('does not raise Output went quiet early when the clock steps forward', async () => {
    const h = await harness();
    await h.rpc('terminal.attentionConfig', config({ quietMs: 200 }, { outputQuiet: true }));
    h.host.emit('first');
    await sleep(100);
    h.host.emit('still going');
    stepClock(HOUR);
    await sleep(120); // the first chunk's timer fires here; the last chunk is only 120 ms old
    expect(h.signals).toEqual([]);
    await sleep(200);
    expect(h.signals.map((s) => s.signal)).toEqual(['outputQuiet']);
  });
});

