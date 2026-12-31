/**
 * Where a component learns the confirmed external-program paths (082 FR-014, FR-014d, FR-015).
 *
 * A component that starts a program receives an {@link IExternalProgramResolver} through its constructor (Principle IX)
 * and asks it, by catalogue id, where the program is. Each composition root builds one: UI main from the user's
 * confirmed settings, the background component from the map the UI sends it, the terminal host from the map the
 * component sends it. A resolver that has not been told anything answers `notSet`, so a process that has not been told
 * starts nothing.
 */
import type { ProgramResolution } from './external-programs.js';

/** The folders a program must not be looked for in: the launch folder, and every project folder that is open. */
export interface DetectionSkips {
  readonly launchDir: string;
  readonly projectRoots: readonly string[];
  /**
   * False while the opened projects are not known, so a program that is found may be in one of them. A caller that would
   * start what it finds, without the user confirming it, starts nothing then.
   */
  readonly projectsKnown?: boolean;
}

export interface IExternalProgramResolver {
  /**
   * The stored path for `id`, checked. `ok` carries the confirmed absolute path; anything else means start nothing.
   * An implementation that reports to the user does so here, once per program (FR-014d).
   */
  resolve(id: string): ProgramResolution;
  /** What detection must not look in right now (FR-014a). */
  searchSkips(): DetectionSkips;
}

/** A resolver that has been told nothing: every program is `notSet`, nothing is skipped. */
export const NO_PROGRAMS: IExternalProgramResolver = {
  resolve: (id) => ({ kind: 'notSet', id }),
  searchSkips: () => ({ launchDir: '', projectRoots: [] }),
};

/**
 * A resolver whose answers come from one built later. UI main builds its platform services before the settings are
 * read, so they are handed this, and it is pointed at the real resolver as soon as there is one.
 */
export class DeferredProgramResolver implements IExternalProgramResolver {
  private target: IExternalProgramResolver = NO_PROGRAMS;

  attach(target: IExternalProgramResolver): void {
    this.target = target;
  }

  resolve(id: string): ProgramResolution {
    return this.target.resolve(id);
  }

  searchSkips(): DetectionSkips {
    return this.target.searchSkips();
  }
}

/** A program that was needed was not set or no longer exists. The caller degrades as it does when the program is absent. */
export class ProgramUnavailableError extends Error {
  constructor(
    readonly id: string,
    readonly problem: Exclude<ProgramResolution, { kind: 'ok' }>,
  ) {
    super(problem.kind === 'missing' ? `${id} no longer exists at ${problem.path}` : `${id} is not set`);
    this.name = 'ProgramUnavailableError';
  }
}

/** For a call site that cannot continue without the program: `resolved.path`, or a {@link ProgramUnavailableError}. */
export function requireProgram(programs: IExternalProgramResolver, id: string): { readonly path: string } {
  const resolved = programs.resolve(id);
  if (resolved.kind !== 'ok') throw new ProgramUnavailableError(id, resolved);
  return resolved;
}
