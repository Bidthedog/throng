import type { IProtectionCopy } from '../abstractions/platform-seams.js';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`IProtectionCopy contract violation: ${message}`);
}

export interface ProtectionCopyContractEnv {
  make(): IProtectionCopy;
  /** An existing file the account owns. */
  existing(): string;
  /** A new, empty file standing for the replacement. */
  replacement(): string;
  /** A path with no file. */
  missing(): string;
  /**
   * The permission bits of a path on a platform that has them, so the suite can check they were carried; absent
   * where the platform has no such bits (Windows).
   */
  modeOf?(path: string): number | null;
}

/**
 * Contract suite for any `IProtectionCopy` (082 FR-090, FR-090a): nothing is captured from a file that is not there;
 * a captured protection is either put on the replacement or refused with false, never half-applied and never thrown
 * for a protection the platform cannot reproduce; and where the platform has permission bits, a copy that answers
 * true carries the original's.
 */
export async function runProtectionCopyContract(env: ProtectionCopyContractEnv): Promise<void> {
  const subject = env.make();

  const nothing = await subject.capture(env.missing());
  assert(nothing === null, 'capture of a path with no file must be null');

  const original = env.existing();
  const captured = await subject.capture(original);
  const replacement = env.replacement();
  const applied = await subject.applyTo(replacement, captured);
  assert(typeof applied === 'boolean', 'applyTo must answer true or false');
  if (applied && env.modeOf) {
    assert(env.modeOf(replacement) === env.modeOf(original), 'a copy that answers true must carry the original permission bits');
  }
}
