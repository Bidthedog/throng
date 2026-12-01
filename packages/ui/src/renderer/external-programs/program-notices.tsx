/**
 * The one notice per unusable program (082 FR-014d), mounted once in the main window.
 *
 * Main reports a program the first time it cannot be started (not set, or no longer where it was stored) and tells the
 * window the state changed; this asks for the problems and raises a notice for each one it has not raised. The notice
 * carries a cog, first in its control group, that opens the program dialog at that program's entry (FR-014y). The same
 * program failing again while its notice shows is the same notice, which flashes rather than stacking another (one
 * condition, one notice).
 */
import { useEffect, useRef } from 'react';
import { IconButton } from '../common/icon-button.js';
import { useNotify, type NoticeInput } from '../common/notification.js';
import { newProblems, programNoticeMessage } from './program-notice.js';
import { openProgramDialog } from './use-program-availability.js';

/**
 * The notice for one program: a warning, one per program (`instanceKey`), whose cog opens the dialog at its entry.
 * `settingKey` names a setting the dialog does not hold (a custom flavour's), which the cog opens in Preferences instead.
 */
export function programNoticeInput(program: { id: string; settingKey?: string }, message: string): NoticeInput {
  const label = program.settingKey === undefined ? 'Open the program dialog at this program' : 'Show setting';
  return {
    // The same cog on the persistent entry, beside its Copy (FR-014y): a closure cannot be stored, so it is data.
    panelActions: [{ kind: 'openProgram', programId: program.id, ...(program.settingKey === undefined ? {} : { settingKey: program.settingKey }), label }],
    severity: 'warning',
    subject: { kind: 'none' },
    message,
    instanceKey: `external-program:${program.id}`,
    testId: `external-program-notice-${program.id}`,
    controls: (
      <IconButton
        token="settings"
        className="notice__control"
        testId={`external-program-notice-${program.id}-settings`}
        title={label}
        onClick={() => openProgramDialog(program.id, program.settingKey)}
      />
    ),
  };
}

export function ProgramNotices(): null {
  const { notify } = useNotify();
  const raised = useRef(new Set<string>());

  useEffect(() => {
    const api = window.throng?.externalPrograms;
    if (!api) return undefined;
    let live = true;
    const look = (): void => {
      void api.state().then((state) => {
        if (!live) return;
        // A program that works again may fail again later: forget it so its next failure is raised.
        for (const id of [...raised.current]) if (!state.problems.some((p) => p.id === id)) raised.current.delete(id);
        for (const problem of newProblems(raised.current, state.problems)) {
          raised.current.add(problem.id);
          notify(programNoticeInput(problem, programNoticeMessage(problem)));
        }
      });
    };
    look();
    const off = api.onChanged(look);
    return () => {
      live = false;
      off();
    };
  }, [notify]);

  return null;
}
