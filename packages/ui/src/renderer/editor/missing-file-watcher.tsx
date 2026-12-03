/**
 * Tab-open "could not open" watcher (006, FR-100/105 · 030 US3, FR-030/FR-035).
 *
 * The failure is reported HERE — once per tab activation — and not inside each editor's mount
 * effect, so merely dragging or moving a panel (which remounts an editor without changing the active
 * tab) never re-warns. Mounted once per window (in EditorChrome).
 *
 * ══ A MISSING FILE IS NOT REPORTED HERE (#781, 006 FR-105a) ══
 *
 * The scan reports only a file that is THERE and refused: a folder, a binary, a file too large. A file that
 * is not there raises nothing: its banner, its remembered buffer and its save path already say so, and the
 * scan re-raised the same notification on every return to the project. A verdict that carries no reason
 * (the authority's, on a restore) is a missing file too, so it is skipped with the rest.
 * `editor.warnOnMissingFile`, which only switched the missing-file report off, is retired with it.
 *
 * ══ WHAT 030 CHANGED ══
 *
 * This used to hand the whole tab to `showMissingFilesNotice`, which composed ONE "Cannot open 3
 * files" dialog per tab. FR-035 removes that batching outright: the tab is not the unit a user
 * thinks in, the CAUSE is, and one absent project root defeats editors across four tabs and
 * terminals across two. So each panel is now reported individually and the notification model merges
 * them — which is also what makes the notice GROW as tabs are visited, rather than raising a fresh
 * dialog for each one (FR-030/FR-037).
 *
 * The per-tab scan itself survives untouched, and is now doing a different job: it is what DISCOVERS
 * the casualties in a tab nothing has rendered yet.
 */
import { useEffect, useRef } from 'react';
import { collectPanels, EDITOR_KIND, type Panel } from '@throng/core';
import { useWorkspace } from '../state/workspace-store.js';
import { useReportPanelFailure } from '../workspace/panel-failure-notice.js';
import { getEditorState, subscribeEditorStates } from './editor-state.js';
import { isMissingReason, missingFileDetail, missingFileMessage } from './editor-missing-notice.js';
import { isPanelHidden, subscribeMaximise } from '../workspace/maximise-store.js';

const SCAN_DELAY_MS = 300; // let the tab's editors mount + publish their load state

