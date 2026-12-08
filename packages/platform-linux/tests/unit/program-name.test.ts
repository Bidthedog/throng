import { basename } from 'node:path';
import { skipUnlessLinux } from '@throng/core/testing';
import { describe, expect, it } from 'vitest';
import { programName, type ProcRow } from '../../src/proc-table.js';

/**
 * The kernel's name for a process is its main thread's, which Node renames: `MainThread` in Node 24, and
 * `node-MainThread` in Ubuntu's own Node 22 (measured 2026-12-07). Either way the Resource Monitor must name the
 * program, from its executable, or a Node row reads as its thread and loses its friendly name.
 */
const row = (comm: string): ProcRow => ({ pid: process.pid, comm }) as unknown as ProcRow;

describe('programName', () => {
  it.skipIf(skipUnlessLinux('reads /proc/<pid>/exe')).each(['MainThread', 'node-MainThread'])(
    'names a process whose main thread is %s by its executable',
    (comm) => {
      expect(programName(row(comm))).toBe(basename(process.execPath));
    },
  );

  it('keeps an ordinary kernel name as it is', () => {
    expect(programName(row('bash'))).toBe('bash');
  });
});
