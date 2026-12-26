import { logExpected } from '@throng/core';

/**
 * #860 hand test — the daemon's own record of which process serves its endpoint, written beside its store.
 *
 * A throng learns the daemon's process id from a ping. A daemon that stopped answering before this throng started (a
 * frozen process an earlier throng left behind) never answers one, yet it still holds the endpoint, so no new daemon
 * can start. The record is how a restart finds that process and ends it. It names the endpoint, so a record left by a
 * daemon on another endpoint is never read as this one's, and the daemon's entry script, so a reused process id is not
 * mistaken for the daemon.
 */

/** The record's file name, in the folder that holds the daemon's store. */
export const DAEMON_PID_RECORD_FILE = 'daemon.pid';

export interface DaemonPidRecord {
  readonly pid: number;
  /** The endpoint the daemon serves. */
  readonly pipe: string;
  /** The script the daemon runs, as its command line names it. */
  readonly entry: string;
}

export function formatDaemonPidRecord(record: DaemonPidRecord): string {
  return `${JSON.stringify({ pid: record.pid, pipe: record.pipe, entry: record.entry })}\n`;
}

/** The record in `text`, when it is well formed and names `pipe`; otherwise `null`. */
export function parseDaemonPidRecord(text: string, pipe: string): DaemonPidRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    logExpected('daemon-pid-record: read the record', 'a torn or foreign file says nothing about which process serves the endpoint', error);
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { pid, pipe: recorded, entry } = value as Record<string, unknown>;
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return null;
  if (typeof recorded !== 'string' || recorded !== pipe) return null;
  if (typeof entry !== 'string' || entry.length === 0) return null;
  return { pid, pipe: recorded, entry };
}
