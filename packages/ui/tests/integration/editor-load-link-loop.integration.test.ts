import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS, resetExpectedLog } from '@throng/core';
import { NOTHING_TO_PROTECT, skipOnWindows } from '@throng/core/testing';
import { NodeFileSystem } from '../../src/main/node-file-system.js';
import { EditorService } from '../../src/main/editor-service.js';

/**
 * Layer: integration — the failure is the real filesystem's ELOOP from resolving a symlink that points at itself; no
 * fake raises it the way `realpath` does.
 *
 * An editor opened on a link that loops cannot be read, and the panel says so. That is an expected condition, not a
 * defect: it goes to the expected log, without the stack a defect carries.
 */
let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'throng-link-loop-'));
  await symlink(join(root, 'self-loop'), join(root, 'self-loop'));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  resetExpectedLog();
});

describe('loading a link that loops', () => {
  it.skipIf(skipOnWindows('a symlink needs an elevated or developer-mode Windows'))(
    'answers an io failure the panel shows, and logs it as expected (#827)',
    async () => {
      const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const fs = new NodeFileSystem(async () => {}, undefined, undefined, undefined, NOTHING_TO_PROTECT);
      const service = new EditorService(fs, () => DEFAULT_APP_SETTINGS);
      const absPath = join(root, 'self-loop');

      const result = await service.load({ absPath, ownerRoot: root, ownerKind: 'project', allProjectRoots: [root] });

      expect(result).toMatchObject({ ok: false, reason: 'io' });
      const logged = [...error.mock.calls, ...warn.mock.calls].map((c) => String(c[0]));
      expect(logged.filter((line) => line.startsWith('editor-service: load'))).toEqual([]);
      expect(debug.mock.calls.map((c) => String(c[0])).some((line) => line.startsWith('editor-service: load: expected'))).toBe(true);
    },
  );
});
