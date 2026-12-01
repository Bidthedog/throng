import type { IRuntimeDir } from '../abstractions/platform-seams.js';

export interface RuntimeDirHarness {
  /** A subject whose preferred folder can be made. */
  readonly working: () => IRuntimeDir;
  /** A subject whose preferred folder cannot be used (it is a file, say), with a usable one further down its list. */
  readonly preferredUnusable: () => IRuntimeDir;
  /** Whether only the current user can reach `dir`. */
  readonly isOwnerOnly: (dir: string) => boolean;
  readonly exists: (dir: string) => boolean;
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`RuntimeDir contract violation: ${message}`);
}

/** The contract every `IRuntimeDir` answers (082 FR-031): a folder only the user can reach, even when the first choice fails. */
export function runRuntimeDirContract(h: RuntimeDirHarness): void {
  const first = h.working().ipcDirectory();
  assert(h.exists(first), 'the folder must exist when it is returned');
  assert(h.isOwnerOnly(first), 'the folder must be reachable by the current user alone');
  assert(h.working().ipcDirectory() === first, 'the answer must be stable');
  const fallback = h.preferredUnusable().ipcDirectory();
  assert(h.exists(fallback), 'a fallback folder must exist when it is returned');
  assert(h.isOwnerOnly(fallback), 'a fallback folder must also be reachable by the current user alone');
}
