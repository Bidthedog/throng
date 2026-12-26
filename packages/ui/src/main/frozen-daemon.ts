import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { logExpected } from '@throng/core';
import { DAEMON_PID_RECORD_FILE, parseDaemonPidRecord } from '@throng/ipc-contract';

/**
 * #860 hand test — a daemon that holds its endpoint and does not answer, found from its own pid record when this throng
 * never heard it answer (a process an earlier throng left frozen). Its process id is handed to the restart only when
 * every check holds: the record names this endpoint, the process is alive, its command line runs the recorded daemon
 * script, and the endpoint does not answer. A process id the system reused, or a daemon that answers, is left alone.
 */
export interface FrozenDaemonChecks {
  /** The record's text, or `null` when there is none. */
  readRecord(): Promise<string | null>;
  alive(pid: number): boolean;
  /** The process's command line, or `null` when the system will not say. */
  commandLine(pid: number): Promise<string | null>;
  /** Whether the endpoint answers a ping. */
  answers(): Promise<boolean>;
}

export async function frozenDaemonPid(pipe: string, checks: FrozenDaemonChecks): Promise<number | null> {
  const text = await checks.readRecord();
  const record = text === null ? null : parseDaemonPidRecord(text, pipe);
  if (record === null || record.pid === process.pid || !checks.alive(record.pid)) return null;
  const commandLine = await checks.commandLine(record.pid);
  if (commandLine === null || !commandLine.includes(record.entry)) return null;
  return (await checks.answers()) ? null : record.pid;
}

/** The checks against the real system, for the store at `databasePath`. */
export function systemFrozenDaemonChecks(databasePath: string, answers: () => Promise<boolean>): FrozenDaemonChecks {
  return {
    readRecord: async () => {
      try {
        return await readFile(join(dirname(databasePath), DAEMON_PID_RECORD_FILE), 'utf8');
      } catch (error) {
        logExpected('frozen-daemon: read the daemon pid record', 'a daemon that never started, or stopped cleanly, leaves none', error);
        return null;
      }
    },
    alive: (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (error) {
        logExpected('frozen-daemon: check the recorded process', 'the daemon that wrote the record has gone', error);
        return false;
      }
    },
    commandLine: (pid) => processCommandLine(pid),
    answers,
  };
}

function run(file: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    // child-exempt: a one-shot read ended by its own timeout; its callback hears every outcome.
    execFile(file, args, { timeout: 5000, windowsHide: true }, (error, stdout) => {
      if (error) logExpected('frozen-daemon: read a process command line', 'the process has gone, or the system will not say', error);
      resolve(error ? null : stdout);
    });
  });
}

async function processCommandLine(pid: number): Promise<string | null> {
  if (process.platform === 'linux') {
    try {
      return (await readFile(`/proc/${String(pid)}/cmdline`, 'utf8')).split('\0').join(' ');
    } catch (error) {
      logExpected('frozen-daemon: read the command line', 'the process may have exited', error);
      return null;
    }
  }
  if (process.platform === 'win32') {
    return run('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `(Get-CimInstance Win32_Process -Filter "ProcessId=${String(pid)}").CommandLine`,
    ]);
  }
  return run('ps', ['-o', 'command=', '-p', String(pid)]);
}
