import { NOTHING_TO_PROTECT } from '@throng/core/testing';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FileConfigStore } from '../../src/main/config-store.js';

/**
 * Config-write durability (issue #75, part 1).
 *
 * A single-document config write is `writeFile(tmp)` + `rename(tmp, path)`. On Windows that
 * rename intermittently fails with EPERM when something else holds a handle on the target
 * without share-delete — Defender, the search indexer, or our own config watcher mid-read.
 * It is transient: the handle is gone milliseconds later.
 *
 * Two defects met here. The write SWALLOWED that EPERM and resolved as though it had
 * succeeded, and the IPC layer above it then reported `{ok:true}` unconditionally — so a
 * preference edit could vanish with the UI showing the new value and nothing logged as a
 * failure. Under CI load this is what reddens the preferences E2E specs: they poll the file
 * for a value that was never written.
 *
 * The hold is forced the way `reset-transient-sharing.test.ts` forces it: the rename onto the
 * target fails with a genuine-shaped EPERM for its first attempts, then succeeds. A folder in the
 * file's place no longer stands in for a hold, because the save refuses a folder outright with
 * EISDIR before it stages anything (that permanent case is `config-store-retry-exhaustion.test.ts`).
 * A real handle would release on the operating system's schedule, so the test would race it.
 */

/** Destination path → renames still to refuse. */
const held = vi.hoisted(() => new Map<string, number>());

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const { resolve: resolvePath } = await import('node:path');
  const rename = async (from: string, to: string): Promise<void> => {
    const key = resolvePath(String(to));
    const remaining = held.get(key) ?? 0;
    if (remaining > 0) {
      held.set(key, remaining - 1);
      throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`), {
        code: 'EPERM',
        errno: -4048,
        syscall: 'rename',
      });
    }
    return actual.rename(from, to);
  };
  return { ...actual, rename, default: { ...actual, rename } };
});

/** Three refusals 20 ms apart: about 60 ms, the order of a scanner's handle and far inside the 1 s budget. */
const SCANNER_HOLD_ATTEMPTS = 3;

const tempDirs: string[] = [];
function freshRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'throng-durability-'));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  held.clear();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('FileConfigStore.write durability', () => {
  // "Reports failure when the target cannot be written" and "leaves no temp file behind when the write
  // ultimately fails" were the same writes as config-store-retry-exhaustion.test.ts (`ok` false, no
  // `.tmp` strays) and the #265 diagnosis claims; they live there now.

  it('retries a transient rename failure and lands the value', async () => {
    const store = new FileConfigStore(freshRoot(), NOTHING_TO_PROTECT);
    const path = store.pathOf({ kind: 'settings' });
    held.set(resolve(path), SCANNER_HOLD_ATTEMPTS);

    const result = await store.write({ kind: 'settings' }, { editor: { autoSaveDebounceMs: 1500 } });

    expect(result.ok).toBe(true);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ editor: { autoSaveDebounceMs: 1500 } });
    expect(held.get(resolve(path)), 'the hold was met, not bypassed').toBe(0);
  });
});

// MOVED DOWN: "writeConfigDoc reports the failure instead of claiming success" is proven against a
// fake store in packages/ui/tests/unit/config-write-doc-failure.test.ts (red under `return { ok: true }`).
