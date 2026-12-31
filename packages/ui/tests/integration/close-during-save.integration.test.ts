import { execFileSync, spawn } from 'node:child_process';
import { closeSync, constants, mkdtempSync, openSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it, onTestFinished } from 'vitest';
import { skipOnWindows } from '@throng/core/testing';

/**
 * Layer: integration — only a real process shows how much of a write it left behind. A pipe read late stands in for a slow
 * drive: a write to it is not done until all of it has been taken. Runs the built files, as the app does.
 */
const built = (file: string): string => JSON.stringify(pathToFileURL(join(import.meta.dirname, '../../dist/main', file)).href);
const SIZE = 1_000_000;

const APP = `
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
// A pipe has no positions to write at.
const open = fsp.open;
fsp.open = async (...args) => {
  const handle = await open(...args);
  const write = handle.write.bind(handle);
  handle.write = (data, offset, length) => write(data, offset, length, null);
  return handle;
};
syncBuiltinESMExports();
const { writeInPlace } = await import(${built('atomic-file-replace.js')});
const { finishClosing } = await import(${built('finish-closing.js')});
const { ShutdownDriver } = await import(${built('shutdown-driver.js')});
const { endHeldProcess } = await import(${built('end-held-process.js')});
const none = async () => {};
// The write is the point: a pipe refuses the steps after it, which cut a file to its new length and sync it.
writeInPlace(process.argv[2], Buffer.alloc(${SIZE}, 'x')).catch(() => {});
setTimeout(() => {
  const close = () => {
    endHeldProcess({ flushStorage: () => {}, log: () => {} });
    process.exit(0);
  };
  process.stdout.write('closing', () => {
    void finishClosing(new ShutdownDriver(() => {}, () => Date.now()), [], { flushRecovery: none, releaseLock: none, pointOfNoReturn: () => {}, close, exit: () => process.exit(1), log: () => {} }, 0);
  });
}, 100);
`;

it.skipIf(skipOnWindows('needs a named pipe in the file system'))('writes the whole of a file that is being saved in place before throng closes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'throng-close-save-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const pipe = join(dir, 'file');
  execFileSync('mkfifo', [pipe]);
  writeFileSync(join(dir, 'app.mjs'), APP);
  const fd = openSync(pipe, constants.O_RDWR | constants.O_NONBLOCK);
  onTestFinished(() => closeSync(fd));

  const app = spawn(process.execPath, [join(dir, 'app.mjs'), pipe], { stdio: ['ignore', 'pipe', 'inherit'] });
  onTestFinished(() => void app.kill('SIGKILL'));
  let ended = false;
  app.once('close', () => (ended = true));
  await new Promise((resolve) => app.stdout.once('data', resolve));
  // Longer than a held process is given at the end.
  await new Promise((resolve) => setTimeout(resolve, 1_000));

  let written = 0;
  const chunk = Buffer.alloc(65_536);
  const take = (): boolean => {
    try {
      written += readSync(fd, chunk);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') throw error;
      return false; // nothing to read at the moment
    }
  };
  for (;;) {
    const last = ended;
    while (take());
    if (last) break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  expect(written).toBe(SIZE);
});
