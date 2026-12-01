import { programById, type ProgramDetection } from '../config/external-programs.js';
import type { IExternalProgramResolver } from '../config/program-paths.js';

/**
 * A resolver that has confirmed every program the machine running the tests has (082 FR-014): each id resolves to
 * what `detection` finds for it, and an id it does not find is `notSet`. A test of a platform class that starts a real
 * program (`taskkill`, `powershell`, `osascript`, …) passes this, as a user's confirmed settings would; it is how E2E's
 * `seedExternalPrograms` seeds the app. Detection runs once per id.
 */
export function detectedPrograms(detection: ProgramDetection): IExternalProgramResolver {
  const found = new Map<string, string | null>();
  const skip = { launchDir: '', projectRoots: [] };
  return {
    resolve(id) {
      if (!found.has(id)) {
        const entry = programById(id);
        found.set(id, entry === undefined ? null : detection.detect(entry, skip));
      }
      const path = found.get(id);
      return path ? { kind: 'ok', path } : { kind: 'notSet', id };
    },
    searchSkips: () => skip,
  };
}
