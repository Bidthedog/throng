import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

// @ts-expect-error — plain-JS CI script, imported for its decision logic.
import { ATTEMPTS, ATTEMPT_MS, EXIT_GRACE_MS, install } from '../../../../scripts/ci-install.mjs';

/**
 * #824: `npm ci` on a hosted runner sometimes installs everything, prints its summary and never exits, so the job waits
 * out its whole timeout and PR CI fails with no test run. `scripts/ci-install.mjs` bounds each attempt, retries a stall
 * before the summary, and stops a stall after it, when the install is already complete.
 *
 * Layer: unit. The child process is a fake driven by fake timers; the workflows are read as YAML, nothing runs.
 */

interface FakeChild {
  emit: (text: string) => void;
  exit: (code: number | null) => void;
  killed: boolean;
}

/** A start() that hands out scripted fake children, one per attempt, and records them. */
function fakeStarts(): { start: (args: string[]) => unknown; children: FakeChild[]; args: string[][] } {
  const children: FakeChild[] = [];
  const args: string[][] = [];
  const start = (a: string[]): unknown => {
    args.push(a);
    let onOutput: (text: string) => void = () => {};
    let onExit: (code: number | null) => void = () => {};
    const child: FakeChild = {
      emit: (text) => onOutput(text),
      exit: (code) => onExit(code),
      killed: false,
    };
    children.push(child);
    return {
      onOutput: (cb: (text: string) => void) => (onOutput = cb),
      onExit: (cb: (code: number | null) => void) => (onExit = cb),
      kill: () => {
        child.killed = true;
        onExit(null);
      },
    };
  };
  return { start, children, args };
}

const SUMMARY = 'added 750 packages, and audited 761 packages in 20s\n';

describe('ci-install.mjs (#824)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const run = (start: unknown, args: string[] = []): Promise<number> => install({ args, start, log: () => {} });

  it('passes npm ci through when it exits on its own', async () => {
    const f = fakeStarts();
    const done = run(f.start, ['--ignore-scripts']);
    f.children[0]!.emit(SUMMARY);
    f.children[0]!.exit(0);
    expect(await done).toBe(0);
    expect(f.args).toEqual([['--ignore-scripts']]);
    expect(f.children[0]!.killed).toBe(false);
  });

  it('stops a stall after the summary and succeeds, without a second install', async () => {
    const f = fakeStarts();
    const done = run(f.start);
    f.children[0]!.emit('> throng postinstall\n');
    f.children[0]!.emit(SUMMARY);
    await vi.advanceTimersByTimeAsync(EXIT_GRACE_MS);
    expect(await done).toBe(0);
    expect(f.children).toHaveLength(1);
    expect(f.children[0]!.killed).toBe(true);
  });

  it('finds the summary when it arrives split across two chunks', async () => {
    const f = fakeStarts();
    const done = run(f.start);
    f.children[0]!.emit('added 750 pack');
    f.children[0]!.emit('ages, and audited 761 packages in 20s\n');
    await vi.advanceTimersByTimeAsync(EXIT_GRACE_MS);
    expect(await done).toBe(0);
    expect(f.children).toHaveLength(1);
  });

  it('retries a stall before the summary, and succeeds when a later attempt does', async () => {
    const f = fakeStarts();
    const done = run(f.start);
    await vi.advanceTimersByTimeAsync(ATTEMPT_MS);
    expect(f.children[0]!.killed).toBe(true);
    expect(f.children).toHaveLength(2);
    f.children[1]!.emit(SUMMARY);
    f.children[1]!.exit(0);
    expect(await done).toBe(0);
  });

  it('fails once every attempt has stalled before the summary', async () => {
    const f = fakeStarts();
    const done = run(f.start);
    for (let i = 0; i < ATTEMPTS; i++) await vi.advanceTimersByTimeAsync(ATTEMPT_MS);
    expect(await done).toBe(1);
    expect(f.children).toHaveLength(ATTEMPTS);
    expect(f.children.every((c) => c.killed)).toBe(true);
  });

  it("returns npm's own failure at once, without retrying it", async () => {
    const f = fakeStarts();
    const done = run(f.start);
    f.children[0]!.emit('npm error code ERESOLVE\n');
    f.children[0]!.exit(1);
    expect(await done).toBe(1);
    expect(f.children).toHaveLength(1);
  });

  it('bounds an attempt well above the slowest install a runner takes (103s on Windows)', () => {
    expect(ATTEMPT_MS).toBeGreaterThanOrEqual(240_000);
    expect(EXIT_GRACE_MS).toBeLessThan(ATTEMPT_MS);
  });
});

describe('every workflow installs through ci-install.mjs (#824)', () => {
  const dir = join(process.cwd(), '.github', 'workflows');
  const files = readdirSync(dir).filter((f) => f.endsWith('.yml'));

  interface Step {
    run?: string;
  }
  interface Workflow {
    jobs: Record<string, { steps?: Step[] }>;
  }

  it.each(files)('%s runs no bare npm ci', (file) => {
    const wf = parse(readFileSync(join(dir, file), 'utf8')) as Workflow;
    const bare = Object.entries(wf.jobs).flatMap(([id, job]) =>
      (job.steps ?? []).filter((s) => /(^|[\s;&|])npm ci\b/m.test(s.run ?? '')).map(() => id),
    );
    expect(bare).toEqual([]);
  });
});
