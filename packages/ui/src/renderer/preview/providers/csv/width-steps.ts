/**
 * 082 FR-066 — a stored column width stays with its column through insert, delete and undo or redo of either.
 *
 * Widths are stored by column index, so a structural edit has to move them with their columns. Insert and delete are a
 * pure re-index of the map. Undo and redo are the document's own (main's authority replays the edit), so the grid is
 * not told which step it replayed: it is told the text the file holds afterwards. Each structural edit therefore
 * records the file's text before and after it with the widths on either side, and when the file's text next equals one
 * of them, the widths on that side come back. A text no step holds changes no width.
 */

import { textFingerprint } from '@throng/core';

export type Widths = Readonly<Record<number, number>>;

export type WidthOp = { kind: 'insert'; at: number; count: number } | { kind: 'delete'; from: number; count: number };

/** The widths after `op`: a new column has none (the default shows), and every width right of the edit moves with its column. */
export function reindexWidths(widths: Widths, op: WidthOp): Widths {
  const out: Record<number, number> = {};
  for (const [key, width] of Object.entries(widths)) {
    const col = Number(key);
    if (op.kind === 'insert') {
      out[col >= op.at ? col + op.count : col] = width;
    } else if (col < op.from) {
      out[col] = width;
    } else if (col >= op.from + op.count) {
      out[col - op.count] = width;
    }
  }
  return out;
}

/** A cheap identity for a document's text: its length and a hash of every character, so large texts are not kept. */
export const fingerprint = textFingerprint;

interface Step {
  before: string;
  after: string | null;
  widthsBefore: Widths;
  widthsAfter: Widths;
}

const MAX_STEPS = 100;

const sameWidths = (a: Widths, b: Widths): boolean => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[Number(k)] === b[Number(k)]);
};

export class WidthSteps {
  private steps: Step[] = [];

  /** A structural edit is about to change the file from `textBefore`. */
  record(textBefore: string, op: WidthOp, widthsBefore: Widths): Widths {
    const widthsAfter = reindexWidths(widthsBefore, op);
    this.steps.push({ before: fingerprint(textBefore), after: null, widthsBefore, widthsAfter });
    if (this.steps.length > MAX_STEPS) this.steps.shift();
    return widthsAfter;
  }

  /**
   * The file now holds `text`. Returns the widths that go with it when that is a text a step recorded and the widths now
   * are not already its own, else `null`.
   */
  observe(text: string, current: Widths): Widths | null {
    const now = fingerprint(text);
    const open = this.steps.find((s) => s.after === null && s.before !== now);
    if (open !== undefined) open.after = now;
    // Newest first: the step that most recently produced this text decides.
    for (let i = this.steps.length - 1; i >= 0; i--) {
      const step = this.steps[i] as Step;
      if (step.after === null) continue;
      if (step.after === now && !sameWidths(current, step.widthsAfter)) return step.widthsAfter;
      if (step.before === now && !sameWidths(current, step.widthsBefore)) return step.widthsBefore;
    }
    return null;
  }

  /** A step whose edit changed nothing, or was refused, leaves no record. */
  discard(textBefore: string): void {
    const before = fingerprint(textBefore);
    const at = this.steps.findLastIndex((s) => s.before === before && s.after === null);
    if (at >= 0) this.steps.splice(at, 1);
  }
}
