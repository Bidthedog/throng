import { render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The tab-open "could not open" scan (006 FR-100/FR-105 · 030 FR-029/FR-035).
 *
 * MIGRATED FROM `packages/ui/tests/e2e/editor-missing-aggregate.e2e.ts` (035 T055):
 *   - `:78`  lists ALL missing files on a tab in one notice (FR-100 · 030 FR-029/FR-035)
 *   - `:318` does NOT raise the notice on delete / remount while the tab stays active (FR-105)
 *   - `:355` editor.warnOnMissingFile=false suppresses the report entirely (setting retired by #781)
 *
 * Since #781 (006 FR-105a) the scan reports only a file that is there and refused, so the timing tests
 * below use a `folder` refusal, and a missing file has its own block proving it is never reported.
 *
 * ══ WHAT THOSE THREE COST, AND WHY IT WAS THE WRONG PRICE ══
 *
 * Three Electron launches, three temp projects, real files deleted through a real context menu into
 * the real recycle bin, and a watcher round trip — to observe a `useEffect` that compares one string
 * with the string it saw last time and calls a callback per missing editor.
 *
 * Two of them also carried a 700 ms `sleep-justified` wait, and the justification was honest: with
 * the setting off, or with the tab never re-selected, there is NOTHING observable that separates
 * "the scan ran and reported nothing" from "the scan has not run yet". That is a real problem when
 * the scan is behind an app; here the timer is fake and the distinction is exact.
 *
 * `MissingFileWatcher` had no test of any kind — only `notice-supersede.test.ts` names the file, and
 * that one is about the cause key it emits rather than about when it emits at all.
 *
 * ══ WHAT IS NOT HERE ══
 *
 * That two reports MERGE into one notice. The E2E asserted `panel-failure-notice` has count 1, and
 * that is the notification model's rule, not this component's — the watcher's own job is to report
 * each casualty separately, which is exactly what FR-035 changed it to do. `editor-missing-aggregate`
 * keeps a test for the merge, over a real deletion.
 */

/* ────────────────────────────────────────────────────────────────────────── *
 * The three seams the watcher reads
 * ────────────────────────────────────────────────────────────────────────── */

const workspace = vi.hoisted(() => ({ value: { layout: null as unknown } }));
const reported = vi.hoisted(() => ({ calls: [] as { panelId: string; causeKind?: string }[] }));

vi.mock('../../src/renderer/state/workspace-store.js', () => ({
  useWorkspace: () => workspace.value,
}));

vi.mock('../../src/renderer/workspace/panel-failure-notice.js', () => ({
  useReportPanelFailure: () => (entry: { panelId: string; causeKind?: string }) =>
    void reported.calls.push(entry),
}));

const { MissingFileWatcher } = await import('../../src/renderer/editor/missing-file-watcher.js');
const { setEditorState, removeEditorState } = await import(
  '../../src/renderer/editor/editor-state.js'
);

/* ────────────────────────────────────────────────────────────────────────── *
 * The fixture
 * ────────────────────────────────────────────────────────────────────────── */

interface PanelSpec {
  id: string;
  kind?: string;
  /** A view's load found the file not there (#781: never reported). */
  missing?: boolean;
  /** A view's load refused a file that IS there, with this reason ('folder', 'binary', …): the one thing reported. */
  refused?: string;
  /** The AUTHORITY's verdict on the path, as a restored panel receives it (#277). */
  unloadable?: boolean;
  /** The panel's initial open has not answered yet (#369) — no verdict either way. */
  openPending?: boolean;
}

/** A tab holding `panels` side by side, and the editor states they publish. */
function tab(id: string, panels: PanelSpec[]): Record<string, unknown> {
  for (const p of panels) {
    setEditorState(p.id, {
      filePath: `C:/proj/${p.id}.txt`,
      displayName: `${p.id}.txt`,
      fileMissing: p.missing ?? false,
      unloadable: p.unloadable ?? p.refused !== undefined,
      unloadableReason: p.refused,
      openPending: p.openPending ?? false,
    });
  }
  return {
    id,
    title: id,
    activePanelId: panels[0]?.id,
    root:
      panels.length === 1
        ? { type: 'panel', id: panels[0].id, kind: panels[0].kind ?? 'editor', title: panels[0].id }
        : {
            type: 'split',
            id: `${id}-split`,
            direction: 'row',
            children: panels.map((p) => ({
              type: 'panel',
              id: p.id,
              kind: p.kind ?? 'editor',
              title: p.id,
            })),
          },
  };
}

function setLayout(tabs: Record<string, unknown>[], activeTabId: string): void {
  workspace.value = { layout: { tabs, activeTabId } };
}

const seeded: string[] = [];
function seed(id: string, panels: PanelSpec[]): Record<string, unknown> {
  for (const p of panels) seeded.push(p.id);
  return tab(id, panels);
}

beforeEach(() => {
  vi.useFakeTimers();
  reported.calls = [];
  workspace.value = { layout: null };
});

afterEach(() => {
  vi.useRealTimers();
  for (const id of seeded.splice(0)) removeEditorState(id);
});

const mount = () => render(createElement(MissingFileWatcher, null));

/** The scan is deliberately deferred, to let the tab's editors mount and publish. */
const runScan = (): void => {
  vi.advanceTimersByTime(400);
};

/* ────────────────────────────────────────────────────────────────────────── *
 * FR-100 — every casualty on the tab, not the first one
 * ────────────────────────────────────────────────────────────────────────── */

describe('activating a tab reports EVERY editor refused a file that is there (FR-100)', () => {
  it('reports both of two refused editors, naming each panel', () => {
    setLayout([seed('t1', [{ id: 'a', refused: 'folder' }, { id: 'b', refused: 'binary' }])], 't1');
    mount();
    runScan();

    expect(reported.calls.map((c) => c.panelId).sort()).toEqual(['a', 'b']);
  });

  it('gives a refusal no path-missing cause: the file is there (081 FR-011)', () => {
    setLayout([seed('t1', [{ id: 'a', refused: 'folder' }])], 't1');
    mount();
    runScan();

    expect(reported.calls).toHaveLength(1);
    expect(reported.calls[0].causeKind).toBeUndefined();
  });

  it('leaves a healthy editor beside a refused one alone', () => {
    setLayout([seed('t1', [{ id: 'ok' }, { id: 'gone', refused: 'folder' }])], 't1');
    mount();
    runScan();

    expect(reported.calls.map((c) => c.panelId)).toEqual(['gone']);
  });

  it('skips a panel a move took out of its project (050 FR-035, SC-012)', () => {
    // Its file is another project's now: the moved notice is its one notice, and a "Couldn't open" for the
    // same file would be the second. Skipped on the live flag, and on the persisted one for a panel whose
    // editor has not mounted to publish anything.
    const layoutTab = seed('t1', [{ id: 'live', refused: 'folder' }, { id: 'cfg', refused: 'folder' }, { id: 'gone', refused: 'folder' }]);
    setEditorState('live', { movedOut: true });
    const root = layoutTab.root as { children: { id: string; config?: unknown }[] };
    root.children[1]!.config = { filePath: 'D:/other/cfg.txt', movedOut: true };
    setLayout([layoutTab], 't1');
    mount();
    runScan();

    expect(reported.calls.map((c) => c.panelId)).toEqual(['gone']);
  });

  it('reports nothing at all when every file is there', () => {
    setLayout([seed('t1', [{ id: 'a' }, { id: 'b' }])], 't1');
    mount();
    runScan();

    expect(reported.calls).toEqual([]);
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * #781 — a missing file is the banner's alone
 * ────────────────────────────────────────────────────────────────────────── */

describe('an editor whose file is missing is never reported (#781, 006 FR-105a)', () => {
  it('reports neither a load that found nothing there nor the authority verdict on a restore', () => {
    // `missing`: a view's own load said the file is not there. `unloadable` with no reason: the authority's
    // verdict on a restored panel (#277), which carries no reason and stands for a missing path.
    setLayout([seed('t1', [{ id: 'loaded', missing: true, unloadable: true }, { id: 'restored', unloadable: true }])], 't1');
    mount();
    runScan();

    expect(reported.calls).toEqual([]);
  });

  it('stays silent on every return to the tab, beside a refusal that is still reported', () => {
    const t1 = seed('t1', [{ id: 'gone', missing: true, unloadable: true }, { id: 'dir', refused: 'folder' }]);
    const t2 = seed('t2', [{ id: 'b' }]);
    setLayout([t1, t2], 't1');
    const { rerender } = mount();
    runScan();
    for (let i = 0; i < 2; i++) {
      setLayout([t1, t2], 't2');
      rerender(createElement(MissingFileWatcher, null));
      runScan();
      setLayout([t1, t2], 't1');
      rerender(createElement(MissingFileWatcher, null));
      runScan();
    }

    expect(reported.calls.map((c) => c.panelId)).toEqual(['dir', 'dir', 'dir']);
  });

  it('says nothing about a late panel whose open answers that the file is missing', () => {
    setLayout([seed('t1', [{ id: 'slow', openPending: true }])], 't1');
    mount();
    runScan();

    setEditorState('slow', { openPending: false, fileMissing: true, unloadable: true, unloadableReason: 'not-found' });

    expect(reported.calls).toEqual([]);
  });
});

describe('the scan reads only EDITOR panels on the ACTIVE tab', () => {
  it('scans only EDITOR panels — a terminal has no file to be missing', () => {
    setLayout([seed('t1', [{ id: 'term', kind: 'terminal', refused: 'folder' }])], 't1');
    mount();
    runScan();

    expect(reported.calls).toEqual([]);
  });

  it('does not report an editor on an INACTIVE tab', () => {
    // The scan discovers the casualties in the tab being activated. A tab nothing has rendered is
    // exactly what it is for, but it is reached by activating it, not by existing.
    const active = seed('t1', [{ id: 'a' }]);
    const other = seed('t2', [{ id: 'b', refused: 'folder' }]);
    setLayout([active, other], 't1');
    mount();
    runScan();

    expect(reported.calls).toEqual([]);
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * FR-105 — once per ACTIVATION, and not once per render
 * ────────────────────────────────────────────────────────────────────────── */

describe('the scan fires on a tab CHANGE and on nothing else (FR-105)', () => {
  it('does not re-report when the tab stays active and a file goes missing under it', () => {
    /*
     * THE RULE THIS COMPONENT EXISTS FOR. Dragging or moving a panel remounts its editor without
     * changing the active tab, and a warning fired from each editor's own mount effect would
     * re-warn on every such move. So the scan lives here, keyed on the tab.
     *
     * The E2E proved it by deleting a real file and then waiting 700 ms for a notice that never
     * came — the only way to distinguish "did not fire" from "has not fired yet" when the clock is
     * real. Here the clock is not.
     *
     * ══ IT IS GUARDED TWICE, AND NEITHER GUARD ALONE CAN BE RED-PROVEN ══
     *
     * The dependency array is `[activeTabId]`, so a layout change re-renders this component
     * without re-running the effect at all. And the effect's first line returns when the tab has
     * not moved, so it would refuse even if it did re-run. Removing EITHER leaves this test green;
     * only removing BOTH reddens it — measured, both ways round.
     *
     * That is over-determination, not a hole, and it is written down rather than rounded away
     * because the two lines look redundant to a reader and one of them will eventually be deleted
     * as tidying. The test survives that deletion, which is the useful property: it fails on the
     * pair, so the second removal is the one that turns red.
     */
    setLayout([seed('t1', [{ id: 'a' }])], 't1');
    const { rerender } = mount();
    runScan();
    expect(reported.calls).toEqual([]);

    // The file goes away while the tab stays active, exactly as a delete does — and the LAYOUT is
    // rebuilt around it, exactly as a panel drag or a remount rebuilds it.
    setEditorState('a', { unloadable: true, unloadableReason: 'folder' });
    setLayout([tab('t1', [{ id: 'a', refused: 'folder' }])], 't1');
    rerender(createElement(MissingFileWatcher, null));
    runScan();

    expect(reported.calls, 'the tab never changed, so the scan never ran again').toEqual([]);
  });

  it('DOES report once the tab is re-selected — so the silence above is not vacuous', () => {
    const t1 = seed('t1', [{ id: 'a', refused: 'folder' }]);
    const t2 = seed('t2', [{ id: 'b' }]);
    setLayout([t1, t2], 't1');
    const { rerender } = mount();
    runScan();
    expect(reported.calls.map((c) => c.panelId)).toEqual(['a']);

    // …away, and back. Re-selection is an activation, and it scans again.
    reported.calls = [];
    setLayout([t1, t2], 't2');
    rerender(createElement(MissingFileWatcher, null));
    runScan();
    setLayout([t1, t2], 't1');
    rerender(createElement(MissingFileWatcher, null));
    runScan();

    expect(reported.calls.map((c) => c.panelId)).toEqual(['a']);
  });

  it('does not scan a tab that was left before the delay elapsed', () => {
    /*
     * The scan is deferred so the tab's editors can mount and publish their load state. A user
     * clicking through three tabs faster than that would otherwise get three tabs' worth of reports
     * for two tabs they never looked at — which is what the effect's `clearTimeout` prevents.
     */
    const t1 = seed('t1', [{ id: 'a', refused: 'folder' }]);
    const t2 = seed('t2', [{ id: 'b' }]);
    setLayout([t1, t2], 't1');
    const { rerender } = mount();

    vi.advanceTimersByTime(100); // …less than the delay
    setLayout([t1, t2], 't2');
    rerender(createElement(MissingFileWatcher, null));
    runScan();

    expect(reported.calls, 't1 was gone before its scan was due').toEqual([]);
  });

  it('does not scan at all before the delay elapses', () => {
    setLayout([seed('t1', [{ id: 'a', refused: 'folder' }])], 't1');
    mount();

    vi.advanceTimersByTime(100);
    expect(reported.calls).toEqual([]);

    runScan();
    expect(reported.calls).toHaveLength(1);
  });
});

/* ─────────────────────────────────────────────────────────────────────── *
 * #369 — a verdict that arrives after the scan has already sampled
 * ─────────────────────────────────────────────────────────────────────── */

describe('a panel that had not answered yet is still reported when it does (#369)', () => {
  /*
   * ══ THE DEFECT ══
   *
   * The scan ran ONCE, `SCAN_DELAY_MS` after the tab activated, and skipped every panel whose flags
   * were still false. The effect only re-arms on a tab change, so a panel whose
   * open answered a millisecond later was never reported AT ALL — not late, never.
   *
   * 300 ms is a fixed sample point tuned on a developer workstation. On the self-hosted gate runner
   * — same code, ~2.5× slower, cold disk — the two editors restored into a project whose root had
   * been renamed away had not finished their initial `load()` when the scan fired. Both showed their
   * own "This file could not be read" banner, the file tree showed "Couldn't list the contents of…",
   * and the consolidated notice that FR-034a requires to SUPERSEDE the tree's was never raised.
   * `notice-a11y.e2e.ts` failed on it three times out of three, waiting 90 s for a notice that could
   * no longer come.
   *
   * That is the same class of defect as #359/#364/#365, and it is not a test problem: a user on a
   * slow machine restoring a renamed project gets the duplicate-notice storm FR-029 exists to end,
   * minus the one part of it that says WHICH PANELS the absent folder took with it.
   *
   * ══ WHY THE FIX IS NOT A LONGER DELAY ══
   *
   * Any constant is the same bug with a different threshold. `openPending` is a fact — this panel's
   * initial open has not decided anything yet — so the scan waits for an ANSWER rather than for a
   * duration, and there is no number left to be wrong.
   *
   * ══ WHY IT DOES NOT REOPEN FR-105 ══
   *
   * Only panels that were still pending WHEN THE SCAN SAMPLED are watched. A panel that had already
   * answered is never looked at again, so a file deleted under a settled tab is as silent as it was
   * — which is the last test in this block, and the two in the FR-105 block above.
   */
  it('reports the panel when its open answers after the scan', () => {
    setLayout([seed('t1', [{ id: 'slow', openPending: true }])], 't1');
    mount();
    runScan();
    expect(reported.calls, 'nothing is known about it yet, so nothing is claimed').toEqual([]);

    // The load finally answers: the path could not be read.
    setEditorState('slow', { openPending: false, unloadable: true, unloadableReason: 'folder' });

    expect(reported.calls.map((c) => c.panelId)).toEqual(['slow']);
  });

  it('reports two late panels, each exactly once', () => {
    // The gate runner's actual shape: two restored editors, both still loading at the sample point.
    setLayout([seed('t1', [{ id: 'a', openPending: true }, { id: 'b', openPending: true }])], 't1');
    mount();
    runScan();
    expect(reported.calls).toEqual([]);

    setEditorState('a', { openPending: false, unloadable: true, unloadableReason: 'folder' });
    setEditorState('b', { openPending: false, unloadable: true, unloadableReason: 'folder' });
    // …and any later churn on the same panels adds nothing: one casualty, one row.
    setEditorState('a', { dirty: true });
    setEditorState('b', { dirty: true });

    expect(reported.calls.map((c) => c.panelId).sort()).toEqual(['a', 'b']);
  });

  it('reports a panel that had published NOTHING yet when the scan sampled, once it answers', () => {
    /*
     * ══ THE SAME DEADLINE, ONE STEP EARLIER (hosted macOS, pipeline run 44475351379) ══
     *
     * `openPending` is the third state — but only once the editor has published it, and `use-editor`
     * first publishes AFTER its first IPC round trip (`getContent`). Until then the store holds no
     * entry at all for the panel, and the sample read "no entry" as "nothing to report": not pending,
     * not watched, never reported. 300 ms was a verdict deadline again, just measured from mount
     * instead of from the load.
     *
     * On the hosted macOS runner a tab visited after its sibling notice was dismissed raised NOTHING
     * for 30 s (`notice-consolidation.e2e.ts:404`, expected 1 notice, received 0), while the panel
     * showed its own banner — FR-037a's fresh notice for the newly discovered panel never came.
     *
     * An editor panel on the activated tab with no state yet has not answered; it is waited on like
     * any other pending panel.
     */
    const t1 = tab('t1', [{ id: 'unmounted' }]);
    removeEditorState('unmounted'); // the editor has not mounted, or has not published, yet
    seeded.push('unmounted');
    setLayout([t1], 't1');
    mount();
    runScan();
    expect(reported.calls, 'nothing is known about it yet, so nothing is claimed').toEqual([]);

    // The editor mounts and its open answers: the path could not be read.
    setEditorState('unmounted', { openPending: true });
    expect(reported.calls, 'still opening').toEqual([]);
    setEditorState('unmounted', { openPending: false, unloadable: true, unloadableReason: 'folder' });

    expect(reported.calls.map((c) => c.panelId)).toEqual(['unmounted']);
  });

  it('says nothing about a late panel that turns out to be fine', () => {
    setLayout([seed('t1', [{ id: 'slow', openPending: true }])], 't1');
    mount();
    runScan();

    setEditorState('slow', { openPending: false });

    expect(reported.calls, 'it answered, and the answer was that nothing is wrong').toEqual([]);
  });

  it('still says nothing when a SETTLED panel breaks later (FR-105 holds)', () => {
    /*
     * The anti-vacuity control for the whole block. `openPending` is false here, so this panel had
     * already answered when the scan sampled it — and a file that goes missing afterwards is a
     * delete under an active tab, which FR-105 requires this watcher to stay out of.
     *
     * Without this, "watch the pending ones" would be indistinguishable from "watch everything",
     * and the first test above would pass under a fix that reintroduces the defect FR-105 names.
     */
    setLayout([seed('t1', [{ id: 'settled' }])], 't1');
    mount();
    runScan();
    expect(reported.calls).toEqual([]);

    setEditorState('settled', { unloadable: true, unloadableReason: 'folder' });

    expect(reported.calls, 'it had answered; the break came after').toEqual([]);
  });

  it('invents nothing for a panel destroyed while it was still opening', () => {
    /*
     * 030 FR-027 — a panel can be destroyed between the failure and the render that reports it, and
     * a row invented for one that no longer exists is exactly the placeholder that rule forbids.
     * `useReportPanelFailure` guards it with `locate(…)`, but the guard only helps if the report is
     * raised at all, and this watch raises reports on a STORE EVENT rather than on a render.
     *
     * `removeEditorState` emits, so the watch wakes with the panel gone. It must read that as "no
     * longer any of my business", not as "answered, and the answer is that nothing is wrong" — and
     * certainly not as a casualty. Closing a panel while its file is still loading is an ordinary
     * thing to do, and on a machine slow enough for #369 to bite it is a wide window.
     */
    setLayout([seed('t1', [{ id: 'doomed', openPending: true }, { id: 'kept', openPending: true }])], 't1');
    mount();
    runScan();
    expect(reported.calls).toEqual([]);

    removeEditorState('doomed');
    // …and the sibling still answers normally, so the watch was not torn down with it.
    setEditorState('kept', { openPending: false, unloadable: true, unloadableReason: 'folder' });

    expect(reported.calls.map((c) => c.panelId)).toEqual(['kept']);
  });

  it('stops watching when the tab is left', () => {
    // The activation owns the watch. Clicking away before a slow panel answers must not report it
    // into a notice about a tab the user is no longer looking at.
    const t1 = seed('t1', [{ id: 'slow', openPending: true }]);
    const t2 = seed('t2', [{ id: 'other' }]);
    setLayout([t1, t2], 't1');
    const { rerender } = mount();
    runScan();

    setLayout([t1, t2], 't2');
    rerender(createElement(MissingFileWatcher, null));
    runScan();

    setEditorState('slow', { openPending: false, unloadable: true, unloadableReason: 'folder' });

    expect(reported.calls, 't1 is not the tab on screen').toEqual([]);
  });
});
