/**
 * #860 hand test — the daemon's pid record: written beside its store, removed on a clean stop only while it is still
 * this daemon's.
 *
 * Layer: unit — a temp folder; how UI main reads the record is `ui/tests/unit/frozen-daemon.test.ts`.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseDaemonPidRecord } from '@throng/ipc-contract';
import { daemonPidRecordPath, removeDaemonPidRecord, writeDaemonPidRecord } from '../../src/pid-record.js';

const PIPE = '/run/throng/daemon.dev';
let dir = '';

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('the daemon pid record', () => {
  it('sits beside the store, and a clean stop removes its own', () => {
    dir = mkdtempSync(join(tmpdir(), 'pid-record-'));
    const path = daemonPidRecordPath(join(dir, 'throng.db'));
    expect(path).toBe(join(dir, 'daemon.pid'));

    writeDaemonPidRecord(path, { pid: 111, pipe: PIPE, entry: '/opt/throng/main.js' });
    expect(parseDaemonPidRecord(readFileSync(path, 'utf8'), PIPE)).toEqual({ pid: 111, pipe: PIPE, entry: '/opt/throng/main.js' });

    removeDaemonPidRecord(path, 111, PIPE);
    expect(existsSync(path)).toBe(false);
  });

  it('leaves a newer daemon’s record when an older one stops', () => {
    dir = mkdtempSync(join(tmpdir(), 'pid-record-'));
    const path = join(dir, 'daemon.pid');
    writeFileSync(path, JSON.stringify({ pid: 222, pipe: PIPE, entry: '/opt/throng/main.js' }));

    removeDaemonPidRecord(path, 111, PIPE);
    expect(existsSync(path)).toBe(true);
  });
});
