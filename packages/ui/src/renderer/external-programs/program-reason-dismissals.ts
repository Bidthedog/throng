import { useSyncExternalStore } from 'react';

/**
 * Which "feature off because a program is not set, missing or denied" cards the user has dismissed (082 FR-014t).
 *
 * Kept in renderer memory, so a card stays away until the next start. A dismissal is keyed by the surface and by the
 * reason it showed: the reason names the program and its state (not set, missing at a path, denied), so a change to that
 * program's stored value or denial is a different reason and the card comes back.
 */
const dismissed = new Set<string>();
const listeners = new Set<() => void>();

const keyOf = (surface: string, reason: string): string => `${surface}\u0000${reason}`;

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function dismissProgramReason(surface: string, reason: string): void {
  dismissed.add(keyOf(surface, reason));
  for (const listener of [...listeners]) listener();
}

/** Whether this surface's reason is dismissed now. */
export function useProgramReasonDismissed(surface: string, reason: string | null): boolean {
  return useSyncExternalStore(subscribe, () => reason !== null && dismissed.has(keyOf(surface, reason)));
}

export function resetProgramReasonDismissalsForTests(): void {
  dismissed.clear();
  for (const listener of [...listeners]) listener();
}
