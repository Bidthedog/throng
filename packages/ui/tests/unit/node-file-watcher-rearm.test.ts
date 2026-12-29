/**
 * #922 — a folder watch opened again after a failure walks its tree afresh, in pieces. A folder a reader had asked to be
 * followed at once is followed at once again, or a write to an open file in it is missed until the walk gets there.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NodeFileWatcher } from '../../src/main/node-file-watcher.js';
import { watchDirectoryTree, type TreeWatch } from '../../src/main/directory-tree-watch.js';

vi.mock('../../src/main/directory-tree-watch.js', () => ({ watchDirectoryTree: vi.fn() }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('follows the folders readers asked for in the watch that replaces a failed one', () => {
  const asked: string[][] = [];
  const failures: ((error: NodeJS.ErrnoException) => void)[] = [];
  vi.mocked(watchDirectoryTree).mockImplementation((_root, _listener, onError): TreeWatch => {
    const mine: string[] = [];
    asked.push(mine);
    failures.push(onError);
    return { close: () => undefined, ensure: (dir) => void mine.push(dir) };
  });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const handle = new NodeFileWatcher(1, { recursiveStrategy: 'per-directory', retryBaseMs: 10 }).watch('/p', () => undefined);
  handle.ensure?.('/p/src/deep');
  failures[0]!(Object.assign(new Error('EPERM'), { code: 'EPERM' }));
  vi.advanceTimersByTime(20);
  expect(asked).toEqual([['/p/src/deep'], ['/p/src/deep']]);
  handle.dispose();
});
