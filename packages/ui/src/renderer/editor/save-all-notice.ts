/**
 * 082 FR-108 — Save All names every editor in its scope that it left unsaved, in one notice.
 *
 * The notice names the editors as its subject, which the log writer tokenises, and carries no file name in its
 * message. It is raised once per Save All; a repeat flashes it (one condition, one notice).
 */
import { useCallback, useRef } from 'react';
import { useNotifyOptional } from '../common/notification.js';
import type { SaveAllLeftover } from './editor-save-all.js';

/** The testId of the notice. */
export const SAVE_ALL_UNSAVED_TEST_ID = 'save-all-unsaved';

/** The sentence that says what was left, for the names it holds. */
export function saveAllMessage(leftover: SaveAllLeftover): string {
  const parts: string[] = [];
  if (leftover.failed.length > 0) parts.push('Save All could not save these editors.');
  const damaged = leftover.failed.filter((f) => f.partWritten).length;
  if (damaged > 0) {
    parts.push(
      `${damaged === leftover.failed.length ? 'Their files now hold' : 'Some of their files now hold'} only part of the text. The editors still have all of it: save again, or save it somewhere else, before you close them.`,
    );
  }
  if (leftover.unpathed.length > 0) parts.push('Editors with no file yet were left unsaved. Save each one on its own to choose where it goes.');
  return parts.join(' ');
}

/** Report what Save All left unsaved; stable across renders, so it can sit in an effect's closure. */
export function useSaveAllNotice(): (leftover: SaveAllLeftover) => void {
  const notifier = useNotifyOptional();
  const latest = useRef(notifier);
  latest.current = notifier;
  return useCallback((leftover: SaveAllLeftover) => {
    const names = [...leftover.failed.map((f) => f.name), ...leftover.unpathed];
    latest.current?.notify({
      severity: 'error',
      subject: { kind: 'file', name: names.join(', ') },
      action: 'save all',
      message: saveAllMessage(leftover),
      testId: SAVE_ALL_UNSAVED_TEST_ID,
    });
  }, []);
}
