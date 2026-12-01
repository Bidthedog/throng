/**
 * 082 FR-008, US2-AC7, T291 — git-bash's directory token must not reach the programs the shell starts. It arrives in
 * PROMPT_COMMAND, an exported variable; the snippet takes it out of the environment the shell passes on.
 *
 * Layer: unit — runs the real snippet in a real bash, as the shell's first prompt would.
 */
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { BASH_PROMPT_COMMAND, withDirectoryToken } from '../../src/terminal/command-recipe.js';

const bash = spawnSync('bash', ['-c', 'echo ok'], { encoding: 'utf8' });
const haveBash = bash.status === 0;

describe.skipIf(!haveBash)('the git-bash directory token', () => {
  const TOKEN = 'tok-9f3a1c';
  const run = (script: string): string =>
    spawnSync('bash', ['-c', script], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '', PROMPT_COMMAND: withDirectoryToken(BASH_PROMPT_COMMAND, TOKEN) },
    }).stdout;

  it('is printed in the report at the first prompt', () => {
    expect(run('eval "$PROMPT_COMMAND"')).toContain(`]9;9;${TOKEN};`);
  });

  it('is not in the environment of a program the shell starts after that prompt', () => {
    const seenByChild = run('eval "$PROMPT_COMMAND" >/dev/null; env');
    expect(seenByChild).not.toContain(TOKEN);
  });

  it('keeps reporting at the next prompt', () => {
    expect(run('eval "$PROMPT_COMMAND" >/dev/null; eval "$PROMPT_COMMAND"')).toContain(`]9;9;${TOKEN};`);
  });
});
