import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it, onTestFinished } from 'vitest';
import { skipOnWindows } from '@throng/core/testing';

/**
 * Layer: integration — only a real process with a real thread held shows whether it ends. A pipe nobody writes to stands
 * in for the folder that does not answer. Runs the built files, as the app does.
 */
const built = (file: string): string => JSON.stringify(pathToFileURL(join(import.meta.dirname, '../../..', file)).href);

const APP = `
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
const [bin, pipe, holder] = process.argv.slice(2);
const realpath = fsp.realpath;
fsp.realpath = (path) => (String(path) === '/gone' && holder === 'search' ? fsp.open(pipe, 'r') : realpath(path));
syncBuiltinESMExports();
const { NodeProgramDetection } = await import(${built('platform-node/dist/program-detection.js')});
const { endHeldProcess } = await import(${built('ui/dist/main/end-held-process.js')});
const detection = new NodeProgramDetection({ os: 'linux', env: {}, searchPath: [bin] });
const found = await detection.detectAsync({ searchName: 'probe', candidates: [] }, { launchDir: '', projectRoots: ['/gone'] });
if (holder === 'folder') void fsp.open(pipe, 'r');
process.stdout.write('found ' + found, () => {
  endHeldProcess({ flushStorage: () => {}, log: () => {} });
  process.exit(0);
});
`;

it.skipIf(skipOnWindows('needs a named pipe in the file system')).each([
  ['a search met a project folder that never answers', 'search'],
  ['a folder read for something else never answers', 'folder'],
])('ends after %s', async (_name, holder) => {
  const dir = mkdtempSync(join(tmpdir(), 'throng-held-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, 'probe'), '#!/bin/sh\n', { mode: 0o755 });
  writeFileSync(join(dir, 'app.mjs'), APP);
  execFileSync('mkfifo', [join(dir, 'pipe')]);

  const app = spawn(process.execPath, [join(dir, 'app.mjs'), dir, join(dir, 'pipe'), holder], { stdio: ['ignore', 'pipe', 'inherit'] });
  onTestFinished(() => void app.kill('SIGKILL'));
  let said = '';
  app.stdout.on('data', (chunk: Buffer) => (said += chunk.toString()));
  const ended = await Promise.race([
    new Promise<string>((resolve) => app.once('close', () => resolve('ended'))),
    new Promise<string>((resolve) => setTimeout(() => resolve('still running'), 8_000)),
  ]);
  expect(said).toBe(`found ${join(dir, 'probe')}`);
  expect(ended).toBe('ended');
});
