/**
 * 082 FR-013, US24 — what a refused drag to the OS says. One condition, one notice: the sentence names the state that
 * stopped the drag, never what the user may not do.
 */
export interface RefusedOsDrag {
  readonly outside?: string;
  readonly unresolved?: string;
  readonly refused?: 'root' | 'noProject';
}

/** The sentence for a refused drag, or `null` when the answer is not a refusal this reports. */
export function osDragRefusalMessage(outcome: RefusedOsDrag | undefined): string | null {
  if (outcome === undefined) return null;
  if (outcome.outside !== undefined) return `${outcome.outside} lies outside this project, so nothing was dragged.`;
  if (outcome.unresolved !== undefined) return `${outcome.unresolved} could not be found, so nothing was dragged.`;
  if (outcome.refused === 'root') return 'That is the project folder itself, so nothing was dragged.';
  if (outcome.refused === 'noProject') return 'No project is open, so nothing was dragged.';
  return null;
}
