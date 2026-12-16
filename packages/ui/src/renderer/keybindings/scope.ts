/**
 * The dispatch scope provider (016, FR-017b0/FR-017f/FR-024b) — ONE answer to "where are we?".
 *
 * Which context the keyboard is in was previously recomputed, slightly differently, at every
 * listener that cared (editor chrome, search dispatch, and a hand-rolled `reservedByTerminal`
 * table). Three copies of one question is three chances to disagree with each other, and a
 * scope-aware resolver makes that disagreement load-bearing: `Ctrl+X` means "cut a file" in one
 * context and "cut a line" in another, so the app must be certain which it is in.
 *
 * Renderer-only: it reads live DOM focus and the workspace store, which is exactly why it is
 * here and not in core.
 */
import {
  collectPanels,
  effectiveActivePanelId,
  resolveAction,
  type ActionId,
  type DispatchScope,
  type Keybindings,
  type LayoutNode,
  type Tab,
} from '@throng/core';
import { getActivePane } from '../workspace/active-pane.js';
import { transientOverlayOpen } from '../common/transient-overlay.js';
import { CARET_SELECTION_ATTR } from '../common/caret-selection.js';

/** Panel kinds, as the workspace stores them. */
const EDITOR_KIND = 'editor';
const TERMINAL_KIND = 'terminal';
const FIND_IN_FILES_KIND = 'findInFiles';
const PREVIEW_KIND = 'preview';

export interface ScopeInput {
  /** The workspace layout, or null when there is none (no tabs yet). */
  tabs?: readonly Tab[];
  activeTabId?: string | null;
}

function activePanelKind(input: ScopeInput): string | undefined {
  const tab = input.tabs?.find((t) => t.id === input.activeTabId);
  if (!tab) return undefined;
  const activeId = effectiveActivePanelId(tab);
  if (!activeId) return undefined;
  return collectPanels(tab.root as LayoutNode).find((p) => p.id === activeId)?.kind;
}

/**
 * The scope the keyboard is currently in.
 *
 * The File Explorer pane is the `explorer` scope; the Projects pane is the `projects` scope (046
 * FR-015) — only `EVERYWHERE` commands are live there, so `Ctrl+X` in the Projects pane never
 * reaches the File Explorer's `file.cut`. A workspace panel is scoped by its TYPE. The fallback is
 * `explorer` — the one scope in which no text-editing command is live — because a workspace pane
 * showing a placeholder panel is not a text surface, and the safe answer to "is Ctrl+X cut-line
 * here?" is no. Window-level commands (zoom, focus movement, view toggles) are live in EVERY
 * scope, so they are unaffected by which fallback is chosen.
 */
export function currentScope(input: ScopeInput): DispatchScope {
  const pane = getActivePane();
  if (pane === 'projects') return 'projects';
  if (pane !== 'workspace') return 'explorer';
  return scopeFromKind(activePanelKind(input));
}

/**
 * The scope of a panel KIND — the one place the mapping lives, for callers that have already
 * resolved which panel is active and should not resolve it a second time (DRY, Principle VIII).
 */
export function scopeFromKind(kind: string | undefined): DispatchScope {
  if (kind === EDITOR_KIND) return 'editor';
  if (kind === TERMINAL_KIND) return 'terminal';
  /*
   * 043 R14 — mapped EXPLICITLY, and the fallback below is exactly why.
   *
   * `explorer` is the right answer for a placeholder panel: it is not a text surface, and nothing
   * live in that scope can do harm from there. A Find in Files panel is the opposite case. It is a
   * list the user drives with the arrow keys, Delete and F2 — and on the fallback, `file.delete`,
   * `file.cut`, `file.copy`, `file.undo` and `file.rename` would all be live over THE FILE TREE'S
   * SELECTION while the user's attention is on the results. Pressing Delete in a results panel
   * would delete a file elsewhere on screen.
   */
  if (kind === FIND_IN_FILES_KIND) return 'findInFiles';
  /*
   * 044 FR-021 — the same case one panel kind along. On the fallback, Delete, F2, Ctrl+X and Ctrl+C
   * over a preview would act on the FILE TREE's selection while the user reads the rendered page. In
   * its own scope nothing file-, save- or find-shaped is live, and the window commands still are.
   */
  if (kind === PREVIEW_KIND) return 'preview';
  return 'explorer';
}

