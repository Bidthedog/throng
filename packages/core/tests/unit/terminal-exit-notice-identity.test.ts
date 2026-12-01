import { describe, it, expect } from 'vitest';
import { terminalExitNotice } from '@throng/core';

/**
 * 025 FR-041b, 082 FR-163 — a failure notice has to say WHICH terminal failed, and says where only once.
 *
 * The notice is raised after the Panel has already reverted to its type-selection form, so nothing on screen still
 * identifies the terminal; its own place line does that, so the message names the shell and what happened, not the place.
 */
const FULL = {
  projectName: 'throng',
  tabName: 'Build',
  panelName: 'Panel 2',
  flavourLabel: 'Command Prompt',
};

describe('the terminal exit notice (025 FR-041b, 082 FR-163)', () => {
  it('names the shell and the code, and none of the place', () => {
    const msg = terminalExitNotice(1, FULL);
    expect(msg).toBe('Command Prompt exited with code 1.');
    for (const part of ['throng', 'Build', 'Panel 2', '›']) expect(msg).not.toContain(part);
  });

  it('omits a code that could not be read, never printing a dash', () => {
    expect(terminalExitNotice(null, { flavourLabel: 'Bash' })).toBe('Bash exited.');
    expect(terminalExitNotice(undefined, { flavourLabel: 'Bash' })).toBe('Bash exited.');
  });

  it('says a code of zero', () => {
    expect(terminalExitNotice(0, { flavourLabel: 'Bash' })).toBe('Bash exited with code 0.');
  });

  it('falls back to "Terminal" when the shell is not known', () => {
    expect(terminalExitNotice(2)).toBe('Terminal exited with code 2.');
    expect(terminalExitNotice(2, { flavourLabel: '  ' })).toBe('Terminal exited with code 2.');
  });

  it('#555: says why when throng itself ended the terminal, and keeps the code', () => {
    expect(terminalExitNotice(1, FULL, 'agent-never-started')).toBe(
      'Command Prompt exited with code 1: the de-elevated terminal agent never started.',
    );
    expect(terminalExitNotice(null, {}, 'agent-stopped')).toBe('Terminal exited: the terminal agent stopped unexpectedly.');
  });
});
