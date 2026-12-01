import { readFileSync, writeFileSync } from 'node:fs';
import { logCaught, type IPtyHost } from '@throng/core';

/** One shell throng started: its process number and when it was recorded (ms since epoch). */
export interface OwnedShell {
  readonly pid: number;
  readonly at: number;
}

/** Where the record is kept. Absent, it lives in memory only. */
export interface LedgerIo {
  read(): string | undefined;
  write(text: string): void;
}

/**
 * The shells this background component started and has not seen end (082 FR-019). A terminal host left behind by an
 * earlier run is throng's only when it holds one of these, so another application's host is never taken for it. It
 * survives a restart, which is when the sweep reads it.
 */
export class OwnedShellLedger {
  private shells: OwnedShell[];

  constructor(
    private readonly io: LedgerIo | undefined,
    private readonly now: () => number = Date.now,
  ) {
    this.shells = load(io, now());
  }

  record(pid: number): void {
    this.shells = [...this.shells.filter((s) => s.pid !== pid), { pid, at: this.now() }];
    this.save();
  }

  forget(pid: number): void {
    const next = this.shells.filter((s) => s.pid !== pid);
    if (next.length === this.shells.length) return;
    this.shells = next;
    this.save();
  }

  entries(): readonly OwnedShell[] {
    return this.shells;
  }

  private save(): void {
    try {
      this.io?.write(JSON.stringify(this.shells));
    } catch (error) {
      logCaught('owned-shell-ledger: save', error); // the sweep then leaves hosts it cannot attribute, which is the safe side
    }
  }
}

/** A shell recorded longer ago than this is gone, and its process number may belong to anything now. */
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

function load(io: LedgerIo | undefined, now: number): OwnedShell[] {
  try {
    const parsed: unknown = JSON.parse(io?.read() ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is OwnedShell =>
        typeof e === 'object' &&
        e !== null &&
        Number.isInteger((e as OwnedShell).pid) &&
        Number.isFinite((e as OwnedShell).at) &&
        (e as OwnedShell).at > now - KEEP_MS,
    );
  } catch (error) {
    logCaught('owned-shell-ledger: load', error);
    return [];
  }
}

/** The ledger kept in a file; a missing file is an empty record. */
export function fileLedgerIo(path: string): LedgerIo {
  return {
    read: () => {
      try {
        return readFileSync(path, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') logCaught('owned-shell-ledger: read', error);
        return undefined;
      }
    },
    write: (text) => writeFileSync(path, text, { mode: 0o600 }),
  };
}

/** `host`, recording each shell it starts and dropping it when it exits. */
export function createRecordingPtyHost(host: IPtyHost, ledger: OwnedShellLedger): IPtyHost {
  return new Proxy(host, {
    get(target, prop) {
      if (prop === 'start') {
        return (opts: Parameters<IPtyHost['start']>[0]) => {
          const handle = target.start(opts);
          // The ledger names OS pids. A host whose handle is a key of its own says the shell's pid when it is known.
          let recorded: number | null = null;
          const note = (pid: number): void => {
            recorded = pid;
            ledger.record(pid);
          };
          if (target.onShellStarted) target.onShellStarted(handle, note);
          else note(handle.pid);
          target.onExit(handle, () => {
            if (recorded !== null) ledger.forget(recorded);
          });
          return handle;
        };
      }
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}
