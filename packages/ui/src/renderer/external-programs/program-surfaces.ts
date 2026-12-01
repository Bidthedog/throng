/**
 * Which external programs each user-reachable feature needs (082 FR-014b1), so a surface can ask "why is this
 * unavailable" with the one lookup. The catalogue names what fails without a program; this names where the user meets it.
 */
import { shellProgramId } from '@throng/core';
import type { ProgramProblem } from '@throng/ipc-contract';
import { firstProgramReason } from './program-notice.js';

type Os = 'windows' | 'linux' | 'macos';

/** A feature a program-dependent control stands for. */
export type ProgramSurface =
  | { readonly kind: 'osExplorer' }
  | { readonly kind: 'osDefaultProgram' }
  | { readonly kind: 'flavour'; readonly id: string }
  | { readonly kind: 'fileDetails' }
  | { readonly kind: 'installCommand' }
  | { readonly kind: 'recycleBinRestore' }
  | { readonly kind: 'ignoredFading' };

/** The catalogue ids a surface needs on `os`. Empty when the host does not use a program for it. */
export function programIdsFor(surface: ProgramSurface, os: Os): readonly string[] {
  switch (surface.kind) {
    case 'osExplorer':
      return os === 'windows' ? ['explorer'] : [];
    case 'osDefaultProgram':
      return os === 'windows' ? ['rundll32'] : [];
    case 'flavour':
      return [shellProgramId(surface.id)];
    case 'fileDetails':
      return os === 'macos' ? ['stat', 'id', 'dscacheutil'] : [];
    case 'installCommand':
      return os === 'macos' ? ['osascript'] : [];
    case 'recycleBinRestore':
      return os === 'windows' ? ['powershell'] : [];
    case 'ignoredFading':
      return os === 'macos' ? ['git', 'xcodeSelect'] : ['git'];
  }
}

/** The program that makes `surface` unavailable, for the card's cog to open the dialog at; `undefined` when none does. */
export function surfaceProgramId(unavailable: readonly ProgramProblem[], surface: ProgramSurface, os: Os): string | undefined {
  const ids = programIdsFor(surface, os);
  return unavailable.find((p) => ids.includes(p.id))?.id;
}

/** Why `surface` is unavailable, or `null` when its programs work. */
export function surfaceReason(unavailable: readonly ProgramProblem[], surface: ProgramSurface, os: Os): string | null {
  return firstProgramReason(unavailable, programIdsFor(surface, os));
}
