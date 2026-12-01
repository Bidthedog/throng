import type { IRuntimeDir } from '@throng/core';
import { resolveIpcDirectory } from './owner-only-dir.js';

/** The runtime folder on Linux and macOS: the first of the platform's candidates that can be made owner-only (082 FR-031). */
export class PosixRuntimeDir implements IRuntimeDir {
  constructor(
    private readonly candidates: () => readonly string[],
    private readonly uid: number | undefined = process.getuid?.(),
  ) {}

  ipcDirectory(): string {
    return resolveIpcDirectory(this.candidates(), this.uid);
  }
}
