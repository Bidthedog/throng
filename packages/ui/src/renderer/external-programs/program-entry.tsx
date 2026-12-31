/**
 * 082 FR-014g, FR-014h, FR-014o, FR-014p, FR-014q — one program's entry in the first-start dialog, and the groups the
 * entries sit under.
 *
 * An entry is green with a tick when its path names a program (the theme's success colour), orange with a warning
 * triangle when nothing was found, the path names nothing, it is not set or main has not yet said it names one (the
 * warning colour), and red with a stop circle when denied (the danger colour). The colour never stands alone: the mark
 * carries the state as its accessible name and as text beside it. Each action is an icon button whose title is its
 * popover. A denied entry keeps its path in view, dimmed: denying withdraws permission and nothing else.
 */
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import {
  isAbsoluteProgramPath,
  logExpected,
  PROGRAM_GROUP_NAMES,
  PROGRAM_GROUPS,
  type IconKey,
  type ProgramGroup,
} from '@throng/core';
import type { ProgramView } from '@throng/ipc-contract';
import { Icon } from '../common/icon.js';
import { IconButton } from '../common/icon-button.js';
import './external-programs.css';

export type EntryState = 'found' | 'warning' | 'denied';
export type EntryReason = 'found' | 'notSet' | 'namesNothing' | 'notChecked' | 'denied';

export const NOT_ABSOLUTE_MESSAGE = 'Enter an absolute path to the program. A bare name or a relative path is not accepted.';

const GONE_MESSAGE = 'Nothing was saved: the path throng offered here can no longer be used. Check this program and try again.';

const REASON_LABEL: Readonly<Record<EntryReason, string>> = {
  found: 'Found',
  notSet: 'Not set',
  namesNothing: 'Names no program',
  notChecked: 'Not checked',
  denied: 'Denied',
};

/** The icon each state draws, from the theme's icon set. */
const STATE_ICON: Readonly<Record<EntryState, IconKey>> = {
  found: 'noticeSuccess',
  warning: 'warning',
  denied: 'noticeError',
};

/**
 * The state of one entry. `check` is main's answer to "does this path name a program": `true` or `false` once it has
 * answered, `null` while it has not or cannot. Green needs `true`.
 */
export function entryOf(path: string, denied: boolean, check: boolean | null): { state: EntryState; reason: EntryReason } {
  if (denied) return { state: 'denied', reason: 'denied' };
  if (path === '') return { state: 'warning', reason: 'notSet' };
  if (!isAbsoluteProgramPath(path)) return { state: 'warning', reason: 'namesNothing' };
  if (check === null) return { state: 'warning', reason: 'notChecked' };
  return check ? { state: 'found', reason: 'found' } : { state: 'warning', reason: 'namesNothing' };
}

/**
 * Asks main, whenever `path` changes, whether it names a program. `null` until main has answered for this very path, so
 * a stale answer for an earlier path is never shown against a newer one, and `null` for good where there is no check.
 */
export function usePathCheck(path: string, namesProgram: ((path: string) => Promise<boolean>) | undefined): boolean | null {
  const [answer, setAnswer] = useState<{ path: string; names: boolean } | null>(null);
  const checked = path !== '' && isAbsoluteProgramPath(path) ? path : null;
  useEffect(() => {
    if (checked === null || namesProgram === undefined) return undefined;
    let live = true;
    namesProgram(checked).then(
      (names) => {
        if (live) setAnswer({ path: checked, names });
      },
      (error: unknown) => logExpected('external programs: path check', 'main could not check the path; the entry stays unchecked', error),
    );
    return () => {
      live = false;
    };
  }, [checked, namesProgram]);
  return checked !== null && answer?.path === checked ? answer.names : null;
}

/** The programs under their group headers in the catalogue's order; a group with no program is left out. */
export function groupPrograms(programs: readonly ProgramView[]): { group: ProgramGroup; name: string; programs: ProgramView[] }[] {
  return PROGRAM_GROUPS.map((group) => ({
    group,
    name: PROGRAM_GROUP_NAMES[group],
    programs: programs.filter((p) => p.group === group),
  })).filter((g) => g.programs.length > 0);
}

