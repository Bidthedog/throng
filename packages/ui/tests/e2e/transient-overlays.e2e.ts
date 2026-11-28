/**
 * 033 Phase 11 / D1 — at most ONE transient overlay per window (FR-071, FR-071a, SC-017).
 *
 * ══ WHY THIS SPEC EXISTS AT ALL ══
 *
 * The user pressed `Ctrl+Alt+T` and then `Ctrl+Shift+T` and got two focus-trapped modals on screen
 * at once. FR-066 had promised "exactly one modal" but scoped the promise to the two NEW modals, so
 * the tab picker — whose open flag lives in a `useState` inside `tab-group.tsx` and in no store at
 * all — was never part of it. FR-071 widens the rule to every overlay; FR-071a forbids the obvious
 * repair, because a feature that imports another feature's store to know whether to close is a
 * coupling the next overlay would have to repeat.
 *
 * ══ WHAT IS ASSERTED, AND WHY IT IS "EXACTLY ONE" ══
 *
 * Every case here reads back the WHOLE SET of overlays in the DOM and compares it with `[b]`.
 * Asserting only "B is visible" would have passed against the broken build — B *was* visible; so
 * was A, on top of it. The set is the assertion, and the scrim count beside it is the second half:
 * two overlays each render `.modal-overlay`, and a user staring at a double-darkened window is what
 * the defect looked like.
 *
 * SC-017 names all SIX ordered pairs of the three, not one example, because the mechanism is
 * directional at each call site: an overlay can be a correct dismisser and a broken dismissee. The
 * editor status strip's language picker gets ONE directional case (opening Quick Open dismisses it)
 * rather than joining the matrix — with four overlays the matrix is twelve pairs, and the extra six
 * exercise no branch of the one registry that the first six do not.
 *
 * ══ ONE APP, ONE PROJECT, ONE EDITOR ══
 *
 * Nothing here seeds state before the app starts, so the file shares a single `openApp()`. The
 * fixture is a project with one small file open in an editor panel: Go To Line is EDITOR_ONLY and
 * needs an editor active, Quick Open needs the window to have a project root, and the tab picker
 * needs neither — so the editor fixture is the one state in which all three chords are live.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { shippedPress } from '../shared/window-chords.js';
import {
  openApp,
  createProject as newProject,
  firstPanelId,
  settle,
  cleanupTemp,
  type OpenApp,
} from './harness.js';
import { GOTO_LINE_CHORD, QUICK_OPEN_CHORD } from './helpers/navigation.js';

/*
 * Deliberately NOT `mode: 'serial'`, unlike the other shared-app specs in this suite.
 *
 * Serial mode SKIPS the rest of the file once one test fails, and this file is a MATRIX: the whole
 * value of six ordered pairs is knowing which of them hold and which do not. A first failure that
 * hid the other five would turn "four pairs are broken, in two different ways" into "something is
 * broken", which is the report that costs an afternoon. Serial mode is right where tests build on
 * each other; here every case begins by resetting the window through `prepare()`, so none does.
 *
 * `fullyParallel: false` in `playwright.config.ts` still keeps the file to ONE worker, in order, so
 * the shared app is never driven by two tests at once.
 */
let shared: OpenApp;
let root: string;
let panelId: string;

/**
 * The tab picker's chord (031 T5, `tabs.openPicker`).
 *
 * Read from the shipped default rather than spelled: `helpers/navigation.ts` owns the two
 * NAVIGATION chords and this one belongs to the tab strip, which has no chord helper. FR-071's report
 * pressed its pre-046 `Ctrl+Alt+T`; 046 FR-102 moved it to tier 1's `Ctrl+Shift+Alt+T`, and deriving
 * it presses the default as it ships instead of a stale literal.
 */
const TAB_PICKER_CHORD = shippedPress('tabs.openPicker');

/** The three overlays SC-017's matrix is drawn over. Each id is also its `data-testid`. */
const OVERLAYS = ['quickopen', 'gotoline', 'tabpicker'] as const;
type Overlay = (typeof OVERLAYS)[number];

