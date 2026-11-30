import { useSyncExternalStore } from 'react';
import type { EditorLinkAt } from './link-decorations.js';
import { linkFirstReadingByName } from '../links/path-by-name.js';

/**
 * 045 FR-167 (round four) — the link under the pointer in an EDITOR, keyed by panelId.
 *
 * Module-level rather than component state, on the same precedent as `caret-store.ts` and
 * `document-metrics-store.ts`: the CodeMirror view's handlers live in `use-editor.ts`'s mount effect,
 * not in the component that draws the link popup, so a shared store carries what the pointer is over.
 * Set from `use-editor.ts`'s own `mousemove`/`mouseleave` `domEventHandlers` (installed beside the
 * existing link pointer handlers), read by `editor-panel.tsx` for its link popup (#755,
 * `link-target-popover.tsx`).
 *
 * A second map holds the link the keyboard caret sits in, the popup's keyboard-focus source (#755). It is the
 * link the Open Link chord would follow (FR-044: one empty caret inside a link). `use-editor.ts`'s update
 * listener sets it while the editor has focus and the caret last moved by keyboard, not by the pointer.
 */
const hovered = new Map<string, EditorLinkAt | null>();
const atCaret = new Map<string, EditorLinkAt | null>();
const listeners = new Map<string, Set<() => void>>();

function notify(panelId: string): void {
  for (const listener of listeners.get(panelId) ?? []) listener();
}

function setHit(map: Map<string, EditorLinkAt | null>, panelId: string, hit: EditorLinkAt | null): void {
  const current = map.get(panelId) ?? null;
  if (current === hit) return;
  if (current !== null && hit !== null && sameHit(current, hit)) return;
  map.set(panelId, hit);
  notify(panelId);
}

/** Set by the mount effect on every pointer move; `null` on leave. A no-op when nothing changed. */
export function setEditorHoveredLink(panelId: string, hit: EditorLinkAt | null): void {
  setHit(hovered, panelId, hit);
}

/** Set by the mount effect when the caret, the text or the focus changes; `null` off a link. */
export function setEditorCaretLink(panelId: string, hit: EditorLinkAt | null): void {
  setHit(atCaret, panelId, hit);
}

function subscribe(panelId: string): (listener: () => void) => () => void {
  return (listener) => {
    let set = listeners.get(panelId);
    if (set === undefined) {
      set = new Set();
      listeners.set(panelId, set);
    }
    set.add(listener);
    return () => {
      set!.delete(listener);
      if (set!.size === 0) listeners.delete(panelId);
    };
  };
}

/** This panel's link at the keyboard caret, live. `null` off a link, without focus, or after a pointer placed the caret. */
export function useEditorCaretLink(panelId: string): EditorLinkAt | null {
  return useSyncExternalStore(subscribe(panelId), () => atCaret.get(panelId) ?? null, () => null);
}

function sameHit(a: EditorLinkAt, b: EditorLinkAt): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'web' && b.kind === 'web') return a.uri === b.uri && a.from === b.from && a.to === b.to;
  return a.kind === 'file' && b.kind === 'file' && a.from === b.from && a.to === b.to;
}

/** This panel's hovered link, live. `null` while nothing is hovered, or before the first move. */
export function useEditorHoveredLink(panelId: string): EditorLinkAt | null {
  return useSyncExternalStore(subscribe(panelId), () => hovered.get(panelId) ?? null, () => null);
}

/** A panel closing, or its document changing, takes both entries with it. */
export function clearEditorHoveredLink(panelId: string): void {
  if (!hovered.has(panelId) && !atCaret.has(panelId)) return;
  hovered.delete(panelId);
  atCaret.delete(panelId);
  notify(panelId);
}

/**
 * The hovered link's full target as the panel's link popup shows it (#755; 045 FR-167, FR-167a), or `null`.
 *
 * Read by name exactly as the tooltip and the hint are (`linkFirstReadingByName`): a drive form as the drive it
 * names (FR-176), a relative path against the document's own folder, the text as written where there is nothing
 * to read it against. A web link shows its own URI.
 *
 * The base is the HIT's own `request.baseDirectory` (review round four, editor L1), never the panel's current
 * file: a Ctrl+click that loads another file into the same panel leaves the pointer still, so the hit survives
 * the swap, and re-rooting it against the new file named a path that never existed. `use-editor.ts` clears the
 * hit on that swap as well.
 */
export function editorLinkTargetText(hit: EditorLinkAt | null, projectRoot: string | null): string | null {
  if (hit === null) return null;
  if (hit.kind === 'web') return hit.uri;
  return (
    linkFirstReadingByName({ text: hit.request.text, baseDirectory: hit.request.baseDirectory, projectRoot }) +
    (hit.positionText ?? '') // FR-188g
  );
}

/** This panel's hovered link's target text, live (see {@link editorLinkTargetText}). */
export function useEditorLinkTarget(panelId: string, projectRoot: string | null): string | null {
  return editorLinkTargetText(useEditorHoveredLink(panelId), projectRoot);
}

/** The target text of the link at this panel's keyboard caret, live (see {@link editorLinkTargetText}). */
export function useEditorCaretLinkTarget(panelId: string, projectRoot: string | null): string | null {
  return editorLinkTargetText(useEditorCaretLink(panelId), projectRoot);
}
