import type { ExecutableFacts } from '../links/executable.js';

/**
 * 082 FR-003 — the facts the executable classification needs about one item, read from the file system.
 *
 * One stat and, for a file, one read of its first four bytes. It never runs, opens as a program or follows a launcher,
 * and it answers for an item that is missing, unreadable or a broken link with `null`.
 */
export interface IExecutableProbe {
  probe(absPath: string): Promise<Omit<ExecutableFacts, 'name'> | null>;
}
