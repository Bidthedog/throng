/**
 * 082 FR-166 — what the External programs row's standard Reset and Revert do.
 *
 * The row has no control of its own for "show the program dialog at the next start"; the flag is what its Reset and
 * Revert act on, as every other row's act on its value:
 *
 * - **Reset** sets the flag (what FR-014l's button did). Enabled only while it is not set.
 * - **Revert** puts the flag back to what it was when Preferences opened. Enabled only while it differs from that.
 *
 * Neither touches a stored path or a denial: those are the dialog's to edit, and a row-wide Reset that wiped them was the
 * inconsistency the maintainer found (it restored the shipped, empty paths, while Revert restored only the paths and
 * neither said anything about the flag).
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export interface ProgramsStartFlag {
  /** Whether the dialog will show at the next start; `null` until main has said. */
  shows: boolean | null;
  /** The value when this window first heard it (Preferences opening); `null` until then. */
  atEntry: boolean | null;
  /** The props the shared row controls take for this row. */
  rowActions: { overridden: boolean; changed: boolean; onReset: () => void; onRevert: () => void };
}

export function useProgramsStartFlag(): ProgramsStartFlag {
  const bridge = window.throng?.externalPrograms;
  const [shows, setShows] = useState<boolean | null>(null);
  const entry = useRef<boolean | null>(null);
  const [atEntry, setAtEntry] = useState<boolean | null>(null);
  useEffect(() => {
    if (!bridge) return undefined;
    let live = true;
    const load = (): void => {
      void bridge.state().then((s) => {
        if (!live) return;
        if (entry.current === null) {
          entry.current = s.showsAtStartup;
          setAtEntry(s.showsAtStartup);
        }
        setShows(s.showsAtStartup);
      });
    };
    load();
    const off = bridge.onChanged(load);
    return () => {
      live = false;
      off();
    };
  }, [bridge]);
  const set = useCallback((show: boolean) => void bridge?.setShowAtStart?.(show), [bridge]);
  return {
    shows,
    atEntry,
    rowActions: {
      overridden: shows === false,
      changed: shows !== null && atEntry !== null && shows !== atEntry,
      onReset: () => set(true),
      onRevert: () => {
        if (atEntry !== null) set(atEntry);
      },
    },
  };
}
