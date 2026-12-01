import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFileLog } from '../../src/node-file-log.js';

/**
 * The logs folder's total-size cap applies each time a log rolls over, not only at start-up and on the first write of a
 * new day: within one day the folder never exceeds the cap by more than the files being written, those files survive,
 * and each trim is recorded (082 FR-157, SC-060).
 *
 * Layer: unit — the clock is fixed, so no day boundary can help; a temp folder stands in for the logs folder.
 */
const MB = 1024 * 1024;
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'throng-cap-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const total = (): number => readdirSync(dir).reduce((sum, name) => sum + statSync(join(dir, name)).size, 0);

describe('the logs folder cap within one day', () => {
  it('keeps the folder within the cap plus the open file, keeps the open file, and records each trim', () => {
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    const at = noon.getTime();
    const maxFileBytes = 256 * 1024;
    const log = createFileLog({
      dir,
      fileName: 'daemon.log',
      component: 'daemon',
      level: 'debug',
      mirrorToConsole: false,
      now: () => at,
      retention: { maxFileBytes, maxTotalBytes: MB },
    });
    // 12 MB through a file that rolls at 256 KB: forty-odd generations inside one day.
    for (let i = 0; i < 120; i += 1) log.info(`record ${i} ${'x'.repeat(100 * 1024)}`);

    expect(readdirSync(dir)).toContain('daemon.log');
    // The cap, plus what the open file and the record that just rolled it can hold.
    expect(total()).toBeLessThanOrEqual(MB + maxFileBytes + 128 * 1024);
    expect(readFileSync(join(dir, 'daemon.log'), 'utf8')).toContain('record 119');
    const recorded = readFileSync(join(dir, 'daemon.log'), 'utf8').match(/log retention trimmed \d+ files? \([\d.]+ MB\)/g) ?? [];
    expect(recorded.length).toBeGreaterThan(0);
  });
});
