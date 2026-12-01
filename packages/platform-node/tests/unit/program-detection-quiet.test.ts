import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExternalProgram } from '@throng/core';
import { resetExpectedLog } from '@throng/core';
import { skipOnWindows } from '@throng/core/testing';
import { NodeProgramDetection } from '../../src/program-detection.js';

/**
 * 082 FR-165 — absent is the ordinary result of detection, not a condition: a candidate it did not find
 * is never logged, however many places it looked in and however many times the sweep runs.
 */

const entry = { id: 'pwsh', candidates: ['/nowhere/at/all/pwsh'], searchName: 'pwsh' } as unknown as ExternalProgram;
const skip = { launchDir: '', projectRoots: [] as string[] };
const made: string[] = [];
let debug: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetExpectedLog();
  debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('program detection logs nothing for a candidate it did not find (082 FR-165)', () => {
  it.skipIf(skipOnWindows('uses /-rooted paths'))('sweeps absent paths twice, in both forms, and writes no line', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'throng-detect-'));
    made.push(dir);
    const detection = new NodeProgramDetection({ os: 'linux', env: {}, searchPath: [dir, join(dir, 'missing')] });
    expect(detection.detect(entry, skip)).toBeNull();
    expect(detection.detect(entry, skip)).toBeNull();
    expect(await detection.detectAsync(entry, skip)).toBeNull();
    expect(await detection.detectAsync(entry, skip)).toBeNull();
    expect(debug).not.toHaveBeenCalled();
  });
});