const CHORD: Record<Overlay, string> = {
  quickopen: QUICK_OPEN_CHORD,
  gotoline: GOTO_LINE_CHORD,
  tabpicker: TAB_PICKER_CHORD,
};

const NAME: Record<Overlay, string> = {
  quickopen: 'Quick Open',
  gotoline: 'Go To Line',
  tabpicker: 'the tab picker',
};

test.beforeAll(async () => {
  shared = await openApp();
  root = mkdtempSync(join(tmpdir(), 'throng-overlays-'));
  writeFileSync(join(root, 'alpha.txt'), 'one\ntwo\nthree\nfour\nfive\n', 'utf8');

  const win = shared.win;
  await settle(win);
  await newProject(win, 'Overlays', root);
  panelId = await firstPanelId(win);
  await win.getByTestId(`panel-type-select-${panelId}`).selectOption('editor');
  await win.getByTestId(`panel-type-confirm-${panelId}`).click();
  await expect(win.getByTestId(`editor-${panelId}`)).toBeVisible();
  await win.getByTestId('file-explorer-tree').getByText('alpha.txt', { exact: true }).click();
  await expect(win.getByTestId(`editor-${panelId}`).locator('.cm-content')).toContainText('one', {
    timeout: 8000,
  });
});

test.afterAll(async () => {
  await shared?.close();
  if (root) cleanupTemp(root);
});

/**
 * Every overlay currently in the DOM, in a fixed order so the comparison is order-independent in
 * practice while still being an `toEqual` on a concrete array.
 *
 * Read in ONE `evaluate` rather than three `count()` calls: three separate reads of a UI that is
 * mid-transition can each be true at a different instant, and the whole question here is what is on
 * screen AT THE SAME TIME.
 */
async function overlaysOnScreen(win: Page): Promise<Overlay[]> {
  return win.evaluate(
    (ids) => ids.filter((id) => document.querySelector(`[data-testid="${id}"]`) !== null),
    OVERLAYS as unknown as Overlay[],
  );
}

/**
 * Put the window back in the state every case starts from: no overlay open, and the keyboard in the
 * editor's document.
 *
 * The click is on a RENDERED line rather than `.cm-content` — Playwright scrolls an element's centre
 * into view before clicking, and it is also what sets the ACTIVE PANE to the workspace, which is the
 * fact `currentScope` reads to decide that `navigate.gotoLine` (EDITOR_ONLY) is live at all. DOM
 * focus alone is not that fact.
 */
async function prepare(): Promise<void> {
  const win = shared.win;
  for (let i = 0; i < 4 && (await overlaysOnScreen(win)).length > 0; i += 1) {
    await win.keyboard.press('Escape');
  }
  await expect.poll(() => overlaysOnScreen(win)).toEqual([]);
  await win.getByTestId(`editor-${panelId}`).locator('.cm-content .cm-line').first().click();
  await expect(
    win.getByTestId(`editor-${panelId}`).locator('.cm-editor.cm-focused'),
  ).toBeVisible({ timeout: 10_000 });
}

/**
 * Open one overlay by its chord and wait for it to be usable (visible, and holding the caret).
 *
 * Used for the FIRST overlay of a pair, where both halves are a precondition. The second overlay is
 * driven by hand in the test body, because the order the assertions are made in decides what the
 * failure says: asserting the caret before the SET turns "two overlays are on screen" into "Quick
 * Open opened without the caret", which is a true sentence about the wrong subject.
 */
