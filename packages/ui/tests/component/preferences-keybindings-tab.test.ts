/**
 * The Key Bindings TAB — the scope column, the typeahead, and a scope-aware clash (016 FR-017b0,
 * 015 FR-017/SC-019, 007 FR-034).
 *
 * MIGRATED FROM `packages/ui/tests/e2e/preferences-keybindings.e2e.ts` and
 * `packages/ui/tests/e2e/preferences-row-actions.e2e.ts` (034 FR-045).
 *
 * `preferences-capture-modal.test.ts` already covers the MODAL in isolation, handed a two-action
 * `bindings` map written by hand. This file is the tab AROUND it, and the difference is the whole
 * reason it exists: the tab renders `KEYBINDINGS_METADATA` against the real `DEFAULT_KEYBINDINGS`
 * and the real `COMMAND_SCOPES`, so what it says about `Ctrl+X` appearing twice, and about which of
 * those two a third command actually clashes with, is a statement about the SHIPPED command table
 * rather than about a fixture.
 *
 * Nothing here needed an application. `useKeybindings()` reads a context whose default IS
 * `DEFAULT_KEYBINDINGS`; `useOnEntry()` defaults the same way. The three E2E tests that came here
 * touched no file on disk — they opened a second Electron window, read text out of it, and closed
 * it again.
 *
 * ══ WHAT STAYED AN E2E, and none of it is a near miss ══
 *
 *  - **~~Every test that reads `keybindings.json`.~~ SUPERSEDED (035 T034).** This said that
 *    capture-adds-a-chord, a bare single key, a pill removing its own chord and Reassign all assert
 *    the FILE, and that *"whether that map survives the write path is the config store's claim, not
 *    this component's"*. The decomposition was right; it just left the other half of the sentence
 *    homeless. The store's half is now proven twice —
 *    `contract/config-write-patch.contract.test.ts` for the write, and
 *    `component/config-store-adoption.test.ts` for a written document being adopted — and the tab's
 *    own half, that it hands the write path the right map at all, was asserted NOWHERE. All four
 *    came down; see "the tab hands the write path the map it built" below.
 *  - **The two `user-select: none` assertions.** They read `getComputedStyle(el).userSelect` for a
 *    value INHERITED from the application stylesheet. jsdom applies no real cascade, so asserting it
 *    here would be asserting about jsdom — 034 FR-049 exactly.
 *  - **"clear unbinds an action entirely, and reset brings the chords back"** (row-actions). Its
 *    reset half goes through `window.throng.config.resetBinding`, a main-process IPC that restores
 *    the FULL shipped chord set; only the clear half is rendering. A partial replacement is not a
 *    replacement (034 FR-047), so it stays whole. The rendering half is asserted below anyway,
 *    because a component that stopped showing "unbound" would leave that E2E passing on a file.
 *
 * ══ ANTI-VACUITY CONTROL ══
 *
 * Delete the `ResetNoticeProvider` from `mountTab` below. `useResetNotice()` throws outside its
 * provider (`reset-notice.tsx`), the tab fails to render, and **every test in this file fails**.
 * The same is true of `ContextMenuProvider` and `NotificationProvider`, which throw the same way —
 * three independent controls, one required render.
 *
 * That control is load-bearing here rather than decorative: four of these assertions are about
 * something being ABSENT from the document (a filtered-out row, a chord a cancel did not steal),
 * and every absence assertion in a tree that rendered nothing passes.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_KEYBINDINGS,
  KEYBINDINGS_METADATA,
  descriptorsForThisPlatform,
  resetBindingValue,
  THRONG_THEME,
  WINDOWS_HOST_TRAITS,
  configureHostTraits,
  macosHostTraits,
  type Keybindings,
} from '@throng/core';
import { KeybindingsTab } from '../../src/renderer/preferences/keybindings-tab.js';
import { ConfigProvider } from '../../src/renderer/config/config-store.js';
import { ContextMenuProvider } from '../../src/renderer/context-menu-provider.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ResetNoticeProvider } from '../../src/renderer/preferences/reset-notice.js';

beforeEach(() => {
  // 056 FR-016 folds sections by default; these cases drive rows, so open the sections (research R10).
  window.history.replaceState(null, '', '/?foldDefault=open');
});

/**
 * The tab, inside the three providers the preferences window mounts around it.
 *
 * No config provider: `ConfigContext` defaults to `DEFAULT_KEYBINDINGS`, which is the shipped table
 * these tests are about. Putting a fixture there instead would turn every claim below into a claim
 * about the fixture.
 */
function mountTab(): { user: ReturnType<typeof userEvent.setup> } {
  render(
    createElement(
      NotificationProvider,
      null,
      createElement(
        ResetNoticeProvider,
        null,
        createElement(ContextMenuProvider, null, createElement(KeybindingsTab)),
      ),
    ),
  );
  return { user: userEvent.setup({ delay: null }) };
}

/** The scope pills of one command's row. */
const scopes = (action: string): HTMLElement[] =>
  Array.from(screen.getByTestId(`binding-${action}-scope`).querySelectorAll('.keybinding-scope'));

const chordText = (action: string): string =>
  screen.getByTestId(`binding-${action}-chord`).textContent ?? '';

const search = (): HTMLElement => screen.getByTestId('keybindings-search');

