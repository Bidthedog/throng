/**
 * External programs (082 FR-014): the shapes the UI main process, the first-start dialog, the Preferences editor and
 * the background component exchange.
 */

import type { ProgramGroup } from '@throng/core';

/** UI to background component: `{ paths: Record<programId, string | false> }` (`false` is denied, FR-014j). The component starts nothing before it. */
export const EXTERNAL_PROGRAMS_CONFIGURE_METHOD = 'externalPrograms.configure';

export interface ExternalProgramsConfigureParams {
  readonly paths: Readonly<Record<string, string | false>>;
}

export interface ExternalProgramsConfigureResult {
  readonly configured: boolean;
}

/**
 * Background component to UI main (notification, over the events socket): a program the component or its terminal host
 * needed was not usable. UI main raises the one notice for it, like a program it found unusable itself (082 FR-014d).
 */
export const EXTERNAL_PROGRAMS_PROBLEM_NOTIFICATION = 'externalPrograms.problem';

export interface ExternalProgramsProblemParams {
  readonly id: string;
  readonly kind: 'notSet' | 'missing';
  readonly path?: string;
}

/** One catalogue entry as the dialog and the editor show it. */
export interface ProgramView {
  readonly id: string;
  readonly purpose: string;
  readonly withoutIt: string;
  /** The group the dialog lists it under (FR-014g). */
  readonly group: ProgramGroup;
  /** The absolute path found by looking at files, or `null` when nothing was found (or it was not looked for). */
  readonly detected: string | null;
  /**
   * The confirmed path (`""` for one the user cleared), or `null` when there is no answer yet: nothing is stored, or it is
   * empty only because nothing was found. A denial keeps the path (FR-014q).
   */
  readonly stored: string | null;
  /** The user denied it (FR-014j, FR-014q): throng may not start it, whatever its stored path. */
  readonly denied: boolean;
}

/** A program the background work has found unusable: not set, or no longer where it was stored (082 FR-014d). */
export interface ProgramProblem {
  readonly id: string;
  readonly kind: 'notSet' | 'missing' | 'denied';
  /** The program's name as the user knows it. */
  readonly name?: string;
  readonly path?: string;
  readonly purpose: string;
  readonly withoutIt: string;
  readonly settingKey?: string;
}

export interface ExternalProgramsState {
  /** The programs reported unusable and not yet working again (one notice each). */
  readonly problems: readonly ProgramProblem[];
  /** Every program on this platform that cannot be started now: not set, or no longer there. A feature that needs one is disabled (FR-014b1). */
  readonly unavailable: readonly ProgramProblem[];
  /** What the first-start dialog lists. Empty once the user has confirmed. */
  readonly unconfirmed: readonly ProgramView[];
  /** Every program on this platform, for the Preferences editor. */
  readonly all: readonly ProgramView[];
  /**
   * Whether the dialog is set to appear at the next start (FR-014u): true until the user confirms (including after
   * "I'll do this later") and again after the reset button; false after Confirm. Preferences' button is disabled while true.
   */
  readonly showsAtStartup: boolean;
}

/** `throng:externalPrograms:state` and `throng:externalPrograms:confirm` (main, for the renderer). */
export const EXTERNAL_PROGRAMS_STATE_CHANNEL = 'throng:externalPrograms:state';
export const EXTERNAL_PROGRAMS_CONFIRM_CHANNEL = 'throng:externalPrograms:confirm';
/** Whether an absolute path names a program that can be started (FR-014d's check), for the dialog's live state (FR-014h). */
export const EXTERNAL_PROGRAMS_NAMES_CHANNEL = 'throng:externalPrograms:names';
/** Clears the record that the dialog was seen, so the next start shows it again (FR-014l). Changes no setting. */
export const EXTERNAL_PROGRAMS_SHOW_AGAIN_CHANNEL = 'throng:externalPrograms:showAgain';
/** Puts the show-at-start flag to a stated value: the standard Reset (show) and Revert (what it was) of Preferences' row (FR-166). */
export const EXTERNAL_PROGRAMS_SET_SHOW_AT_START_CHANNEL = 'throng:externalPrograms:setShowAtStart';
/** What the dialog's Confirm sends (FR-014q): every shown path, the ids denied, and what the rows said was found. */
export interface ExternalProgramsConfirmInput {
  readonly paths: Readonly<Record<string, string>>;
  readonly denied: readonly string[];
  /**
   * The detected path each row was shown with, null for none. Main can have found other programs since, and the user
   * answered what they saw. Absent, main takes what it knows now.
   */
  readonly detected?: Readonly<Record<string, string | null>>;
}
/** "I'll do this later" (FR-014m): closes the dialog storing nothing and writing no seen record, and lets the app run without it. */
export const EXTERNAL_PROGRAMS_LATER_CHANNEL = 'throng:externalPrograms:later';
/**
 * Asks main to show the dialog now, from any window (FR-014r, FR-014t). Main pushes {@link EXTERNAL_PROGRAMS_OPEN_REQUESTED_CHANNEL}
 * to every window; the main window's host shows the dialog listing EVERY program with its stored value, denial and detected
 * path (`state().all`, detected paths looked up first). From that opening, `later()` only closes it.
 */
export const EXTERNAL_PROGRAMS_OPEN_CHANNEL = 'throng:externalPrograms:open';
export const EXTERNAL_PROGRAMS_OPEN_REQUESTED_CHANNEL = 'throng:externalPrograms:openRequested';
/**
 * The Preferences window takes the pending request (FR-014ac): `{ programId }` once, or null. It asks when it mounts and
 * whenever {@link EXTERNAL_PROGRAMS_OPEN_REQUESTED_CHANNEL} tells it to look, so a request made while it was still
 * loading is not lost.
 */
export const EXTERNAL_PROGRAMS_TAKE_OPEN_CHANNEL = 'throng:externalPrograms:takeOpen';
/** Broadcast when the stored paths change, so an open Preferences window and the daemon see the new map. */
export const EXTERNAL_PROGRAMS_CHANGED_CHANNEL = 'throng:externalPrograms:changed';
