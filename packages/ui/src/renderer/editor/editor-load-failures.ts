/**
 * 082 FR-068 — which editor panels' loads failed or were refused, for the one thing that waits on a load: Open in Editor
 * holds its join until the placed editor's document is registered, and a load that will never register must release it.
 *
 * A tiny module store, the idiom of `refusal-store.ts`: the editor hook records, the preview route reads.
 */
const failed = new Set<string>();

/** The panel's load was refused or failed (unreadable, binary, too large, not decodable, missing). */
export function markEditorLoadFailed(panelId: string): void {
  failed.add(panelId);
}

/** The panel's load succeeded, so an earlier failure no longer describes it. */
export function clearEditorLoadFailed(panelId: string): void {
  failed.delete(panelId);
}

export function editorLoadFailed(panelId: string): boolean {
  return failed.has(panelId);
}
