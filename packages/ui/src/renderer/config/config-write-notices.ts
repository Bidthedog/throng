import { useEffect } from 'react';
import type { ConfigDocId } from '@throng/core';
import { onConfigWriteFailed } from './write-config.js';
import { useNotify } from '../common/notification.js';

/**
 * Turn a config write that could not land into a notice the user actually sees (#102).
 *
 * ══ WHY ONE SUBSCRIBER AND NOT SEVEN CALL SITES ══
 *
 * #99 made `writeConfig` return a truthful outcome, and every preferences caller then discarded it —
 * so the failure mode moved from "we lied and lost your edit" to "we know it failed and do not
 * mention it". Fixing that per caller was tried and is half-done: the settings tab's discrete
 * controls report, the reset path reports, and the JSON tab, the keybindings tab, the themes tab and
 * revert-all still do not.
 *
 * It could not have been finished that way. Every text and number edit fires through
 * `scheduleWrite`, whose timer does `void writeConfig(id, json)` — no caller holds that promise, and
 * the module owns the registry precisely so an orphaned write still settles after its component has
 * gone. There is nowhere at the call site left to put a `.then`.
 *
 * So this subscribes once, to the chokepoint every write already passes through. A writer added
 * tomorrow is covered without its author knowing this exists, which is the only version of this that
 * stays true.
 *
 * ══ WHY IT REUSES `prefs-notice` ══
 *
 * The reset path has always reported failures under that id, and `notify` replaces a live notice
 * carrying the same one. So a control that commits as you type reports ONE failure rather than one
 * per keystroke, and a call site with a better message than this one — the settings tab names the
 * individual setting — simply lands afterwards and wins. Two reporters, one notice, the more
 * specific wording surviving.
 *
 * ══ WHICH WINDOWS MOUNT IT, AND WHY THE REPORT STAYS WHERE THE WRITE WAS MADE ══
 *
 * Three kinds of window write configuration, and each mounts this once: the Preferences window (every
 * editor in it), the main window (the project list's remembered folder, and the Synchronise Scrolling
 * toggle), and — since 044 FR-122e — a sub-workspace window, whose editors and previews carry that same
 * toggle. 032 once recorded that a sub-workspace window wrote nothing and so mounted no subscriber; the
 * toggle made that false, and this is the widening (044 plan decision 2).
 *
 * `onConfigWriteFailed` is module state, and every window is its own renderer realm, so each hears only
 * the writes IT issued. That is the point rather than a limitation: a failed toggle is reported once, in
 * the window the user just clicked in. Routing the report to another window would put it behind the one
 * they are looking at, and a second subscriber anywhere would make one failure two notices.
 */
export function useConfigWriteFailureNotices(): void {
  const { notify } = useNotify();

  useEffect(
    () =>
      onConfigWriteFailed((id, error, detail, partWritten) => {
        /*
         * SAY WHY, ACCURATELY (032, #265).
         *
         * This listener took only `id` and dropped the reason on the floor, so the notice could say
         * that saving failed and nothing else.
         *
         * The first fix ran the raw errno through `speakFailure`, and that was wrong twice over.
         * A rename error quotes the STAGING file first, so the notice named `settings.json.2.tmp` —
         * throng's own scratch, which the user has never seen. And EPERM is the one genuinely
         * ambiguous code on Windows: the classifier maps it to "is open in another program", which
         * with `settings.json` replaced by a folder was confidently, specifically wrong.
         *
         * The store now says what is actually wrong, because it is the only layer holding the path
         * and can simply look. So the sentence arrives already correct and is used as-is — no
         * classification, no second guess at a cause the writer already established.
         */
        notify({
          // An error PERSISTS until dismissed. A preference that did not save is exactly the kind of
          // thing a user must not be allowed to miss by looking away for five seconds.
          severity: 'error',
          /*
           * The RAW errno, for the copy button — and, because `notification.tsx` writes
           * `detail: input.copyDetail` into the notice log record, this is also what puts the real
           * system message and the staging path into the diagnostics log. A severity the user has
           * silenced still logs (FR-012), so silencing errors hides a failure from the screen and
           * never from the record.
           *
           * This is the half that made separating `error` from `detail` worth doing: the sentence
           * can now be short and true while the errno, both paths and the staging file stay
           * available to anyone debugging the write itself.
           */
          copyDetail: detail ?? error,
          /*
           * NO SUBJECT, deliberately (030 FR-019/FR-027).
           *
           * What failed to save is a CONFIGURATION DOCUMENT — the settings, the key bindings, a
           * theme — and `NoticeSubject`'s union is the workspace's own vocabulary: Pane, Tab, Panel,
           * Panel Type, Project, Sub-workspace. There is no member for a document, the set is
           * closed by design, and widening it is a spec-level decision rather than something a call
           * site may do to make itself compile. `describe(id)` already names the document inside
           * the sentence, which is where it has always read correctly, so FR-027 applies exactly:
           * the message is left as it is rather than padded.
           */
          subject: { kind: 'none' },
          /*
           * Three parts, each owned by whoever actually knows it: this surface knows what was being
           * saved, the store knows why it could not be, and "Nothing was changed" is the promise the
           * atomic write keeps. A write into the file where it is can fail to keep it, and says so.
           */
          message: `Saving ${describe(id)} failed. ${error} ${partWritten ? 'The file now holds only part of its text.' : 'Nothing was changed.'}`,
          testId: 'prefs-notice',
        });
      }),
    [notify],
  );
}

/**
 * The document, as the user would name it.
 *
 * Deliberately not the raw `kind` — "Saving settings failed" is a sentence; "Saving settings-doc
 * failed" is a field name that escaped. A theme is named, because a user with several themes needs
 * to know which one did not save (029 FR-017 makes the same argument about folders).
 */
function describe(id: ConfigDocId): string {
  switch (id.kind) {
    case 'settings':
      return 'your settings';
    case 'keybindings':
      return 'your key bindings';
    case 'theme':
      return `the theme "${id.name}"`;
  }
}