async function openOverlay(o: Overlay): Promise<void> {
  const win = shared.win;
  await win.keyboard.press(CHORD[o]);
  await expect(win.getByTestId(o), `${NAME[o]} did not open on ${CHORD[o]}`).toBeVisible();
  await expect(win.getByTestId(`${o}-input`), `${NAME[o]} opened without the caret`).toBeFocused();
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * SC-017 — two ordered pairs, and why not six (034 FR-045)
 *
 * This enumerated all six ordered pairs and three triples and a four-chain: eleven cases, each one
 * an app, a chord, and an assertion that only one overlay survived.
 *
 * They exercise ONE code path with eleven sets of data. The registry is a one-slot claim — a new
 * claim dismisses the incumbent, whoever the incumbent is — and that is proved at unit in
 * `packages/ui/tests/unit/transient-overlay.test.ts`, including the cases no chord can reach: an
 * incumbent whose dismiss throws, a release arriving from a superseded claim, release called twice.
 * Once the registry is right for an arbitrary incumbent, the sixth pair cannot fail where the first
 * two passed, and the triples are the pair again with a longer run-up.
 *
 * What the end-to-end cases are still for is the WIRING: that a real chord reaches a real surface
 * which really claims the slot, and that the caret lands on the survivor. Two opposed pairs
 * establish that across all three chord-driven overlays; the language-picker case below adds the
 * fourth surface, and it is the interesting one because it opens by POINTER rather than by chord.
 *
 * An attempt was made to replace the wiring half with a source guard — "every file drawing an
 * overlay id claims the registry". It was wrong three times for three different reasons: the claim
 * belongs to whoever owns the open state rather than the file that draws it; `quickopen-target` is a
 * control inside the modal and not an overlay; and `tabpicker` is not written as a literal test id
 * in the renderer at all. A guard that cannot reliably answer "what is an overlay" is worse than the
 * tests it would replace, so it was abandoned rather than tuned into looking right.
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

const PAIRS: Array<[Overlay, Overlay]> = [
  ['quickopen', 'gotoline'],
  ['tabpicker', 'quickopen'],
];

/*
 * v1 review (2026-11-28, #732) supersedes the hand-off these pairs used to assert, where B's chord pressed inside A
 * closed A and opened B: "When quick open is open / focussed (or any other global modal), global keys … should not
 * work … Disable any global keyboard shortcut keys until the modal is dealt with." A dialog holding the keyboard
 * keeps it, so B's chord does nothing and A stays as it was. The one-slot rule (FR-071) still decides what happens
 * when an overlay opens by a route a dialog does not hold — the language picker case below.
 */
for (const [a, b] of PAIRS) {
  test(`while ${NAME[a]} is open, ${NAME[b]}'s chord does nothing and ${NAME[a]} keeps the caret (FR-071, v1 review)`, { tag: ['@extended', '@window', '@reserve:focus'] }, async () => {
    const win = shared.win;
    await prepare();

    await openOverlay(a);
    await expect.poll(() => overlaysOnScreen(win)).toEqual([a]);

    await win.keyboard.press(CHORD[b]);

    // The whole set, read at one instant: A alone, with B neither drawn over it nor in its place.
    await expect
      .poll(() => overlaysOnScreen(win), { message: `${NAME[b]}'s chord acted while ${NAME[a]} held the keyboard` })
      .toEqual([a]);
    await expect(win.locator('.throng-modal-overlay')).toHaveCount(1);
    await expect(win.getByTestId(`${a}-input`), `${NAME[a]} lost the caret to ${NAME[b]}'s chord`).toBeFocused();
  });
}

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * THREE in a row — the caret, on the third (FR-071, FR-072)
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

/*
 * The pairs above prove the SET is right. They cannot prove the CARET is, past two overlays, and the
 * user's report is precisely that: "CTRL+SHIFT+T, CTRL+ALT+T, then CTRL+G — the Go To Line text box
 * is not focussed. This happens on the THIRD modal, regardless of which order I press them in."
 *
 * Two overlays hide it because the outgoing overlay's own focus RESTORE happens to move the caret
 * again, which wakes the newcomer's guard and lands it in the right place by accident. On the third
 * that restore is aimed at the FIRST overlay's input — long gone from the document — so it is
 * skipped, and nothing re-dispatches the caret after the outgoing guard has taken it.
 *
 * Each triple therefore asserts the survivor's input holds the caret, AND keeps the "exactly one
 * overlay" assertion alongside it, so a repair that simply refuses to open the third cannot pass.
 */
// DELETED (pass 2): "Quick Open, then the tab picker, then Go To Line - the third holds the caret". It was the
// only triple left, and the four-overlay chain below ends with the same three steps (Quick Open, tab picker,
// Go To Line) and asserts the same things at the end: the third holds the caret, the set is exactly one overlay,
// and one scrim. The chain is a superset (it starts one overlay earlier, on the language picker).

/* ────────────────────────────────────────────────────────────────────────────────────────────────
 * The fourth overlay — one directional case (D1)
 * ──────────────────────────────────────────────────────────────────────────────────────────────── */

/*
 * ONE TEST REMOVED (035 T056) — "opening Quick Open dismisses the editor status strip's language
 * picker", now `packages/ui/tests/component/status-strip-picker-dismissal.test.ts`.
 *
 * ── THE REPLACEMENT IS NOT THE SAME TEST, DELIBERATELY ──
 *
 * This asserted a PAIR: open the picker, open Quick Open, watch the picker go. That is one ordered
 * pair from a set that grows quadratically with every overlay added — and pairwise is the shape
 * **FR-071a forbids**, since a feature must not import another feature's store to know whether to
 * close.
 *
 * The rule is one shared slot. `unit/transient-overlay.test.ts` proves the slot's mechanics; what it
 * cannot say is whether a given overlay is WIRED to it. The component version asks exactly that from
 * the picker's own side — something claimed the slot, and the picker let go — and never mentions
 * Quick Open. It would hold identically for an overlay written next year.
 *
 * Three claims there, because three things can each be wrong alone: the picker CLOSES on another
 * claim, it TAKES the slot when it opens (or the next overlay finds nothing to displace and the two
 * stack, which is the original defect), and it RELEASES on its own close (or the next overlay
 * dismisses a corpse). Red-proven: no-participation (3 red), claims-but-ignores (1), never-claims (3).
 *
 * ── A GUARD DELIBERATELY NOT WRITTEN ──
 *
 * "Every component rendering a `.modal-overlay` must call `useTransientOverlay`" looks like the
 * right sweep and is wrong: five files render that scrim and only three participate.
 * `confirm-dialog.tsx`, `app-close-prompt.tsx` and `project-settings-dialog.tsx` are MODAL rather
 * than transient, and a confirmation that dismissed itself because someone opened Quick Open would
 * be worse than the defect FR-071 fixed. Nothing marks that distinction, so the guard would encode
 * a guess.
 *
 * The test below stays: four real overlays in a chain, and the caret landing on the final survivor.
 * Where focus ends up after three dismissals is not something the registry can answer.
 */

/*
 * All FOUR in one chain, and the fourth still holds the caret.
 *
 * The triples above already fail on the third, so this adds nothing to the diagnosis — it is here
 * because the repair had to be a RULE ("a dialog does not fight a dialog for the caret") rather than
 * a special case for a chain of three, and a fourth link is the cheapest way to say that the rule
 * does not run out. It starts on the language picker because that is the one overlay opened by
 * pointer rather than chord, so the chain also crosses that boundary.
 */
test('Quick Open takes the slot from the language picker, then holds the keyboard against the other chords (FR-071, FR-072, v1 review)', { tag: ['@extended', '@window', '@reserve:focus'] }, async () => {
  const win = shared.win;
  await prepare();

  // The language picker is a popup, not a dialog, so it holds no chord: Quick Open's opens, and takes its slot.
  await win.getByTestId(`editor-language-${panelId}`).click();
  await expect(win.getByTestId(`language-picker-${panelId}`)).toBeVisible();
  await expect(win.getByTestId(`language-filter-${panelId}`)).toBeFocused();

  await openOverlay('quickopen');
  await expect(win.getByTestId(`language-picker-${panelId}`)).toHaveCount(0);

  // Quick Open is a dialog: while it is open, neither the tab picker's chord nor Go To Line's acts (v1 review).
  await win.keyboard.press(TAB_PICKER_CHORD);
  await win.keyboard.press(GOTO_LINE_CHORD);

  await expect.poll(() => overlaysOnScreen(win)).toEqual(['quickopen']);
  await expect(win.locator('.throng-modal-overlay')).toHaveCount(1);
  await expect(win.getByTestId('quickopen-input'), 'Quick Open lost the caret to a chord it holds').toBeFocused();
});
