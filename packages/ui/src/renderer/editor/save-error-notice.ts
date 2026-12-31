/**
 * The notice of a save that failed: raised by an editor panel and by a CSV Preview Editor, whose saves are the same
 * document's. A visible message, not a silent no-op — the text stays unsaved.
 */
import { showEditorNotice } from './editor-notice-store.js';

/** What main answered to a save that failed, as either panel's bridge call types it. */
export interface FailedSave {
  reason: string;
  error: string;
  /** The file now holds only part of the text. */
  partWritten?: true;
}

export function reportSaveError(failed: FailedSave, ownerKind: 'project' | 'subworkspace'): void {
  showEditorNotice({ title: 'File not saved', message: saveErrorMessage(failed, ownerKind) });
}

function saveErrorMessage({ reason, error, partWritten }: FailedSave, ownerKind: 'project' | 'subworkspace'): string {
  switch (reason) {
    case 'out-of-tree':
      return ownerKind === 'subworkspace'
        ? 'That location is inside an open project, and this editor belongs to a sub-workspace, so the file was not saved. Choose a location outside your projects.'
        : 'That location is outside this editor’s project, so the file was not saved. Choose a location within the project.';
    case 'no-location':
      return 'The file has no location yet, so it was not saved. Choose where to save it.';
    // Main words these two for the user. An editor panel has a notice of its own for each and never asks for them here.
    case 'replaced':
    case 'unrepresentable':
      return error;
    default:
      return partWritten
        ? 'The save stopped before all of your text was written. The file now holds only part of it. This editor still has all of it: save again, or save it somewhere else, before you close it.'
        : 'Save failed — the file may be missing, locked, or read-only.';
  }
}