export function MissingFileWatcher(): null {
  const ws = useWorkspace();
  const activeTabId = ws.layout?.activeTabId;
  const prev = useRef<string | undefined>(undefined);
  const report = useReportPanelFailure();
  const reportRef = useRef(report);
  reportRef.current = report;

  useEffect(() => {
    /*
     * FR-105: react to an actual tab CHANGE — open or re-select — and not to every re-render, because
     * dragging or moving a panel rebuilds the layout without changing the active tab, and a warning
     * fired from each editor's own mount effect would re-warn on every such move. A rebuild on an
     * unchanged tab returns, which `missing-file-watcher.test.ts` pins.
     */
    const tabChanged = activeTabId !== prev.current;
    prev.current = activeTabId;
    if (!tabChanged || !activeTabId) return;
    const tab = ws.layout?.tabs.find((t) => t.id === activeTabId);
    if (!tab) return;
    // 050 FR-035 — a panel a move took out of its project holds no file this scan could report: the moved
    // notice is its one notice, and the file is no longer its to find missing.
    const panels = collectPanels(tab.root).filter(
      (p) => p.kind === EDITOR_KIND && (p.config as { movedOut?: boolean } | undefined)?.movedOut !== true,
    );

    /** Torn down with the activation, so a tab change never leaves a watch behind (see below). */
    let unwatch: (() => void) | undefined;
    /** The Focus Mode subscription holding hidden casualties (081 FR-012a), torn down with the activation too. */
    let unwatchHidden: (() => void) | undefined;

    const timer = setTimeout(() => {
      const os = window.throng?.osName ?? 'windows';

      const report = (p: Panel, reason: string, filePath: string | null): void => {
        reportRef.current({
          panelId: p.id,
          // 081 FR-010 (#728) — the REASON the read returned: a folder, a binary or a file too large is there.
          message: missingFileMessage(reason),
          // The path rides as the row's own detail — copied and logged, never rendered (FR-034).
          detail: missingFileDetail({ filePath, reason }, os),
        });
      };

      /*
       * 081 FR-012 / FR-012a (#728) — a notice names only a panel the user can find and open.
       *
       * A Back/Forward stand-in is skipped: the banner is that condition's one surface (044 FR-106d), and the path
       * is one the user only stepped through. A panel Focus Mode hides is held until it is shown, then reported
       * once, if its file still cannot be opened by then (Q3).
       */
      const hidden = new Map<string, Panel>();
      const judge = (p: Panel, st: NonNullable<ReturnType<typeof getEditorState>>): void => {
        if (st.movedOut || st.historyStandIn) return;
        if (!st.unloadable) return;
        // #781 — a missing file, or a verdict with no reason, is the banner's alone.
        const reason = st.unloadableReason;
        if (reason === undefined || isMissingReason(reason)) return;
        if (isPanelHidden(activeTabId, p.id)) hidden.set(p.id, p);
        else report(p, reason, st.filePath);
      };
      unwatchHidden = subscribeMaximise(() => {
        for (const [id, p] of [...hidden]) {
          if (isPanelHidden(activeTabId, id)) continue;
          hidden.delete(id);
          const st = getEditorState(id);
          if (st) judge(p, st); // re-read: a file that opened meanwhile, or a closed panel, raises nothing
        }
      });

      /*
       * ══ THE SAMPLE, AND THE PANELS IT CANNOT JUDGE YET (#369) ══
       *
       * A panel is in one of three states, not two, and the third is the one this scan used to get
       * wrong. `fileMissing` and `unloadable` both false means EITHER the file is there OR the open
       * has not answered — and reading those two as one made 300 ms a verdict deadline: a panel
       * whose open answered at 301 ms was not reported late, it was never reported at all, because
       * the effect re-arms only on a tab change.
       *
       * On the reference workstation the initial `load()` answers well inside the delay, so the
       * third state is over before the sample and the defect is invisible. On a machine ~2.5x
       * slower it is the NORMAL case: 3/3 on the self-hosted gate runner, where the consolidated
       * notice FR-034a requires never appeared and the user got two per-panel banners and the file
       * tree's report of the same absent folder instead.
       *
       * So the sample partitions rather than filters, and the fix is to publish the third state
       * rather than to lengthen the delay — no constant is left here to be wrong on the next
       * machine.
       *
       * NO STATE AT ALL is the same third state, one step earlier. `use-editor` first publishes after
       * its first IPC round trip, so an editor that has not mounted yet — or has mounted and is still
       * waiting on `getContent` — has no entry in the store. Reading that as "nothing to report" put
       * the deadline back, measured from mount instead of from the load: on hosted macOS a tab visited
       * after its sibling notice was dismissed raised nothing at all (pipeline run 44475351379).
       */
      const pending = new Map<string, Panel>();
      for (const p of panels) {
        const st = getEditorState(p.id);
        if (!st || st.openPending) {
          pending.set(p.id, p);
          continue;
        }
        judge(p, st); // a panel moved out in this session is skipped, whatever its persisted config says yet
      }
      if (pending.size === 0) return;

      /*
       * ══ WAIT ON AN ANSWER, NOT ON A DURATION ══
       *
       * Only the panels that were STILL PENDING WHEN THIS SAMPLED are watched, and each is dropped
       * the moment its open decides — reported if the answer was that the path is defeated, and
       * forgotten otherwise.
       *
       * That membership rule is what keeps FR-105 intact, and it is the whole of it. A panel that
       * had already answered cleanly is not in this set, so a file deleted under a tab the user is
       * already looking at is as silent as it was — which `missing-file-watcher.test.ts:234` pins.
       * The set only ever shrinks, and it is torn down with the activation that built it.
       */
      unwatch = subscribeEditorStates(() => {
        for (const [id, p] of [...pending]) {
          const st = getEditorState(id);
          if (!st || st.openPending) continue; // still undecided — keep waiting
          pending.delete(id);
          judge(p, st);
        }
        if (pending.size === 0) {
          unwatch?.();
          unwatch = undefined;
        }
      });
    }, SCAN_DELAY_MS);
    return () => {
      clearTimeout(timer);
      unwatch?.();
      unwatchHidden?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTabId]);

  return null;
}
