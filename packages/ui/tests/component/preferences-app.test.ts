import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settleConfigWrites } from '../../src/renderer/config/write-config.js';
import {
  applyConfigPatch,
  DEFAULT_APP_SETTINGS,
  DEFAULT_KEYBINDINGS,
  THRONG_THEME,
  helpUrl,
  keyBindingGroupHelpUrl,
  settingGroupHelpUrl,
  themeGroupHelpUrl,
} from '@throng/core';
import { PreferencesApp } from '../../src/renderer/preferences/preferences-app.js';
import { effectiveHelpBase } from '../../src/renderer/help/help-opener.js';
import { colourOf, openColourHex } from './helpers/colour-field.js';

/**
 * The JSON editor, as a textarea — the seam `preferences-json-tab.test.ts` established.
 *
 * `StandaloneEditor` is a CodeMirror 6 view, and `.cm-content` is contenteditable: it has no value
 * setter, so there is no way to type into it from jsdom. Everything under test in this file is
 * UPSTREAM of that widget — the tab hands it a string and receives a string back — so a textarea
 * with exactly that contract exercises the real `onChange`, the real dirty tracking, the real gate
 * registration and the real `JsonDocumentNotice`.
 *
 * What the stub cannot see stays end-to-end, and it is the whole of what CodeMirror contributes:
 * syntax colouring, the caret surviving a programmatic sync, and the undo history not containing the
 * document load. Those are assertions about the EDITOR; this file is about the WINDOW.
 */
vi.mock('../../src/renderer/editor/standalone-editor.js', async () => {
  const { createElement: h } = await import('react');
  return {
    StandaloneEditor: ({
      value,
      onChange,
      testId,
    }: {
      value: string;
      onChange: (v: string) => void;
      testId?: string;
    }) =>
      h('textarea', {
        'data-testid': testId ?? 'json-editor',
        value,
        onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      }),
  };
});

/**
 * The PREFERENCES WINDOW as a whole — the exits an invalid JSON document blocks, and the ONE notice
 * that reports it (032 FR-017/FR-018/FR-019).
 *
 * PLACE AT: `packages/ui/tests/component/preferences-app.test.ts`
 * MIGRATED FROM `preferences-json.e2e.ts:423` and `:360`.
 *
 * ══ `PreferencesApp` NEEDS NO PROVIDERS AT ALL ══
 *
 * Established by spike before a line of this was written, as with `PanelPlaceholder` and `TabGroup`
 * before it. This component IS the window's root: it mounts `ThemeProvider`, `OnEntryProvider`,
 * `ConfigProvider`, `NotificationProvider`, `ConfirmProvider` and `ResetNoticeProvider` itself, so a
 * test supplies only `window.throng.config`. That is one seam, at the process boundary, and nothing
 * inside is stubbed.
 *
 * ══ WHY THIS PARTICULAR TEST IS WORTH THE MOUNT ══
 *
 * `preferences-json.e2e.ts:423` is the regression test for the defect `CLAUDE.md` holds up as its
 * worked example of *one condition, one notice*: an invalid document once reported itself three
 * ways — an inline banner, a toast when a tab switch was refused, and a strip at the top of the
 * window when a close was refused — and two of them told the user they could not leave while a
 * Discard button sat a few pixels away making that untrue.
 *
 * So the assertions are as much about what is ABSENT as what is shown, and every absence here is
 * paired with a positive in the same test: the notice is present and flashing, the refused tab is
 * not, `json-leave-blocked` is gone.
 */

const CFG = { appearance: { theme: 'throng' } };

/**
 * Main's side of the close gate (`preferences-window.ts`, `wireCloseGate`): the window's subscription, so a
 * test can ask "may I close?", and every reply it sends back. `holdWrites` keeps each `write` unanswered until
 * the test releases it, which is the instant the close race lives in.
 */
const closeGate: {
  ask: ((payload: { requestId: number }) => void) | null;
  replies: Array<{ requestId: number; allow: boolean }>;
  holdWrites: boolean;
  held: Array<() => void>;
} = { ask: null, replies: [], holdWrites: false, held: [] };

/** Extra members for the bridge, for the test that needs one (the file manager item, 069 FR-067). */
let bridgeExtras: Record<string, unknown> = {};

/** A document's raw text where a test wants the file to say something else (undefined = the default). */
let readRawOverride: ((id?: { kind?: string }) => string | undefined) | null = null;