/**
 * Press a chord the way the capture modal hears one: keydown then keyup on `window`.
 *
 * `act` because the modal listens on `window` rather than on a React element, so the state it sets
 * lands outside React's batching — without it the RENDERED conflict is not there yet while a mock
 * would already have recorded its call. `preferences-capture-modal.test.ts` records the same trap.
 */
function press(key: string, mods: Partial<KeyboardEventInit> = {}): void {
  const init = { key, bubbles: true, ...mods } as KeyboardEventInit;
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', init));
    window.dispatchEvent(new KeyboardEvent('keyup', init));
    // 046 iterate round 5 (FR-124): the capture records once EVERY key is up, so a press ends with
    // the modifier keyups a real keyboard sends — each released in turn, the last reporting none.
    const held = { ctrlKey: !!init.ctrlKey, shiftKey: !!init.shiftKey, altKey: !!init.altKey, metaKey: !!init.metaKey };
    const names: [keyof typeof held, string][] = [['shiftKey', 'Shift'], ['altKey', 'Alt'], ['metaKey', 'Meta'], ['ctrlKey', 'Control']];
    for (const [flag, name] of names) {
      if (!held[flag]) continue;
      held[flag] = false;
      window.dispatchEvent(new KeyboardEvent('keyup', { key: name, bubbles: true, ...held }));
    }
  });
}

/**
 * 016 FR-017b0 · T110 — the SCOPE column.
 *
 * `Ctrl+X` appears twice in this list and that is correct: one cuts a LINE in an editor, the other
 * cuts a FILE in the tree, and they can never both fire. The scope is the only thing on screen that
 * says so. Without it a user sees the duplicate, concludes throng is broken, and "fixes" it by
 * rebinding one of the two — breaking something that worked.
 */
describe('where a command is live (FR-017b0)', () => {
  it('shows the two commands that share Ctrl+X, each with the scope that makes it legitimate', () => {
    mountTab();
    expect(screen.getByTestId('binding-editor.cutLine-scope')).toHaveTextContent('Editor');
    expect(screen.getByTestId('binding-file.cut-scope')).toHaveTextContent('File Explorer');
    expect(chordText('editor.cutLine')).toContain('Ctrl+X');
    expect(chordText('file.cut')).toContain('Ctrl+X');
  });

  // DELETED (zero value): "raises no clash warning for the duplicate". It captured nothing, so the capture modal
  // was never mounted; it stayed green under findConflict always returning 'file.cut' and under findConflict
  // dropping its scope filter. The scope-aware clash is proven by "a clash between commands whose scopes intersect".

  it('reads "Everywhere" as ONE pill for a window-level command', () => {
    // Listing all three contexts says the same thing less clearly and would drown the rows that
    // carry real information.
    mountTab();
    const pills = scopes('focus.left');
    expect(pills).toHaveLength(1);
    expect(pills[0]).toHaveTextContent('Everywhere');
  });

  it('gives a command live in the panels but not the tree TWO SEPARATE pills', () => {
    // Joined into one, "Editor · Terminal" reads as a single exotic scope rather than two ordinary
    // ones.
    mountTab();
    // 073 FR-035 — Save is live in a preview too (the CSV Preview Editor saves by it).
    expect(scopes('editor.save').map((p) => p.textContent)).toEqual(['Editor', 'Preview', 'Terminal']);
  });
});

/**
 * 007 FR-034 + 016 FR-017b2 — a REAL clash still warns, and Cancel steals nothing.
 *
 * This is the journey a scope-aware `findConflict` could quietly destroy. Make it a shade too
 * permissive and the last writer silently takes the chord, which FR-017b2 bans. Nothing else catches
 * it: the scope table above would still be right, and the only symptom is a binding the user never
 * agreed to give up.
 */
describe('a clash between commands whose scopes intersect', () => {
  it('warns, and names the command it would take the chord FROM', async () => {
    const { user } = mountTab();
    // Both editor-scoped, so their scopes intersect: `editor.indentLines` capturing Ctrl+X is a
    // genuine clash with `editor.cutLine`.
    await user.dblClick(screen.getByTestId('binding-editor.indentLines'));
    press('x', { ctrlKey: true });

    const conflict = screen.getByTestId('capture-conflict');
    expect(conflict).toBeVisible();
    expect(conflict).toHaveTextContent('Ctrl+X');
    // …and it is the EDITOR one, not `file.cut` — which holds the same chord and is named nowhere,
    // because an explorer command and an editor command can never both fire. The E2E could not
    // make this half of the claim; it only checked that a warning appeared.
    expect(conflict).toHaveTextContent('editor.cutLine');
    expect(conflict.textContent ?? '').not.toContain('file.cut');
  });

  it('Cancel leaves BOTH bindings exactly as they were — the chord is not stolen', async () => {
    const { user } = mountTab();
    await user.dblClick(screen.getByTestId('binding-editor.indentLines'));
    press('x', { ctrlKey: true });
    expect(screen.getByTestId('capture-conflict')).toBeVisible();

    await user.click(screen.getByTestId('capture-cancel'));

    expect(screen.queryByTestId('capture-modal')).toBeNull();
    // The positive half first, so the two absence checks below cannot pass on an empty tree.
    expect(chordText('editor.cutLine')).toContain('Ctrl+X');
    expect(chordText('editor.indentLines')).toContain('Tab');
    expect(chordText('editor.indentLines')).not.toContain('Ctrl+X');
  });
});

