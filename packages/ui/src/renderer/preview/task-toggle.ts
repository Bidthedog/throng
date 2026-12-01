/**
 * 054 US2 — ticking a task-list checkbox in a preview (FR-020 – FR-028, research R4,
 * contracts/preview-ipc-054.md).
 *
 * The renderer half: what the body reads off the checkbox and the source, the call to main, and the one
 * notice a refusal raises. Main locates the marker and applies the edit; the preview never writes a file.
 * A success needs nothing here — main's content relay re-renders the preview, and the body's update path
 * keeps the scroll position (FR-026).
 */
import {
  refusalMessage,
  taskItemText,
  taskOccurrence,
  type EncodingId,
  type TaskToggleRefusal,
  type TaskToggleRequest,
  type TaskToggleResponse,
} from '@throng/core';
import { failureWording, isTextRefusal } from '../find-in-files/commit-replace.js';

export type { TaskToggleRefusal, TaskToggleRequest, TaskToggleResponse };

/** What a body reports when the reader asks for a toggle; the chrome adds the panel and the file. */
export type TaskToggle = Pick<TaskToggleRequest, 'line' | 'expectChecked' | 'itemText' | 'occurrence'>;

/** The attribute the pipeline puts on a task box, and the sanitiser keeps only on its own (R4). */
export const TASK_LINE_ATTRIBUTE = 'data-task-line';

/** The task box `target` is, when it is one the pipeline drew — `null` for anything else. */
export function taskBoxOf(target: EventTarget | null): HTMLInputElement | null {
  if (!(target instanceof HTMLInputElement) || target.type !== 'checkbox' || target.disabled) return null;
  const line = target.getAttribute(TASK_LINE_ATTRIBUTE);
  return line !== null && /^\d+$/.test(line) ? target : null;
}

/**
 * The toggle a task box asks for, against `source` — the text the body DREW, so the line is the one the
 * reader saw. The expected state is the box's rendered `checked` attribute, not its live property: during a
 * click the engine has already flipped the property before any handler runs.
 */
export function taskToggleFor(box: HTMLInputElement, source: string): TaskToggle {
  const line = Number(box.getAttribute(TASK_LINE_ATTRIBUTE));
  const sourceLine = source.split(/\r\n|\n|\r/)[line] ?? '';
  // Core's grammar — the one main relocates by — so the fingerprint cannot drift from it.
  const itemText = taskItemText(sourceLine) ?? (box.parentElement?.textContent ?? '').trim();
  // FR-027 — which of several identical items this is, counted in the text the reader saw.
  // 082 FR-067: the drawn lines are the boxes the preview's own parse drew, read off the page.
  const scope = box.closest('[data-testid^="preview-"]') ?? box.ownerDocument.body;
  const drawnLines = new Set([...scope.querySelectorAll(`input[${TASK_LINE_ATTRIBUTE}]`)].map((b) => Number(b.getAttribute(TASK_LINE_ATTRIBUTE))));
  const occurrence = taskOccurrence(source, line, itemText, drawnLines);
  return { line, expectChecked: box.defaultChecked, itemText, ...(occurrence !== undefined ? { occurrence } : {}) };
}

/** The test id of a preview's one task notice (FR-028: one notice, on the preview). */
export function taskNoticeTestId(panelId: string): string {
  return `preview-task-notice-${panelId}`;
}

/** The heading's action: `Couldn't change the task in {panel}`. */
export const TASK_NOTICE_ACTION = 'change the task in';

/**
 * What a refusal says (030 FR-040: never a raw reason). The file-level reasons are the replace path's own
 * wording — one condition, one sentence. `encoding` is the file's, where the refusal carries it, so a file
 * that does not decode is named in the encoding it was read as (059 review R2).
 */
export function taskNoticeMessage(reason: TaskToggleRefusal, encoding?: EncodingId): string {
  switch (reason) {
    case 'not-found':
    case 'ambiguous':
    case 'changed':
      return 'The task is no longer where the preview shows it — the file changed. Try again once the preview updates.';
    default: {
      // 059 FR-053 — a file refused for what it IS: core's one sentence, the one every surface says.
      if (isTextRefusal(reason)) return `${refusalMessage(reason, encoding)} The file was left unchanged.`;
      const why = failureWording(reason, encoding);
      return `${why.charAt(0).toUpperCase()}${why.slice(1)}, so the file was left unchanged.`;
    }
  }
}
