// 082 FR-014b3 — seeds an installed app's settings so its first-start "confirm the external programs" step is already
// answered, the way a configured machine is. Without it the daemon refuses `terminal.attach` ("The external programs
// have not been confirmed yet") and every journey that opens a terminal fails.
//
// The seed is the E2E harness's own (`mergeExternalProgramsSeed` in @throng/core) over the machine's real detection
// (`NodeProgramDetection` in @throng/platform-node), so a verified build starts as a developer's tests do. Both packages
// must be built: the verify jobs run `tsc -b packages/core packages/platform-node` first.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, posix } from 'node:path';
import { mergeExternalProgramsSeed, programPlatformOf } from '@throng/core';
import { NodeProgramDetection } from '@throng/platform-node';

/**
 * The settings folder an installed build reads when nothing overrides it. The Linux and macOS verify harnesses seed this
 * folder rather than move the app to a scratch one, so the app still keeps its files in its real folders (063 and 070
 * FR-014). It mirrors `LinuxUserDirectories.configRoot` and `MacosUserDirectories.configRoot` for a packaged run.
 */
export function installedConfigRoot(platform = process.platform, env = process.env, home = homedir()) {
  if (platform === 'linux') {
    const xdg = env.XDG_CONFIG_HOME;
    return posix.join(xdg !== undefined && xdg.startsWith('/') ? xdg : posix.join(home, '.config'), 'throng');
  }
  if (platform === 'darwin') return posix.join(home, 'Library', 'Application Support', 'throng', 'settings');
  throw new Error(`installedConfigRoot: no installed settings folder is known for ${platform}`);
}

/** The catalogue's name for the OS this process runs on. */
export const hostProgramPlatform = () => programPlatformOf(process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux');

/** Each program found on this machine, `""` for the rest. No folder is skipped: the harness is not a project the app opened. */
export function detectPrograms(os = hostProgramPlatform(), detection = new NodeProgramDetection({ os })) {
  return (entry) => detection.detect(entry, { launchDir: '', projectRoots: [] });
}

/**
 * Merges the seed into `<cfgRoot>/settings.json` before the app starts; what is already there is kept. A file that is
 * not a JSON object is left alone.
 *
 * @returns {Record<string, string>} the paths now seeded, for a caller that sends them to a daemon itself.
 */
export function seedConfigRoot(cfgRoot, os = hostProgramPlatform(), detect = detectPrograms(os)) {
  mkdirSync(cfgRoot, { recursive: true });
  const file = join(cfgRoot, 'settings.json');
  let settings = {};
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      settings = parsed;
    } catch (error) {
      console.error(`[external-programs-seed] ${file} is not JSON, so it is left as it is: ${error.message}`);
      return {};
    }
  }
  const merged = mergeExternalProgramsSeed(settings, os, detect);
  writeFileSync(file, JSON.stringify(merged, null, 2));
  return merged.externalPrograms.paths;
}
