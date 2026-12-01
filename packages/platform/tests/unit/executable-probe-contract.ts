import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IExecutableProbe } from '@throng/core';

/**
 * 082 FR-003 — the contract every platform's `ExecutableProbe` answers: one stat and one four-byte read, a `null` for
 * an item that is not there, and nothing ever run. Each platform's `tests/contract/executable-probe.test.ts` registers
 * these cases under its own `describe`, as the other seam contracts are run.
 *
 * Layer: contract — the seam against a real temp directory, because the facts come from the file system.
 */
export interface ProbeCase {
  readonly name: string;
  readonly run: (probe: IExecutableProbe) => Promise<void>;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`IExecutableProbe contract violation: ${message}`);
}

async function inTempDir(body: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'throng-probe-'));
  try {
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const EXECUTABLE_PROBE_CASES: readonly ProbeCase[] = [
  {
    name: 'reports the first four bytes of a file',
    run: (probe) =>
      inTempDir(async (dir) => {
        const path = join(dir, 'elf');
        writeFileSync(path, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01]));
        const facts = await probe.probe(path);
        assert(facts !== null && !facts.isDirectory, 'a file is not a folder');
        assert([...facts.header].join(',') === '127,69,76,70', `header was ${[...facts.header].join(',')}`);
      }),
  },
  {
    name: 'reports a short or empty file with only the bytes it has',
    run: (probe) =>
      inTempDir(async (dir) => {
        const short = join(dir, 'short');
        writeFileSync(short, Buffer.from([0x23, 0x21]));
        const empty = join(dir, 'empty');
        writeFileSync(empty, '');
        assert([...((await probe.probe(short))?.header ?? [])].join(',') === '35,33', 'short header');
        assert((await probe.probe(empty))?.header.length === 0, 'empty header');
      }),
  },
  {
    name: 'reports a folder as a folder, with no header',
    run: (probe) =>
      inTempDir(async (dir) => {
        const folder = join(dir, 'folder');
        mkdirSync(folder);
        const facts = await probe.probe(folder);
        assert(facts?.isDirectory === true && facts.header.length === 0, 'a folder has no header');
      }),
  },
  {
    name: 'answers null for an item that is not there',
    run: (probe) =>
      inTempDir(async (dir) => {
        assert((await probe.probe(join(dir, 'missing'))) === null, 'a missing item is null');
      }),
  },
  {
    name: 'never runs what it probes',
    run: (probe) =>
      inTempDir(async (dir) => {
        const marker = join(dir, 'ran');
        const script = join(dir, 'script.sh');
        writeFileSync(script, `#!/bin/sh\ntouch "${marker}"\n`);
        chmodSync(script, 0o755);
        assert((await probe.probe(script)) !== null, 'the script is probed');
        assert(!existsSync(marker), 'probing ran the script');
      }),
  },
];