/** The groups, each under its header, in the one container the stylesheet flows into columns (FR-014n). */
export function ProgramGroups({ programs, children }: { programs: readonly ProgramView[]; children(p: ProgramView): ReactNode }): ReactElement {
  return (
    <div className="external-programs__groups">
      {groupPrograms(programs).map((g) => (
        <section key={g.group} className="external-programs__group" data-testid={`external-programs-group-${g.group}`}>
          <h4 className="section-heading external-programs__group-heading">{g.name}</h4>
          <ul className="external-programs__list">{g.programs.map((p) => children(p))}</ul>
        </section>
      ))}
    </div>
  );
}

export interface ProgramEntryProps {
  program: ProgramView;
  /** The path the field shows. A denied entry keeps it, dimmed. */
  path: string;
  denied: boolean;
  check: boolean | null;
  /** The path is a bare name or relative. */
  invalid: boolean;
  /** Main refused the path that was sent for it, because it no longer offers that one. */
  gone?: boolean;
  onInput(text: string): void;
  onBrowse(): void;
  onClear(): void;
  /** Puts back the path throng detected. */
  onRestore(): void;
  /** Deny, or Allow when the entry is denied. */
  onToggleDeny(): void;
}

export function ProgramEntry(props: ProgramEntryProps): ReactElement {
  const { program: p, denied } = props;
  const { state, reason } = entryOf(props.path, denied, props.check);
  const label = REASON_LABEL[reason];
  const canRestore = !denied && p.detected !== null && p.detected !== props.path;
  return (
    <li className="external-programs__entry" data-state={state} data-testid={`external-program-${p.id}`}>
      <div className="external-programs__head">
        <span
          className="external-programs__mark"
          role="img"
          aria-label={label}
          data-state={state}
          data-reason={reason}
          data-testid={`external-program-mark-${p.id}`}
        >
          <Icon token={STATE_ICON[state]} />
        </span>
        <span className="external-programs__purpose">{p.purpose}</span>
        <span className="external-programs__state-text" aria-hidden="true">
          {label}
        </span>
      </div>
      <div className="external-programs__field">
        <input
          type="text"
          className="field external-programs__path"
          spellCheck={false}
          aria-label={`Path for ${p.id}`}
          placeholder={p.detected === null ? 'Not found' : ''}
          value={props.path}
          disabled={denied}
          data-testid={`external-program-path-${p.id}`}
          onChange={(e) => props.onInput(e.target.value)}
        />
        <IconButton token="folderOpen" title="Browse for the program" disabled={denied} testId={`external-program-browse-${p.id}`} onClick={props.onBrowse} />
        <IconButton token="dismiss" title="Clear the path" disabled={denied} testId={`external-program-clear-${p.id}`} onClick={props.onClear} />
        <IconButton token="revert" title="Restore the detected path" disabled={!canRestore} testId={`external-program-restore-${p.id}`} onClick={props.onRestore} />
        {denied ? (
          <IconButton token="activate" title="Allow throng to start this program" testId={`external-program-allow-${p.id}`} onClick={props.onToggleDeny} />
        ) : (
          <IconButton token="cancel" title="Deny throng the use of this program" testId={`external-program-deny-${p.id}`} onClick={props.onToggleDeny} />
        )}
      </div>
      {props.invalid && !denied ? (
        <div className="external-programs__error" role="alert" data-testid={`external-program-error-${p.id}`}>
          {NOT_ABSOLUTE_MESSAGE}
        </div>
      ) : null}
      {props.gone ? (
        <div className="external-programs__error" role="alert" data-testid={`external-program-gone-${p.id}`}>
          {GONE_MESSAGE}
        </div>
      ) : null}
      <div className="external-programs__without" data-testid={`external-program-without-${p.id}`}>
        {`Without it, ${p.withoutIt}`}
      </div>
    </li>
  );
}
