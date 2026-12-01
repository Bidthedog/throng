import { readlink } from 'node:fs/promises';
import { logExpected, type IProcessCwd } from '@throng/core';

/**
 * A shell's working directory, read from the operating system (062 FR-017). A gone or foreign process is absent.
 *
 * So is a shell that has not started yet. node-pty's `forkpty` child runs a copy of this process until it calls
 * `chdir` and then `exec`, so in that window `/proc/<pid>/cwd` is the reader's own directory, not the launch
 * directory, and a read straight after a spawn caught it about half the time (T367). Publishing it would record the
 * daemon's folder as the terminal's directory (025 FR-027). The child is told apart by its executable: until the
 * `exec` it is this process's own. The executable is read BEFORE the directory, because `chdir` precedes `exec`, so
 * a child seen past its `exec` has already moved. The accepted cost: a shell that has itself exec'd this same
 * runtime (`exec node`) is not read, and the terminal keeps its last directory.
 */
export class LinuxProcessCwd implements IProcessCwd {
  private ownExe?: Promise<string | undefined>;

  async read(pids: readonly number[]): Promise<Map<number, string>> {
    this.ownExe ??= readlink('/proc/self/exe').catch((error: unknown) => {
      logExpected('process-cwd: own executable', 'without /proc/self/exe no fork can be told apart, so every cwd is read', error);
      return undefined;
    });
    const ownExe = await this.ownExe;
    const found = new Map<number, string>();
    await Promise.all(
      pids.map(async (pid) => {
        try {
          if (ownExe !== undefined && (await readlink(`/proc/${pid}/exe`)) === ownExe) return; // forked, not yet exec'd
          const cwd = await readlink(`/proc/${pid}/cwd`);
          // The kernel marks a working directory that has been removed.
          if (!cwd.endsWith(' (deleted)')) found.set(pid, cwd);
        } catch (error) {
          logExpected('linux-process-cwd: read cwd', "a shell that has exited, or another user's process, has no readable cwd and is absent, as the interface says", error);
        }
      }),
    );
    return found;
  }
}
