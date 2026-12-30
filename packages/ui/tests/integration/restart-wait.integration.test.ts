import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { skipUnlessLinux } from '@throng/core/testing';
import { WAIT_THEN_START } from '../../src/main/restart-installed-copy.js';

/**
 * Layer: integration — what the wait does against a real process and a real /proc; a fake has no process
 * table to disagree with it.
 */
it.skipIf(skipUnlessLinux('waits on a real Linux process table'))('starts the launcher only after the old process has gone (058 FR-018, #610)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'throng-restart-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const record = join(dir, 'started');
  const launcher = join(dir, 'throng');
  writeFileSync(launcher, `#!/bin/sh\necho started > '${record}'\n`, { mode: 0o755 });

  const oldProcess = spawn('sleep', ['30']);
  const pid = oldProcess.pid;
  if (pid === undefined) throw new Error('no pid for the stand-in process');
  execFile('/bin/sh', ['-c', WAIT_THEN_START, 'throng-restart', String(pid), launcher]);

  // Long enough for several turns of the 0.1s wait, the shortest bound that can show it is waiting.
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(existsSync(record)).toBe(false);

  oldProcess.kill('SIGKILL');
  await vi.waitFor(() => expect(existsSync(record)).toBe(true), { timeout: 5_000, interval: 25 });
});

it.skipIf(skipUnlessLinux('waits on a real Linux process table'))('waits with no tool from the working folder, and passes PATH on as it was', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'throng-restart-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const ran = join(dir, 'ran');
  const record = join(dir, 'started');
  const launcher = join(dir, 'throng');
  for (const tool of ['grep', 'sleep']) writeFileSync(join(dir, tool), `#!/bin/sh\necho ${tool} >> '${ran}'\nexec /usr/bin/${tool} "$@"\n`, { mode: 0o755 });
  writeFileSync(launcher, `#!/bin/sh\necho "$PATH" > '${record}.part' && /bin/mv '${record}.part' '${record}'\n`, { mode: 0o755 });

  const oldProcess = spawn('sleep', ['30']);
  const pid = oldProcess.pid;
  if (pid === undefined) throw new Error('no pid for the stand-in process');
  const PATH = ':./:/usr/bin:/bin';
  execFile('/bin/sh', ['-c', WAIT_THEN_START, 'throng-restart', String(pid), launcher], { cwd: dir, env: { PATH } });
  // Long enough for a turn of the 0.1s wait, which uses both tools.
  await new Promise((resolve) => setTimeout(resolve, 250));
  oldProcess.kill('SIGKILL');
  await vi.waitFor(() => expect(existsSync(record)).toBe(true), { timeout: 5_000, interval: 25 });
  expect(existsSync(ran)).toBe(false);
  expect(readFileSync(record, 'utf8')).toBe(`${PATH}\n`);
});
