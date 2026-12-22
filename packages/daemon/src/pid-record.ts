import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { logExpected } from '@throng/core';
import { DAEMON_PID_RECORD_FILE, formatDaemonPidRecord, parseDaemonPidRecord } from '@throng/ipc-contract';

/**
 * #860 hand test — the daemon's record of which process serves its endpoint, beside its store
 * (`@throng/ipc-contract` `daemon-pid-record.ts` says why). Written once the endpoint is listening, removed on a clean
 * stop; a daemon that is killed leaves it, and the next one overwrites it.
 */
export function daemonPidRecordPath(databasePath: string): string {
  return join(dirname(databasePath), DAEMON_PID_RECORD_FILE);
}

export function writeDaemonPidRecord(path: string, record: { pid: number; pipe: string; entry: string }): void {
  const temp = `${path}.${String(record.pid)}.tmp`;
  try {
    writeFileSync(temp, formatDaemonPidRecord(record), { mode: 0o600 });
    renameSync(temp, path);
  } catch (error) {
    // Without it only a restart of a daemon that stops answering before any throng has heard it loses out.
    logExpected('pid-record: write the daemon pid record', 'the store folder may refuse a new file', error);
  }
}

/** Remove the record, when it is still this daemon's: a newer daemon's record stays. */
export function removeDaemonPidRecord(path: string, pid: number, pipe: string): void {
  try {
    const record = parseDaemonPidRecord(readFileSync(path, 'utf8'), pipe);
    if (record?.pid === pid) rmSync(path, { force: true });
  } catch (error) {
    logExpected('pid-record: remove the daemon pid record', 'it may already be gone', error);
  }
}
