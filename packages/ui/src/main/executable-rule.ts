import { WINDOWS_DEFAULT_COMMAND_EXTENSIONS, hostTraits, type ExecutableRule } from '@throng/core';

/**
 * 082 FR-003a — the host platform's executable classification rule. On Windows the machine's own list of command
 * extensions is read once, here, at start-up, and the shipped list stands in when it is unset. The composition root
 * binds the result, so the classification never reads the environment again.
 */
export function hostExecutableRule(env: Readonly<Record<string, string | undefined>> = process.env): ExecutableRule {
  const os = hostTraits().os;
  if (os !== 'windows') return { platform: os === 'macos' ? 'macos' : 'linux' };
  const listed = (env['PATHEXT'] ?? '')
    .split(';')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.startsWith('.'));
  return { platform: 'windows', commandExtensions: listed.length > 0 ? listed : WINDOWS_DEFAULT_COMMAND_EXTENSIONS };
}
