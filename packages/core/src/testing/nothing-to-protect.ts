import type { IProtectionCopy } from '../abstractions/platform-seams.js';

/**
 * A protection copier for a test that is not about protection: it finds nothing to carry, so a save stages and renames
 * as it does for a new file. A test of the protection itself builds the real copier for the platform instead.
 */
export const NOTHING_TO_PROTECT: IProtectionCopy = {
  capture: () => Promise.resolve(null),
  applyTo: () => Promise.resolve(true),
};