/**
 * 015 FR-017 / SC-019 — the typeahead narrows by NAME and by CHORD.
 *
 * `filterFields` is proved on its own in `packages/core/tests/unit/settings-search.test.ts`. What is
 * asserted here is the thing that unit test structurally cannot say: that this tab hands it the
 * CHORD ARRAY as the value, so a binding is findable by what it is bound TO. Hand it `d.description`
 * instead and every pure test still passes while the feature is gone.
 *
 * The filter is debounced (150 ms), which is why each search is awaited rather than asserted
 * immediately.
 */
describe('the key bindings typeahead (FR-017, SC-019)', () => {
  it('narrows by NAME and by CHORD, says so when nothing matches, and brings the whole list back when cleared', async () => {
    // Chained from four tests on four mounts (audit, component-2a); each step ends by clearing, so the
    // next starts from the whole list.
    const { user } = mountTab();
    expect(screen.getByTestId('binding-zoom.in')).toBeVisible();
    // The control must share NO token with the query. `focus.left` looks like the obvious choice
    // and is the wrong one: `fieldHaystack` includes the GROUP, and its group is 'Focus & Zoom'.
    // `editor.cutLine` is in 'Editor' and carries no 'zoom' in key, label, description or chords.
    expect(screen.getByTestId('binding-editor.cutLine')).toBeVisible();

    // By NAME.
    await user.type(search(), 'zoom');
    await waitFor(() => expect(screen.queryByTestId('binding-editor.cutLine')).toBeNull());
    expect(screen.getByTestId('binding-zoom.in')).toBeVisible();
    await user.click(screen.getByTestId('keybindings-search-clear'));
    await waitFor(() => expect(screen.getByTestId('binding-editor.cutLine')).toBeVisible());

    // By CHORD — what you actually remember when you want to know what a key does. `focus.left`
    // ships bound to exactly this and its name contains no part of it.
    // 046 iterate round 1 (FR-102): focus.left's shipped chord moved to tier 1.
    await user.type(search(), 'Ctrl+Shift+Alt+ArrowLeft');
    // BOTH assertions inside the wait. Waiting only on `focus.left` being visible waits for
    // something already true of the UNFILTERED list, so it returns on the first tick and the
    // absence below is then read before the 150 ms debounce has applied — green or red by timing.
    await waitFor(() => {
      expect(screen.getByTestId('binding-focus.left')).toBeVisible();
      expect(screen.queryByTestId('binding-zoom.in')).toBeNull();
    });
    await user.click(screen.getByTestId('keybindings-search-clear'));
    await waitFor(() => expect(screen.getByTestId('binding-zoom.in')).toBeVisible());

    // Says so when a query matches nothing, rather than showing an empty page.
    await user.type(search(), 'zzzznothing');
    await waitFor(() => expect(screen.getByTestId('keybindings-search-empty')).toBeVisible());
    expect(screen.queryByTestId('binding-zoom.in')).toBeNull();

    // The clear is IMMEDIATE, never debounced — it cancels the pending filter rather than joining
    // the queue behind it — and brings the whole list back.
    await user.click(screen.getByTestId('keybindings-search-clear'));
    expect(search()).toHaveValue('');
    await waitFor(() => expect(screen.getByTestId('binding-zoom.in')).toBeVisible());
    expect(screen.queryByTestId('keybindings-search-empty')).toBeNull();
  });

  // 079 US1 — the tab draws the shared ranked order; the ranking's truth table is the unit suite's
  // (`packages/core/tests/unit/settings-search.test.ts`). This asserts only that the tab follows it.
  it('puts Go To Line first for "go to line", and requires every word (079 FR-001, FR-004)', async () => {
    const { user } = mountTab();
    await user.type(search(), 'go to line');
    await waitFor(() => {
      const rows = screen.getAllByTestId(/^binding-/).filter((el) => !/^binding-.*-/.test(el.getAttribute('data-testid') ?? ''));
      expect(rows[0]).toHaveAttribute('data-testid', 'binding-navigate.gotoLine');
    });
    await user.click(screen.getByTestId('keybindings-search-clear'));
    // Under OR, "zoom" alone would have kept the zoom rows; every word must match now.
    await user.type(search(), 'zoom zzzznothing');
    await waitFor(() => expect(screen.getByTestId('keybindings-search-empty')).toBeVisible());
    expect(screen.queryByTestId('binding-zoom.in')).toBeNull();
  });
});

/**
 * 015 FR-016 — an unbound action reads "unbound" and stops offering a clear.
 *
 * NOT a replacement for the E2E that owns this (`preferences-row-actions.e2e.ts`, "clear unbinds an
 * action entirely, and reset brings the chords back"): that test's reset half goes through
 * `resetBinding`, a main-process IPC, and asserts `keybindings.json`. It stays whole (FR-047).
 *
 * What this adds is the rendering the E2E would keep passing without: a tab that wrote `[]` to the
 * file and went on drawing the old pills satisfies every file assertion in it.
 */