/**
 * True while a TRANSIENT INPUT SURFACE inside a panel holds focus — 013's find bar above all
 * (FR-017f).
 *
 * This is the guard that makes `Tab` safe to bind. `Tab` is `editor.indentLines`' default, and
 * without this it would indent the document while the user is typing a search term into the find
 * bar: an editing command silently mutating the file from a surface that was never editing it.
 * While such a surface has focus, its keys win and none of the seven editor commands fire.
 *
 * CodeMirror's own content area is NOT a transient surface — it IS the document.
 */
export function transientInputFocused(doc: Document = document): boolean {
  const el = doc.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.closest('.cm-content')) return false; // the document itself
  if (el.closest('[data-find-bar]')) return true; // 013's find/replace bar
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  /*
   * 083 MT-11 — a preview's text under Caret Selection Mode is editable only so the engine draws its caret; every edit
   * is refused. It is still the document: its own commands (the mode's second press among them) stay live.
   */
  return el.isContentEditable && el.closest(`[${CARET_SELECTION_ATTR}]`) === null;
}

/** Whether keyboard focus is inside a terminal's own surface (xterm's textarea and the host around it). */
export function terminalHasFocus(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): boolean {
  return doc?.activeElement?.closest?.('.xterm, .terminal-panel-wrap') != null;
}

/**
 * Resolve an input event in the current scope, honouring the focus guard (FR-017f).
 *
 * `null` while a transient input surface has focus AND the action is one of the panel-scoped
 * commands: the surface's own keys win. Window-level chords (012's move-focus and zoom) are
 * deliberately NOT suppressed — FR-024b requires them to outrank editor-scoped commands, and a
 * user must be able to leave a panel from inside its find bar.
 */
export function resolveScoped(
  kb: Keybindings,
  ev: Parameters<typeof resolveAction>[1],
  input: ScopeInput,
  opts: { transientFocus?: boolean; overlayOpen?: boolean } = {},
): ActionId | null {
  const scope = currentScope(input);
  const action = resolveAction(kb, ev, scope);
  /*
   * 082 FR-164, 080 FR-010 — F1 belongs to the program in a FOCUSED terminal, and only to that. A terminal panel that is
   * active while focus is on its title bar, header or toolbar has no program to pass the key to, so Help opens as it does
   * over any other panel. Only help.open takes this way: every other command stays withheld in the terminal scope.
   */
  if (!action && scope === 'terminal' && resolveAction(kb, ev, 'explorer') === 'help.open' && !terminalHasFocus()) return 'help.open';
  if (!action) return null;
  const transient = opts.transientFocus ?? transientInputFocused();
  if (!transient || !isPanelScoped(action)) return action;
  /*
   * 033 FR-071 — ONE overlay hands over to ANOTHER, and the guard must not stand in the way.
   *
   * The guard's premise is that a transient input surface INSIDE A PANEL owns its keys. A transient
   * overlay is not inside a panel: it is drawn over the whole window, and while it holds the caret
   * there is no panel content the user could be editing. So the `<input>` the guard is seeing is the
   * overlay's own filter box, and reading it as "the find bar is busy" is a category error.
   *
   * Measured, not theorised: with Quick Open or the tab picker up, `Ctrl+G` and `Ctrl+Alt+T`
   * resolved to null and did nothing at all — four of SC-017's six orderings could not be driven by
   * hand, and the symptom was a chord that appeared to be ignored.
   *
   * BOTH conditions are required, and each rules out a different regression. Without
   * `overlayOpen`, `Ctrl+G` would start firing from inside an editor's FIND BAR, which is the case
   * FR-017f was written for. Without `opensTransientOverlay`, every panel command would come back
   * to life while the user is typing in Quick Open — `Ctrl+X` would cut a line in the editor
   * underneath instead of cutting the query.
   */
  const overlayOpen = opts.overlayOpen ?? transientOverlayOpen();
  return overlayOpen && opensTransientOverlay(action) ? action : null;
}

