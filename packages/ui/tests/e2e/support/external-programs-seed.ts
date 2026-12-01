/**
 * 082 FR-014b3 — a settings file that holds a path (or an explicit empty one) for every external program counts as
 * confirmed, so the first-start dialog never opens. The shipped app has no other way past it: the harness gets past
 * it the way a pre-configured machine does, by seeding settings.
 *
 * The seed is the runner's own detection: each program found on the machine running the tests, `""` for the rest.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { externalProgramsSeed, mergeExternalProgramsSeed, programPlatformOf, type ExternalProgram, type ExternalProgramsSeed, type ProgramPlatform } from '@throng/core';
import { hostTraits } from '@throng/core';
import { startPlatform } from '@throng/platform';

export { externalProgramsSeed, type ExternalProgramsSeed };

export type Detect = (entry: ExternalProgram) => string | null;

/** The runner's detection: no folder is skipped, because the runner is not a project the app opened. */
function runnerDetection(): Detect {
  const detection = startPlatform().programDetection();
  return (entry) => detection.detect(entry, { launchDir: '', projectRoots: [] });
}

/**
 * Merges the seed into `<cfgRoot>/settings.json`, before the app starts. A path a spec seeded itself is kept; a file
 * that cannot be read as JSON is left as it is (a spec that feeds the app a malformed file owns that outcome).
 */
export function seedExternalPrograms(
  cfgRoot: string,
  os: ProgramPlatform = programPlatformOf(hostTraits().os),
  detect: Detect = runnerDetection(),
): void {
  mkdirSync(cfgRoot, { recursive: true });
  const file = join(cfgRoot, 'settings.json');
  let settings: Record<string, unknown> = {};
  if (existsSync(file)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      settings = parsed as Record<string, unknown>;
    } catch {
      return; // Unreadable on purpose: the spec is testing what the app does with it.
    }
  }
  writeFileSync(file, JSON.stringify(mergeExternalProgramsSeed(settings, os, detect), null, 2));
}

/** Seeds `cfgRoot` and returns it, for a spec that launches Electron itself: `THRONG_CONFIG_ROOT: seededConfigRoot(dir)`. */
export function seededConfigRoot(cfgRoot: string): string {
  seedExternalPrograms(cfgRoot);
  return cfgRoot;
}
