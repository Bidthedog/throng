/**
 * The one notice a JSON preferences document raises about itself.
 *
 * ══ WHY IT IS ITS OWN COMPONENT (034 FR-045) ══
 *
 * Extracted from `JsonTab`, which owns a CodeMirror instance, a file watcher, the config store and
 * IPC. So "does the notice name the offending value and what it accepts?" and "are both escapes
 * offered from the moment it appears?" were being asked by launching Electron, opening the
 * preferences window, switching to JSON mode and typing an out-of-range number into a real editor.
 * Both are questions about a list and three buttons. See
 * `packages/ui/tests/component/preferences-json-notice.test.ts`.
 *
 * Everything here is props: the host decides when a document is invalid, what is wrong with it, and
 * what discarding or closing means. In particular `onDiscardAndClose` is a callback rather than an
 * inline `window.throng?.window?.close?.()`, which is what kept the IPC in the host where it belongs
 * and let this render in jsdom.
 *
 * ══ WHY ONE COMPONENT FOR TWO MESSAGES ══
 *
 * The standing FR-017 explanation and the invalidity notice are ALTERNATIVES occupying one slot, and
 * that is a decision, not an accident: while a document is invalid the user has a more urgent thing
 * to read, and stacking both would push the editor down for no gain. Splitting them into two
 * components would have let a later change show both without anyone noticing they had — so the
 * either/or is the component's shape rather than a condition at the call site.
 *
 * The invalidity half is also 032's worked example ("One condition, one notice"): there is no toast
 * and no second strip, and it says what is WRONG rather than what the user may not do — because
 * Discard means they always may.
 *
 * ══ DRAWN BY THE SHARED BANNER (#779) ══
 *
 * Both halves are a `PanelFailureBanner`, so they look, sit and behave like every other inline notice:
 * first in the tab, above the editor, with the decisions as the banner's own buttons. The problems are
 * the banner's note, one per line; the tab's stylesheet keeps those lines apart and caps their height.
 */
import { type ReactElement } from 'react';
import { formatSettingsProblem, type SettingsProblem } from '@throng/core';
import { PanelFailureBanner } from '../common/panel-failure-banner.js';

/**
 * One thing wrong with the buffer.
 *
 * A union rather than a single shape, because the two cases carry genuinely different information: a
 * bad VALUE has a setting behind it — a label, a key, a permitted set — while a document that will
 * not parse at all has only the parser's sentence. Flattening them would mean inventing a key for
 * the second, and a notice that names a setting which is not the problem is worse than one that
 * names nothing.
 *
 * Declared HERE rather than in `json-tab.tsx`, which builds these: the type describes what the
 * notice draws, and putting it in the producer would make the two modules import each other.
 */
export type JsonProblem =
  | { kind: 'setting'; problem: SettingsProblem }
  | { kind: 'document'; text: string };

/** The banners' panel id: the JSON tab is one surface per window, so one stable id serves. */
export const JSON_TAB_BANNER_ID = 'prefs-json';

/** The heading of the invalidity notice, shown and copied alike. */
const INVALID_HEADLINE = 'This document is not valid:';

/**
 * One problem as one line: the label quoted and the key beside it, so the line reads the way the row
 * does in the form, then what the value must be and what was found. Rendered and copied alike.
 */
function problemLine(p: JsonProblem): string {
  return p.kind === 'setting' ? formatSettingsProblem(p.problem) : p.text;
}

export interface JsonDocumentNoticeProps {
  /** The problems found in the buffer. Empty means the document is valid. */
  problems: readonly JsonProblem[];
  /** The document's file name, named in the standing explanation and the notice's subject. */
  fileName: string;
  /**
   * How many times an exit has been refused. Each increase flashes the notice in place, so a second
   * attempt to leave is answered visibly without remounting the buttons a keyboard user is on.
   */
  refusals: number;
  onDiscard: () => void;
  onDiscardAndClose: () => void;
}

export function JsonDocumentNotice({
  problems,
  fileName,
  refusals,
  onDiscard,
  onDiscardAndClose,
}: JsonDocumentNoticeProps): ReactElement {
  const subject = { kind: 'file', name: fileName } as const;

  if (problems.length === 0) {
    /*
     * THE STANDING EXPLANATION — shown whenever there is no error to show instead.
     *
     * FR-017 is the least discoverable thing about this editor: nothing is written while you type,
     * and there is no moment where the app appears to save. A user who does not know that reads the
     * silence as "my changes are being lost", which is what happened — the behaviour was reported as
     * a bug by the person who asked for it.
     *
     * The second sentence is the one that earns its place. Because the buffer is only written on
     * leaving, a change made to the file by anything else — a text editor, another tool — is
     * overwritten when the user leaves, and that is genuinely a way to lose work.
     *
     * The warning tone, not the error one: a warning is not a failure, and nothing here has gone wrong.
     * No decisions either: there is nothing to choose.
     */
    return (
      <PanelFailureBanner
        panelId={JSON_TAB_BANNER_ID}
        testId="json-unsaved-warning"
        tone="warning"
        subject={subject}
        headline="This file will not be saved until you switch back to the UI, switch tab, or close preferences."
        note={`Editing ${fileName} directly whilst in JSON editing mode here may result in data loss.`}
        actions={[]}
      />
    );
  }

  return (
    <PanelFailureBanner
      panelId={JSON_TAB_BANNER_ID}
      testId="json-invalid"
      subject={subject}
      headline={INVALID_HEADLINE}
      note={problems.map(problemLine).join('\n')}
      flash={refusals}
      /*
       * BOTH ESCAPES, FROM THE MOMENT THE NOTICE APPEARS (FR-018a).
       *
       * The first version showed them only after the user had pressed the X and been rejected — which
       * meant the notice spent most of its life saying "you cannot leave" while the thing that made
       * that untrue was hidden. Both throw the edit away, so both are the destroy type.
       */
      actions={[
        { label: 'Discard', type: 'destroy', onClick: onDiscard },
        { label: 'Discard and close', type: 'destroy', onClick: onDiscardAndClose },
      ]}
      copyable
    />
  );
}
