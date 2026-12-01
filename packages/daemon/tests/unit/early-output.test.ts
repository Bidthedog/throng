import { describe, expect, it } from 'vitest';
import { guardEarlyOutput, installEarlyFatalHandlers, redactPaths, runEntry, type EntryProcess } from '../../src/early-output.js';

/**
 * The daemon's output is guarded from its first write, before the install's anonymiser exists (082 FR-154).
 *
 * Layer: unit — streams are fakes that keep what reaches them.
 */
function stream(): { write: (chunk: string | Uint8Array, ...rest: unknown[]) => boolean; seen: string[] } {
  const seen: string[] = [];
  return {
    seen,
    write(chunk: string | Uint8Array) {
      seen.push(String(chunk));
      return true;
    },
  };
}

describe('redacting by shape', () => {
  it.each([
    ['/home/alice/projects/x.ts', '<path>'],
    ['C:\\Users\\alice\\x.ts', '<path>'],
    ['\\\\server\\share\\x.ts', '<path>'],
  ])('replaces %s', (raw, expected) => {
    expect(redactPaths(`failed to load ${raw}: boom`)).toBe(`failed to load ${expected}: boom`);
  });
});

describe('the early guard', () => {
  it('passes output through unchanged when there is no anonymiser for the run', () => {
    const err = stream();
    const guard = guardEarlyOutput({ stderr: err, stdout: stream() });
    guard.passThrough();
    err.write('see https://example.dev/a and 3/4 done\n');
    expect(err.seen.join('')).toBe('see https://example.dev/a and 3/4 done\n');
  });

  it('redacts what is written before the anonymiser exists, then anonymises with it', () => {
    const err = stream();
    const out = stream();
    const guard = guardEarlyOutput({ stderr: err, stdout: out });
    err.write('Cannot find module /home/alice/app/dist/x.js\n');
    expect(err.seen.join('')).not.toContain('alice');
    guard.useAnonymiser((t) => t.replace('secret', 'tok'));
    out.write('a secret value\n');
    expect(out.seen.join('')).toContain('a tok value');
  });
});

type Listener = (reason: unknown) => void;
function fakeProcess(): { proc: EntryProcess; err: ReturnType<typeof stream>; exits: number[]; listeners: Map<string, Listener[]> } {
  const err = stream();
  const exits: number[] = [];
  const listeners = new Map<string, Listener[]>();
  const proc: EntryProcess = {
    stderr: err,
    exit: (code) => {
      exits.push(code);
    },
    on: (event, listener) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    },
    off: (event, listener) => {
      listeners.set(event, (listeners.get(event) ?? []).filter((l) => l !== listener));
    },
  };
  return { proc, err, exits, listeners };
}

describe('the daemon entry', () => {
  it('writes a load failure through the guarded stderr, redacted, and ends with 1 (082 FR-154)', async () => {
    const f = fakeProcess();
    guardEarlyOutput({ stderr: f.err, stdout: stream() });
    const failing = (): Promise<unknown> =>
      Promise.reject(Object.assign(new Error("Cannot find module '/home/alice/app/dist/missing.js' imported from /home/alice/app/dist/daemon-main.js"), {}));

    await runEntry(failing, f.proc);

    const out = f.err.seen.join('');
    expect(out).toContain('Cannot find module');
    expect(out).not.toContain('alice');
    expect(f.exits).toEqual([1]);
  });

  it('does nothing when the daemon loads', async () => {
    const f = fakeProcess();
    await runEntry(() => Promise.resolve({}), f.proc);
    expect(f.exits).toEqual([]);
    expect(f.err.seen).toEqual([]);
  });

  it('writes an uncaught exception through the guard, and lets go when the daemon has its own handlers', () => {
    const f = fakeProcess();
    guardEarlyOutput({ stderr: f.err, stdout: stream() });
    const end = installEarlyFatalHandlers(f.proc);
    f.listeners.get('uncaughtException')![0]!(new Error('boom at /home/alice/x.ts'));
    expect(f.err.seen.join('')).not.toContain('alice');
    expect(f.exits).toEqual([1]);
    end();
    expect(f.listeners.get('uncaughtException')).toEqual([]);
    expect(f.listeners.get('unhandledRejection')).toEqual([]);
  });
});
