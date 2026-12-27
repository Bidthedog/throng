/**
 * #860 hand test — a restart ends a daemon an earlier throng left frozen, found from the daemon's own pid record, and
 * nothing else: not a reused process id, not a daemon that answers, not another endpoint's record.
 *
 * Layer: unit — the decision is pure over its checks; that the daemon writes the record and a fresh throng's restart
 * then works was seen in a built app.
 */
import { describe, expect, it } from 'vitest';
import type { OrphanCandidate } from '@throng/core';
import { formatDaemonPidRecord, parseDaemonPidRecord } from '@throng/ipc-contract';
import { frozenDaemonPid, systemFrozenDaemonChecks, type FrozenDaemonChecks } from '../../src/main/frozen-daemon.js';

const PIPE = '/run/throng/daemon.dev';
const ENTRY = '/opt/throng/daemon/dist/main.js';
const RECORD = formatDaemonPidRecord({ pid: 4242, pipe: PIPE, entry: ENTRY });

function checks(over: Partial<FrozenDaemonChecks> = {}): FrozenDaemonChecks {
  return {
    readRecord: async () => RECORD,
    alive: () => true,
    commandLine: async () => `/usr/bin/node ${ENTRY}`,
    answers: async () => false,
    ...over,
  };
}

describe('the daemon pid record', () => {
  it('reads back what was written, for its own endpoint only', () => {
    expect(parseDaemonPidRecord(RECORD, PIPE)).toEqual({ pid: 4242, pipe: PIPE, entry: ENTRY });
    expect(parseDaemonPidRecord(RECORD, '/run/throng/daemon')).toBeNull();
    expect(parseDaemonPidRecord('{"pid":4242', PIPE)).toBeNull();
    expect(parseDaemonPidRecord(JSON.stringify({ pid: -1, pipe: PIPE, entry: ENTRY }), PIPE)).toBeNull();
  });
});

describe('a frozen daemon found from its record', () => {
  it('is the recorded process when it is alive, runs the daemon and does not answer', async () => {
    expect(await frozenDaemonPid(PIPE, checks())).toBe(4242);
  });

  it('is nothing when there is no record, or the process has gone', async () => {
    expect(await frozenDaemonPid(PIPE, checks({ readRecord: async () => null }))).toBeNull();
    expect(await frozenDaemonPid(PIPE, checks({ alive: () => false }))).toBeNull();
  });

  it('is nothing when the process id now belongs to something else, or cannot be told', async () => {
    expect(await frozenDaemonPid(PIPE, checks({ commandLine: async () => '/usr/bin/vim notes.txt' }))).toBeNull();
    expect(await frozenDaemonPid(PIPE, checks({ commandLine: async () => null }))).toBeNull();
  });

  it('is nothing when the daemon answers after all', async () => {
    expect(await frozenDaemonPid(PIPE, checks({ answers: async () => true }))).toBeNull();
  });
});

describe('the recorded process’s command line', () => {
  const commandLine = (snapshot: () => Promise<OrphanCandidate[]>): Promise<string | null> =>
    systemFrozenDaemonChecks('/data/throng.db', { snapshot }, async () => false).commandLine(4242);
  const row = (pid: number, line: string): OrphanCandidate => ({ pid, ppid: 1, name: 'node', createdMs: 0, commandLine: line });

  it('comes from the platform’s process list', async () => {
    expect(await commandLine(async () => [row(7, 'other'), row(4242, `node ${ENTRY}`)])).toBe(`node ${ENTRY}`);
  });

  it('is unknown when the list lacks the process, hides its command line or cannot be read', async () => {
    expect(await commandLine(async () => [row(7, 'other')])).toBeNull();
    expect(await commandLine(async () => [row(4242, '')])).toBeNull();
    expect(await commandLine(() => Promise.reject(new Error('powershell is not set')))).toBeNull();
  });
});