describe('an unbound action (FR-016)', () => {
  it('draws its chords as removable pills while it HAS chords', () => {
    mountTab();
    const row = screen.getByTestId('binding-zoom.in-chord');
    expect(row).not.toHaveTextContent('unbound');
    // `zoom.in` ships with several chords, and each gets its own pill and its own remove control.
    expect(within(row).getByTestId('binding-zoom.in-pill-0')).toBeVisible();
    expect(within(row).getByTestId('binding-zoom.in-remove-0')).toBeVisible();
    expect(screen.getByTestId('binding-clear-zoom.in')).toBeEnabled();
  });

  it('offers a clear on EVERY action, because unbound is a valid state for all of them', () => {
    // Unlike a setting, no key binding declares clearability — the tab passes `clearable` purely on
    // whether the action currently holds a chord. So the affordance is enabled on every shipped row,
    // and the only thing that would disable it is the action already being empty.
    mountTab();
    for (const action of ['editor.cutLine', 'file.cut', 'focus.left', 'editor.save']) {
      expect(screen.getByTestId(`binding-clear-${action}`), action).toBeEnabled();
    }
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * The TAB's wiring: the modal in, the write path out
 * (007 FR-031/FR-033/FR-033b, migrated from preferences-keybindings.e2e.ts
 *  :128, :143, :179, :210 — 035 T034/T062)
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * ══ WHY THESE FOUR CAME DOWN, HAVING BEEN KEPT ══
 *
 * The header above says they stayed because they assert `keybindings.json`, and *"whether that map
 * survives the write path is the config store's claim, not this component's"*. That was correct when
 * it was written and it is the right decomposition — it just left the OTHER half of the sentence
 * homeless. The store's claim is now proven twice over: `contract/config-write-patch.contract.test.ts`
 * for the write itself, and `component/config-store-adoption.test.ts` for a written document being
 * adopted (035 T060/T062). What was never asserted anywhere is the tab's own half: **that it hands
 * the write path the right map at all.**
 *
 * So these do not assert the file, and they are not a weaker version of the tests that did. They
 * assert the seam between two things that are each already proven, which is the only part the E2E
 * was uniquely able to see — and it saw it by launching Electron, opening a second window, and
 * reading a file back.
 *
 * `preferences-capture-modal.test.ts` owns the modal's own behaviour (ADD-not-replace, a bare single
 * key, the conflict) against a hand-written two-action map. Nothing below re-asserts that. What is
 * below is: does a double-click open the modal for the RIGHT action, and does what comes back reach
 * `writeConfig` intact.
 */

/** The keybindings documents handed to the bridge, newest last. */
function recordWrites(): { docs: Array<{ version: unknown; bindings: Record<string, string[]> }> } {
  const docs: Array<{ version: unknown; bindings: Record<string, string[]> }> = [];
  // The document main keeps: each per-action patch (082 FR-136) lands on it, and every landing is a snapshot.
  const disk = { version: DEFAULT_KEYBINDINGS.version as unknown, bindings: structuredClone(DEFAULT_KEYBINDINGS.bindings) as Record<string, string[]> };
  Reflect.set(window, 'throng', {
    config: {
      setBinding: (action: string, chords: string[]) => {
        disk.bindings[action] = [...chords];
        docs.push(structuredClone(disk));
        return Promise.resolve({ ok: true });
      },
      write: () => Promise.resolve({ ok: true }),
      writePatch: () => Promise.resolve({ ok: true }),
    },
  });
  return { docs };
}

/** The most recent bindings map the tab wrote, or null if it wrote nothing. */
const lastMap = (docs: Array<{ bindings: Record<string, string[]> }>): Record<string, string[]> | null =>
  docs.length === 0 ? null : docs[docs.length - 1].bindings;

describe('the tab hands the write path the map it built (FR-033)', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'throng');
  });

  it('a double-click opens the capture modal for THAT action', async () => {
    /*
     * The wiring IN. The modal is shared by every row, so opening the wrong one is a real and
     * invisible failure: the user rebinds a command they never chose and the chord still lands.
     */
    recordWrites();
    const { user } = mountTab();

    await user.dblClick(screen.getByTestId('binding-view.toggleProjects'));

    const modal = await screen.findByTestId('capture-modal');
    expect(modal).toBeVisible();
    // The modal names the action it is capturing for — which is what makes it the right one.
    expect(modal.textContent ?? '').toMatch(/projects/i);
  });

  it('the row\'s Add binding button opens the capture modal for THAT action, from the keyboard', async () => {
    // 083 slice 1 row 1 — a double-click is the pointer's route; a keyboard-only user needs a control.
    recordWrites();
    const { user } = mountTab();

    const add = screen.getByTestId('binding-view.toggleProjects-add');
    expect(add.tagName).toBe('BUTTON');
    expect(add).toHaveAccessibleName(/add a binding/i);
    // Drawn as the row's other icon actions (undo, revert, clear) are.
    expect(add.classList.contains('settings-row__action')).toBe(true);
    add.focus();
    await user.keyboard('{Enter}');

    const modal = await screen.findByTestId('capture-modal');
    expect(modal.textContent ?? '').toMatch(/projects/i);
  });

  it('a captured chord reaches writeConfig ADDED to what was bound, not replacing it', async () => {
    /*
     * Migrated from `:128`. The E2E polled `keybindings.json` for
     * `['Ctrl+Alt+B', 'Ctrl+K']`; this asserts the same array at the moment the tab hands it over.
     *
     * The ADD is the load-bearing half either way: replacing would silently take away a binding the
     * user never asked to lose, and both the old array and the new one contain `Ctrl+K`.
     */
    const { docs } = recordWrites();
    const { user } = mountTab();

    await user.dblClick(screen.getByTestId('binding-view.toggleProjects'));
    await screen.findByTestId('capture-modal');
    press('k', { ctrlKey: true });

    await waitFor(() => expect(docs.length).toBeGreaterThan(0));
    // 046 iterate round 1 (FR-102): view.toggleProjects' shipped chord moved to tier 1, and to J by
    // iterate round 3 (FR-117).
    expect(lastMap(docs)?.['view.toggleProjects']).toEqual(['Ctrl+Shift+Alt+U', 'Ctrl+K']); // U since 083 Phases 2b and 3

    // The document version is main's to carry now (082 FR-136): the tab sends one action's chords and no document,
    // which `contract/config-set-binding.contract.test.ts` proves.
  });

  it('a bare single key binds, with no modifier required', async () => {
    // Migrated from `:143`. F8 is unbound in the shipped table, so it adds cleanly.
    const { docs } = recordWrites();
    const { user } = mountTab();

    await user.dblClick(screen.getByTestId('binding-view.toggleExplorer'));
    await screen.findByTestId('capture-modal');
    press('F8');

    await waitFor(() => expect(docs.length).toBeGreaterThan(0));
    // 046 iterate round 1 (FR-102): view.toggleExplorer's shipped chord moved to tier 1, and to K by
    // iterate round 3 (FR-117).
    expect(lastMap(docs)?.['view.toggleExplorer']).toEqual(['Ctrl+Shift+Alt+O', 'F8']); // O since 083 Phases 2b and 3
  });
});

