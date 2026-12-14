import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { BusyGlyph } from './busy-glyph.js';
import './pending-action.css';

/**
 * #860 — a user action that waits on the daemon shows that it is waiting, on the thing it is about.
 *
 * A click that writes through the daemon normally answers in milliseconds. When the daemon is slow, UI main sends a
 * safe call once more before it reports anything, so the wait can run to two call budgets; without a mark the click
 * looks ignored and the user clicks again. One helper for every such action: {@link trackPending} wraps the wait
 * under a key naming the component (`category:<id>`, `project:<id>`), and {@link PendingOverlay} inside that
 * component draws the spinner over it while the key is pending. The overlay is positioned over its host and takes no
 * space, so nothing in the host moves when it appears or goes.
 */

/** How long a wait runs before its spinner appears, so a prompt answer never flashes one. */
export const PENDING_SHOW_DELAY_MS = 200;

const counts = new Map<string, number>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Runs `work` with `key` marked pending until it settles, however it settles. Overlapping waits on one key nest. */
export async function trackPending<T>(key: string, work: () => Promise<T>): Promise<T> {
  counts.set(key, (counts.get(key) ?? 0) + 1);
  emit();
  try {
    return await work();
  } finally {
    const left = (counts.get(key) ?? 1) - 1;
    if (left > 0) counts.set(key, left);
    else counts.delete(key);
    emit();
  }
}

/** Whether an action on `key` is waiting now. */
export function isPending(key: string): boolean {
  return counts.has(key);
}

/** Whether an action on `key` is waiting, re-rendering as that changes. */
export function usePending(key: string): boolean {
  return useSyncExternalStore(subscribe, () => counts.has(key));
}

/**
 * The spinner over a component while an action on it waits on the daemon. Place it as a direct child of the
 * component's own element; it shows after {@link PENDING_SHOW_DELAY_MS} and covers that element without resizing it.
 */
export function PendingOverlay({ pendingKey, label }: { pendingKey: string; label: string }): ReactElement | null {
  const pending = usePending(pendingKey);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!pending) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => setShown(true), PENDING_SHOW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [pending]);
  if (!pending || !shown) return null;
  return (
    <span className="throng-pending-overlay" role="status" aria-label={label} data-testid={`pending-${pendingKey}`}>
      <BusyGlyph />
    </span>
  );
}