/**
 * The commands whose whole effect is to OPEN a transient overlay (033 FR-071).
 *
 * Named as a set rather than derived from a prefix: `navigate.gotoLine` opens one and
 * `navigate.quickOpen` opens one, but the `navigate.` prefix is not a promise that the next command
 * added under it will. The tab picker's command lives in a different namespace again, which is the
 * point — this is a property of what a command DOES, not of who owns it.
 */
const OVERLAY_OPENERS: ReadonlySet<string> = new Set<ActionId>([
  'navigate.quickOpen',
  'navigate.gotoLine',
  'tabs.openPicker',
]);

/** Does this command's dispatch put a transient overlay on screen? */
export function opensTransientOverlay(action: ActionId): boolean {
  return OVERLAY_OPENERS.has(action);
}

/**
 * EVERYWHERE commands this file deliberately leaves panel-scoped rather than exempting in
 * {@link isPanelScoped} (046 iterate round 1, T109/T113, FR-110).
 *
 * Every `ActionId` whose `COMMAND_SCOPES` entry is EVERYWHERE is a window command by construction —
 * `isPanelScoped`'s own doc comment says so — so a new one landing on neither this list nor that
 * function's exemptions is a command that will be SILENTLY dead the moment a transient input surface
 * (a find bar, a terminal's own focused textarea) has focus: `resolveScoped` returns `null` rather
 * than throwing, so nothing marks the gap. `scope.test.ts`'s FR-110 audit fails the build for that
 * case; this is the other half of the answer — the finite set of times the audit's own answer is
 * "yes, on purpose", each with the reason recorded here rather than only in a comment beside it.
 *
 * The list is empty. `menu.open` sat here on the belief that Chromium's own Shift+F10 menu made the
 * window's re-dispatch redundant in a terminal. It did not: with the command silenced, xterm's textarea
 * took the keydown and wrote `CSI 21;2~` to the shell (bash printed `;2~`) before Chromium opened its
 * menu, and a rebound `menu.open` did nothing there at all (#442). It is a window command now.
 */
export const DELIBERATELY_PANEL_SCOPED: Readonly<Partial<Record<ActionId, string>>> = {};

/**
 * Window-level commands (012) outrank everything (FR-024b). Everything else acts on a panel's
 * content and must yield to a focused input surface.
 */