describe('removing one chord removes only that chord (FR-033b)', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'throng');
  });

  it('writes the action WITHOUT the removed chord, and every other action untouched', async () => {
    /*
     * Migrated from `:179`. The E2E asserted the one action's array in the file; this asserts that
     * array AND that nothing else in the document moved — which is the failure that would actually
     * hurt (a remove that rebuilds the map from a stale copy takes other actions with it) and which
     * reading one key out of a file cannot see.
     */
    const { docs } = recordWrites();
    const { user } = mountTab();

    // An action with two shipped chords, so removing one leaves something behind to check.
    const target = Object.entries(DEFAULT_KEYBINDINGS.bindings).find(
      ([, chords]) => (chords as string[]).length >= 2,
    );
    expect(target, 'the shipped table must have a multi-chord action for this test to mean anything')
      .toBeTruthy();
    const [action, chords] = target as [string, string[]];

    await user.click(screen.getByTestId(`binding-${action}-remove-0`));

    await waitFor(() => expect(docs.length).toBeGreaterThan(0));
    const map = lastMap(docs) ?? {};
    expect(map[action]).toEqual(chords.slice(1));

    // Every OTHER action is byte-identical to the shipped table.
    for (const [other, expected] of Object.entries(DEFAULT_KEYBINDINGS.bindings)) {
      if (other === action) continue;
      expect(map[other], `${other} must not have moved`).toEqual(expected);
    }
  });
});

describe('the chord pill context menu is the SHARED menu and removes the chord (FR-019)', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'throng');
  });

  it('opens on right-click with the shared class and one icon, and Remove writes that action without the chord', async () => {
    /*
     * Migrated from menus.e2e.ts "the Key Bindings chord menu is the SHARED menu, and still removes the
     * chord". The menu is the shared `context-menu` component (class, an icon the bespoke one never had)
     * and Remove hands the write path the action's chords minus the one clicked. The file write itself is
     * `integration/config-store.integration.test.ts`. Mutation: Remove leaving the chord in place, or the
     * menu dropping the shared class, turns this red.
     */
    const { docs } = recordWrites();
    const { user } = mountTab();
    const action = 'view.toggleProjects';
    const shipped = DEFAULT_KEYBINDINGS.bindings[action] as string[];

    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId(`binding-${action}-pill-0`) });

    const menu = await screen.findByTestId('binding-context-menu');
    expect(menu, 'it is the shared menu component').toHaveClass('context-menu');
    expect(menu.querySelectorAll('.icon'), 'it carries an icon').toHaveLength(1);

    await user.click(screen.getByTestId('binding-context-remove'));

    await waitFor(() => expect(docs.length).toBeGreaterThan(0));
    expect(lastMap(docs)?.[action], 'the clicked chord is gone, the rest stay').toEqual(shipped.slice(1));
  });
});

