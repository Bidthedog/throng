/**
 * 082 FR-184 — "open this file as a new file" for a preview that already shows it.
 *
 * Opening the file a PDF preview already shows (a click in the explorer) moves nothing in main: the preview is only brought
 * forward. The reader's place is then still the old one, but the request is an open, and an open lands at the top. This asks
 * that preview's body to go there. A body that keeps no place of its own never subscribes.
 */
import { useEffect, useRef } from 'react';

const listeners = new Map<string, Set<() => void>>();

/** Asks the preview in `panelId` to show its file from the top. */
export function requestPlaceReset(panelId: string): void {
  for (const l of listeners.get(panelId) ?? []) l();
}

/** Runs `onReset` whenever a reset is asked of `panelId`. */
export function usePlaceReset(panelId: string, onReset: () => void): void {
  const latest = useRef(onReset);
  latest.current = onReset;
  useEffect(() => {
    const set = listeners.get(panelId) ?? new Set<() => void>();
    const listener = (): void => latest.current();
    set.add(listener);
    listeners.set(panelId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) listeners.delete(panelId);
    };
  }, [panelId]);
}