export function isPanelScoped(action: ActionId): boolean {
  return !(
    action.startsWith('zoom.') ||
    // Every `panel.*` command acts on the PANEL — its zoom, how it is split — and none on the
    // content inside it. That is the whole distinction this predicate draws, so the test is the
    // prefix rather than `panel.zoom`: a panel command suppressed by a focused input surface would
    // work in an editor (whose content area is the document, not an input) and do nothing whatever
    // in a terminal, whose focused element IS a textarea.
    action.startsWith('panel.') ||
    action.startsWith('focus.') ||
    action.startsWith('view.') ||
    // 033 (#219) — Quick Open is a WINDOW command, like `tabs.openPicker`: it opens a modal over the
    // window and acts on no panel's content. It must survive a focused transient surface, because
    // the two places FR-003 is most about — a terminal, whose focused element IS a textarea, and an
    // editor's find bar — are exactly the ones this guard would otherwise silence it in.
    // An exact match, NOT a `navigate.` prefix: `navigate.gotoLine` (US2) acts inside one editor's
    // document and is panel-scoped, so a prefix here would silently widen to it.
    action === 'navigate.quickOpen' ||
    // 031 FR-032a — the tab picker, for the same reason. It was named as a window command in the
    // comment above and never listed, so `Ctrl+Alt+T` was dead whenever a terminal held the focus.
    action === 'tabs.openPicker' ||
    // 082 FR-164, FR-169 — Help opens the guide at what has focus, which includes a field: the in-window Preferences
    // panel is full of them. F1 is no text-editing key, so a focused input has nothing of its own to protect from it.
    action === 'help.open' ||
    // #442 — the keyboard menu re-dispatches a `contextmenu` at whatever holds focus, a terminal's textarea and a field
    // included, so the key never reaches xterm or the field as typed (keyboard rule 4: no surface matches a menu key).
    action === 'menu.open' ||
    // 067 FR-075 — Rename Tab is a window command too: it must reach the strip from a focused terminal (FR-076).
    action === 'tabs.rename' ||
    // 083 Phases 2b and 3 — the next and previous tab are window commands for the same reason: from a terminal too.
    action === 'tabs.next' ||
    action === 'tabs.previous' ||
    // 070 FR-024a, FR-027 — Settings… and the `throng` command are APPLICATION commands, which macOS reaches with
    // Cmd+, from wherever the focus is, a terminal's textarea included.
    action.startsWith('app.') ||
    /*
     * 043 (#220, #153) — find and replace in files are WINDOW commands, for Quick Open's reason.
     *
     * They open or reuse a PANEL in the current tab (FR-020) and act on no panel's content, and
     * their declared scope is `EVERYWHERE`. Without these two lines that declaration is a lie in
     * the place it matters most: a terminal's focused element IS a textarea, so the transient-input
     * guard would swallow `Ctrl+Shift+F` in exactly the context a user is likeliest to press it —
     * and it would do so silently, which is this file's whole failure mode.
     *
     * Exact matches, and NOT a `search.` prefix. `search.find`, `search.findNext` and the rest act
     * on ONE panel's content and must keep yielding to a focused find bar (FR-017f) — a prefix here
     * would widen to all of them and re-open the defect that guard was written for.
     */
    action === 'search.findInFiles' ||
    action === 'search.replaceInFiles' ||
    /*
     * 046 US2 (data-model §4) — stepping the active project is a WINDOW command, Quick Open's
     * reason: it must survive a focused transient surface (a terminal, an editor's find bar) exactly
     * as `navigate.quickOpen` does. Exact matches, NOT a `project.` prefix — `navigate.gotoLine` is
     * deliberately excluded from `navigate.quickOpen`'s exemption for the same reason a future
     * `project.`-prefixed command that acts on one project's content must not be silently swept in
     * here.
     */
    action === 'project.next' ||
    action === 'project.previous'
  );
}

/**
 * The chords 012's window-level commands have claimed (FR-024b).
 *
 * These outrank every editor-scoped command, and the editor is the one context that can silently
 * overrule them: its commands are installed INSIDE CodeMirror at `Prec.highest`, which is precisely
 * the mechanism by which an editor swallows a chord before the window ever sees it. A user who has
 * moved focus with `Ctrl+Alt+Left` for a year does not expect it to stop working in an editor.
 *
 * The shipped defaults do not collide (012 uses `Ctrl+Alt+Arrow`, this feature `Shift+Alt+Arrow`),
 * so nothing here fires today. It fires the moment a user REBINDS one of the seven onto a chord the
 * window level already owns — which the keybinding editor permits, because the two live in different
 * scopes and are not a conflict.
 */
export function windowChords(kb: Keybindings): ReadonlySet<string> {
  const claimed = new Set<string>();
  for (const [action, chords] of Object.entries(kb.bindings)) {
    if (isPanelScoped(action as ActionId)) continue;
    for (const chord of chords) claimed.add(chord);
  }
  return claimed;
}

/**
 * The chords an editor command may install, with anything the WINDOW level already claims removed
 * (FR-024b).
 *
 * The precedence is enforced by OMISSION rather than by a runtime guard: a chord 012 owns is simply
 * never bound inside CodeMirror, so the keypress is not handled there, is not `preventDefault`ed,
 * and reaches the window-level listener exactly as it would with no editor focused. A guard that
 * ran inside the editor's handler and returned "not handled" would work too — but it would have to
 * be remembered by every one of the seven commands, and forgetting it in one of them is invisible
 * until a user rebinds that one command.
 */
export function editorChordsFor(kb: Keybindings, action: ActionId): readonly string[] {
  const claimed = windowChords(kb);
  return (kb.bindings[action] ?? []).filter((chord) => !claimed.has(chord));
}
