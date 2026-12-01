/**
 * What a feature that needs an external program says when the program cannot be started (082 FR-014b1): the control is
 * drawn disabled, says why where the user would reach it, and links to the setting.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { hostTraits } from '@throng/core';
import type { ProgramProblem } from '@throng/ipc-contract';
import { IconButton } from '../common/icon-button.js';
import { dismissProgramReason, useProgramReasonDismissed } from './program-reason-dismissals.js';
import { firstProgramReason } from './program-notice.js';
import './program-reason-card.css';
import { surfaceProgramId, surfaceReason, type ProgramSurface } from './program-surfaces.js';

export const PROGRAM_SETTING_KEY = 'externalPrograms.paths';

/** Opens Preferences at the paths setting. */
export function showProgramSetting(): void {
  window.throng?.openPreferences?.('settings', PROGRAM_SETTING_KEY);
}

export interface ProgramAvailability {
  /** The reason a feature needing all of `ids` is unavailable, or `null` when every program works. */
  reason(ids: readonly string[]): string | null;
  /** The reason a user-reachable feature is unavailable on this host, or `null` when it works. */
  surface(surface: ProgramSurface): string | null;
  /** The program that makes that feature unavailable, so a card's cog opens the dialog at its entry. */
  surfaceProgram(surface: ProgramSurface): string | undefined;
}

/** The programs that cannot be started now, kept fresh as the stored paths change. */
export function useProgramAvailability(): ProgramAvailability {
  const [unavailable, setUnavailable] = useState<readonly ProgramProblem[]>([]);
  useEffect(() => {
    const api = window.throng?.externalPrograms;
    if (!api) return undefined;
    let live = true;
    const look = (): void => {
      void api.state().then((state) => {
        if (live) setUnavailable(state.unavailable);
      });
    };
    look();
    const off = api.onChanged(look);
    return () => {
      live = false;
      off();
    };
  }, []);
  const reason = useCallback((ids: readonly string[]) => firstProgramReason(unavailable, ids), [unavailable]);
  const surface = useCallback((s: ProgramSurface) => surfaceReason(unavailable, s, hostTraits().os), [unavailable]);
  const surfaceProgram = useCallback((s: ProgramSurface) => surfaceProgramId(unavailable, s, hostTraits().os), [unavailable]);
  return { reason, surface, surfaceProgram };
}

/**
 * Opens the program dialog at `programId`'s entry (082 FR-014y): the bridge's own way when it has one. A setting the
 * dialog does not hold (a custom flavour's) opens in Preferences instead, and so does a bridge with no `open`.
 */
export function openProgramDialog(programId?: string, settingKey?: string): void {
  if (settingKey !== undefined) {
    window.throng?.openPreferences?.('settings', settingKey);
    return;
  }
  const open = window.throng?.externalPrograms?.open;
  if (open !== undefined) {
    void open(programId);
    return;
  }
  showProgramSetting();
}

/**
 * The reason a feature is off because a program is not set, missing or denied (082 FR-014b1, FR-014t): one card in the
 * app's notice look, with a cog button that opens the program dialog and a dismiss button. Draws nothing when the
 * feature works, or when the user dismissed this reason.
 *
 * `inline` is for a surface that is itself a notice (the installed-version notice): its body carries the words and the
 * link, as it always did, rather than a card inside a card.
 */
export function ProgramReason({
  reason,
  testId,
  settingKey,
  programId,
  inline,
}: {
  reason: string | null;
  testId: string;
  settingKey?: string;
  /** The program the reason is about: the dialog opens at its entry (FR-014y). */
  programId?: string;
  inline?: boolean;
}): ReactElement | null {
  const dismissed = useProgramReasonDismissed(testId, reason);
  if (reason === null) return null;
  if (inline === true) {
    return (
      <span className="program-reason" data-testid={testId}>
        {reason}{' '}
        <button type="button" className="program-reason__link" data-testid={`${testId}-link`} onClick={() => openProgramDialog(programId, settingKey)}>
          Show setting
        </button>
      </span>
    );
  }
  if (dismissed) return null;
  return (
    <div className="program-reason-card" role="note" data-testid={testId}>
      <span className="program-reason-card__text">{reason}</span>
      <IconButton token="settings" title="Open the program settings" testId={`${testId}-settings`} onClick={() => openProgramDialog(programId, settingKey)} />
      <IconButton token="dismiss" title="Dismiss" testId={`${testId}-dismiss`} onClick={() => dismissProgramReason(testId, reason)} />
    </div>
  );
}
