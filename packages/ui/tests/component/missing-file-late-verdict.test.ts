import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { mountEditor } from './helpers/mount-editor.js';

/**
 * A panel whose open had not answered when the missing-file scan sampled (#369).
 *
 * Since #781 (006 FR-105a) the scan reports only a refusal of a file that is there; a missing file is the
 * banner's alone. The history below describes the missing-path restore #369 was found on, which now raises
 * nothing, and the first test carries the late-answer mechanism on a folder refusal instead.
 *
 * ══ WHY THIS IS NOT IN `missing-file-watcher.test.ts` ══
 *
 * That file drives `MissingFileWatcher` against a hand-written `editor-state` fixture, which is the
 * right shape for every claim it makes — and exactly the wrong shape for this one. The defect is
 * about a panel whose initial open HAS NOT DECIDED ANYTHING YET, and today nothing in `EditorUiState`
 * can say so: `fileMissing: false, unloadable: false` is what a healthy panel publishes and what a
 * still-loading one publishes. A fixture that writes those two flags by hand can only reproduce the
 * ambiguity by asserting it, which would pass for a fix that merely guessed.
 *
 * So the pending state has to be produced by production code. `mountEditor` runs the real
 * `use-editor` mount: `getContent` answers, `initialise` publishes the adopted state, and the
 * verdict `verifyPath` asked for arrives afterwards on the sync channel — which is the sequence a
 * restore into a project whose root was renamed away actually takes.
 *
 * ══ WHAT THE USER SEES (issue #369) ══
 *
 * Two per-panel "This file could not be read" banners and the file tree's "Couldn't list the
 * contents of <folder>", and NO consolidated notice — the one that names which panels the absent
 * folder took with it, and which 030 FR-034a requires to supersede the tree's report. So the user is
 * told the folder is gone twice, in two vocabularies, and never told what it broke.
 *
 * Reproduced 3/3 on the self-hosted gate runner (~2.5x slower than the reference workstation, cold
 * disk), where `notice-a11y.e2e.ts:115` waited the full 90s for `panel-failure-notice`. It does not
 * reproduce on the reference workstation, where the open answers well inside the scan's 300 ms.
 *
 * ══ THE COUNTERPART THAT KEEPS A FIX HONEST ══
 *
 * `missing-file-watcher.test.ts:234` — a file that goes missing under a tab the user is already
 * looking at must stay SILENT (FR-105). That sequence and this one are the same shape today, and
 * telling them apart is the whole of the fix; a change that reddens that test has not fixed this
 * one, it has traded it.
 */

/**
 * Longer than the scan's own `SCAN_DELAY_MS` (300), so the scan has provably sampled and finished
 * before the verdict lands.
 *
 * A real wait rather than a fake clock because THE WAIT IS THE SCENARIO: the bug is that the open
 * answered late, and the mount that answers it is a chain of real promises across two channels. It
 * is not a guess at a duration — it is a fixed delay either side of a fixed constant, and the test
 * that follows it waits on an observable rather than on more time.
 */
const PAST_THE_SCAN_MS = 400;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const notice = (): HTMLElement | null => screen.queryByTestId('panel-failure-notice');

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

describe('the notice names a panel whose open answered late (#369)', () => {
  it('reports the panel when its refused load answers after the scan sampled', async () => {
    /*
     * #781 (006 FR-105a) — a missing file raises no notice, so the late answer here is a refusal of a path
     * that IS there: a folder. The restore loads the path itself (`restoreByLoad`), and the load is held back
     * until the scan has sampled, so the panel is still pending when it does.
     */
    let answer: (v: { ok: false; reason: string }) => void = () => undefined;
    const h = mountEditor({
      doc: { text: '', version: 1, absPath: 'C:/proj/src' },
      restoreByLoad: true,
      withMissingFileWatcher: true,
    });
    h.calls.load.mockImplementation(() => new Promise((resolve) => (answer = resolve)));

    await waitFor(() => expect(h.calls.load).toHaveBeenCalled());

    // …and the scan samples, finding a panel that has decided nothing.
    await sleep(PAST_THE_SCAN_MS);
    expect(notice(), 'nothing is wrong yet — the load has not answered').toBeNull();

    // The answer, late: the path is a folder. The banner the user can see is asserted first, so a red below
    // is the missing notice and not an answer that never landed.
    answer({ ok: false, reason: 'folder' });
    await waitFor(() =>
      expect(screen.queryByTestId('panel-failure-p-ed'), 'the answer reached the panel').not.toBeNull(),
    );

    await waitFor(
      () => expect(notice(), 'the panel was pending when the scan ran, so it was never reported').not.toBeNull(),
      { timeout: 2000 },
    );
  });

  it('raises nothing when the late verdict is that the file is missing (#781)', async () => {
    // The restore #369 was found on: the authority's verdict arrives after the sample, and it is a missing path.
    const h = mountEditor({
      doc: { text: '', version: 1, absPath: 'C:/proj/renamed-away.txt', fileMissing: false, unloadable: false },
      withMissingFileWatcher: true,
    });
    await waitFor(() => expect(h.calls.verifyPath).toHaveBeenCalled());
    await sleep(PAST_THE_SCAN_MS);

    h.pushSync({ unloadable: true });
    await waitFor(() => expect(screen.queryByTestId('panel-failure-p-ed'), 'the banner shows').not.toBeNull());
    await sleep(PAST_THE_SCAN_MS);

    expect(notice()).toBeNull();
  });
});
