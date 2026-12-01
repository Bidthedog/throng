/**
 * 082 FR-178, FR-179 — the renderer's copy of the per-user remembered views, and the one place a preview panel records one.
 *
 * The file lives in main (`remembered-views-store.ts`); the first use here loads it, and a change is recorded in this copy at
 * once and written back after a short pause, so a run of zoom steps is one write. A preview panel opens from the copy; it is
 * never pushed into a panel that is already open, because nothing reads it after that panel's first view was chosen.
 *
 * Only a PANEL records or reads: an inline preview (a picture or diagram inside a Markdown preview) never calls in here.
 */
import { useSyncExternalStore } from 'react';
import { logCaught, remembersView, type RememberedView, type RememberedViews } from '@throng/core';

const WRITE_PAUSE_MS = 400;

let views: RememberedViews = {};
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const pending = new Map<string, ReturnType<typeof setTimeout>>();

const emit = (): void => {
  for (const l of listeners) l();
};

/** Reads the file once. Resolves when the copy is ready (also when there is no bridge, as in a bare component). */
export function loadRememberedViews(): Promise<void> {
  if (loaded) return Promise.resolve();
  loading ??= (async () => {
    try {
      const read = await window.throng?.previewViews?.get();
      // A change recorded while the read was in flight stays ahead of what the file said.
      views = { ...(read ?? {}), ...views };
    } catch (error) {
      // Nothing remembered is a working state: previews open at their shipped views. The failure is still recorded.
      logCaught('remembered-views: read the remembered views', error);
    }
    loaded = true;
    emit();
  })();
  return loading;
}

/** Whether the copy has been read. A panel seeds its first view only after it has. */
export function useRememberedViewsLoaded(): boolean {
  void loadRememberedViews();
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => loaded,
    () => loaded,
  );
}

/** The view last recorded for a preview type, or `undefined`. */
export function rememberedViewOf(providerId: string): RememberedView | undefined {
  return remembersView(providerId) ? views[providerId] : undefined;
}

/**
 * Records fields of a type's view: the fields given replace the same fields already remembered, the rest stay. Written to main
 * after a pause.
 */
export function recordRememberedView(providerId: string, patch: RememberedView): void {
  if (!remembersView(providerId)) return;
  const next: RememberedView = { ...(views[providerId] ?? {}), ...patch };
  // A fit has no scale to keep, and a scale has no fit: the latest choice stands alone.
  if (patch.fit === true) delete next.scale;
  if (patch.scale !== undefined && patch.fit === undefined) delete next.fit;
  views = { ...views, [providerId]: next };
  emit();
  const timer = pending.get(providerId);
  if (timer !== undefined) clearTimeout(timer);
  pending.set(
    providerId,
    setTimeout(() => {
      pending.delete(providerId);
      const latest = views[providerId];
      if (latest) void window.throng?.previewViews?.set(providerId, latest)?.catch?.((error: unknown) => logCaught('remembered-views: write the remembered view', error));
    }, WRITE_PAUSE_MS),
  );
}

/**
 * The view a panel chose for itself, kept for the life of the window, so a body that remounts (a tab hidden and shown again)
 * comes back to its own view, never to whatever was remembered since.
 */
const own = new Map<string, RememberedView>();
export const panelOwnView = (key: string): RememberedView | undefined => own.get(key);
export const setPanelOwnView = (key: string, view: RememberedView): void => {
  own.set(key, view);
};

/** Test seam: forgets everything, as a fresh window would. */
export function resetRememberedViewsForTest(): void {
  for (const t of pending.values()) clearTimeout(t);
  pending.clear();
  views = {};
  loaded = false;
  loading = null;
  own.clear();
  emit();
}
