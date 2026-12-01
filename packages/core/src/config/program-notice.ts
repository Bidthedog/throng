import { programById } from './external-programs.js';

/**
 * What the user is told when a program cannot be started (082 FR-014b1, FR-014d): one notice per program, that says what
 * is wrong and what stops working, and the reason a dependent feature shows as unavailable.
 */
/** An unusable program, as the window and the menus are told of it. */
export interface ProgramProblem {
  readonly id: string;
  readonly kind: 'notSet' | 'missing' | 'denied';
  /** The program's name as the user knows it (a shell's label, else its id). */
  readonly name?: string;
  readonly path?: string;
  readonly purpose: string;
  readonly withoutIt: string;
  /** The setting the notice's link opens, when it is not the external programs paths (a custom flavour's is its flavours list). */
  readonly settingKey?: string;
}

/**
 * Every program message has one shape (FR-014w, FR-014x), addressed to the user: the problem first, naming the program;
 * then what it stops, as the catalogue words it; then what to do. Never the purpose first. The action always says
 * "Settings", which is where the program's dialog and the terminal flavours both live.
 *
 *   git is not configured, so the explorer does not dim ignored files. Set its path in Settings.
 *   git is no longer at /x, so the explorer does not dim ignored files. Set its new path in Settings.
 *   git is denied, so the explorer does not dim ignored files. Allow it in Settings.
 *
 * A terminal that is not configured says all there is: "Bash is not configured. Set its path in Settings."
 */
function messageOf(problem: ProgramProblem): string {
  const name = problem.name ?? problem.id;
  const stops = problem.withoutIt.replace(/\.$/, '');
  if (problem.kind === 'denied') return `${name} is denied, so ${stops}. Allow it in Settings.`;
  if (problem.kind === 'missing') return `${name} is no longer at ${problem.path ?? 'its stored path'}, so ${stops}. Set its new path in Settings.`;
  if (programById(problem.id)?.flavourId !== undefined) return `${name} is not configured. Set its path in Settings.`;
  return `${name} is not configured, so ${stops}. Set its path in Settings.`;
}

/**
 * What a terminal start that was refused says in the panel (FR-014x): the same wording, with no consequence since the
 * terminal not starting is the whole of it.
 */
export function terminalRefusalMessage(label: string, resolved: { kind: 'notSet' | 'missing' | 'denied'; path?: string }): string {
  if (resolved.kind === 'denied') return `${label} is denied. Allow it in Settings.`;
  if (resolved.kind === 'missing') return `${label} is no longer at ${resolved.path ?? 'its stored path'}. Set its new path in Settings.`;
  return `${label} is not configured. Set its path in Settings.`;
}

/** The notice's text. */
export function programNoticeMessage(problem: ProgramProblem): string {
  return messageOf(problem);
}

/** The problems not yet raised, given the ids already raised. */
export function newProblems(raised: ReadonlySet<string>, problems: readonly ProgramProblem[]): ProgramProblem[] {
  return problems.filter((p) => !raised.has(p.id));
}

/**
 * Why a feature that needs `id` is unavailable, or `null` when its program works. Says what is wrong, then what stops
 * working; the control that shows it carries the link to the setting (FR-014b1).
 */
export function programDisabledReason(unavailable: readonly ProgramProblem[], id: string): string | null {
  const found = unavailable.find((p) => p.id === id);
  if (!found) return null;
  return messageOf(found);
}

/** The first reason among several programs a feature needs. */
export function firstProgramReason(unavailable: readonly ProgramProblem[], ids: readonly string[]): string | null {
  for (const id of ids) {
    const reason = programDisabledReason(unavailable, id);
    if (reason !== null) return reason;
  }
  return null;
}