describe('Reassign moves a chord between two actions (FR-033/034)', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'throng');
  });

  it('writes BOTH actions in one document — added to the new owner, gone from the old', async () => {
    /*
     * Migrated from `preferences-keybindings.e2e.ts:210`.
     *
     * The tests above this one already cover the WARNING (that a real clash is detected, and that it
     * names the command it would take the chord from) and CANCEL (that neither binding moves). What
     * had no home below E2E is the Reassign action itself, and it is the one with two halves that
     * can fail independently:
     *
     *   - the chord is ADDED to the new owner rather than replacing what it already holds;
     *   - the chord is REMOVED from the old one.
     *
     * A reassign that only adds leaves the chord bound twice, which is the state the conflict
     * warning exists to prevent. A reassign that only removes silently unbinds a command. The E2E
     * asserted both by polling the file twice; both are asserted here in ONE document, which is
     * strictly stronger — the two file polls could each have read a different write.
     *
     * `Ctrl+Shift+Alt+U` is chosen because `view.toggleProjects` actually holds it (046 iterate round
     * 1, FR-102: moved to tier 1; iterate round 3, FR-117: B to J, B now being `focus.projects`'; 083 Phases 2b
     * and 3: J to U, J now being `focus.left`').
     * Using any other chord raises no conflict, the Reassign control never appears, and the test
     * would quietly stop testing this path (026 / #165 records exactly that happening).
     */
    const { docs } = recordWrites();
    const { user } = mountTab();

    await user.dblClick(screen.getByTestId('binding-view.toggleExplorer'));
    await screen.findByTestId('capture-modal');
    press('u', { ctrlKey: true, altKey: true, shiftKey: true });

    // The conflict must be real, or there is nothing to reassign — asserted, not assumed.
    expect(await screen.findByTestId('capture-conflict')).toBeVisible();
    await user.click(screen.getByTestId('capture-reassign'));

    // One patch per action now (082 FR-136): both have landed once the old owner is empty.
    await waitFor(() => expect(lastMap(docs)?.['view.toggleProjects']).toEqual([]));
    const map = lastMap(docs) ?? {};
    // Additive for the new owner: it keeps what it had.
    expect(map['view.toggleExplorer']).toEqual(['Ctrl+Shift+Alt+O', 'Ctrl+Shift+Alt+U']);
    // And the previous owner loses it.
    expect(map['view.toggleProjects']).toEqual([]);
  });

  it('a conflict stops the capture and puts focus on Reassign, so the keyboard can press it (083 slice 1 row 2)', async () => {
    const { docs } = recordWrites();
    const { user } = mountTab();

    screen.getByTestId('binding-view.toggleExplorer-add').focus();
    await user.keyboard('{Enter}');
    await screen.findByTestId('capture-modal');
    press('u', { ctrlKey: true, altKey: true, shiftKey: true });

    const reassign = await screen.findByTestId('capture-reassign');
    await waitFor(() => expect(reassign).toHaveFocus());
    // The trap and the button row skip elements with no offsetParent, which jsdom reports for every element; read it
    // as a browser would (confirm-modality.test.ts).
    const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get(this: HTMLElement): Element | null {
        return this.parentElement;
      },
    });
    try {
      // Tab is the dialog's again, not a chord: nothing takes it from the browser, and the capture neither records nor
      // refuses it. (Where the browser then puts focus, jsdom cannot show; the hand-test covers it.)
      const live = screen.getByTestId('capture-live').textContent;
      const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
      act(() => {
        reassign.dispatchEvent(tab);
      });
      expect(tab.defaultPrevented).toBe(false);
      expect(screen.getByTestId('capture-live').textContent).toBe(live);
      expect(screen.queryByTestId('capture-error')).toBeNull();
      // The arrows walk the buttons.
      await user.keyboard('{ArrowRight}');
      expect(screen.getByTestId('capture-retry')).toHaveFocus();
      await user.keyboard('{ArrowLeft}');
      expect(reassign).toHaveFocus();
    } finally {
      if (real) Object.defineProperty(HTMLElement.prototype, 'offsetParent', real);
      else Reflect.deleteProperty(HTMLElement.prototype, 'offsetParent');
    }
    await user.keyboard('{Enter}');

    await waitFor(() => expect(lastMap(docs)?.['view.toggleProjects']).toEqual([]));
    expect(lastMap(docs)?.['view.toggleExplorer']).toEqual(['Ctrl+Shift+Alt+O', 'Ctrl+Shift+Alt+U']);
  });

  it('Try again clears the conflict and captures the next press', async () => {
    const { docs } = recordWrites();
    const { user } = mountTab();

    await user.dblClick(screen.getByTestId('binding-view.toggleExplorer'));
    await screen.findByTestId('capture-modal');
    press('u', { ctrlKey: true, altKey: true, shiftKey: true });
    await user.click(await screen.findByTestId('capture-retry'));
    expect(screen.queryByTestId('capture-conflict')).toBeNull();

    press('F9', { ctrlKey: true, altKey: true, shiftKey: true });
    await waitFor(() => expect(lastMap(docs)?.['view.toggleExplorer']).toContain('Ctrl+Shift+Alt+F9'));
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * search-keybindings-editor.e2e.ts — the tab lists EVERY command, not some
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * Every rebindable command has a row (015 SC-006).
 *
 * MIGRATED FROM `packages/ui/tests/e2e/search-keybindings-editor.e2e.ts:122` (035 T055) —
 * `test('every search & scrollback command is listed in the Key Bindings editor (SC-006)')`.
 *
 * ══ THE MIGRATION MAKES THE CLAIM STRONGER, WHICH IS THE REASON TO MAKE IT ══
 *
 * That test opened a preferences window and looked for a row per action in two hand-written arrays
 * — thirteen search and scrollback commands, listed at the top of the spec file. A hand-written list
 * is a snapshot of what someone remembered on the day, and the failure it cannot catch is the one
 * that matters: a NEW command added to the registry and forgotten by the editor. It is not in the
 * array, so nothing looks for it, and the user simply cannot rebind it.
 *
 * The version below sweeps `KEYBINDINGS_METADATA` itself, so it covers every command that exists
 * today and every one added tomorrow, and it needs no maintenance to keep doing so.
 *
 * The registry's own completeness is `packages/core/tests/unit/keybindings-metadata.test.ts:9`
 * ("describes every ActionId and no unknown keys"). That half was already proven; this is the join
 * — that the tab actually renders what the registry holds — which was not.
 */
describe('the tab lists every rebindable command (SC-006)', () => {
  it('renders a row for EVERY descriptor in the registry that this platform offers', () => {
    mountTab();

    // 070: a macOS-only command (installing the `throng` command) has no row elsewhere — `onlyOn` says so.
    const missing = descriptorsForThisPlatform(KEYBINDINGS_METADATA).filter(
      (d) => screen.queryByTestId(`binding-${d.key}`) === null,
    ).map((d) => d.key);

    expect(
      missing,
      'a command in the registry with no row cannot be rebound by anyone, and nothing else notices',
    ).toEqual([]);
  });

  it('draws no row for a command this platform does not offer', () => {
    mountTab();
    const elsewhere = KEYBINDINGS_METADATA.filter((d) => !descriptorsForThisPlatform(KEYBINDINGS_METADATA).includes(d));
    expect(elsewhere.length, 'the registry has macOS-only commands, so this is not vacuous').toBeGreaterThan(0);
    expect(elsewhere.filter((d) => screen.queryByTestId(`binding-${d.key}`) !== null).map((d) => d.key)).toEqual([]);
  });

  it('sweeps a registry that is not empty — the check above is not vacuous', () => {
    // A `filter` over nothing returns nothing and passes. This is the guard on the guard.
    expect(KEYBINDINGS_METADATA.length).toBeGreaterThan(20);
  });

  it('lists the search and scrollback commands the migrated test named, by name', () => {
    /*
     * The sweep above subsumes these, and they are still written out: SC-006 is a requirement about
     * SEARCH being rebindable, and a sweep that went green because the registry had quietly lost
     * them would satisfy "every descriptor has a row" perfectly.
     *
     * This is the half of the E2E's hand-written array that was worth keeping — as an assertion that
     * these commands EXIST, which is a different claim from every existing command being listed.
     */
    mountTab();

    for (const action of [
      'search.find',
      'search.findNext',
      'search.findPrevious',
      'search.close',
    ]) {
      expect(screen.queryByTestId(`binding-${action}`), `${action} is missing`).not.toBeNull();
    }
  });
});

/**
 * 046 US2 (T036, FR-022, FR-070) — Next Project, Previous Project, Focus File Explorer and Focus
 * Projects, rebindable through the same capture path every other command already uses.
 *
 * 046 iterate round 1 (T097, FR-087) moved `focus.explorer` and `focus.projects` out of View and
 * into **Focus & Zoom**, beside the rest of the focus-movement family; `project.next` /
 * `project.previous` stay in View.
 */
describe('the four 046 side-pane commands (T036, FR-022, FR-070)', () => {
  it('appear in their groups, each with its label', () => {
    mountTab();

    const viewGroup = screen.getByTestId('keybindings-group-View');
    const viewText = viewGroup.textContent ?? '';
    for (const label of ['Next Project', 'Previous Project']) {
      expect(viewText, `"${label}" is not in the View group`).toContain(label);
    }
    for (const action of ['project.next', 'project.previous']) {
      expect(
        within(viewGroup).queryByTestId(`binding-${action}`),
        `${action}'s row is not inside the View group`,
      ).not.toBeNull();
    }

    const focusZoomGroup = screen.getByTestId('keybindings-group-Focus & Zoom');
    const focusZoomText = focusZoomGroup.textContent ?? '';
    for (const label of ['Focus File Explorer', 'Focus Projects']) {
      expect(focusZoomText, `"${label}" is not in the Focus & Zoom group`).toContain(label);
    }
    for (const action of ['focus.explorer', 'focus.projects']) {
      expect(
        within(focusZoomGroup).queryByTestId(`binding-${action}`),
        `${action}'s row is not inside the Focus & Zoom group`,
      ).not.toBeNull();
    }
  });

  // MOVED DOWN: "a rebinding changes what the chord RESOLVES to" — the resolver half is now
  // packages/core/tests/unit/keybindings-scope.test.ts ("resolves a newly added chord from the rebound
  // document"); the tab's write half repeats "a bare single key binds" and "a captured chord reaches writeConfig".
});

/**
 * 046 US3 (T048, FR-025/FR-026, scenario 3), SUPERSEDED by the iterate round 1 checkpoint
 * (FR-102/FR-107) — `zoom.reset` no longer carries the three default chords (`Ctrl+0`,
 * `Ctrl+Shift+0`, `Ctrl+MiddleClick`) this block originally named. `#390`'s `Ctrl+Shift+0` and the
 * plain-`Ctrl` trio are retired outright: the panel header's own Zoom submenu and the keyboard are
 * the routes now, and the gesture moved to the PANEL zoom (`panel.zoomReset`'s own
 * `Ctrl+MiddleClick`, FR-106). SUPERSEDED AGAIN by 046 iterate round 2 (FR-114) — the maintainer's
 * own words, mid-build: "The 'Zoom Reset' key bindings need to use the numpad zero, NOT the 0 key."
 * `zoom.reset` ships exactly ONE chord, the tier-1 `Ctrl+Shift+Alt+Numpad0`
 * (`packages/core/src/config/keybindings.ts`).
 *
 * "Lists the one chord" is `mountTab()`'s ordinary claim — it renders against `DEFAULT_KEYBINDINGS`
 * directly, which is exactly what the shipped row shows before any override exists.
 *
 * "Resetting it restores the chord" is a different claim, and it needs an override to reset FROM.
 * The reset action reads `window.throng.config.resetBinding` (015), NOT `writeConfig` — a channel
 * this file's other describe blocks deliberately do not simulate (see "an unbound action" above:
 * that round trip "stays whole" as an E2E because IT asserts the FILE). This block asserts no file;
 * it mounts the tab through a live `ConfigProvider` with a fake bridge that behaves the way the main
 * process does — `resetBinding` computes the shipped value with the SAME pure function core ships
 * (`resetBindingValue`) and pushes it back through `onChange`, the one channel a real reset actually
 * uses (`resetBinding` does not go through `write`/`writePatch`, so neither adoption path in
 * `config-store.tsx` ever sees it). "What a reset button does to the DOM" is a component-layer claim
 * on its own terms (docs/testing altitude), not a duplicate of the E2E it sits beside.
 */
describe('zoom.reset ships its tier-1 default chord (046 US3, T048, FR-025/026, superseded by FR-102/FR-107)', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'throng');
  });

  // Re-pinned for 083 Phase 1: the main-row Ctrl+Shift+Alt+0 joins the keypad zero.
  it('lists Ctrl+Shift+Alt+Numpad0, then Ctrl+Shift+Alt+0, and nothing else', () => {
    mountTab();
    const row = screen.getByTestId('binding-zoom.reset-chord');
    expect(within(row).getByTestId('binding-zoom.reset-pill-0')).toHaveTextContent('Ctrl+Shift+Alt+Numpad0');
    expect(within(row).getByTestId('binding-zoom.reset-pill-1')).toHaveTextContent('Ctrl+Shift+Alt+0');
    expect(within(row).queryByTestId('binding-zoom.reset-pill-2')).toBeNull();
  });

  /**
   * The tab through a real `ConfigProvider`, with `resetBinding` wired to the same pure function
   * core ships. `overrides` seeds a keybindings document the tab opens WITH — a user override to
   * reset FROM, the thing `mountTab()` above has no way to arrange.
   */
  function mountTabLive(overrides: Record<string, string[]>): { resetBinding: ReturnType<typeof vi.fn> } {
    let keybindings: Keybindings = { version: 1, bindings: { ...DEFAULT_KEYBINDINGS.bindings, ...overrides } };
    let push: ((payload: unknown) => void) | null = null;
    const resetBinding = vi.fn((action: string) => {
      const restored = resetBindingValue(keybindings, action);
      if (restored) {
        keybindings = restored;
        push?.({ settings: DEFAULT_APP_SETTINGS, theme: THRONG_THEME, keybindings });
      }
      return Promise.resolve({ ok: true });
    });
    Reflect.set(window, 'throng', {
      config: {
        get: () => Promise.resolve({ settings: DEFAULT_APP_SETTINGS, theme: THRONG_THEME, keybindings }),
        onChange: (cb: (payload: unknown) => void) => {
          push = cb;
          return () => {
            push = null;
          };
        },
        resetBinding,
      },
    });
    render(
      createElement(
        NotificationProvider,
        null,
        createElement(
          ConfigProvider,
          null,
          createElement(
            ResetNoticeProvider,
            null,
            createElement(ContextMenuProvider, null, createElement(KeybindingsTab)),
          ),
        ),
      ),
    );
    return { resetBinding };
  }

  it('resetting a user override restores both default chords (083 Phase 1)', async () => {
    mountTabLive({ 'zoom.reset': ['Ctrl+9'] });
    const user = userEvent.setup({ delay: null });

    await waitFor(() => expect(screen.getByTestId('binding-zoom.reset-pill-0')).toHaveTextContent('Ctrl+9'));
    expect(screen.getByTestId('binding-reset-zoom.reset')).toBeEnabled();

    await user.click(screen.getByTestId('binding-reset-zoom.reset'));

    await waitFor(() => {
      const row = screen.getByTestId('binding-zoom.reset-chord');
      expect(within(row).getByTestId('binding-zoom.reset-pill-0')).toHaveTextContent('Ctrl+Shift+Alt+Numpad0');
      expect(within(row).getByTestId('binding-zoom.reset-pill-1')).toHaveTextContent('Ctrl+Shift+Alt+0');
    });
  });
});

/**
 * 070 FR-029 — on macOS the stored `Meta` and `Alt` read as Cmd and Option, in Apple's modifier order; Windows and
 * Linux keep the token as written (every case above runs under the default Windows traits).
 */
describe('chords on macOS (070 FR-029)', () => {
  afterEach(() => configureHostTraits(WINDOWS_HOST_TRAITS));

  it('shows Cmd and Option, never Meta or Alt', () => {
    configureHostTraits(macosHostTraits('/tmp/throng', []));
    mountTab();
    expect(chordText('editor.save')).toContain('Cmd+S');
    expect(chordText('search.replace')).toContain('Option+Cmd+F');
    expect(chordText('focus.explorer')).toContain('Option+Shift+Cmd+M');
    expect(chordText('editor.save')).not.toContain('Meta');
  });
});
