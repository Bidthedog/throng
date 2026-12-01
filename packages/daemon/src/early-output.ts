/**
 * The daemon's output guard, from its first write (082 FR-154, FR-156, US23-AC1).
 *
 * This file and `early-output-guard.ts` import nothing but `node:` built-ins, so no module that could fail to load
 * runs before the guard is on: `early-output-imports.test.ts` pins that. For the same reason the shape redactor and the
 * chunk cap are written out here rather than taken from the platform package.
 */

/**
 * Paths the daemon's output may name, replaced before the install's anonymiser exists. The salt that makes a token
 * stable is read in `main`, after every import has run, so what a failing import writes first has no salt to use:
 * it is redacted by shape instead, never written raw.
 */
const PATH_SHAPES = /(?:[A-Za-z]:[\\/]|\\\\[^\\\s]+\\|\/)[^\s'"`<>|:*?]+/g;

export function redactPaths(text: string): string {
  return text.replace(PATH_SHAPES, '<path>');
}

/** The most one write may carry before it is cut instead of anonymised (082 FR-156). */
const CHUNK_CAP_BYTES = 64 * 1024;

/** A stream whose `write` can be wrapped: `process.stderr`, `process.stdout` or a fake. Its overloads are not narrowed here. */
export interface GuardableStream {
  write: unknown;
}

type Write = (this: unknown, chunk: string | Uint8Array, ...rest: unknown[]) => boolean;

export interface Streams {
  readonly stderr: GuardableStream;
  readonly stdout: GuardableStream;
}

export interface EarlyOutputGuard {
  /** There is no anonymiser for this run (no log folder): output passes unchanged, as it did before the guard. */
  passThrough(): void;
  /** From now on writes are anonymised with `anonymise`; before this call they are redacted by shape. */
  useAnonymiser(anonymise: (text: string) => string, options?: { onCut?: (bytes: number) => void }): void;
}

export function guardEarlyOutput(streams: Streams): EarlyOutputGuard {
  let anonymise: (text: string) => string = redactPaths;
  let onCut: ((bytes: number) => void) | undefined;

  const guard = (stream: GuardableStream): void => {
    const original = stream.write as Write;
    // The guard cannot log through itself, so what it could not do is said to the stream directly, once.
    const logGuardFailure = (what: string, error: unknown): void => {
      original.call(stream, `[could not ${what}: ${error instanceof Error ? error.name : 'error'}]\n`, 'utf8');
    };
    stream.write = function guarded(chunk: string | Uint8Array, ...rest: unknown[]): boolean {
      const encoding = typeof rest[0] === 'string' ? (rest[0] as BufferEncoding) : undefined;
      const callback = rest.find((r): r is (e?: Error | null) => void => typeof r === 'function');
      const bytes = typeof chunk === 'string' ? Buffer.byteLength(chunk, encoding) : chunk.byteLength;
      let out: string;
      if (bytes > CHUNK_CAP_BYTES) {
        out = `[truncated ${bytes} bytes]\n`;
        try {
          onCut?.(bytes);
        } catch (error) {
          logGuardFailure('record a cut', error); // the cut stands
        }
      } else {
        const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
        try {
          out = anonymise(text);
        } catch (error) {
          logGuardFailure('anonymise a write', error);
          out = `[withheld ${bytes} bytes]\n`;
        }
      }
      return original.call(stream, out, 'utf8', callback);
    };
  };
  guard(streams.stderr);
  guard(streams.stdout);

  return {
    passThrough() {
      anonymise = (text) => text;
    },
    useAnonymiser(next, options) {
      anonymise = next;
      onCut = options?.onCut;
    },
  };
}

/** The parts of `process` the entry's crash handling uses; a test hands in a fake. */
export interface EntryProcess {
  on(event: 'uncaughtException' | 'unhandledRejection', listener: (reason: unknown) => void): unknown;
  off(event: 'uncaughtException' | 'unhandledRejection', listener: (reason: unknown) => void): unknown;
  exit(code: number): never | void;
  readonly stderr: GuardableStream;
}

const describeFailure = (reason: unknown): string => (reason instanceof Error ? (reason.stack ?? reason.message) : String(reason));

/**
 * What the daemon says when it dies before its own crash handling exists: the failure goes through the guarded
 * stderr (so it is redacted or anonymised) and the process ends. A missing module fails the dynamic import in
 * `runEntry`; an exception thrown after that, before the daemon installs its own handlers, lands here. The daemon
 * calls the returned function once its own handlers are in place.
 */
export function installEarlyFatalHandlers(proc: EntryProcess): () => void {
  const die = (reason: unknown): void => {
    logEntryFailure(proc, reason);
    proc.exit(1);
  };
  proc.on('uncaughtException', die);
  proc.on('unhandledRejection', die);
  return () => {
    proc.off('uncaughtException', die);
    proc.off('unhandledRejection', die);
  };
}

/**
 * Load the daemon after the guard is on. ESM links every static import before any module body runs, so a missing
 * module would fail before a guard in the same module could; loading it here, with a dynamic import, makes that
 * failure one this function catches and writes through the guard (082 FR-154, US23-AC1).
 */
export async function runEntry(load: () => Promise<unknown>, proc: EntryProcess): Promise<void> {
  try {
    await load();
  } catch (error) {
    logEntryFailure(proc, error);
    proc.exit(1);
  }
}

/** The one place the entry says what failed: through the process's guarded stderr. */
function logEntryFailure(proc: EntryProcess, reason: unknown): void {
  (proc.stderr.write as Write).call(proc.stderr, `${describeFailure(reason)}\n`);
}