/** Read a dotted path out of a settings-shaped record — what the shipped record holds there. */
function getAtDottedPath(source: Record<string, unknown>, path: string): unknown {
  let cursor: unknown = source;
  for (const segment of path.split('.')) {
    if (typeof cursor !== 'object' || cursor === null) return undefined;
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

/**
 * The preferences window over a fake config bridge that ADOPTS what it is written.
 *
 * The adoption matters for the same reason it does in `preferences-themes-tab.test.ts`: every editor
 * here is controlled by the config store, so a write that is accepted and never re-emitted leaves
 * the UI showing what it showed before.
 */
/**
 * @param overrides settings the user already has when the window opens — the component equivalent of
 *   the E2E's `writeSettingsAtomic(cfgRoot, …)` before `openPrefs`. Added by 035 T055 for the row-
 *   action tests at the foot of this file, whose whole subject is what a REVERT owes back: the value
 *   the window opened with, which only exists if the window opened with one.
 */
function mount(
  initialTab: 'settings' | 'keybindings' | 'themes' = 'settings',
  overrides: Record<string, unknown> = {},
  themeOverrides: Partial<typeof THRONG_THEME> = {},
  // The names `listThemes` offers. One is enough for every test that only EDITS a theme; CHOOSING
  // one needs a second, because a dropdown with a single option cannot be selected away from.
  themeList: string[] = ['throng'],
  // 082 T362: the setting the window was opened at.
  initialSection?: string,
) {
  const written: Array<{ id: unknown; json: string }> = [];
  const patched: Array<{ id: unknown; changes: unknown }> = [];
  let settings: unknown = { ...DEFAULT_APP_SETTINGS, ...CFG, ...overrides };
  // The ACTIVE theme document, held separately from settings — see the note in `write` below.
  let theme: typeof THRONG_THEME = { ...structuredClone(THRONG_THEME), ...themeOverrides };
  let push: ((payload: unknown) => void) | null = null;

  Reflect.set(window, 'throng', {
    config: {
      get: () =>
        Promise.resolve({ settings, theme, keybindings: DEFAULT_KEYBINDINGS }),
      onChange: (cb: (payload: unknown) => void) => {
        push = cb;
        return () => {
          push = null;
        };
      },
      write: (id: unknown, json: string) => {
        written.push({ id, json });
        try {
          /*
           * 035 T055: the write is DOCUMENT-ADDRESSED, and this used to parse every one of them into
           * `settings`. A theme write arrives as `{ kind: 'theme', name }` (`themes-tab.tsx:324`),
           * so a token edit was replacing the settings document with a Theme — after which every
           * settings row read `undefined` and the window silently stopped agreeing with itself.
           */
          const kind = (id as { kind?: string } | undefined)?.kind;
          if (kind === 'theme') theme = JSON.parse(json) as typeof THRONG_THEME;
          else settings = JSON.parse(json);
          push?.({ settings, theme, keybindings: DEFAULT_KEYBINDINGS });
        } catch {
          // An invalid document must never reach the write path at all — see FR-017 below. If one
          // does, the test that allowed it should fail on `written`, not here.
        }
        if (closeGate.holdWrites) return new Promise((resolve) => closeGate.held.push(() => resolve({ ok: true })));
        return Promise.resolve({ ok: true });
      },
      /*
       * 035 T055: this used to accept the patch and re-emit nothing — which is exactly the failure
       * the comment above this function warns about for `write`, sitting unnoticed in the same
       * object because no test had ever driven a PATCHED write. Every row action (reset, revert,
       * clear) goes through here, so with a silent stub the control kept showing the old value and
       * the row's own state never advanced.
       *
       * It now applies the patch with the same `applyConfigPatch` the main process uses and pushes
       * the result, so the store learns what it learns in the application.
       */
      writePatch: (_id: unknown, changes: unknown) => {
        // Recorded as well as applied (035 T056). `written` only ever held whole-document writes,
        // so a test asserting on a KEY-SCOPED change — which is what every row action and the theme
        // dropdown make — saw an empty recorder and read it as "nothing was written".
        patched.push({ id: _id, changes });
        const outcome = applyConfigPatch(settings, changes as Parameters<typeof applyConfigPatch>[1]);
        if (!outcome.ok) return Promise.resolve({ ok: false, error: outcome.error });
        settings = outcome.value;
        push?.({ settings, theme, keybindings: DEFAULT_KEYBINDINGS });
        return Promise.resolve({ ok: true });
      },
      /*
       * 035 T055: a RESET has its own channel and does not go through `write` or `writePatch`.
       *
       * That is deliberate in the application (`settings-tab.tsx:390`): a reset restores the SHIPPED
       * value, so it consults feature 010's record in the main process rather than any value the
       * renderer computed (FR-011b). It is the one row action with an IPC channel of its own, and it
       * was missing from this stub — so a reset resolved `undefined`, changed nothing, and the row
       * kept reporting itself overridden.
       *
       * The stub writes the shipped default back at the path, which is what the main process does.
       */
      resetSetting: (path: string) => {
        const shipped = getAtDottedPath(DEFAULT_APP_SETTINGS as Record<string, unknown>, path);
        // `ConfigChange.path` is SEGMENTS and never dotted (`config-patch.ts:30`). Passing the
        // dotted key here fails `isValidPath` and the patch is rejected outright — silently, from
        // this stub's point of view, because a rejected patch and an applied one both resolve.
        const outcome = applyConfigPatch(settings, [{ path: path.split('.'), value: shipped }]);
        if (!outcome.ok) return Promise.resolve({ ok: false, error: outcome.error });
        settings = outcome.value;
        push?.({ settings, theme, keybindings: DEFAULT_KEYBINDINGS });
        return Promise.resolve({ ok: true });
      },
      readRaw: (id?: { kind?: string }) => {
        const override = readRawOverride?.(id);
        return Promise.resolve(override ?? JSON.stringify(settings, null, 2));
      },
      listThemes: () => Promise.resolve(themeList),
      listFonts: () => Promise.resolve([]),
    },
    ...bridgeExtras,
    onPreferencesCloseRequest: (cb: (payload: { requestId: number }) => void) => {
      closeGate.ask = cb;
      return () => {
        closeGate.ask = null;
      };
    },
    replyPreferencesClose: (payload: { requestId: number; allow: boolean }) => {
      closeGate.replies.push(payload);
    },
  });

  // ANTI-VACUITY CONTROL: swap `PreferencesApp` for `'div'` and every test here fails at `ready()`.
  render(createElement(PreferencesApp, { initialTab, ...(initialSection !== undefined ? { initialSection } : {}) }));
  return { user: userEvent.setup({ delay: null }), written, patched };
}

/**
 * The window, once its first config payload has landed.
 *
 * `tabTestId` because a window opened on Themes never renders `settings-tab`, and waiting for a tab
 * that is not the one you asked for is a timeout dressed as an assertion (035 T055).
 */
async function ready(tabTestId = 'settings-tab'): Promise<void> {
  await waitFor(() => expect(screen.getByTestId('preferences-window')).toBeInTheDocument());
  await waitFor(() => expect(screen.getByTestId(tabTestId)).toBeInTheDocument());
  if (tabTestId === 'themes-tab') {
    // The Themes tab lists its themes and draws its token rows from a load it starts on mount, which React
    // 19 commits after the tab itself: every themes case reads or drives those rows next.
    await waitFor(() => expect(screen.getByTestId('theme-select').querySelectorAll('option').length).toBeGreaterThan(0));
    await waitFor(() => expect(screen.getByTestId('theme-reset-colours.accent')).toBeInTheDocument());
  }
}

/** Switch to the JSON view of whatever tab is showing. */
async function intoJson(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByTestId('prefs-mode-toggle'));
  await waitFor(() => expect(screen.getByTestId('json-tab-settings')).toBeInTheDocument());
  // The editor appears only once its document has loaded (json-tab.tsx, `loadedKey`), and every
  // caller types into it next — so this waits for the thing it hands back, not for its container.
  await waitFor(() => expect(screen.getByTestId('json-editor-settings')).toBeInTheDocument());
}

/** Type into the JSON editor through the stub's textarea. */
function setJson(text: string): void {
  const area = screen.getByTestId('json-editor-settings') as HTMLTextAreaElement;
  act(() => {
    fireEvent.change(area, { target: { value: text } });
  });
}

/**
 * Retire the window BEFORE retiring the bridge, and drain what it left armed.
 *
 * `armedWrites` in `write-config.ts` is module-level by design — a component re-rendered rather than
 * unmounted would otherwise strand its timer — and a module lives for the whole test FILE. So a
 * debounced write scheduled by one test and not yet fired fires during the NEXT one, resolving
 * `window.throng` at fire time and landing in that test's recorder. Observed as
 * `expect(written).toEqual([])` receiving the previous describe block's theme document, with its
 * `iconColour` still set: an assertion about a test that had made no writes at all, failing on
 * somebody else's.
 *
 * `cleanup()` first, so nothing new is scheduled; `settleConfigWrites()` then fires what is armed
 * and awaits what is in flight, into the bridge that scheduled it; only then is the bridge removed.
 */
afterEach(async () => {
  bridgeExtras = {};
  readRawOverride = null;
  closeGate.holdWrites = false;
  for (const release of closeGate.held.splice(0)) release();
  closeGate.replies.length = 0;
  closeGate.ask = null;
  cleanup();
  await settleConfigWrites();
  Reflect.deleteProperty(window, 'throng');
});

/*
 * The two SPIKE tests (window mounts / JSON view toggles) were deleted in the audit: every test in
 * this file asserts `settings-tab` through `ready()`, and the JSON round trip is the fixing test
 * below.
 */

/* ────────────────────────────────────────────────────────────────────────── *
 * An invalid document blocks every exit, and says so ONCE
 * (032 FR-017/018/019, migrated from preferences-json.e2e.ts:423)
 * ────────────────────────────────────────────────────────────────────────── */

/** A document that is definitely not JSON — the migrated spec's mid-edit state. */
const MID_EDIT = '{ "appearance": { "theme": "throng"';

const VALID_DOC = '{"appearance":{"theme":"throng"},"editor":{"autoSave":true}}';

describe('an invalid JSON document blocks every exit, says so ONCE, and writes nothing (FR-017/018/019)', () => {
  it('refuses a tab switch and leaving the JSON view, flashing ONE notice that states the condition', async () => {
    /*
     * Merged from five tests (audit, component-2a) that shared one mount, one `intoJson` and one
     * `setJson(MID_EDIT)`; every assertion is kept.
     *
     * The defect `CLAUDE.md` holds up as its worked example. An invalid document once reported
     * itself three ways — this banner, a toast on a refused tab switch, and a strip at the top of
     * the window on a refused close — and two of them told the user they could not leave while a
     * Discard button sat a few pixels away making that untrue.
     *
     * So: one surface, made louder. The notice's shared banner adds `panel-failure--flash` while the refusal
     * count is above zero, and the two retired identifiers must not come back.
     */
    const { user, written } = mount();
    await ready();
    await intoJson(user);

    setJson(MID_EDIT);
    const notice = await screen.findByTestId('json-invalid');
    // Not flashing yet: nothing has been refused. Asserted BEFORE, so the class arriving below is a
    // change rather than a state that was always there.
    expect(notice.className).not.toMatch(/panel-failure--flash/);
    // FR-017: nothing is written as the user types.
    expect(written).toEqual([]);

    // "You cannot leave" is a claim about the user's options, and it is false the moment an escape
    // exists — Discard is right there. The rule is to state the condition instead.
    expect(notice.textContent ?? '').toContain('This document is not valid:');
    expect(notice.textContent ?? '').not.toMatch(/cannot leave/i);

    await user.click(screen.getByTestId('prefs-tab-keybindings'));

    // Still the settings JSON editor — the switch did not happen. Paired: the tab that WOULD have
    // been shown is absent, so a window that rendered nothing at all fails rather than passes.
    expect(screen.getByTestId('json-tab-settings')).toBeVisible();
    expect(screen.queryByTestId('json-tab-keybindings')).toBeNull();

    await waitFor(() =>
      expect(screen.getByTestId('json-invalid').className).toMatch(/panel-failure--flash/),
    );
    expect(screen.queryByTestId('json-leave-blocked')).toBeNull();
    expect(screen.queryByTestId('json-close-blocked')).toBeNull();
    // One notice, not two.
    expect(screen.queryAllByTestId('json-invalid')).toHaveLength(1);

    // The other exit: LEAVING the JSON view is refused too.
    await user.click(screen.getByTestId('prefs-mode-toggle'));
    expect(screen.getByTestId('json-tab-settings')).toBeVisible();
    expect(screen.queryByTestId('settings-tab')).toBeNull();

    /*
     * FR-017 holds UNDER a refused exit, which is the half a "does it block?" test misses: a window
     * that refused the exit and wrote the broken document anyway would satisfy every assertion
     * above and leave the user's settings file unparseable.
     */
    expect(written, 'a refused exit wrote the invalid document').toEqual([]);
  });

  it('opens every exit again once the document parses, and writes what the buffer holds on leaving', async () => {
    /*
     * The other half of the rule, and the one a "does it block?" test cannot state: a gate that
     * never re-opens is not a gate, it is a trap. Chained from two tests (audit, component-2a): the
     * leave-and-write round trip first, then the tab-switch exit refused and re-opened on the same
     * window. Both exits were refused together, so both are proved to re-open together.
     *
     * The WRITE is asserted, not just the exit: FR-017 says the buffer is applied when the user
     * LEAVES, so an exit that opened without writing would lose the edit silently — which is the
     * failure mode that looks most like success.
     */
    const { user, written } = mount();
    await ready();
    await intoJson(user);

    setJson(MID_EDIT);
    await waitFor(() => expect(screen.getByTestId('json-invalid')).toBeVisible());
    expect(written).toEqual([]);

    setJson(VALID_DOC);
    await waitFor(() => expect(screen.queryByTestId('json-invalid')).toBeNull());
    // Still nothing written: FR-017 writes on LEAVING, not on typing, valid or not.
    expect(written).toEqual([]);

    await user.click(screen.getByTestId('prefs-mode-toggle'));

    await waitFor(() => expect(screen.getByTestId('settings-tab')).toBeInTheDocument());
    expect(screen.queryByTestId('json-tab-settings')).toBeNull();
    await waitFor(() => expect(written).toHaveLength(1));
    expect(JSON.parse(written[0].json)).toEqual({ appearance: { theme: 'throng' }, editor: { autoSave: true } });

    // The tab-switch exit: refused while invalid, through once it parses.
    await intoJson(user);
    setJson(MID_EDIT);
    await waitFor(() => expect(screen.getByTestId('json-invalid')).toBeVisible());
    await user.click(screen.getByTestId('prefs-tab-keybindings'));
    expect(screen.queryByTestId('json-tab-keybindings')).toBeNull();

    setJson(VALID_DOC);
    await waitFor(() => expect(screen.queryByTestId('json-invalid')).toBeNull());

    await user.click(screen.getByTestId('prefs-tab-keybindings'));

    await waitFor(() => expect(screen.getByTestId('json-tab-keybindings')).toBeInTheDocument());
  });
});

describe('a document that is absent or unreadable through no edit of the user’s never traps them', () => {
  it('lets a clean, empty Themes JSON buffer (the active theme has no file) be left for another tab', async () => {
    /*
     * Migrated from preferences-json.e2e.ts "a document that is absent or unreadable through no edit of the
     * user’s never traps them". The active theme names a file that does not exist, so the Themes JSON tab opens
     * on an empty, unparseable buffer the user never typed into. `isValid` must treat that CLEAN buffer as
     * leavable (`json-tab.tsx`, `!dirtyRef.current ||`). The window-close half stays covered by the neighbouring
     * E2E "a refused close …" and the close-gate test below; a BrowserWindow refusing to close is E2E-only.
     */
    readRawOverride = (id) => (id?.kind === 'theme' ? '' : undefined);
    const { user } = mount('settings', { appearance: { theme: 'Ghost' } }, {}, ['throng', 'Ghost']);
    await ready();
    await intoJson(user);

    await user.click(screen.getByTestId('prefs-tab-themes'));
    await waitFor(() => expect(screen.getByTestId('json-tab-theme')).toBeVisible());
    // The buffer really is empty — otherwise leaving proves nothing about an unparseable document.
    await waitFor(() => expect(screen.getByTestId('json-editor-theme')).toBeInTheDocument());
    expect((screen.getByTestId('json-editor-theme') as HTMLTextAreaElement).value).toBe('');

    await user.click(screen.getByTestId('prefs-tab-settings'));
    await waitFor(
      () => expect(screen.getByTestId('json-tab-settings')).toBeVisible(),
      { timeout: 3000 },
    );
    expect(screen.queryByTestId('json-tab-theme')).toBeNull();
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * The File manager category folds like every other (069 FR-067)
 * ────────────────────────────────────────────────────────────────────────── */

describe('the File manager category', () => {
  it('is a subgroup of General of its own that expands and collapses', async () => {
    bridgeExtras = {
      fileManagerItem: { status: () => Promise.resolve({ state: 'off' }), setEnabled: () => Promise.resolve({ state: 'off' }) },
    };
    const { user } = mount();
    await ready();
    const toggle = await screen.findByTestId('settings-subgroup-General-File Manager-toggle');
    // Folded content stays mounted under `hidden` (fold-heading.tsx), and a category may start either way.
    const content = (): Element => screen.getByTestId('file-manager-item-toggle').closest('.fold-content')!;
    const startsFolded = content().hasAttribute('hidden');

    await user.click(toggle);
    expect(content().hasAttribute('hidden')).toBe(!startsFolded);
    await user.click(toggle);
    expect(content().hasAttribute('hidden')).toBe(startsFolded);
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * Closing the window applies the buffer, and only then says yes (032 FR-017)
 * ────────────────────────────────────────────────────────────────────────── */

describe('closing the Preferences window with a valid edit (FR-017)', () => {
  it('answers main only once the write it applied has been answered', async () => {
    /*
     * Main closes the window the moment it reads "allow", and the renderer goes with it. The write the
     * close applied is issued from `writeConfig`'s chain, a few microtasks after the commit, so a reply sent
     * straight after the commit reached main first and the window could be gone before the write left it:
     * `preferences-json.e2e.ts`'s close test lost the edit on a loaded Windows runner (#633's gate,
     * 2026-11-17), with `settings.json` still reading `throng` ten seconds later.
     */
    const { user, written } = mount();
    await ready();
    await intoJson(user);
    setJson(VALID_DOC);
    await waitFor(() => expect(screen.queryByTestId('json-invalid')).toBeNull());

    closeGate.holdWrites = true;
    expect(closeGate.ask, 'the window subscribes to main\'s close question').not.toBeNull();
    act(() => closeGate.ask!({ requestId: 1 }));

    // The edit is on its way…
    await waitFor(() => expect(written).toHaveLength(1));
    expect(JSON.parse(written[0].json)).toEqual({ appearance: { theme: 'throng' }, editor: { autoSave: true } });
    // …and main has not been told it may close while the write is still unanswered.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(closeGate.replies).toEqual([]);

    for (const release of closeGate.held.splice(0)) release();
    await waitFor(() => expect(closeGate.replies).toEqual([{ requestId: 1, allow: true }]));
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * A theme that does not exist is refused before it can trap the user
 * (032 FR-019, migrated from preferences-json.e2e.ts:360)
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * ══ THE TRAP THIS PREVENTS ══
 *
 * The Themes tab renders the ACTIVE theme. Name one that does not exist and the tab has nothing to
 * show — so the user reaches a screen they cannot use and cannot correct from, because correcting it
 * means going back to a tab the broken name is what stopped them leaving.
 *
 * Refusing the name at the document is what keeps that from happening, and the notice listing the
 * themes that DO exist is what makes the refusal actionable. The two halves are one requirement.
 *
 * ══ HOW THIS FILE LEARNED THE CASE ══
 *
 * By accident, and it is worth recording: an earlier test here used `"Cyberpunk"` as its
 * known-good document, on the assumption that valid JSON is a valid document. It is not.
 * `Cyberpunk` parses and is then REFUSED against this mount's theme list, and `json-invalid`
 * reports parse failures and validation failures through the same surface — which is the very
 * behaviour asserted below.
 */
describe('an unknown theme name is refused, with the real ones named', () => {
  it('refuses it, names the setting, quotes the value, lists what exists — blocks the Themes tab — and accepts a real one', async () => {
    // Chained from three tests (audit, component-2a): they were three steps of the same session.
    const { user, written } = mount();
    await ready();
    await intoJson(user);

    setJson('{"appearance":{"theme":"NoSuchTheme"}}');

    const notice = await screen.findByTestId('json-invalid');
    expect(notice).toBeVisible();
    // Three separate things a user needs: WHICH setting, WHAT they wrote, and what they may write.
    // The migrated test asserted all three and they are kept as three.
    expect(notice.textContent ?? '').toContain('appearance.theme');
    expect(notice.textContent ?? '').toContain('"NoSuchTheme"');
    expect(notice.textContent ?? '').toContain('throng');

    // So the Themes tab cannot be reached with it — which is what produced the trap.
    await user.click(screen.getByTestId('prefs-tab-themes'));

    expect(screen.getByTestId('json-tab-settings')).toBeVisible();
    expect(screen.queryByTestId('json-tab-theme')).toBeNull();
    // …and the name never reached the document. The trap needs it written to spring.
    expect(written).toEqual([]);

    /*
     * The positive control, and not a formality: every assertion above is a refusal, and a document
     * gate that refused EVERYTHING would satisfy all of them while making the Themes tab
     * unreachable for good.
     */
    setJson('{"appearance":{"theme":"throng"}}');
    await waitFor(() => expect(screen.queryByTestId('json-invalid')).toBeNull());

    await user.click(screen.getByTestId('prefs-tab-themes'));

    await waitFor(() => expect(screen.getByTestId('json-tab-theme')).toBeInTheDocument());
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * preferences-row-actions.e2e.ts — the three-slot gutter, and what it offers
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * Every row's action gutter (014 FR-016, SC-017 · #76).
 *
 * MIGRATED FROM (035 T055):
 *   - `packages/ui/tests/e2e/preferences-row-actions.e2e.ts:207` — a built-in theme row offers all
 *     three actions, like Settings (issue #76)
 *   - `packages/ui/tests/e2e/preferences-row-actions.e2e.ts:269` — reset leaves a revert behind:
 *     a reset is itself undoable (FR-016, SC-017)
 *
 * ══ WHY THE SECOND ONE IS THE IMPORTANT ONE ══
 *
 * A reset writes the SHIPPED value over whatever the user had. If that were the end of it, one
 * mis-click would silently destroy an override with no way home — and the override is precisely the
 * thing the user configured on purpose. So a reset must leave a revert behind, and the revert must
 * give back the value the WINDOW OPENED WITH rather than the shipped default it just wrote.
 *
 * That is a small state machine over three facts — is the value overridden, has it changed this
 * session, and what did the session start from — and it is worth reading as one:
 *
 *   overridden, unchanged  → reset offered, revert not (nothing to undo yet)
 *   overridden, changed    → both offered
 *   reset just applied     → reset now disabled (it IS the shipped value), revert offered
 *   after reverting        → back to the first row
 *
 * The E2E walked exactly that cycle, and every step of it is renderer state over a config store.
 *
 * ══ WHAT IS NOT HERE ══
 *
 * That the writes land in `settings.json` on disk in the right shape and order —
 * `preferences-row-actions.e2e.ts` keeps a test that reads the file back — and where the three slots
 * physically sit in the window, which is layout.
 */
describe('the row action gutter (FR-016, SC-017, #76)', () => {
  const KEY = 'editor.autoSaveDebounceMs';
  /*
   * The override the user ARRIVES with — the shipped value is 300. The whole `editor` object is
   * spread rather than the one key, because `mount` merges at the top level and a bare
   * `{ autoSaveDebounceMs: 900 }` would drop every other editor setting.
   */
  const SEED = { editor: { ...DEFAULT_APP_SETTINGS.editor, autoSaveDebounceMs: 900 } };
  const reset = () => screen.getByTestId(`setting-reset-${KEY}`);
  const revert = () => screen.getByTestId(`setting-revert-${KEY}`);
  const control = () => screen.getByTestId(`control-${KEY}`) as HTMLInputElement;

  it('gives a built-in THEME row the same three slots a Settings row has (#76)', async () => {
    /*
     * The Themes tab used to decline reset/revert wholesale (015 FR-013). #76 supersedes that,
     * because a per-token reset is a different WRITE SCOPE from 014's whole-theme restore — and a
     * theme row that silently offered fewer controls than a settings row is the inconsistency the
     * issue is about.
     */
    const { user } = mount('themes');
    await ready('themes-tab');

    // A colour row carries Revert and Reset; its Clear lives in the colour's own picker (2026-11-29).
    const themeActions = await screen.findByTestId('theme-actions-colours.editorBg');
    expect(themeActions.querySelectorAll('button')).toHaveLength(2);
    const fontActions = await screen.findByTestId('theme-actions-fonts.family');
    expect(fontActions.querySelectorAll('button')).toHaveLength(3);

    // …the same window, switched to Settings: the same three-slot gutter.
    await user.click(screen.getByTestId('prefs-tab-settings'));
    const settingActions = await screen.findByTestId('setting-actions-editor.autoSave');
    expect(settingActions.querySelectorAll('button')).toHaveLength(3);
  });

  it('offers BOTH once the value is edited this session', async () => {
    const { user } = mount('settings', SEED);
    await ready();
    await waitFor(() => expect(control().value).toBe('900'));

    await user.clear(control());
    await user.type(control(), '1500');
    fireEvent.blur(control());

    await waitFor(() => expect(revert()).toBeEnabled());
    expect(reset()).toBeEnabled();
  });

  it('leaves a REVERT behind after a reset, which gives back the value the window OPENED WITH, and closes the cycle', async () => {
    /*
     * THE ONE THAT PROTECTS THE USER'S WORK. Without it a mis-clicked reset destroys an override
     * with no way home, and the row looks entirely correct while it does.
     *
     * Chained from four tests (audit, component-2a); the first three were prefixes of the last.
     */
    const { user } = mount('settings', SEED);
    await ready();
    await waitFor(() => expect(control().value).toBe('900'));

    // The user arrives with the override already in place. There is something to reset TO, and
    // nothing yet to undo.
    expect(reset()).toBeEnabled();
    expect(revert()).toBeDisabled();

    await user.click(reset());

    // It IS the shipped value now, so there is nothing left to reset to…
    await waitFor(() => expect(reset()).toBeDisabled());
    // …and the way back is offered.
    expect(revert()).toBeEnabled();

    await user.click(revert());

    // 900 — their override — and NOT whatever the shipped default happens to be.
    await waitFor(() => expect(control().value).toBe('900'));

    // The cycle closes: overridden and unchanged again, which is the first row of the table above.
    await waitFor(() => expect(revert()).toBeDisabled());
    expect(reset()).toBeEnabled();
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * Theme-token Reset / Revert — the ONLY proof left at any layer
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * Reset and Revert on a theme token — the state machine, NOT the baselines (#76).
 *
 * ══ `preferences-theme-reset.e2e.ts` IS DELETED (test-suite audit): THIS IS NOW THE ONLY PROOF ══
 *
 * No E2E drives a theme token's Reset or Revert any more, so the state machine below is the whole of
 * the coverage. What follows is why it was first written as a partial replacement, and what it still
 * cannot see.
 *
 * It was written to replace that E2E. The plan was to migrate `:110` and `:132`, on the reasoning that the note in
 * that file — *"A component handed an `onReset` callback cannot tell you which it is wired to"* —
 * applied only to a test rendering `RowActions` in isolation, and not to one mounting
 * `PreferencesApp`, where `themes-tab.tsx` wires its own handlers.
 *
 * The reasoning was sound and the conclusion was wrong, which the red step said and nothing else
 * would have. Two mutations swap the baselines outright —
 *
 *   reset-reads-entry     `getAtPath(shippedTheme, …)` → `getAtPath(entryTheme, …)`
 *   revert-reads-shipped  `getAtPath(entryTheme, …)`   → `getAtPath(shippedTheme, …)`
 *
 * — and BOTH leave every test below green. The cause is the FIXTURE, not the layer: the window opens
 * on the shipped theme, so `entryTheme` and `shippedTheme` hold the same value and it does not
 * matter which is read. The E2Es had exactly the same blind spot, for exactly the same reason, and
 * the recorded gap at the foot of this block says what a fixture that closed it would need.
 *
 * So 035 DECLINED the two verdicts and kept both E2E tests, on the rule that a replacement covering
 * part of what an E2E asserted is not a replacement. The test-suite audit has since deleted that
 * file. The E2Es shared the fixture blind spot measured above, so the baseline gap is now uncovered
 * at EVERY layer — see the recorded case at the foot of this block.
 *
 * ══ WHAT THESE FOUR ARE WORTH, THEN ══
 *
 * ADDED coverage, not migrated coverage: the enabled/disabled state machine over a theme token,
 * which had no test at any layer. Red-proven by `never-overridden` (2) and `always-changed` (2) —
 * the two facts deciding whether each control is offered at all, which is what a user meets first.
 */
describe('a theme token’s Reset and Revert read two different baselines (#76)', () => {
  const KEY = 'colours.accent';
  /** The token's colour, as its field shows it. */
  const control = () => ({ value: colourOf(`control-${KEY}`) });
  const reset = () => screen.getByTestId(`theme-reset-${KEY}`);
  const revert = () => screen.getByTestId(`theme-revert-${KEY}`);

  /** Type a hex value into the token's text control the way the E2E's `fill` does. */
  async function setToken(user: ReturnType<typeof userEvent.setup>, hex: string): Promise<void> {
    const box = openColourHex(`control-${KEY}`);
    await user.clear(box);
    await user.type(box, hex);
    fireEvent.blur(box);
  }

  it('walks the whole state machine: quiet on open, both lit on edit, RESET to shipped, REVERT to on-entry', async () => {
    // Chained from four tests (audit, component-2a): each was the previous one's setup.
    const { user } = mount('themes');
    await ready('themes-tab');
    const shipped = control().value;
    expect(shipped).toMatch(/^#/);

    // NEITHER on an untouched built-in theme — it is already at both baselines. The window just
    // opened on the shipped theme: nothing to reset to, nothing to undo.
    expect(reset()).toBeDisabled();
    expect(revert()).toBeDisabled();

    // BOTH light up once a token is edited.
    await setToken(user, '#abcdef');
    await waitFor(() => expect(reset()).toBeEnabled());
    expect(revert()).toBeEnabled();

    // RESET returns the token to its shipped value, and goes quiet again.
    await user.click(reset());
    await waitFor(() => expect(control().value).toBe(shipped));
    await waitFor(() => expect(reset()).toBeDisabled());

    // REVERT returns the token to the value the window OPENED with, and goes quiet again.
    await setToken(user, '#0f0f0f');
    await waitFor(() => expect(revert()).toBeEnabled());
    await user.click(revert());
    await waitFor(() => expect(control().value).toBe(shipped));
    await waitFor(() => expect(revert()).toBeDisabled());
  });

  /*
   * ── ONE CASE ATTEMPTED AND NOT WRITTEN, RECORDED RATHER THAN DROPPED ──
   *
   * The case that would genuinely separate the two baselines is a window opening on a token that is
   * ALREADY customised: reset then owes the factory value and revert owes the customisation, and
   * they are different answers. Neither of the (now deleted) E2Es covered it — both opened on the shipped theme, where the
   * on-entry value IS the shipped value, so the two controls were indistinguishable by outcome and a
   * build wiring both to the same baseline would have passed them both. The four tests above inherit
   * that limitation.
   *
   * It is not written because the fixture does not exist yet. Seeding a customised theme through
   * this harness does not reach the tab: `themes-tab` resolves the ACTIVE theme by name rather than
   * taking the `theme` document off the config payload, so a `themeOverrides` seed is ignored and
   * the control still reads the shipped accent — measured, `#6aa3ff` where `#123456` was seeded.
   *
   * Writing it needs the harness to model the theme REGISTRY the tab reads from, which is a larger
   * change than this migration, and inventing a passing test over a fixture that does not take is
   * exactly the vacuity the red step exists to catch. So the gap is named here, where the next
   * person to touch this file will see it, rather than left as an absence nobody can find.
   */
});

/* ────────────────────────────────────────────────────────────────────────── *
 * icon-colour.e2e.ts · preferences-window.e2e.ts — two counts, two launches
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * The icon colour has exactly ONE control (018 FR-027).
 *
 * MIGRATED FROM `packages/ui/tests/e2e/icon-colour.e2e.ts:124` (035 T055).
 *
 * ══ WHY A COUNT IS THE ASSERTION ══
 *
 * `colours.iconColour` is a real colour token with a derived descriptor — which is what makes it
 * editable at all, and what satisfies the constitution's configuration-editor-completeness rule. It
 * is therefore eligible for the generic Colours loop AND placed by hand in the Icons section, and
 * the obvious failure is that both render it.
 *
 * Two controls for one value is not cosmetic. Edit one and the other silently disagrees until the
 * round trip lands, and neither tells you the other exists — so the user sees their change revert,
 * blames the app, and is right to. A test asserting only "the control is visible" passes against
 * exactly that, which is why the count is the assertion and not a detail of it.
 */
describe('the icon colour is edited in one place (FR-027)', () => {
  it('renders exactly ONE colour control for the token, and puts it in the Icons row', async () => {
    mount('themes');
    await ready('themes-tab');

    expect(screen.queryAllByTestId('control-colours.iconColour')).toHaveLength(1);

    // Placement is the reason it is hand-placed at all — where the user is standing when the icons
    // look wrong. A single control in the generic Colours list would satisfy the count above and
    // still make the user hunt for it.
    const row = await screen.findByTestId('icon-colour-row');
    expect(row.querySelectorAll('[data-testid="control-colours.iconColour"]')).toHaveLength(1);
  });
});

/**
 * The preferences window draws no minimise control (021 FR-042).
 *
 * MIGRATED FROM `packages/ui/tests/e2e/preferences-window.e2e.ts:125` (035 T055) —
 * `test('Preferences renders NO minimise control (renderer)')`.
 *
 * That test's own comment says what it is: *"Distinct from the OS-level assertion below: the
 * affordance is simply not drawn."* The OS-level half — that the `BrowserWindow` itself forbids
 * minimise — is `:133`, tagged `@reserve:window`, and stays exactly where it is. The two are
 * genuinely different claims and both are needed: a window that refuses to minimise while still
 * showing the button is a control that does nothing, and one that hides the button while allowing it
 * is a window a taskbar click can lose.
 *
 * This half is a query over rendered chrome.
 */
describe('the preferences window offers no minimise (FR-042)', () => {
  it('draws no minimise control, but still draws maximise and close', async () => {
    mount('settings');
    await ready();

    expect(screen.queryByTestId('window-min')).toBeNull();
    /*
     * The anti-vacuity half, and it is not hypothetical: a title bar that failed to render at all
     * would satisfy "no minimise control" perfectly, and the E2E paired the two for the same reason.
     */
    expect(screen.queryByTestId('window-max')).not.toBeNull();
    expect(screen.queryByTestId('window-close')).not.toBeNull();
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * Each tab keeps its own scroll offset
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * MIGRATED FROM `preferences-scroll.e2e.ts:45` (035 T055) — `test('each preferences tab keeps its
 * own scroll position across tab switches')`.
 *
 * ══ THE TABS SHARE ONE SCROLLING ELEMENT, WHICH IS THE WHOLE PROBLEM ══
 *
 * `prefs-tabpanel` is a single DOM node whose CHILDREN swap (`preferences-app.tsx:83`), so without
 * bookkeeping the browser carries one tab's offset into the next: scrolled deep into Settings, you
 * land mid-way down Themes. The repair is two lines — an `onScroll` that records `scrollTop` per
 * tab, and a `useLayoutEffect` that restores it on a switch — and it is bookkeeping, not layout.
 *
 * ══ WHY THE OFFSET IS DEFINED RATHER THAN SCROLLED ══
 *
 * jsdom has no scrolling box, so assigning `scrollTop` on an ordinary element reads back 0 and a
 * test that scrolled "for real" would assert 0 === 0 in both directions and prove nothing. Defining
 * the property makes the element a truthful stand-in for a scrolled one: the handler reads what a
 * scrolled element would report, and the restore writes where a scrolled element would go.
 *
 * What that deliberately does NOT cover is whether the panel is scrollable at all, or how far —
 * both facts about layout, and both already implied by the E2E's surviving sibling behaviour.
 */
describe('each preferences tab keeps its own scroll offset (migrated from preferences-scroll.e2e.ts:45)', () => {
  /** Make the panel report — and accept — an offset, as a real scrolling box would. */
  function scrollable(el: HTMLElement): void {
    if (Object.getOwnPropertyDescriptor(el, 'scrollTop')?.writable) return;
    Object.defineProperty(el, 'scrollTop', { value: 0, writable: true, configurable: true });
  }

  const panel = (tab: string): HTMLElement => screen.getByTestId(`prefs-panel-${tab}`);

  /** Scroll the CURRENT panel to `top`, as a user's wheel would. */
  function scrollTo(tab: string, top: number): void {
    const el = panel(tab);
    scrollable(el);
    (el as unknown as { scrollTop: number }).scrollTop = top;
    act(() => {
      fireEvent.scroll(el);
    });
  }

  const offsetOf = (tab: string): number => (panel(tab) as unknown as { scrollTop: number }).scrollTop;

  it('keeps each tab’s own offset: a fresh tab starts at its top, and every tab gets its own back', async () => {
    /*
     * Chained from three tests (audit, component-2a). THREE tabs rather than two, because two
     * cannot tell "each tab has its own" from "the offsets alternate" — with two values and two
     * tabs, a single spare slot swapped back and forth looks identical.
     */
    const { user } = await mount();
    await ready();
    scrollTo('settings', 240);
    expect(offsetOf('settings')).toBe(240);

    await user.click(screen.getByTestId('prefs-tab-keybindings'));
    await waitFor(() => expect(screen.getByTestId('keybindings-tab')).toBeInTheDocument());
    scrollTo('keybindings', 60);

    await user.click(screen.getByTestId('prefs-tab-themes'));
    await waitFor(() => expect(screen.getByTestId('themes-tab')).toBeInTheDocument());
    expect(offsetOf('themes'), 'Themes must not inherit the last tab’s offset').toBe(0);
    scrollTo('themes', 120);

    await user.click(screen.getByTestId('prefs-tab-settings'));
    await waitFor(() => expect(screen.getByTestId('settings-tab')).toBeInTheDocument());
    expect(offsetOf('settings'), 'Settings’ own offset, not Themes’').toBe(240);
    await user.click(screen.getByTestId('prefs-tab-keybindings'));
    await waitFor(() => expect(screen.getByTestId('keybindings-tab')).toBeInTheDocument());
    expect(offsetOf('keybindings')).toBe(60);
    await user.click(screen.getByTestId('prefs-tab-themes'));
    await waitFor(() => expect(screen.getByTestId('themes-tab')).toBeInTheDocument());
    expect(offsetOf('themes'), 'and Themes’ own, not Settings’').toBe(120);
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * Editing a theme, and choosing one
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * MIGRATED FROM `preferences-themes.e2e.ts` (035 T056) — two declarations:
 *
 *   `:161` editing a colour token applies to the active theme FILE and reflects live
 *   `:179` selecting a theme in the dropdown activates it (select = activate)
 *
 * ══ TWO WRITES, EACH TO A DIFFERENT DOCUMENT ══
 *
 * That is the whole of what these assert, and it is the thing most easily got wrong: a token edit
 * writes the THEME document (`{ kind: 'theme', name }`), and choosing a theme writes the SETTINGS
 * document (`appearance.theme`). Crossing them is not hypothetical — this file's own fake bridge did
 * exactly that until 035, parsing every write into `settings`, so a token edit replaced the settings
 * document with a Theme and afterwards every settings row read `undefined`.
 *
 * The LIVE half — that the value reaching the document also reaches the screen — is asserted on the
 * control, which re-reads from the config payload the write is adopted into. The CSS-variable
 * repaint the migrated test polled for is `component/theme-provider.test.ts`, and the filesystem
 * round trip in front of both is `integration/config-store.integration.test.ts`.
 */
describe('a token edit writes the THEME document (migrated from preferences-themes.e2e.ts:161)', () => {
  /** Type a colour into the icon-colour control and commit it, as the migrated test did. */
  async function editIconColour(user: ReturnType<typeof userEvent.setup>, hex: string): Promise<void> {
    const control = openColourHex('control-colours.iconColour');
    await user.clear(control);
    await user.type(control, hex);
    await user.tab();
  }

  const themeWrites = (written: Array<{ id: unknown; json: string }>) =>
    written.filter((w) => (w.id as { kind?: string }).kind === 'theme');

  const lastIconColour = (written: Array<{ id: unknown; json: string }>): string | undefined => {
    const last = themeWrites(written).at(-1);
    if (last === undefined) return undefined;
    return (JSON.parse(last.json) as { colours?: { iconColour?: string } }).colours?.iconColour;
  };

  /**
   * Wait for the theme write that carries `hex`, not merely for A theme write.
   *
   * Typing one colour does not produce one write. The hex field commits on `change`
   * (`colour-picker.tsx:336`), and every INTERMEDIATE value that happens to parse commits too:
   * `iconColour` is a clearable token, so `user.clear()` legitimately commits `''`, and typing
   * `#123456` passes through `#123` — a valid three-digit hex, committed as `#112233`.
   * `scheduleWrite` coalesces by document id, so on an idle machine the next keystroke clears the
   * armed timer and none of them are ever seen. Under load a gap longer than the 150 ms debounce
   * opens, an intermediate write lands, and a wait for `length > 0` returns on it — after which
   * `.at(-1)` is `''` or `#112233`, and the assertion reports the edit as never having reached the
   * write path. That is a much more alarming statement than the truth, which is that the test
   * looked too early.
   *
   * Both shapes were observed: `''` in the full component suite, and `#112233` reproduced on demand.
   * Waiting for the VALUE makes the wait's condition the same as the assertion's, so no ordering of
   * the intermediate writes can satisfy one and fail the other.
   */
  const writtenIconColour = async (
    written: Array<{ id: unknown; json: string }>,
    hex: string,
  ): Promise<void> => {
    await waitFor(() => expect(lastIconColour(written)).toBe(hex));
  };

  /*
   * Merged from three tests (audit, component-2a). The old "reflects the new value back from the
   * document" test re-read `lastIconColour(written)` — the exact predicate `writtenIconColour`
   * already waits on — so it could not fail once the wait passed. Mutation proof: `applyTheme`
   * writing `iconColour: '#999999'` instead of the edit turned all three old tests red, and the
   * reflects-back one failed at the shared wait, never at its own assertion.
   */
  it('writes the edited colour to the ACTIVE theme document, and never to the settings document', async () => {
    const { user, written } = mount('themes');
    await ready('themes-tab');

    await editIconColour(user, '#123456');

    // `applyTheme` schedules the write with a 150 ms debounce (`themes-tab.tsx:324`), so an
    // assertion taken the instant the field blurs reads an empty recorder — and reads it as "the
    // edit never reached the write path", which is a different and much more alarming statement.
    await writtenIconColour(written, '#123456');
    const writes = themeWrites(written);
    const last = writes[writes.length - 1]!;
    expect(
      (last.id as { name?: string }).name,
      'addressed to the active theme, not to a fixed name',
    ).toBe('throng');

    // The crossing this file's own fake bridge used to make. A token edit that landed in the
    // settings document would take every setting the user has with it.
    expect(written.filter((w) => (w.id as { kind?: string }).kind === 'settings')).toEqual([]);
  });
});

describe('choosing a theme activates it (select = activate, migrated from preferences-themes.e2e.ts:179)', () => {
  it('changes appearance.theme, as a KEY-SCOPED patch', async () => {
    /*
     * A patch, not a whole-document write, and the distinction is the point: activating a theme
     * must not rewrite every other setting on its way past. `selectTheme` goes through
     * `applySettings.applyChange` (`themes-tab.tsx:342`), which is the `writePatch` channel — the
     * one this file's own fake bridge did not record until this migration needed it to.
     */
    const { user, patched, written } = mount('themes', {}, {}, ['throng', 'CustomOne']);
    await ready('themes-tab');
    /*
     * There is no separate Apply — the selection IS the activation. A dropdown that staged the
     * choice behind an Apply button would write nothing at the moment of selection, and
     * "select = activate" would be false while every other assertion still passed.
     */
    expect(patched, 'nothing has been changed yet').toEqual([]);

    await user.selectOptions(screen.getByTestId('theme-select'), 'CustomOne');

    await waitFor(() => expect(patched.length).toBeGreaterThan(0));
    const changes = patched.at(-1)!.changes as Array<{ path: string[]; value: unknown }>;
    expect(changes).toEqual([{ path: ['appearance', 'theme'], value: 'CustomOne' }]);
    expect(written, 'and it did not rewrite the whole settings document to do it').toEqual([]);
  });
});

describe('each tab keeps its own scroll (014 FR-013, 082 T362)', () => {
  it('opened at a setting, scrolled elsewhere, then another tab and back: the scroll is where the user left it', async () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function scroll(this: Element, ...args: unknown[]): void {
      scrollIntoView(this, ...args);
    };
    try {
      const { user } = mount('settings', {}, {}, ['throng'], 'explorer.excludeGlobs');
      await ready();
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
      expect(scrollIntoView.mock.calls[0]![0]).toBe(screen.getByTestId('setting-explorer.excludeGlobs'));

      // The user scrolls somewhere else in Settings.
      const panel = screen.getByTestId('prefs-panel-settings');
      panel.scrollTop = 700;
      fireEvent.scroll(panel);

      await user.click(screen.getByTestId('prefs-tab-keybindings'));
      await waitFor(() => expect(screen.getByTestId('prefs-panel-keybindings')).toBeInTheDocument());
      await user.click(screen.getByTestId('prefs-tab-settings'));
      await ready();

      expect(scrollIntoView, 'the open-at target was consumed when the window opened').toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('prefs-panel-settings').scrollTop).toBe(700);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});

describe('F1 on a focused control opens that row\'s help (082 FR-175)', () => {
  /** Focus the first control in the row, press F1, and return the URLs the guide was asked to open. */
  async function f1On(rowTestId: string, linkTestId: string): Promise<{ opened: string[]; link: string | null }> {
    const openHelp = vi.fn();
    (window.throng as unknown as { openHelp: unknown }).openHelp = openHelp;
    const row = await screen.findByTestId(rowTestId);
    const control = row.querySelector<HTMLElement>('.settings-row__control input, .settings-row__control button, .settings-row__control select, .settings-row__control [tabindex]');
    expect(control, 'the row has a control to focus').not.toBeNull();
    act(() => control!.focus());
    fireEvent.keyDown(control!, { key: 'F1', code: 'F1' });
    return { opened: openHelp.mock.calls.map((c) => c[0] as string), link: screen.getByTestId(linkTestId).getAttribute('data-help-link-url') };
  }

  it('a setting control opens the section its (?) opens', async () => {
    mount('settings', {}, {}, ['throng'], 'explorer.excludeGlobs');
    await ready();
    const { opened, link } = await f1On('setting-explorer.excludeGlobs', 'help-link-explorer.excludeGlobs');
    expect(link).toMatch(/^[a-z-]+:\/\//);
    expect(opened).toEqual([link]);
  });

  it('a key binding control opens the section its (?) opens', async () => {
    mount('keybindings');
    await ready('keybindings-tab');
    const row = document.querySelector<HTMLElement>('[data-testid^="binding-"][data-testid$="-chord"]')!.closest('.settings-row') as HTMLElement;
    const key = /^binding-(.*)-chord$/.exec(row.querySelector('[data-testid$="-chord"]')!.getAttribute('data-testid')!)![1]!;
    const rowId = row.getAttribute('data-testid') ?? `binding-${key}`;
    expect(rowId).toBeTruthy();
    const openHelp = vi.fn();
    (window.throng as unknown as { openHelp: unknown }).openHelp = openHelp;
    const control = row.querySelector<HTMLElement>('.settings-row__control button, .settings-row__control input')!;
    act(() => control.focus());
    fireEvent.keyDown(control, { key: 'F1', code: 'F1' });
    expect(openHelp).toHaveBeenCalledTimes(1);
    expect(openHelp.mock.calls[0]![0]).toBe(screen.getByTestId(`help-link-binding-${key}`).getAttribute('data-help-link-url'));
  });

  it('a theme token control opens the section its (?) opens', async () => {
    mount('themes');
    await ready('themes-tab');
    const { opened, link } = await f1On('theme-row-colours.accent', 'help-link-theme-colours.accent');
    expect(opened).toEqual([link]);
  });

});

/*
 * 082 FR-181, FR-183 — F1 in the Preferences window of its own: the focused control's (?), then the hovered row's (?),
 * then the Settings search field's section, then the top of the tab's page. The in-window panel's route is
 * `preferences-panel-help-key.test.ts`, through the same `preferencesHelpUrl`.
 */
describe('F1 in Preferences with no row control focused (082 FR-181, FR-183)', () => {
  const page = (slug: 'preferences' | 'themes-and-icons' | 'key-bindings'): string => helpUrl({ page: slug }, { base: effectiveHelpBase() });

  function pressF1(on: Element = document.body): string[] {
    const openHelp = vi.fn();
    (window.throng as unknown as { openHelp: unknown }).openHelp = openHelp;
    fireEvent.keyDown(on, { key: 'F1', code: 'F1' });
    return openHelp.mock.calls.map((c) => c[0] as string);
  }

  const blur = (): void => act(() => (document.activeElement as HTMLElement | null)?.blur());

  it.each([
    ['settings', 'settings-tab', 'preferences'],
    ['themes', 'themes-tab', 'themes-and-icons'],
    ['keybindings', 'keybindings-tab', 'key-bindings'],
  ] as const)('the %s tab opens the top of its page', async (tab, testId, slug) => {
    mount(tab);
    await ready(testId);
    blur();
    expect(pressF1()).toEqual([page(slug)]);
  });

  it('with the Settings search field focused, opens the section on finding a setting', async () => {
    mount('settings');
    await ready();
    const search = screen.getByTestId('settings-search');
    act(() => search.focus());
    expect(pressF1(search)).toEqual([helpUrl({ page: 'preferences', anchor: 'find-a-setting' }, { base: effectiveHelpBase() })]);
  });

  it.each([
    ['settings', 'settings-tab', 'setting-explorer.excludeGlobs', 'help-link-explorer.excludeGlobs'],
    ['themes', 'themes-tab', 'theme-row-colours.accent', 'help-link-theme-colours.accent'],
  ] as const)('on the %s tab, opens the (?) of the row under the pointer, and the page again once it leaves', async (tab, testId, rowId, linkId) => {
    mount(tab, {}, {}, ['throng'], tab === 'settings' ? 'explorer.excludeGlobs' : undefined);
    await ready(testId);
    blur();
    const row = screen.getByTestId(rowId);
    fireEvent.pointerOver(row.querySelector('.settings-row__label')!);
    expect(pressF1()).toEqual([screen.getByTestId(linkId).getAttribute('data-help-link-url')]);
    fireEvent.pointerLeave(screen.getByTestId(`prefs-panel-${tab}`));
    expect(pressF1()).toEqual([page(tab === 'settings' ? 'preferences' : 'themes-and-icons')]);
  });

  it('on the Key Bindings tab, opens the (?) of the row under the pointer', async () => {
    mount('keybindings');
    await ready('keybindings-tab');
    blur();
    const row = document.querySelector<HTMLElement>('.keybinding-row[data-testid^="binding-"]')!;
    const link = row.querySelector('[data-help-link-url]')!.getAttribute('data-help-link-url');
    fireEvent.pointerOver(row);
    expect(pressF1()).toEqual([link]);
  });

  /*
   * 082 FR-185 — a section's title under the pointer opens its group's reference page. Preferences draws no outline
   * navigation on any tab, so the heading is the only section title there is.
   */
  it.each([
    ['settings', 'settings-tab', settingGroupHelpUrl],
    ['themes', 'themes-tab', themeGroupHelpUrl],
    ['keybindings', 'keybindings-tab', keyBindingGroupHelpUrl],
  ] as const)('on the %s tab, a hovered group heading opens that group\'s page, and a focused control still wins', async (tab, testId, build) => {
    mount(tab);
    await ready(testId);
    blur();
    const headings = [...document.querySelectorAll<HTMLElement>('.settings-group__title[data-help-section]')];
    expect(headings.length).toBeGreaterThan(1);
    const heading = headings.find((h) => h.querySelector('.fold-heading__name')!.textContent !== 'Icons')!;
    const group = heading.querySelector('.fold-heading__name')!.textContent!;
    const expected = build(group, effectiveHelpBase());
    expect(expected).toMatch(/\/reference\/[a-z-]+\/[a-z0-9-]+\/$/);
    fireEvent.pointerOver(heading.querySelector('.fold-heading__name')!);
    expect(pressF1()).toEqual([expected]);
    fireEvent.pointerLeave(screen.getByTestId(`prefs-panel-${tab}`));
    expect(pressF1()).toEqual([page(tab === 'settings' ? 'preferences' : tab === 'themes' ? 'themes-and-icons' : 'key-bindings')]);

    // Focused control first: a control inside a row keeps its own (?) while a title is under the pointer.
    fireEvent.pointerOver(heading);
    const control = document.querySelector<HTMLElement>('.settings-row__control input, .settings-row__control button, .keybinding-row button, .keybinding-row input');
    if (control) {
      const own = control.closest('[data-testid]')!.querySelector('[data-help-link-url]')?.getAttribute('data-help-link-url');
      act(() => control.focus());
      if (own) expect(pressF1(control)).toEqual([own]);
    }
  });

  it('a hovered Icons heading opens the Icons area page', async () => {
    mount('themes');
    await ready('themes-tab');
    blur();
    const icons = document.querySelector<HTMLElement>('[data-testid="settings-group-Icons"] .settings-group__title')!;
    fireEvent.pointerOver(icons.querySelector('.fold-heading__name')!);
    expect(pressF1()).toEqual([themeGroupHelpUrl('Icons', effectiveHelpBase())]);
  });

  it('a hovered row beats the focused search field', async () => {
    mount('settings', {}, {}, ['throng'], 'explorer.excludeGlobs');
    await ready();
    const search = screen.getByTestId('settings-search');
    act(() => search.focus());
    fireEvent.pointerOver(screen.getByTestId('setting-explorer.excludeGlobs'));
    expect(pressF1(search)).toEqual([screen.getByTestId('help-link-explorer.excludeGlobs').getAttribute('data-help-link-url')]);
  });

  it('a focused control keeps its own row, whatever row is under the pointer (FR-175 first)', async () => {
    mount('settings', {}, {}, ['throng'], 'explorer.excludeGlobs');
    await ready();
    const control = screen.getByTestId('setting-explorer.excludeGlobs').querySelector<HTMLElement>('.settings-row__control input, .settings-row__control button')!;
    act(() => control.focus());
    const other = document.querySelector<HTMLElement>('.settings-row[data-testid^="setting-"]:not([data-testid="setting-explorer.excludeGlobs"]) [data-help-link-url]')!;
    fireEvent.pointerOver(other);
    expect(other.getAttribute('data-help-link-url')).not.toBe(screen.getByTestId('help-link-explorer.excludeGlobs').getAttribute('data-help-link-url'));
    expect(pressF1(control)).toEqual([screen.getByTestId('help-link-explorer.excludeGlobs').getAttribute('data-help-link-url')]);
  });
});

describe('every setting, theme and key-binding row is a row the hover highlight applies to (082 FR-182)', () => {
  it.each([
    ['settings', 'settings-tab', '[data-testid="setting-explorer.excludeGlobs"]'],
    ['themes', 'themes-tab', '[data-testid="theme-row-colours.accent"]'],
    ['keybindings', 'keybindings-tab', '.keybinding-row'],
  ] as const)('a %s row carries .settings-row, the class preferences.css highlights on hover', async (tab, testId, selector) => {
    mount(tab, {}, {}, ['throng'], tab === 'settings' ? 'explorer.excludeGlobs' : undefined);
    await ready(testId);
    expect(document.querySelector(selector)?.classList.contains('settings-row')).toBe(true);
  });
});

// Esc closes the Preferences window as it closes the in-window panel. Nothing in the window need hold focus, so the key
// is heard on the window itself; a dialog or menu that takes Esc keeps it.
describe('Esc in the Preferences window', () => {
  afterEach(() => vi.restoreAllMocks());

  it('closes the window, from the page body as from a control', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined);
    mount();
    await ready();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('leaves the window open when a dialog or menu inside took the key', async () => {
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined);
    mount();
    await ready();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    const item = document.createElement('button');
    menu.append(item);
    screen.getByTestId('preferences-window').append(menu);
    fireEvent.keyDown(item, { key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
  });
});
