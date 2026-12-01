/**
 * 082 FR-145 to FR-148, SC-057 — detecting links in one line costs time linear in the line's length, on long runs of
 * each character that can begin an address or a bracketed path and never complete one. Each class is timed at three
 * lengths against a fixed budget and a growth ratio, and ordinary lines keep their spans.
 *
 * Layer: unit — the scan is pure; the timing is the property.
 */
import { describe, expect, it } from 'vitest';
import { scanLinkLine } from '../../../src/links/scan-line.js';

const SIZES = [20_000, 40_000, 80_000] as const;
/** The whole scan of the longest run must finish inside this, on any machine that runs the suite. */
const BUDGET_MS = 1500;
/** Doubling the run may at most this much more than double the time. */
const MAX_RATIO = 2.5;
/** Interleaved rounds always taken, and the most taken while the growth still reads as worse than linear. */
const ROUNDS = 5;
const MAX_ROUNDS = 30;

const CLASSES: Record<string, (n: number) => string> = {
  'hex digits': (n) => 'deadbeef'.repeat(Math.ceil(n / 8)).slice(0, n),
  'dots': (n) => '.'.repeat(n),
  'letter-dot pairs': (n) => 'a.'.repeat(Math.ceil(n / 2)).slice(0, n),
  'letters then at-signs': (n) => 'a@'.repeat(Math.ceil(n / 2)).slice(0, n),
  'opening parentheses': (n) => '('.repeat(n),
  'closing parentheses': (n) => ')'.repeat(n),
  'opening square brackets': (n) => '['.repeat(n),
  'closing square brackets': (n) => ']'.repeat(n),
  'opening braces': (n) => '{'.repeat(n),
  'closing braces': (n) => '}'.repeat(n),
  'opening angle brackets': (n) => '<'.repeat(n),
  'closing angle brackets': (n) => '>'.repeat(n),
  'local-part characters': (n) => 'a-b+c%d_'.repeat(Math.ceil(n / 8)).slice(0, n),
  'scheme characters': (n) => 'ab+'.repeat(Math.ceil(n / 3)).slice(0, n),
  // 082 T273: every token overlaps-checks against every claimed range unless the walk is over sorted ranges.
  'repeated web links': (n) => 'https://a.io/b '.repeat(Math.ceil(n / 15)).slice(0, n),
  'repeated links and paths': (n) => 'https://a.io/b src/a.ts '.repeat(Math.ceil(n / 24)).slice(0, n),
  'brackets around a path': (n) => `${'('.repeat(n / 2)}a/b.ts${')'.repeat(n / 2)}`,
};

/** Two doublings (20k to 80k) may cost at most the ratio squared; a quadratic scan costs sixteen times. */
const growth = ([a, , c]: readonly number[]): number =>
  // A floor on the base keeps a sub-millisecond first reading from turning a fast scan into a large ratio.
  (c as number) / Math.max(a as number, 5);

/**
 * The fastest scan of each length, over rounds that visit every length in turn.
 *
 * Noise only ever adds time, so the minimum is the cost. Two things make that hold on a busy runner (macOS xcode-27 unit,
 * run 46741108564: opening braces read 6.45 against 6.25, a linear scan measured during a burst of contention):
 *
 * - The lengths are INTERLEAVED, round by round, so a burst lands on all three rather than on whichever length was being
 *   timed when it came.
 * - The rounds go on, up to {@link MAX_ROUNDS}, while the growth still reads worse than linear. More rounds can only lower
 *   each minimum toward the true cost; they cannot make a quadratic scan read linear, because its true 80k cost is
 *   sixteen times its 20k cost and no reading falls below the true cost.
 */
function costs(
  make: (n: number) => string,
  scan: (line: string) => unknown = scanLinkLine,
  now: () => number = () => performance.now(),
): { times: number[]; rounds: number } {
  const lines = SIZES.map((n) => make(n));
  const best = lines.map(() => Infinity);
  let rounds = 0;
  while (rounds < ROUNDS || (growth(best) > MAX_RATIO * MAX_RATIO && rounds < MAX_ROUNDS)) {
    lines.forEach((line, i) => {
      const t = now();
      scan(line);
      best[i] = Math.min(best[i] as number, now() - t);
    });
    rounds += 1;
  }
  return { times: best, rounds };
}

describe('a long run that never completes a link (FR-145 to FR-148)', () => {
  it.each(Object.keys(CLASSES))('%s stays linear', (name) => {
    const make = CLASSES[name] as (n: number) => string;
    const { times, rounds } = costs(make);
    const [, b, c] = times as [number, number, number];
    expect(c, `${name}: the longest run took ${c.toFixed(0)} ms`).toBeLessThan(BUDGET_MS);
    expect(growth(times), `${name}: 20k to 80k (middle ${b.toFixed(0)} ms, ${rounds} rounds)`).toBeLessThanOrEqual(MAX_RATIO * MAX_RATIO);
  });

  /*
   * The controls, on a clock the test drives: a quadratic cost under the one-sided noise a runner adds still fails after
   * every extra round, and a linear cost under that noise still passes. A real quadratic scan would prove the first too,
   * at seconds per run (measured: 7 s); the clock proves the measurement, which is what changed.
   */
  const noisyClock = (cost: (n: number) => number): { scan: (line: string) => void; now: () => number } => {
    let clock = 0;
    let round = 0;
    return {
      // Every fourth scan lands in a burst that doubles it, so each length takes one in turn: noise only ever adds time.
      scan: (line) => {
        round += 1;
        clock += cost(line.length) * (round % 4 === 0 ? 2 : 1);
      },
      now: () => clock,
    };
  };

  it('still fails a scan that grows quadratically', () => {
    const { scan, now } = noisyClock((n) => (n / 10_000) ** 2);
    const { times, rounds } = costs((n) => 'x'.repeat(n), scan, now);
    expect(rounds, 'a quadratic cost runs every round there is').toBe(MAX_ROUNDS);
    expect(growth(times)).toBeGreaterThan(MAX_RATIO * MAX_RATIO);
  });

  it('reads a linear scan as linear through the noise', () => {
    const { scan, now } = noisyClock((n) => n / 2_000);
    const { times } = costs((n) => 'x'.repeat(n), scan, now);
    expect(growth(times)).toBeLessThanOrEqual(MAX_RATIO * MAX_RATIO);
  });
});

describe('ordinary lines keep their spans', () => {
  const spans = (line: string) => {
    const scanned = scanLinkLine(line);
    return JSON.stringify(scanned);
  };

  it('finds a mail address, an allowlisted protocol link and a bracketed path', () => {
    expect(spans('write to me@example.com today')).toContain('mailto:me@example.com');
    expect(spans('call tel:+4412345 now')).toContain('tel:+4412345');
    expect(spans('see (src/index.ts) for it')).toContain('src/index.ts');
  });

  it('trims trailing punctuation and a closer the run never opened', () => {
    expect(spans('mail me@example.com.')).toContain('"mailto:me@example.com"');
    expect(spans('open tel:123)')).toContain('"tel:123"');
    expect(spans('open tel:(123)')).toContain('"tel:(123)"');
  });

  it('reads the longest domain a bare address allows', () => {
    expect(spans('x me@a-b.example.co.uk y')).toContain('mailto:me@a-b.example.co.uk');
    expect(spans('x me@a.b.c1 y')).not.toContain('mailto:');
    expect(spans('x me@a.bc.d y')).toContain('mailto:me@a.bc');
  });

  it('refuses an address that follows a path separator', () => {
    expect(spans('a/me@example.com')).not.toContain('mailto:');
  });
});
