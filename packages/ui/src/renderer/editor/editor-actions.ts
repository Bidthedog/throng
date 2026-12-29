/**
 * Per-panel editor action registry (006). An editor view registers its imperative
 * actions (save, get current text, focus) here so the app-level keybinding handler
 * (Ctrl+S / Ctrl+Shift+S, gated on the active pane) can drive the active editor
 * without prop-drilling. Non-reactive by design — actions are stable callbacks.
 */
import type { EncodingId } from '@throng/core';

/** A history step's intent on `throng:editor:load` — the entry's index and the file it names. */
export interface EditorLoadNavigation {
  kind: 'history';
  index: number;
  filePath: string;
}

export interface EditorActions {
  /** Save this document (Ctrl+S). Resolves true on a successful write. */
  save: () => Promise<boolean>;
  /** Save As — always prompt for a new location, even if already pathed (FR-084). */
  saveAs: () => Promise<boolean>;
  /**
   * What "Save" means when closing: Save, or — for an editor whose file moved to another project, where
   * Save is unavailable — Save As (050 FR-036). Resolves true when the work is safe to let go.
   */
  saveForClose: () => Promise<boolean>;
  /** Whether this document currently has unsaved changes. */
  isDirty: () => boolean;
  /**
   * Load a file into this editor, replacing its current document (open-from-tree).
   *
   * 044 US7 — `navigation` makes the load a step through this panel's history (Back / Forward): main moves
   * the position instead of recording a new entry (contracts/navigation-history.md §3). Only
   * `openIntoEditorPanel` passes it.
   */
  openFile: (absPath: string, opts?: { navigation?: EditorLoadNavigation }) => Promise<void>;
  /** Discard all unsaved changes, restoring the loaded/last-saved content (FR-075). */
  revert: () => void;
  /**
   * Re-READ the file from disk, replacing the document with what is there now (027 / #161, FR-013).
   *
   * Not a rename of {@link revert} and not a synonym for it: revert restores throng's cached belief
   * about the file and refuses when the file is gone, which is precisely the case this one exists
   * to handle. Resolves false when the path still cannot be read.
   */
  reloadFromDisk: () => Promise<boolean>;
  /**
   * 059 FR-055 — Change Encoding: the document takes this encoding and BOM, dirty and as one undo step,
   * writing nothing; the next ordinary save writes it. Choosing the current one is a no-op. Resolves whether
   * the document changed.
   */
  changeEncoding?: (encoding: EncodingId, hasBom: boolean) => Promise<boolean>;
  /**
   * 059 FR-024 … FR-026 — re-read the file in a chosen encoding. Asks first on a dirty document (discard or
   * cancel). Resolves true when the document was replaced.
   */
  reopenWithEncoding?: (encoding: EncodingId) => Promise<boolean>;
  /** 059 FR-035, FR-057 — convert every line ending to `target`, as one undoable step. */
  convertLineEndings?: (target: 'lf' | 'cr' | 'crlf') => Promise<void>;
  /** 059 FR-061 — a line break with this ending at each caret, as an ordinary undoable edit. */
  insertLineBreak?: (ending: 'lf' | 'cr' | 'crlf') => Promise<void>;
  /** 059 FR-059 — flip this PANEL's View Whitespace (per panel, persisted with it). */
  toggleWhitespace?: () => void;
}

const registry = new Map<string, EditorActions>();
/** Callers waiting for a panel's editor to be there. */
const awaited = new Map<string, Set<() => void>>();

export function registerEditorActions(panelId: string, actions: EditorActions): void {
  registry.set(panelId, actions);
  for (const heard of [...(awaited.get(panelId) ?? [])]) heard();
}

/** Resolves once `panelId` has a live editor, or after `boundMs` without one. */
export function editorRegistered(panelId: string, boundMs: number): Promise<void> {
  if (registry.has(panelId)) return Promise.resolve();
  return new Promise((resolve) => {
    const waiting = awaited.get(panelId) ?? new Set();
    awaited.set(panelId, waiting);
    const done = (): void => {
      clearTimeout(timer);
      waiting.delete(done);
      if (waiting.size === 0) awaited.delete(panelId);
      resolve();
    };
    const timer = setTimeout(done, boundMs);
    waiting.add(done);
  });
}

export function unregisterEditorActions(panelId: string): void {
  registry.delete(panelId);
}

export function getEditorActions(panelId: string): EditorActions | undefined {
  return registry.get(panelId);
}

/** Is this Panel a live editor (has registered actions)? */
export function isEditorPanel(panelId: string): boolean {
  return registry.has(panelId);
}
