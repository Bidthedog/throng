import { open, stat } from 'node:fs/promises';
import { logExpected, type IExecutableProbe } from '@throng/core';

/**
 * 082 FR-003 — the shared Windows and POSIX `ExecutableProbe`: one stat and, for a file, a read of its first four
 * bytes. It opens a file for reading only, never runs it, and answers `null` for anything it cannot stat.
 */
const HEADER_BYTES = 4;

export class NodeExecutableProbe implements IExecutableProbe {
  async probe(absPath: string): Promise<{ isDirectory: boolean; mode: number; header: Uint8Array } | null> {
    let info;
    try {
      info = await stat(absPath);
    } catch (error) {
      logExpected('node-executable-probe: stat', 'a target that cannot be read has no facts, and the caller treats it as unknown', error);
      return null;
    }
    if (info.isDirectory()) return { isDirectory: true, mode: info.mode, header: new Uint8Array(0) };
    if (!info.isFile()) return { isDirectory: false, mode: info.mode, header: new Uint8Array(0) };
    try {
      const handle = await open(absPath, 'r');
      try {
        const buffer = Buffer.alloc(HEADER_BYTES);
        const { bytesRead } = await handle.read(buffer, 0, HEADER_BYTES, 0);
        return { isDirectory: false, mode: info.mode, header: new Uint8Array(buffer.subarray(0, bytesRead)) };
      } finally {
        await handle.close();
      }
    } catch (error) {
      logExpected('node-executable-probe: read header', 'unreadable (permissions, a lock): the mode and name still decide', error);
      return { isDirectory: false, mode: info.mode, header: new Uint8Array(0) };
    }
  }
}
