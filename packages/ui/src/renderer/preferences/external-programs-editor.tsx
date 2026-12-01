/**
 * 082 FR-014r, FR-014s — External programs in Preferences: one entry that opens the program dialog, as the other large
 * settings that moved into dialogs do (`list-editor.tsx`: a summary and an icon button that opens the editor), laid out
 * exactly as the glob exclusions row is (FR-167).
 *
 * Nothing is edited here. The row's own Reset and Revert act on the show-at-start flag (`programs-start-flag.ts`,
 * FR-166); there is no button of its own. "I'll do this later" in the dialog closes it and stores nothing.
 */
import { useEffect, useState, type ReactElement } from 'react';
import type { ExternalProgramsState, ProgramView } from '@throng/ipc-contract';
import { IconButton } from '../common/icon-button.js';
import '../external-programs/external-programs.css';
import './list-editor.css';

/** "3 programs, 1 not set, 1 denied". Exported for its test. */
export function programsSummary(programs: readonly ProgramView[]): string {
  const notSet = programs.filter((p) => !p.denied && (p.stored ?? '') === '').length;
  const denied = programs.filter((p) => p.denied).length;
  const parts = [`${programs.length} ${programs.length === 1 ? 'program' : 'programs'}`];
  if (notSet > 0) parts.push(`${notSet} not set`);
  if (denied > 0) parts.push(`${denied} denied`);
  return parts.join(', ');
}

/** The setting wired to main: the summary and the button that opens the dialog. */
export function ExternalProgramsSettingControl(): ReactElement | null {
  const bridge = window.throng?.externalPrograms;
  const [state, setState] = useState<ExternalProgramsState | null>(null);
  useEffect(() => {
    if (!bridge) return undefined;
    let live = true;
    const load = (): void => {
      void bridge.state().then((s) => {
        if (live) setState(s);
      });
    };
    load();
    const off = bridge.onChanged(load);
    return () => {
      live = false;
      off();
    };
  }, [bridge]);
  if (!bridge || state === null) return null;
  const summary = programsSummary(state.all);
  return (
    <div className="list-setting" data-testid="external-programs-setting">
      <span className="list-setting__summary" data-testid="external-programs-summary" title={summary}>
        {summary}
      </span>
      <IconButton
        token="rename"
        title="Open the program dialog…"
        disabled={bridge.open === undefined}
        onClick={() => void bridge.open?.()}
        testId="list-edit-externalPrograms.paths"
      />
    </div>
  );
}
