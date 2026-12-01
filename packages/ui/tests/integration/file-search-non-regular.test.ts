import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NO_MODES } from '@throng/core';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { FileSearchService, type FileSearchUpdate } from '../../src/main/file-search-service.js';
import { NOTHING_TO_PROTECT } from '@throng/core/testing';

/**
 * Find in Files skips every entry that is not a regular file, directly or through a link, counts it as skipped,
 * finishes, and does not delay a save running beside it (082 FR-096, FR-097, SC-039).
 *
 * Layer: integration — devices and pipes are real entries of a real temp tree; nothing smaller reads them.
 */
const posix = process.platform !== 'win32';

let root: string;
let sent: FileSearchUpdate[];
let fs: NodeFileSystem;
let service: FileSearchService;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'throng-search-special-'));
  sent = [];
  fs = new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT);
  service = new FileSearchService(
    fs,
    () => [],
    () => [],
    () => 10 * 1024 * 1024,
    (_id, payload) => sent.push(payload),
  );
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function runScan(): Promise<FileSearchUpdate> {
  await service.start(1, {
    panelId: 'p',
    projectRoot: root,
    scopeSubPath: null,
    term: 'needle',
    modes: NO_MODES,
    useExcludeGlobs: true,
    extraExcludes: [],
  });
  const started = Date.now();
  for (;;) {
    const done = sent.find((u) => u.status === 'complete');
    if (done) return done;
    if (Date.now() - started > 10_000) throw new Error('the scan did not finish');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe.skipIf(!posix)('a scan over entries that are not regular files', () => {
  beforeEach(async () => {
    await writeFile(join(root, 'real.txt'), 'a needle here');
    await symlink('/dev/zero', join(root, 'endless.txt'));
    execFileSync('mkfifo', [join(root, 'pipe.txt')]);
  });

  it('skips a link to a device and a pipe, counts both, and still finds the regular file', async () => {
    const done = await runScan();
    expect(done.skipped).toBe(2);
    expect(sent.flatMap((u) => u.rows ?? []).map((r) => r.relPath)).toEqual(['real.txt']);
  });

  it('lets a save beside it finish promptly', async () => {
    const scanning = runScan();
    const saved = Date.now();
    await fs.writeBytes(join(root, 'saved.txt'), Buffer.from('saved'));
    expect(Date.now() - saved).toBeLessThan(2000);
    expect(await readFile(join(root, 'saved.txt'), 'utf8')).toBe('saved');
    await scanning;
  });
});
