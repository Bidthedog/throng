/**
 * Keybindings (FR-033, data-model §3). A user-scoped map of stable action ids to
 * editable binding tokens (keyboard chords + named mouse-zoom gestures). Pure
 * resolver: an input event → binding token → action id, WITHIN a dispatch scope
 * (016, FR-017b0). No OS/DOM here.
 */
import type { OsName } from '../abstractions/platform-info.js';
import { hostTraits } from '../platform/host-traits.js';

export type ActionId =
  | 'zoom.in'
  | 'zoom.out'
  | 'zoom.reset'
  // Per-panel-type zoom (012, FR-014). Routed to the active panel's TYPE; distinct
  // from the app-wide global zoom.* above.
  | 'panel.zoomIn'
  | 'panel.zoomOut'
  | 'panel.zoomReset'
  /*
   * 048 FR-001/FR-020 — split the active panel's slot 50/50, the new empty panel on the named side.
   * Two-stroke window chords (`Ctrl+Shift+Alt+End`, then an arrow) whose first stroke is tier 1, so
   * they are live in a terminal too (FR-024).
   */
  | 'panel.splitDown'
  | 'panel.splitUp'
  | 'panel.splitRight'
  | 'panel.splitLeft'
  /*
   * 048 FR-131 (#461) — destroy the panel that holds focus, by the same flow its own Destroy menu item
   * and header ✕ run. Live in every panel, a terminal included: Constitution v5.8.0 Principle IV
   * records `Ctrl+Shift+Alt+F4` as an exception. Window-handled, so it never reaches the program.
   */
  | 'panel.destroy'
  /*
   * 054 FR-071 (#467) — maximise the focused panel over its tab's middle section, or restore it. Live in
   * every panel, a terminal included: Constitution v5.10.0 Principle IV records `Alt+Shift+Enter` as an
   * exception. Window-handled, so it never reaches the program.
   */
  | 'panel.toggleMaximise'
  /*
   * 057 FR-125, amended by the v1 review (2026-11-28) — flag the focused panel for attention, or clear its mark: the
   * title menu's Flag / Unflag row from the keyboard. Window-handled and live in every panel, like Focus Mode.
   */
  | 'panel.toggleFlag'
  // Keyboard move-focus (012, FR-015). Directional moves + a stable-layout-order
  // cycle over the active tab's panels; tokens use the produced key names.
  | 'focus.left'
  | 'focus.right'
  | 'focus.up'
  | 'focus.down'
  | 'focus.cycle'
  | 'focus.cycleBack'
  /**
   * 041 FR-020 (#314) — move focus to the most recent notice on screen.
   *
   * 030 FR-060a deferred this by name: the affected-panel list is already a tab stop, but nothing
   * focuses a notice, so reaching one means tabbing through the whole application until focus
   * happens to land there.
   */
  | 'focus.notice'
  | 'view.fullscreen'
  | 'view.toggleProjects'
  | 'view.toggleExplorer'
  /** 055 FR-050 — open the Resource Monitor; from a sub-workspace window it opens in the main one. */
  | 'view.resourceMonitor'
  /** 080 FR-010 — open the online user guide's start page in the OS browser. */
  | 'help.open'
  /**
   * 046 US2 (FR-015/FR-019/FR-020) — step the active project forward/back, and move keyboard
   * focus straight to the File Explorer or the Projects pane, from anywhere in the window. All
   * four are window-level like the pane toggles above: `EVERYWHERE`, including a focused terminal
   * (data-model §4, R3 — the `projects` scope joins `EVERYWHERE` for the same reason `preview` did).
   */
  | 'project.next'
  | 'project.previous'
  | 'focus.explorer'
  | 'focus.projects'
  /**
   * 046 iterate round 3 (FR-116) — the route back to the centre. Moves keyboard focus to the ACTIVE
   * tab's ACTIVE panel, exactly as a directional move ending on that panel would, and switches
   * nothing. Keyboard-only: it moves the user between surfaces and acts on no panel (constitution
   * v5.6.0 Principle VI, "A chord MAY stand without a menu item").
   */
  | 'focus.workspace'
  /**
   * 057 (R15) — Go to Next Marked Panel: focus the next panel carrying an attention mark, across
   * projects and tabs. A window command, so it fires from a focused terminal.
   */
  | 'focus.nextMarkedPanel'
  | 'focus.nextSection'
  | 'focus.panel'
  | 'focus.previousSection'
  // File Explorer tree operations (004, FR-021). Resolved only while the
  // File Explorer Pane has focus (research D8).
  | 'file.rename'
  | 'file.cut'
  | 'file.copy'
  | 'file.paste'
  | 'file.delete'
  // v1 review (2026-11-28): New Folder, where the toolbar's New folder makes one (004 FR-031).
  | 'file.newFolder'
  | 'file.newFile'
  // 024 US3 (#85): undo/redo the last file OPERATION — a move, a rename, a delete. Explorer-scoped,
  // so Ctrl+Z means "put that file back" in the tree and "undo my typing" in an editor, which is
  // exactly what a user means by it in each place.
  | 'file.undo'
  | 'file.redo'
  // Editor panel operations (006, FR-013/014). Resolved only while the active
  // pane is a workspace Panel, not File Explorer (research D7).
  | 'editor.save'
  | 'editor.saveAll'
  | 'editor.saveAs'
  // Print… for an editor's document: opens Print Preview, the preview's Print… for text. `editor`-only.
  | 'editor.print'
  // In-panel search (013, FR-017/FR-020). One shared find affordance routed to the
  // ACTIVE panel: a terminal searches its scrollback (read-only), an editor searches
  // and replaces in its file. The replace commands are inert unless an editor is active.
  | 'search.find'
  | 'search.findNext'
  | 'search.findPrevious'
  | 'search.close'
  | 'search.toggleCaseSensitive'
  | 'search.toggleWholeWord'
  | 'search.replace'
  | 'search.replaceCurrent'
  | 'search.replaceAll'
  // Find in Files (043, FR-028/FR-029). The find bar's counterparts one level up: these search the
  // PROJECT rather than the active panel's own content, so they are live wherever you are — the
  // question "where does this string appear" is not one the file tree answers differently from a
  // terminal. `search.replaceInFiles` is the same command with the replacement row already open
  // (FR-029d), which is why it gets a chord and no second toolbar control of its own.
  | 'search.findInFiles'
  | 'search.replaceInFiles'
  // Terminal scrollback navigation (013, FR-014/FR-016). Resolved only while a
  // terminal panel is active; never delivered as a keystroke to the running program.
  | 'terminal.scrollLineUp'
  | 'terminal.scrollLineDown'
  | 'terminal.scrollPageUp'
  | 'terminal.scrollPageDown'
  | 'terminal.scrollToTop'
  | 'terminal.scrollToBottom'
  | 'terminal.pageUp'
  | 'terminal.pageDown'
  | 'terminal.paste'
  /** 083 slice 1 row 12 — copy the terminal's selection; the chord reaches the shell while nothing is selected. */
  | 'terminal.copy'
  /** 083 slice 1 row 12 — select text from the keyboard, as Windows Terminal's mark mode. */
  | 'terminal.selectionMode'
  /**
   * 028 (#163) — redraw the focused terminal deliberately. The user's only cure for a mis-rendered
   * terminal used to be dragging a panel divider a pixel or two: an accidental discovery, dependent
   * on landing the drag precisely enough to change the character grid, and destructive to the layout
   * they arranged. This is that nudge, asked for on purpose.
   */
  | 'terminal.redraw'
  // 076 FR-006 — the terminal status-bar toggles as commands: unbound by default, window-handled.
  | 'terminal.toggleRememberCommand'
  | 'terminal.toggleRememberDirectory'
  | 'terminal.toggleNotifications'
  // Editor text-editing commands (016, FR-017a/FR-025a). Live ONLY while an editor
  // panel is active — which is what lets `editor.cutLine` share Ctrl+X with the
  // Explorer's `file.cut` (their scopes are disjoint). Cut/Copy/Paste/Select All/
  // Undo/Redo are deliberately NOT here: they keep their native OS bindings so they
  // interoperate with the rest of the system (FR-017c).
  | 'editor.cutLine'
  | 'editor.indentLines'
  | 'editor.outdentLines'
  | 'editor.columnSelectUp'
  | 'editor.columnSelectDown'
  | 'editor.columnSelectLeft'
  | 'editor.columnSelectRight'
  // 024 US1 (#152): toggle word wrap for the focused editor's document. Ctrl+Alt+W — a single chord
  // the model already expresses, clear of the reserved terminal-key tier (constitution IV, v4.2.0).
  | 'editor.toggleWordWrap'
  // 059 FR-041 (#517, #71): the document's own format — read again in a chosen encoding, written in one,
  // or its line endings converted. Panel actions with menu items (FR-040); unbound by default.
  | 'editor.reopenWithEncoding'
  | 'editor.changeEncoding'
  | 'editor.setLanguage'
  | 'editor.copyLineUp'
  | 'editor.copyLineDown'
  | 'editor.convertLineEndingsToCr'
  | 'editor.insertLineBreakLf'
  | 'editor.insertLineBreakCr'
  | 'editor.insertLineBreakCrlf'
  | 'editor.toggleWhitespace'
  | 'editor.convertLineEndingsToLf'
  | 'editor.convertLineEndingsToCrlf'
  // 024 US6 (#157): open the focused item's context menu from the keyboard (Shift+F10 / the Menu key),
  // so a menu-driven UI is reachable without a mouse (FR-018c). Neither chord is a reserved terminal key.
  | 'menu.open'
  // 031 US3 (#225): open the tab picker — a searchable list of every tab in the window. Ctrl+Alt+T,
  // in the Ctrl+Alt family throng already owns; in neither the reserved nor the shadowable tier
  // (constitution IV), so it displaces no line-editor binding and needs no recorded exception.
  | 'tabs.openPicker'
  /*
   * 067 FR-075 (#609) — start the active tab's inline rename from any panel. Live everywhere, a terminal included:
   * Constitution v6.4.0 Principle IV records `Ctrl+Shift+Alt+F2` as an exception. Window-handled.
   */
  | 'tabs.rename'
  /*
   * 083 Phases 2b and 3 (decision 2) — the next and the previous tab in the strip, wrapping at its ends. Window-handled
   * and live everywhere, like the other tab commands. Ctrl+Shift+PageDown / Ctrl+Shift+PageUp, a recorded exception:
   * the decision's Ctrl+PageDown / Ctrl+PageUp are PSReadLine's ScrollDisplayDownLine / ScrollDisplayUpLine on Windows.
   */
  | 'tabs.next'
  | 'tabs.previous'
  /*
   * 033 US1 (#219) — open any file in the current project by typing part of its path.
   *
   * A NEW `navigate.` namespace rather than an existing one, and the reason is mechanical rather
   * than aesthetic (data-model.md §2): `useExplorerKeybindings` accepts ONLY `file.*` actions and
   * dispatches them at the explorer scope, so `file.quickOpen` would be claimed by the tree's own
   * handler and never reach the window. `view.*` is pane toggles and `editor.*` is text editing.
   *
   * `Ctrl+Shift+T` is in neither constitutional tier (IV), so it displaces no line-editor binding.
   */
  | 'navigate.quickOpen'
  /*
   * 033 US2 (#219) — jump to a line number in the focused editor.
   *
   * `Ctrl+G` is readline's `abort`, and a shell user presses it. This command is therefore
   * **EDITOR_ONLY**, and that scope is the whole of its defence: the chord is never live in a
   * terminal, so `resolveAction` returns null there, nothing is preventDefaulted, and xterm delivers
   * `^G` to the shell exactly as it would with this feature absent (A3, SC-007).
   *
   * Principle IV's tier test is about what a hosted flavour's LINE EDITOR does, and it is satisfied
   * by scope rather than by absence — which is why `Ctrl+G` needs no recorded exception while
   * `navigate.quickOpen`, scoped EVERYWHERE, had to pick a chord no line editor wanted.
   */
  | 'navigate.gotoLine'
  /*
   * 044 (#10, #136) — previews and per-panel navigation history.
   *
   * `preview.open` (FR-005) opens the preview of the focused editor's file or the tree's selection,
   * and ships UNBOUND: every entry point is a button or a menu item, and no chord was asked for.
   * `navigate.back` / `navigate.forward` (FR-105) step the focused editor or preview through its
   * history. `preview.followLink` (FR-096c) is Ctrl+click for the keyboard, on the focused link —
   * and since 045 FR-045 it is live in an EDITOR as well as a preview, on the same id and the same
   * chord (S3).
   */
  | 'preview.open'
  | 'navigate.back'
  | 'navigate.forward'
  | 'preview.followLink'
  /*
   * 044, 2026-09-16 iteration (FR-122d). Flips the ONE global scroll-sync setting, from an editor or a
   * preview. Every surface that shows the toggle — four menu items, two status-bar buttons — runs this
   * command, and it ships unbound, as `preview.open` does.
   */
  | 'preview.toggleSyncScroll'
  /*
   * 047 (data-model.md "Key bindings", contracts/menus-commands-controls.md "Commands", research R5)
   * — Markdown section folding. Live in a Markdown editor AND a preview (`MARKDOWN_SURFACES`), on the
   * SAME chord and the same id in both, so the reader's muscle memory carries over. Never in a
   * terminal (046 FR-021 passes by scope, exactly as `navigate.gotoLine`'s `Ctrl+G` does): `Ctrl+M` is
   * a carriage return to a shell, but these six commands are never live there.
   */
  | 'markdown.toggleSection'
  | 'markdown.toggleAll'
  | 'markdown.collapseSection'
  | 'markdown.expandSection'
  | 'markdown.collapseAll'
  | 'markdown.expandAll'
  // 054 FR-013 (#469) — the section at the point and every section nested under it.
  | 'markdown.collapseAllInside'
  | 'markdown.expandAllInside'
  /*
   * 047 (research R7) — opens the Go to Heading pop-down. `preview`-only: the editor's own outline is
   * #375's, not this spec's.
   */
  | 'preview.goToHeading'
  /* 075 FR-064 — opens Print Preview for the active preview. `preview`-only; never prints directly. */
  | 'preview.print'
  /* #849 — re-read the active preview's document and every image it shows, keeping the reader's place. `preview`-only. */
  | 'preview.refresh'
  /** 083 slice 1 row 13 (D2) — caret browsing in the active preview's body, as Chromium and Firefox offer it. */
  | 'preview.caretBrowsing'
  /*
   * 073 FR-038 — the CSV Preview Editor's insert commands, acting on the focused grid's active cell. Each is
   * also on the grid's row or column menu (every panel action has a menu item, and the reverse).
   */
  | 'grid.insertRowAbove'
  | 'grid.insertRowBelow'
  | 'grid.insertColumnLeft'
  | 'grid.insertColumnRight'
  | 'grid.insertRowsAbove'
  | 'grid.insertRowsBelow'
  | 'grid.insertColumnsLeft'
  | 'grid.insertColumnsRight'
  | 'grid.deleteRows'
  | 'grid.deleteColumns'
  /*
   * 070 FR-027, FR-024a — the application commands the macOS app menu carries, each also in the key bindings list
   * (Principle VI): Settings opens Preferences; Install and Uninstall put the `throng` command on the PATH and take it
   * off (macOS only, where no installer does it).
   */
  | 'app.settings'
  | 'app.installCommandLine'
  | 'app.uninstallCommandLine';

export interface Keybindings {
  version: number;
  /** action id → list of binding tokens (e.g. "Ctrl+=", "Ctrl+WheelUp", "F11"). */
  bindings: Record<string, string[]>;
}

/**
 * A context a command's chord is live in (016, FR-017b0). "Global" is not a special value —
 * it is simply the full set. Every registered command declares a NON-EMPTY set and there is
 * NO default: an unscoped command would be live everywhere, which is how a text-editing chord
 * ends up deleting a file.
 */
export type DispatchScope = 'editor' | 'terminal' | 'explorer' | 'findInFiles' | 'preview' | 'projects';

export type CommandScopes = Readonly<Record<ActionId, ReadonlySet<DispatchScope>>>;

/*
 * 044 R16 — `preview` is the FIFTH scope, for 043 R14's reason: `scopeFromKind` falls through to
 * `explorer` for a kind it does not know, and over a preview that would make Delete, F2, Ctrl+X and
 * Ctrl+C act on the file tree's selection (FR-021). It joins EVERYWHERE because zoom, focus movement
 * and the view toggles must keep working there (FR-034); it joins neither PANELS (a preview has no
 * document to save). It DOES join `FIND_SURFACES`
 * below — 047 (research R1) gives a preview its own find bar, so this file's "no find bar" is no
 * longer true; only `search.replace*`, which stayed on `PANELS`, keeps a preview out.
 *
 * 046 R3 (FR-015) — `projects` is the SIXTH, one pane along and for the same reason: the renderer
 * answered `explorer` for any pane that was not the workspace, so with the Projects pane focused F2
 * renamed the File Explorer's selected file and Delete deleted it. It joins EVERYWHERE and nothing
 * else, so window commands stay live there and no text-editing or file-tree command is.
 */
const EVERYWHERE = new Set<DispatchScope>([
  'editor',
  'terminal',
  'explorer',
  'findInFiles',
  'preview',
  'projects',
]);
/**
 * 080 FR-010 — every surface but a terminal. Help's F1 belongs to the program running in a terminal
 * (mc, htop and nano open their own help on it), so it is never live there and needs no Principle IV
 * exception; the cog menu's Help row still reaches the guide from a terminal.
 */
const NOT_TERMINAL = new Set<DispatchScope>([...EVERYWHERE].filter((scope) => scope !== 'terminal'));
const EDITOR_ONLY = new Set<DispatchScope>(['editor']);
/**
 * 045 FR-045 / S3 (#394): the panel kinds a file link can be FOLLOWED from with the keyboard.
 *
 * It replaces `PREVIEW_ONLY`, which had exactly one member and one user. Principle IV requires one
 * command to use one chord across panel types, and editors now have links — so widening the scope
 * of the command 044 introduced is the alternative to a second command sharing Ctrl+Enter, which
 * two users could rebind apart.
 *
 * A terminal is deliberately absent and stays so (FR-046). A terminal link has no keyboard
 * position to follow FROM, and taking Ctrl+Enter there would take a key the shell is entitled to —
 * including its modified-Enter encoding. Its keyboard route is the context menu.
 *
 * The same shape as `HISTORY_PANELS` and deliberately not shared with it: the two sets agree today
 * by coincidence, and folding them together would mean a future change to one silently moving the
 * other.
 */
const LINK_SURFACES = new Set<DispatchScope>(['editor', 'preview']);
/** The two panel kinds that keep a navigation history (FR-100). */
const HISTORY_PANELS = new Set<DispatchScope>(['editor', 'preview']);
/** Where a file whose preview can be opened is focused: its editor, or the tree's selection (FR-005). */
const PREVIEW_SOURCES = new Set<DispatchScope>(['editor', 'explorer']);
const TERMINAL_ONLY = new Set<DispatchScope>(['terminal']);
const EXPLORER_ONLY = new Set<DispatchScope>(['explorer']);
/** Panels, but not the file tree: a find bar and a save belong to whatever panel is showing. */
const PANELS = new Set<DispatchScope>(['editor', 'terminal']);
/**
 * 073 FR-035, FR-035a — Save and Save As also resolve over a preview, so the CSV Preview Editor saves by the
 * editor's chords. The dispatcher saves only a preview whose provider is editable; over any other preview
 * the chord still reaches nothing (044 FR-021).
 */
const SAVE_PANELS = new Set<DispatchScope>(['editor', 'terminal', 'preview']);
/**
 * 047 (research R1, FR-004) — `PANELS` widened by one surface for FOUR of the seven `search.*` bar
 * commands: a preview now mounts its own find bar (`PreviewSearchController`), so `search.find`,
 * `search.findNext`, `search.findPrevious` and `search.close` are live there too. The three replace
 * commands stay on `PANELS` — a preview has nothing to replace, and this keeps `Alt+Enter` /
 * `Ctrl+Alt+Enter` clear of the preview's own chords (`preview.followLink`'s `Ctrl+Enter` neighbours).
 */
const FIND_SURFACES = new Set<DispatchScope>(['editor', 'terminal', 'preview']);
/**
 * 047 (data-model.md "Key bindings", research R5) — the six Markdown section-folding commands: live
 * in a Markdown editor and a preview, nowhere else. Distinct from `HISTORY_PANELS`/`LINK_SURFACES`
 * (which happen to share the same two members today) for the same reason those two are kept apart:
 * a future change to one must not silently move this one.
 */
const MARKDOWN_SURFACES = new Set<DispatchScope>(['editor', 'preview']);
/** 047 (research R7) — Go to Heading opens the preview's own pop-down; nowhere else. */
const GO_TO_HEADING_SURFACES = new Set<DispatchScope>(['preview']);
/** 073 FR-038 — where the grid's insert commands are live: a preview, the CSV Preview Editor's panel kind. */
const GRID_SURFACES = new Set<DispatchScope>(['preview']);
/** 075 FR-064 — Print… is live in a preview only: never in an editor, a terminal or File Explorer. */
const PRINT_SURFACES = new Set<DispatchScope>(['preview']);
/** #849 — Refresh is live in a preview only; a terminal's Ctrl+F5 is its own Redraw, on a disjoint scope. */
const PREVIEW_REFRESH_SURFACES = new Set<DispatchScope>(['preview']);
/**
 * The scope of every registered command (016, FR-017b0). Declared here, beside the chords, so a
 * new command cannot be added without answering "where is this live?" — the completeness test
 * fails if it is.
 */
export const COMMAND_SCOPES: CommandScopes = {
  // Window-level: zoom, focus movement and view toggles work wherever you are.
  'zoom.in': EVERYWHERE,
  'zoom.out': EVERYWHERE,
  'zoom.reset': EVERYWHERE,
  'panel.zoomIn': EVERYWHERE,
  'panel.zoomOut': EVERYWHERE,
  'panel.zoomReset': EVERYWHERE,
  // 048 FR-021/FR-024 — EVERYWHERE, not panel kinds alone: the split acts on the ACTIVE panel whatever has
  // focus, and the first stroke pulls focus to it from the File Explorer. An untyped placeholder
  // dispatches at the `explorer` scope and a preview at `preview`, and both must split like any panel.
  'panel.splitDown': EVERYWHERE,
  'panel.splitUp': EVERYWHERE,
  'panel.splitRight': EVERYWHERE,
  'panel.splitLeft': EVERYWHERE,
  // 048 FR-131 — every panel kind, the placeholder's `explorer` scope included. EVERYWHERE rather than a
  // panel-only set for that reason; the window dispatcher, not the scope, decides that focus in a side
  // pane (File Explorer, Projects) destroys nothing and leaves the key unconsumed.
  'panel.destroy': EVERYWHERE,
  // 054 FR-071 — EVERYWHERE for `panel.destroy`'s reason: the dispatcher, not the scope, decides that
  // focus in a side pane maximises nothing and leaves the key unconsumed.
  'panel.toggleMaximise': EVERYWHERE,
  // v1 review — EVERYWHERE for `panel.destroy`'s reason: the dispatcher, not the scope, decides that focus in a side
  // pane flags nothing and leaves the key unconsumed.
  'panel.toggleFlag': EVERYWHERE,
  'focus.left': EVERYWHERE,
  'focus.right': EVERYWHERE,
  'focus.up': EVERYWHERE,
  'focus.down': EVERYWHERE,
  'focus.cycle': EVERYWHERE,
  'focus.cycleBack': EVERYWHERE,
  // 041 FR-020a — a notice can be raised while ANY surface has focus, and a terminal is where one
  // is most likely to appear, because that is where long-running things fail. A narrower scope would
  // leave it unreachable in exactly the case that motivates the binding.
  'focus.notice': EVERYWHERE,
  'view.fullscreen': EVERYWHERE,
  'view.toggleProjects': EVERYWHERE,
  'view.toggleExplorer': EVERYWHERE,
  // 055 R12 — the monitor is about the whole application, so it opens from any surface.
  'view.resourceMonitor': EVERYWHERE,
  // 080 FR-010 — F1 reaches a terminal's program, so Help is live everywhere else.
  'help.open': NOT_TERMINAL,
  // 046 US2 (FR-015/020) — window-level, the same reasoning as the pane toggles above: a user
  // stepping projects or jumping focus to a side pane means the same thing from a terminal, an
  // editor or the tree, and `projects` (046 R3) is included so the commands work FROM the pane too.
  'project.next': EVERYWHERE,
  'project.previous': EVERYWHERE,
  'focus.explorer': EVERYWHERE,
  'focus.projects': EVERYWHERE,
  // 046 FR-116 — the way back from a side pane or a notice must work from wherever focus is now,
  // a terminal included; the `focus.` prefix already makes it a window command in `isPanelScoped`.
  'focus.workspace': EVERYWHERE,
  // 057 (R15) — the `focus.` prefix makes it a window command; a mark can be waiting while a terminal has focus.
  'focus.nextMarkedPanel': EVERYWHERE,
  // 083 FR-037 — from anywhere, a terminal or an editor included: the way out of a panel's content.
  'focus.nextSection': EVERYWHERE,
  'focus.panel': EVERYWHERE,
  'focus.previousSection': EVERYWHERE,
  // 024 US6: the keyboard "open context menu" works wherever a focusable item has one (explorer,
  // editor, terminal) — EVERYWHERE covers those three scopes.
  'menu.open': EVERYWHERE,
  // 070 — application commands: live wherever you are, like the window toggles.
  'app.settings': EVERYWHERE,
  'app.installCommandLine': EVERYWHERE,
  'app.uninstallCommandLine': EVERYWHERE,
  // 031 FR-032a: the tab picker is a WINDOW-level navigation aid, and must work at any tab count
  // from any surface — a user with six visible tabs may still prefer to type a name than aim at one.
  // PANELS would make it dead in the file tree, which is precisely where a user loses their place.
  'tabs.openPicker': EVERYWHERE,
  'tabs.rename': EVERYWHERE,
  // 083 Phases 2b and 3 — from any surface, a terminal included, as the tab picker and rename are.
  'tabs.next': EVERYWHERE,
  'tabs.previous': EVERYWHERE,
  // 033 US1 (#219, FR-003): Quick Open answers the same from a terminal, an editor or the tree, so
  // it is EVERYWHERE — a chord that only worked in some of them would need the user to know which.
  'navigate.quickOpen': EVERYWHERE,
  // 033 US2 (#219, FR-025, A2): Go To Line acts inside ONE editor's document, so it is live in an
  // editor and nowhere else. Not a preference — `Ctrl+G` is readline's `abort`, and EDITOR_ONLY is
  // what keeps the shell's copy of it (SC-007). Deliberately NOT `navigate.*` by prefix: the two
  // commands in this namespace have different scopes on purpose.
  'navigate.gotoLine': EDITOR_ONLY,
  // 044 — none of the four is live in a terminal, so no shell loses a key (Principle IV). Back and
  // Forward share ONE chord across both panel kinds that have a history (one command, one chord).
  'preview.open': PREVIEW_SOURCES,
  'navigate.back': HISTORY_PANELS,
  'navigate.forward': HISTORY_PANELS,
  // 045 FR-045: widened from `PREVIEW_ONLY`. The ActionId and the `['Ctrl+Enter']` default are
  // unchanged — a rename would silently drop every rebinding saved since 044.
  'preview.followLink': LINK_SURFACES,
  // 044 FR-122d — live exactly where the toggle is shown: an editor or a preview. Never a terminal, so
  // no shell loses a key even once a user binds it.
  'preview.toggleSyncScroll': HISTORY_PANELS,
  // The File Explorer's clipboard chords act on FILES, and only while the tree has focus.
  'file.rename': EXPLORER_ONLY,
  'file.cut': EXPLORER_ONLY,
  'file.copy': EXPLORER_ONLY,
  'file.paste': EXPLORER_ONLY,
  'file.delete': EXPLORER_ONLY,
  'file.newFolder': EXPLORER_ONLY,
  'file.newFile': EXPLORER_ONLY,
  'file.undo': EXPLORER_ONLY,
  'file.redo': EXPLORER_ONLY,
  // Save acts on the active panel's document; it is inert, not wrong, in a terminal.
  'editor.save': SAVE_PANELS,
  'editor.saveAll': PANELS,
  'editor.saveAs': SAVE_PANELS,
  // Print… prints the editor's document. Never live in a terminal, where Ctrl+P is readline's previous-history;
  // a preview has its own Print… (`preview.print`) on the same chord, on a disjoint scope.
  'editor.print': EDITOR_ONLY,
  // One find bar, routed to the active panel (013): a terminal searches its scrollback. 047 widens
  // four of the seven to `FIND_SURFACES` — a preview mounts the same find bar (research R1) — while
  // the replace trio stays on `PANELS`, which has nothing for a preview to act on.
  'search.find': FIND_SURFACES,
  'search.findNext': FIND_SURFACES,
  'search.findPrevious': FIND_SURFACES,
  'search.close': FIND_SURFACES,
  // 083 re-plan row 19: live only while focus is in a find bar, so a shell or editor never loses Alt+C / Alt+W.
  'search.toggleCaseSensitive': FIND_SURFACES,
  'search.toggleWholeWord': FIND_SURFACES,
  'search.replace': PANELS,
  'search.replaceCurrent': PANELS,
  'search.replaceAll': PANELS,
  /*
   * 043 FR-028/FR-029 — EVERYWHERE, and the contrast with the seven above is the point.
   *
   * The find bar is `PANELS` because it acts on the content the active panel is showing, so it has
   * nothing to act on in the file tree. These two act on the PROJECT, which is the same thing from
   * every surface: a user in a terminal who wants to know where a symbol is defined means exactly
   * what a user in the tree means. Narrowing them would make the chord answer in some places and
   * not others, and the user would have to know which — the reasoning `navigate.quickOpen` records.
   */
  'search.findInFiles': EVERYWHERE,
  'search.replaceInFiles': EVERYWHERE,
  // Scrollback navigation is meaningless anywhere but a terminal.
  'terminal.scrollLineUp': TERMINAL_ONLY,
  'terminal.scrollLineDown': TERMINAL_ONLY,
  'terminal.scrollPageUp': TERMINAL_ONLY,
  'terminal.scrollPageDown': TERMINAL_ONLY,
  'terminal.scrollToTop': TERMINAL_ONLY,
  'terminal.scrollToBottom': TERMINAL_ONLY,
  'terminal.pageUp': TERMINAL_ONLY,
  'terminal.pageDown': TERMINAL_ONLY,
  'terminal.paste': TERMINAL_ONLY,
  'terminal.copy': TERMINAL_ONLY,
  'terminal.selectionMode': TERMINAL_ONLY,
  // TERMINAL_ONLY, not PANELS: a redraw has no meaning in an editor or the file tree, and a chord
  // throng consumes never reaches the shell — so the shadow is kept to the one surface that earns it.
  'terminal.redraw': TERMINAL_ONLY,
  // 076 FR-006 — each acts on the focused terminal panel's own setting; meaningless anywhere else.
  'terminal.toggleRememberCommand': TERMINAL_ONLY,
  'terminal.toggleRememberDirectory': TERMINAL_ONLY,
  'terminal.toggleNotifications': TERMINAL_ONLY,
  // The seven new editor commands (016). Editor-only is what makes Ctrl+X unambiguous.
  'editor.cutLine': EDITOR_ONLY,
  'editor.indentLines': EDITOR_ONLY,
  'editor.outdentLines': EDITOR_ONLY,
  'editor.columnSelectUp': EDITOR_ONLY,
  'editor.columnSelectDown': EDITOR_ONLY,
  'editor.columnSelectLeft': EDITOR_ONLY,
  'editor.columnSelectRight': EDITOR_ONLY,
  'editor.toggleWordWrap': EDITOR_ONLY,
  'editor.reopenWithEncoding': EDITOR_ONLY,
  'editor.changeEncoding': EDITOR_ONLY,
  'editor.setLanguage': EDITOR_ONLY,
  'editor.copyLineUp': EDITOR_ONLY,
  'editor.copyLineDown': EDITOR_ONLY,
  'editor.convertLineEndingsToCr': EDITOR_ONLY,
  'editor.insertLineBreakLf': EDITOR_ONLY,
  'editor.insertLineBreakCr': EDITOR_ONLY,
  'editor.insertLineBreakCrlf': EDITOR_ONLY,
  'editor.toggleWhitespace': EDITOR_ONLY,
  'editor.convertLineEndingsToLf': EDITOR_ONLY,
  'editor.convertLineEndingsToCrlf': EDITOR_ONLY,
  // 047 (research R5) — Markdown section folding: a Markdown editor and a preview, never a terminal.
  'markdown.toggleSection': MARKDOWN_SURFACES,
  'markdown.toggleAll': MARKDOWN_SURFACES,
  'markdown.collapseSection': MARKDOWN_SURFACES,
  'markdown.expandSection': MARKDOWN_SURFACES,
  'markdown.collapseAll': MARKDOWN_SURFACES,
  'markdown.expandAll': MARKDOWN_SURFACES,
  'markdown.collapseAllInside': MARKDOWN_SURFACES,
  'markdown.expandAllInside': MARKDOWN_SURFACES,
  // 047 (research R7) — the Go to Heading pop-down, preview-only.
  'preview.goToHeading': GO_TO_HEADING_SURFACES,
  // 073 FR-038 — a preview only (the CSV Preview Editor); never a terminal, so no shell loses a key.
  'grid.insertRowAbove': GRID_SURFACES,
  'grid.insertRowBelow': GRID_SURFACES,
  'grid.insertColumnLeft': GRID_SURFACES,
  'grid.insertColumnRight': GRID_SURFACES,
  'grid.insertRowsAbove': GRID_SURFACES,
  'grid.insertRowsBelow': GRID_SURFACES,
  'grid.insertColumnsLeft': GRID_SURFACES,
  'grid.insertColumnsRight': GRID_SURFACES,
  'grid.deleteRows': GRID_SURFACES,
  'grid.deleteColumns': GRID_SURFACES,
  'preview.print': PRINT_SURFACES,
  'preview.refresh': PREVIEW_REFRESH_SURFACES,
  'preview.caretBrowsing': PRINT_SURFACES,
};

/** The modifier held to drag a rectangular selection. Platform-keyed, like the chords (FR-017e). */
export type ColumnSelectModifier = 'Alt' | 'Ctrl' | 'Meta';

/** One platform's shipped input defaults: the chords AND the column-select mouse modifier. */
export interface PlatformBindings {
  bindings: Record<string, string[]>;
  columnSelectModifier: ColumnSelectModifier;
}

const WINDOWS_BINDINGS: PlatformBindings = {
  columnSelectModifier: 'Alt',
  bindings: {
    /*
     * 046 iterate round 1 (FR-102, constitution v5.6.0 Principle IV) — the global window zoom is
     * TIER 1 (navigation and the application): a single Ctrl+Shift+Alt chord, no plain Ctrl chord,
     * no gesture. #390's Ctrl+Shift+0 is retired along with the plain trio: the panel header's own
     * Zoom submenu and the keyboard are the routes now (046 iterate round 2, FR-113, removed the cog
     * menu's Zoom row), and the gestures below move to the PANEL zoom (FR-106), which is TIER 2 and
     * keeps its own Ctrl+Alt chord unchanged.
     *
     * `zoom.reset` is the one TIER-1 exception with no plain digit key at all: 046 iterate round 2
     * (FR-114) — the maintainer's own words, mid-build: "The 'Zoom Reset' key bindings need to use
     * the numpad zero, NOT the 0 key." — so its key segment is `Numpad0`, not `0`. FR-105's "no
     * shipped Numpad… token" guard carries a named two-command exception for this and
     * `panel.zoomReset` below (`keybindings-tiers.test.ts`); every other digit-shaped default is
     * unaffected.
     */
    'zoom.in': ['Ctrl+Shift+Alt++'],
    'zoom.out': ['Ctrl+Shift+Alt+-'],
    // 083 Phase 1 (decision 3): the main-row 0 joins the keypad zero, so a keyboard with no keypad can reset the
    // window zoom. The keypad zero stays first, the 046 FR-114 chord; this supersedes FR-114's "main-row 0 resets no
    // window zoom" for the window zoom, as FR-127 did for the panel zoom.
    'zoom.reset': ['Ctrl+Shift+Alt+Numpad0', 'Ctrl+Shift+Alt+0'],
    // Per-panel-type zoom (012) — TIER 2, Ctrl+Alt family, unchanged chord. It gains the gesture
    // the window zoom just gave up (FR-106): a Ctrl+wheel or Ctrl+middle-click now zooms the panel
    // under the pointer, never the window. Its own reset moved to Numpad0 alongside zoom.reset's,
    // for the same FR-114 reason (the main-row 0 key no longer resets either zoom).
    'panel.zoomIn': ['Ctrl+Alt++', 'Ctrl+WheelUp'],
    'panel.zoomOut': ['Ctrl+Alt+-', 'Ctrl+WheelDown'],
    // 046 iterate round 7 (FR-127): the main-row `Ctrl+Alt+0` joins Numpad0 as a SECOND keyboard
    // chord — Constitution IV's second named exception to the one-chord rule, after `menu.open`.
    // It is matched on the PRODUCED `0`, so an AltGr+0 that types `}` (German) or `@` (AZERTY) never
    // fires it. `zoom.reset` is unchanged: the main-row 0 still resets no window zoom. Saved installs
    // gain it through shipped-defaults version 16.
    'panel.zoomReset': ['Ctrl+Alt+Numpad0', 'Ctrl+Alt+0', 'Ctrl+MiddleClick'],
    // 048 FR-020 — two strokes: Ctrl+Shift+Alt+End (tier 1, matched on the physical key), then the
    // arrow naming the side the new panel goes. The second stroke is relative, so holding the
    // modifiers through it or releasing them both complete the chord (FR-020a).
    'panel.splitDown': ['Ctrl+Shift+Alt+End,ArrowDown'],
    'panel.splitUp': ['Ctrl+Shift+Alt+End,ArrowUp'],
    'panel.splitRight': ['Ctrl+Shift+Alt+End,ArrowRight'],
    'panel.splitLeft': ['Ctrl+Shift+Alt+End,ArrowLeft'],
    // 048 FR-131 — the close family's key with all three modifiers: `Alt+F4` is the window manager's
    // and `Ctrl+F4` a hosted program's, so this is the form that takes nothing anything else owns.
    // A brand-new command on a chord no shipped row held: the per-read fill supplies it, no bump.
    'panel.destroy': ['Ctrl+Shift+Alt+F4'],
    // 054 FR-071a — Visual Studio's full-screen toggle, by the maintainer's choice; a Principle IV
    // recorded exception (v5.10.0). A brand-new command on a chord no shipped row held: no bump.
    'panel.toggleMaximise': ['Shift+Alt+Enter'],
    // 083 Phases 2b and 3 (maintainer, 2026-12-06) — the panel family, acting on the panel that holds focus; F for flag,
    // moved from G (v1 review). AltGr+F types no character on Windows' UK, German, French, Spanish, Italian, Nordic or
    // Polish layouts; Czech and Hungarian type `[` there and lose it, as they lost `]` on G. In a terminal it displaces
    // readline's Meta+Ctrl+F (shell-forward-word) and Emacs's forward-sexp. macOS keeps Option+Cmd+G
    // (MACOS_BINDING_OVERRIDES): Option+Cmd+F is Replace there. Shipped-defaults version 50 moves a saved Ctrl+Alt+G.
    'panel.toggleFlag': ['Ctrl+Alt+F'],
    // Keyboard move-focus (012) — TIER 1 (046, FR-102). 083 Phases 2b and 3 (decision 1): I, J, K and L, laid out like
    // the arrows, are the first chord on every platform, and the arrows stay as a second chord (a recorded exception to
    // the one-chord rule). Linux drops the arrows, which GNOME takes to move the window to another workspace
    // (LINUX_BINDING_OVERRIDES). Arrow tokens use the produced key names (`Arrow*`). The cycle chords are a RECORDED EXCEPTION (FR-103) and keep their pre-round
    // Ctrl+`/Ctrl+Shift+` form: the BACKTICK key, normalised to `` ` `` from its physical key
    // (renderer `chordKey`) so `Ctrl+Shift+`` works on every layout — Shift+backtick is `~` on US
    // but `¬` on UK, so a produced-character token isn't portable. All rebindable in the editor.
    'focus.left': ['Ctrl+Shift+Alt+J', 'Ctrl+Shift+Alt+ArrowLeft'],
    'focus.right': ['Ctrl+Shift+Alt+L', 'Ctrl+Shift+Alt+ArrowRight'],
    'focus.up': ['Ctrl+Shift+Alt+I', 'Ctrl+Shift+Alt+ArrowUp'],
    'focus.down': ['Ctrl+Shift+Alt+K', 'Ctrl+Shift+Alt+ArrowDown'],
    'focus.cycle': ['Ctrl+`'],
    'focus.cycleBack': ['Ctrl+Shift+`'],
    // 046 iterate round 1 (FR-102) — TIER 1, alongside the rest of the navigation family; moved
    // from its pre-round Ctrl+Alt+M. Notices are deliberately NOT added to the `focus.cycle` ring
    // (FR-020c): the ring is pressed constantly and a notice is transient, so one timing out
    // mid-cycle would change what the next press does. 046 iterate round 3 (FR-117) — V, not M:
    // the maintainer asked for "V for notices if it is not already reserved", and M now focuses
    // the File Explorer. No shipped default binds V with any modifier.
    'focus.notice': ['Ctrl+Shift+Alt+V'],
    'view.fullscreen': ['F11'],
    /*
     * 046 iterate round 1 (FR-102) — the pane toggles move again, from the Ctrl+Alt family (026)
     * to TIER 1's Ctrl+Shift+Alt, alongside every other window command that acts on a whole side
     * pane. Ctrl+B and Ctrl+N — readline's `backward-char`/tmux's prefix key and `next-history` —
     * stay unclaimed either way.
     *
     * 046 iterate round 3 (FR-117) — J and K, left pane then right pane, the maintainer's own
     * layout: "Collapse / expand side panes should be J and K, from left to right." B and N, which
     * the toggles held before, now focus Projects and the workspace (below).
     *
     * Only the SHIPPED DEFAULT moves. A user who has saved their own bindings keeps exactly what
     * they saved, including an earlier round's value — nothing on disk distinguishes a deliberate
     * choice of Ctrl+Alt+B versus Ctrl+Alt+B simply being the default when the file was written, so
     * rewriting it would silently override some users' decisions in order to help others (026
     * FR-030).
     *
     * 083 Phases 2b and 3 (decision 5) — U and O, either side of I, each on the side of the window its pane sits, so
     * J and K are free for the panel moves. Saved installs move through shipped-defaults version 48's guarded rewrite.
     */
    'view.toggleProjects': ['Ctrl+Shift+Alt+U'],
    'view.toggleExplorer': ['Ctrl+Shift+Alt+O'],
    // 055 R12 — tier 1 like the pane toggles. Y, not 055's R: GNOME keeps R, and a chord is the same on every platform
    // where it can be (062 FR-034a).
    'view.resourceMonitor': ['Ctrl+Shift+Alt+Y'],
    // 080 FR-010 — the standard Help key, the same on every platform. Not live in a terminal (NOT_TERMINAL).
    'help.open': ['F1'],
    /*
     * 046 iterate round 1 (FR-102) — TIER 1, alongside the rest of the navigation family. Moved
     * from their pre-round Ctrl+Alt values (US2, FR-020/021): none of the four is in the reserved
     * or shadowable tier, and `Ctrl+Alt+E`/`Ctrl+Alt+F` were already checked against AltGr
     * collisions before this round (spec FR-021) — the Ctrl+Shift+Alt tier changes the modifier
     * set, not the reasoning that picked the letters.
     *
     * 046 iterate round 3 (FR-116, FR-117) — the three focus commands sit on one row, left to
     * right as the surfaces are: B focuses Projects, N the workspace (the new `focus.workspace`),
     * M the File Explorer — the maintainer's "Focus should be B, N and M (from left to right)".
     * Ctrl+Shift+Alt+F and Ctrl+Shift+Alt+P are left unbound; unbinding P gives US-International
     * its AltGr+Shift `Ö` back (research R22).
     */
    'project.next': ['Ctrl+Shift+Alt+PageDown'],
    'project.previous': ['Ctrl+Shift+Alt+PageUp'],
    'focus.explorer': ['Ctrl+Shift+Alt+M'],
    'focus.projects': ['Ctrl+Shift+Alt+B'],
    'focus.workspace': ['Ctrl+Shift+Alt+N'],
    // 057 (R15) — G for "go": tier 1, in neither the reserved nor the shadowable terminal tier.
    'focus.nextMarkedPanel': ['Ctrl+Shift+Alt+G'],
    // 083 FR-037 — the window's sections, as Tab and Shift+Tab walk them; S and the key left of it.
    'focus.nextSection': ['Ctrl+Shift+Alt+S'],
    'focus.previousSection': ['Ctrl+Shift+Alt+A'],
    // Out of a panel's content onto its frame, where Enter goes back in. Z: the corner of the A and S block.
    'focus.panel': ['Ctrl+Shift+Alt+Z'],
    'menu.open': ['Shift+F10', 'ContextMenu'],
    // 083 Phase 1 (decision 1): VS Code's Ctrl+, — the chord macOS already ships as Cmd+, (its override). A recorded
    // exception to the window family. It supersedes 070's unbound row here.
    'app.settings': ['Ctrl+,'],
    // 070 FR-024a — macOS only, and unbound there too: the app menu is the route.
    'app.installCommandLine': [],
    'app.uninstallCommandLine': [],
    /*
     * 046 iterate round 1 (FR-102) — TIER 1, moved from its pre-round Ctrl+Alt+T (031 FR-032a):
     * the tab picker is a window-level navigation aid, and the whole navigation family now shares
     * one modifier prefix. `Ctrl+Shift+Alt+T` is in neither constitutional tier (FR-032c), so the
     * enumerated exception list is unchanged by this move.
     */
    'tabs.openPicker': ['Ctrl+Shift+Alt+T'],
    'tabs.rename': ['Ctrl+Shift+Alt+F2'],
    // 083 Phases 2b and 3 (decision 2, maintainer 2026-12-06) — a recorded exception outside the window family. VS
    // Code's Ctrl+PageDown / Ctrl+PageUp are PSReadLine's ScrollDisplayDownLine / ScrollDisplayUpLine on Windows, Vim's
    // tab switch and Emacs's sideways scroll. With Shift added no default line editor or common TUI reads them:
    // PSReadLine (all three edit modes), cmd, readline, zsh, fish, nushell's reedline, Vim, Neovim and tmux.
    'tabs.next': ['Ctrl+Shift+PageDown'],
    'tabs.previous': ['Ctrl+Shift+PageUp'],
    /*
     * 033 / FR-002 — Quick Open. `Ctrl+Shift+T` is the chord this gesture carries in every editor a
     * user is likely to arrive from, and it is in neither the reserved nor the shadowable terminal
     * tier (constitution IV), so it displaces no line-editor binding and needs no exception.
     */
    'navigate.quickOpen': ['Ctrl+Shift+T'],
    /*
     * 033 / FR-020 — Go To Line. `Ctrl+G` is the chord this gesture carries in every editor a user
     * is likely to arrive from, and no shipped throng binding holds it.
     *
     * It IS readline's `abort`, and that is not an oversight: the command is EDITOR_ONLY (above), so
     * the chord is never resolved in a terminal scope and the shell keeps receiving `^G`. Principle
     * IV's reserved tier bans a chord being taken from a hosted line editor; nothing is taken here.
     */
    'navigate.gotoLine': ['Ctrl+G'],
    /*
     * 044 (contracts/settings-bindings-tokens.md). The spec says "Alt+Left"; the TOKEN is
     * `Alt+ArrowLeft`, because a token must equal what `eventToToken` builds from a keydown and the
     * DOM names the key `ArrowLeft` — `Alt+Left` would never match a keypress (the focus.* chords
     * above are spelled the same way for the same reason).
     *
     * None of the three chords is in either constitutional tier, and none is live in a terminal.
     * `Ctrl+Enter` is unbound elsewhere; `Alt+Enter` / `Ctrl+Alt+Enter` belong to the replace
     * commands, whose PANELS scope does not include `preview`.
     */
    'preview.open': [],
    'navigate.back': ['Alt+ArrowLeft'],
    'navigate.forward': ['Alt+ArrowRight'],
    'preview.followLink': ['Ctrl+Enter'],
    // FR-122d — unbound, like `preview.open`: every surface is a menu item or a button.
    'preview.toggleSyncScroll': [],
    /*
     * 047 (data-model.md "Key bindings", research R5) — `Ctrl+M` two-stroke, the `Mods+K1,K2` form
     * (046 FR-124). Displaces CodeMirror's own `Ctrl-m` (`toggleTabFocusMode`, `@codemirror/commands`
     * defaultKeymap) ONLY in a Markdown editor — the fold chords are contributed through the fold
     * compartment, so `Ctrl-m` keeps working in every other language (the 044 FR-105 precedent for an
     * editor-only displacement). `Ctrl+M` is a carriage return to a shell, but `MARKDOWN_SURFACES`
     * never includes `terminal`, so 046 FR-021's guard passes by scope.
     */
    'markdown.toggleSection': ['Ctrl+M,M'],
    'markdown.toggleAll': ['Ctrl+M,L'],
    'markdown.collapseSection': ['Ctrl+M,S'],
    // v1 review (2026-11-28, #732): every Outlining row gets a chord. Expand takes back the ReSharper E and X
    // the 2026-09-28 review dropped; All Inside is its section chord with Shift added to the second stroke.
    // `V41_KEYBINDINGS` moves an install that still saves these four unbound.
    'markdown.expandSection': ['Ctrl+M,E'],
    'markdown.collapseAll': ['Ctrl+M,A'],
    'markdown.expandAll': ['Ctrl+M,X'],
    'markdown.collapseAllInside': ['Ctrl+M,Shift+S'],
    'markdown.expandAllInside': ['Ctrl+M,Shift+E'],
    /*
     * 047 (research R7) — Go to Heading. `Ctrl+G` is readline's `abort`, same as `navigate.gotoLine`
     * above; the two share the literal chord on DISJOINT scopes ({editor} vs {preview}), which
     * `chordCollisions` treats as no clash at all (scope-aware, `scopeClashes`), and the shell keeps
     * receiving `^G` in a terminal because neither scope includes it.
     */
    'preview.goToHeading': ['Ctrl+G'],
    // 073 FR-038 — unbound: the grid's row and column menus carry all four, and no chord is free of collisions.
    'grid.insertRowAbove': [],
    'grid.insertRowBelow': [],
    'grid.insertColumnLeft': [],
    'grid.insertColumnRight': [],
    'grid.insertRowsAbove': [],
    'grid.insertRowsBelow': [],
    'grid.insertColumnsLeft': [],
    'grid.insertColumnsRight': [],
    'grid.deleteRows': [],
    'grid.deleteColumns': [],
    /*
     * 075 FR-064 — Print…, which opens Print Preview. `Ctrl+P` is readline's previous-history, so it is scoped to
     * {preview} alone and never live in a terminal; macOS derives `Cmd+P`.
     */
    'preview.print': ['Ctrl+P'],
    /*
     * 083 slice 1 row 13, then MT-11: the terminal's Select Text chord, so one chord enters Caret Selection Mode in a
     * preview and a terminal alike, each on its own scope. Chromium's F7 was its first key. macOS derives Shift+Cmd+M.
     */
    'preview.caretBrowsing': ['Ctrl+Shift+M'],
    /*
     * #849 — Refresh for a preview: the chord the terminal's Redraw uses (`terminal.redraw`), so one chord means "draw
     * this again" across panel types, each on its own disjoint scope. Bare F5 stays unbound, as it is for terminals.
     * A brand-new command: the per-read fill supplies it to saved installs, no bump. macOS takes Shift+Cmd+F5.
     */
    'preview.refresh': ['Ctrl+F5'],
    /*
     * Print… for an editor's document — the same chord as the preview's, one command per panel type (Principle IV),
     * on the disjoint {editor} scope, so a terminal still receives `^P`. A brand-new command: the per-read fill
     * supplies it to saved installs, no bump. macOS derives `Cmd+P`.
     */
    'editor.print': ['Ctrl+P'],
    'file.rename': ['F2'],
    'file.cut': ['Ctrl+X'],
    'file.copy': ['Ctrl+C'],
    'file.paste': ['Ctrl+V'],
    'file.delete': ['Delete'],
    // Tier 2, Ctrl+Shift+<key>: it acts on the focused pane. A saved file that lacks the action is filled from here on
    // read, so an existing install gets it with no upgrade step. macOS derives Cmd+Shift+N.
    'file.newFolder': ['Ctrl+Shift+N'],
    // 083 re-plan row 22: VS Code ships New File unbound in its explorer, and so does throng.
    'file.newFile': [],
    'file.undo': ['Ctrl+Z'],
    'file.redo': ['Ctrl+Y'],
    'editor.save': ['Ctrl+S'],
    'editor.saveAll': ['Ctrl+Shift+S'],
    'editor.saveAs': ['Ctrl+Alt+S'],
    // In-panel search (013). The find chords are the near-universal ones; because the
    // handler consumes them while a panel is active, a terminal's shell never sees them.
    'search.find': ['Ctrl+F'],
    'search.findNext': ['F3'],
    'search.findPrevious': ['Shift+F3'],
    'search.close': ['Escape'],
    // 083 re-plan row 19: VS Code's find-widget toggles, handled only while focus is in a find bar.
    'search.toggleCaseSensitive': ['Alt+C'],
    'search.toggleWholeWord': ['Alt+W'],
    'search.replace': ['Ctrl+H'],
    'search.replaceCurrent': ['Alt+Enter'],
    'search.replaceAll': ['Ctrl+Alt+Enter'],
    /*
     * Find in Files (043). `Ctrl+Shift+F` / `Ctrl+Shift+H` are the near-universal pair, and both are
     * free here: the only shipped `Ctrl+Shift+*` chords are `Ctrl+Shift+\``, `Ctrl+Shift+T`,
     * `Ctrl+Shift+S` and the terminal scroll pair (R13's exhaustive check).
     *
     * They do NOT collide with `Ctrl+F` / `Ctrl+H` above, even though both pairs are `search.*` and
     * both are live in an editor: `chordCollisions` compares normalised TOKENS, and `Ctrl+F` is not
     * `Ctrl+Shift+F`. Nor is a reserved-key exception needed — the constitution's reserved and
     * shadowable tiers list `Ctrl+F` and `Ctrl+H`, and the enforcing test matches exact tokens too.
     */
    'search.findInFiles': ['Ctrl+Shift+F'],
    'search.replaceInFiles': ['Ctrl+Shift+H'],
    // Terminal scrollback navigation (013). Shift+Page is the conventional terminal
    // scrollback pair; the line/top/bottom chords follow the same "view, not input" family.
    'terminal.scrollLineUp': ['Ctrl+Shift+ArrowUp'],
    'terminal.scrollLineDown': ['Ctrl+Shift+ArrowDown'],
    'terminal.scrollPageUp': ['Shift+PageUp'],
    'terminal.scrollPageDown': ['Shift+PageDown'],
    /*
     * 083 re-plan row 14: Ctrl+Home / Ctrl+End delete typed input at a PowerShell prompt (PSReadLine's Windows mode:
     * BackwardDeleteInput / ForwardDeleteInput) and in cmd, so the scroll moves to Windows Terminal's Ctrl+Shift form.
     */
    'terminal.scrollToTop': ['Ctrl+Shift+Home'],
    'terminal.scrollToBottom': ['Ctrl+Shift+End'],
    // The plain pager keys, registered so they can be rebound; they scroll only while no program reads input.
    'terminal.pageUp': ['PageUp'],
    'terminal.pageDown': ['PageDown'],
    // 083 re-plan D3: paste on Ctrl+Shift+V, the Linux terminals' chord, so Ctrl+V always reaches the shell or program.
    'terminal.paste': ['Ctrl+Shift+V'],
    // 083 slice 1 row 12 (D1, D3): Windows Terminal's copy and mark-mode chords. Copy takes the key only while text is
    // selected, so Ctrl+Shift+C reaches the shell otherwise.
    'terminal.copy': ['Ctrl+Shift+C'],
    'terminal.selectionMode': ['Ctrl+Shift+M'],
    /*
     * Ctrl+F5 — "hard refresh" in every browser and Visual Studio, so users guess it.
     *
     * Bare F5 is deliberately NOT taken (FR-049d): terminal file managers bind the unmodified
     * function keys heavily (F5 is copy in Far Manager), and swallowing it would remove a working
     * key from them. Ctrl+F5 is far less trafficked, is not in the constitution's reserved tier, and
     * is recorded as a shadowable exception (Principle IV) rather than taken silently.
     */
    'terminal.redraw': ['Ctrl+F5'],
    // 076 FR-006 — no default chord: the status bar and the content menu are the routes.
    'terminal.toggleRememberCommand': [],
    'terminal.toggleRememberDirectory': [],
    'terminal.toggleNotifications': [],
    // Editor text editing (016). `Ctrl+X` coexists with `file.cut` — the scopes are disjoint,
    // and the scope-aware collision rule permits exactly this.
    'editor.cutLine': ['Ctrl+X'],
    'editor.indentLines': ['Tab'],
    'editor.outdentLines': ['Shift+Tab'],
    // Canonical modifier order is Ctrl+Shift+Alt+key. Written `Alt+Shift+Arrow…` these tokens
    // would never match a real event, and the commands would be silently dead.
    'editor.columnSelectUp': ['Shift+Alt+ArrowUp'],
    'editor.columnSelectDown': ['Shift+Alt+ArrowDown'],
    'editor.columnSelectLeft': ['Shift+Alt+ArrowLeft'],
    'editor.columnSelectRight': ['Shift+Alt+ArrowRight'],
    // 046 iterate round 1 (FR-091, FR-092, FR-102) — `Ctrl+Alt+W` moved to the Ctrl+Shift+Alt
    // navigation tier and is no longer free, so this becomes the two-stroke chord `Ctrl+E W`:
    // Constitution IV's reserved-prefix exception for exactly this case. EDITOR_ONLY, so the
    // no-terminal-scope rule (FR-092) is satisfied by scope, the same way `navigate.gotoLine`'s
    // Ctrl+G is. 046 iterate round 5 (FR-124): written `Mods+K1,K2` — Ctrl held through E then W.
    // Saved installs move from `Ctrl+E W` through shipped-defaults version 15.
    'editor.toggleWordWrap': ['Ctrl+E,W'],
    // 059 FR-041 — unbound: the menu items are the route (FR-040), and none of the four is frequent
    // enough to spend a chord on by default.
    'editor.reopenWithEncoding': [],
    'editor.changeEncoding': [],
    // 083 re-plan rows 18 and 20: reached from the menus; VS Code's duplicate-line chord is column select's, so copy
    // line down takes JetBrains' Ctrl+D (the maintainer, 2026-12-07). CodeMirror's search keymap, which puts Mod-d on
    // select-next-occurrence, is not loaded.
    'editor.setLanguage': [],
    'editor.copyLineUp': [],
    'editor.copyLineDown': ['Ctrl+D'],
    'editor.convertLineEndingsToCr': [],
    'editor.insertLineBreakLf': [],
    'editor.insertLineBreakCr': [],
    'editor.insertLineBreakCrlf': [],
    'editor.toggleWhitespace': [],
    'editor.convertLineEndingsToLf': [],
    'editor.convertLineEndingsToCrlf': [],
  },
};

/**
 * The chords the reference desktop keeps for itself, read from its own settings (`gsettings`, GNOME on Ubuntu 26.04,
 * 062 research R10). A binding on one of these never reaches throng, so it would be silently dead (SC-005).
 */
export const DESKTOP_RESERVED_CHORDS: Readonly<Partial<Record<OsName, readonly string[]>>> = {
  linux: [
    'Alt+Tab',
    'Shift+Alt+Tab',
    'Alt+Escape',
    'Shift+Alt+Escape',
    'Alt+Space',
    'Alt+F2',
    'Alt+F4',
    'Alt+F6',
    'Shift+Alt+F6',
    'Alt+F7',
    'Alt+F8',
    'Alt+F10',
    'Alt+PrintScreen',
    'Shift+PrintScreen',
    'Ctrl+Escape',
    'Ctrl+Alt+Tab',
    'Ctrl+Shift+Alt+Tab',
    'Ctrl+Alt+Escape',
    'Ctrl+Shift+Alt+Escape',
    'Ctrl+Alt+ArrowUp',
    'Ctrl+Alt+ArrowDown',
    'Ctrl+Shift+Alt+ArrowUp',
    'Ctrl+Shift+Alt+ArrowDown',
    'Ctrl+Alt+ArrowLeft',
    'Ctrl+Alt+ArrowRight',
    'Ctrl+Shift+Alt+ArrowLeft',
    'Ctrl+Shift+Alt+ArrowRight',
    'Ctrl+Alt+D',
    'Ctrl+Shift+Alt+R',
    'Ctrl+Alt+Delete',
    'Ctrl+Alt+T',
    ...Array.from({ length: 12 }, (_, i) => `Ctrl+Alt+F${i + 1}`),
  ],
};

/**
 * Reserved chords a default may still use because the keypad reaches them. Empty, and kept empty: no default depends
 * on the keypad (083 Phases 2b and 3, decision 1). The keypad's 2, 4, 6 and 8 under Ctrl+Shift+Alt arrive reporting
 * the arrow they carry (062 MT-04), so the panel moves once shipped the arrows on Linux and worked there from the
 * keypad alone. They take I, J, K and L now, and no Linux default sits on a chord the desktop reserves.
 */
export const KEYPAD_REACHABLE_CHORDS: Readonly<Partial<Record<OsName, readonly string[]>>> = {
  linux: [],
};

/**
 * Where Linux differs, and only there (062 FR-034): a default the desktop reserves. GNOME takes Ctrl+Shift+Alt with
 * the arrows, so the panel moves keep only their letter chords (083 Phases 2b and 3, decision 1).
 */
export const LINUX_BINDING_OVERRIDES: Readonly<Record<string, readonly string[]>> = {
  'focus.left': ['Ctrl+Shift+Alt+J'],
  'focus.right': ['Ctrl+Shift+Alt+L'],
  'focus.up': ['Ctrl+Shift+Alt+I'],
  'focus.down': ['Ctrl+Shift+Alt+K'],
};

const LINUX_BINDINGS: PlatformBindings = {
  ...WINDOWS_BINDINGS,
  bindings: {
    ...WINDOWS_BINDINGS.bindings,
    ...Object.fromEntries(Object.entries(LINUX_BINDING_OVERRIDES).map(([action, chords]) => [action, [...chords]])),
  },
};

/**
 * The chords macOS keeps for itself (070 FR-029, research R21): a default on one never reaches throng, or does
 * something else first. Sources: Apple's "Mac keyboard shortcuts" (support.apple.com/HT201236) and the defaults in
 * System Settings > Keyboard > Keyboard Shortcuts (Mission Control, Accessibility, Screenshots, Spotlight).
 *
 * Beyond R21's list: `Shift+Meta+Tab` and `Shift+Meta+\`` (the reverse app and window switchers), `Meta+F5`
 * (VoiceOver on and off), `Alt+Meta+F5` (the Accessibility Shortcuts panel) and `F11` (Show Desktop).
 *
 * R21's `Ctrl+Meta+F` is NOT here: macOS reserves it for entering full screen, which is exactly what
 * `view.fullscreen` does, so throng binds that action to it (`MACOS_BINDING_OVERRIDES`) rather than refusing it.
 */
export const MACOS_RESERVED_CHORDS: readonly string[] = [
  'Meta+Tab',
  'Shift+Meta+Tab',
  'Meta+Space',
  'Meta+H',
  'Alt+Meta+H',
  'Meta+M',
  'Meta+Q',
  'Meta+`',
  'Shift+Meta+`',
  'Alt+Meta+Escape',
  'Shift+Meta+3',
  'Shift+Meta+4',
  'Shift+Meta+5',
  'Ctrl+Meta+Q',
  'Alt+Meta+D',
  'Meta+F5',
  'Alt+Meta+F5',
  'F11',
  'Ctrl+ArrowLeft',
  'Ctrl+ArrowRight',
  'Ctrl+ArrowUp',
  'Ctrl+ArrowDown',
  'Ctrl+Space',
];

/** Canonical modifier order, inlined: {@link MODIFIER_ORDER} is declared below and not yet initialised here. */
function ctrlToMetaStroke(stroke: string): string {
  if (stroke === '+' || !stroke.includes('+')) return stroke;
  const mods = stroke.endsWith('++') ? stroke.slice(0, -2).split('+').filter(Boolean) : stroke.slice(0, stroke.lastIndexOf('+')).split('+');
  const key = stroke.endsWith('++') ? '+' : stroke.slice(stroke.lastIndexOf('+') + 1);
  const swapped = new Set(mods.map((m) => (m === 'Ctrl' ? 'Meta' : m)));
  const ordered = ['Ctrl', 'Shift', 'Alt', 'Meta'].filter((m) => swapped.has(m));
  const unknown = [...swapped].filter((m) => !ordered.includes(m));
  return [...ordered, ...unknown, key].join('+');
}

/**
 * A Windows chord in its macOS form (070 FR-029): Ctrl becomes Cmd (`Meta`) in every stroke, every other modifier
 * stays (`Alt` is Option), and the result is in canonical order (`Ctrl+Shift+Alt+K` → `Shift+Alt+Meta+K`).
 */
export function ctrlToMeta(token: string): string {
  const strokes = splitStrokes(token);
  if (!strokes) return token;
  return strokes.map(ctrlToMetaStroke).join(',');
}

/**
 * Where macOS differs from the plain Ctrl→Cmd form (070 FR-029). Every entry is listed in docs/key-bindings.md's
 * macOS section (`keybindings-macos.test.ts` holds the docs to it).
 *
 * - Reserved by macOS ({@link MACOS_RESERVED_CHORDS}): `focus.cycle`/`focus.cycleBack` keep Windows' own Ctrl+backtick,
 *   because Cmd+backtick is macOS's window switcher; `search.replace` takes Option+Cmd+F, the Mac convention, because
 *   Cmd+H hides the app; the Markdown fold chords keep Ctrl+M (Cmd+M minimises; their scope never includes a terminal);
 *   `terminal.redraw` and `preview.refresh` take Shift+Cmd+F5, because Cmd+F5 turns VoiceOver on.
 * - Taken from macOS's own text navigation, which Option+Arrow drives in every text field: `navigate.back`/`forward`
 *   take Cmd+[ and Cmd+] (the Mac convention for back and forward), and the column-select moves take
 *   Ctrl+Shift+Option+Arrow, so Option+Arrow and Shift+Option+Arrow still move and select by word.
 * - Taken by another throng default: `panel.toggleFlag` keeps Option+Cmd+G, because its Ctrl+Alt+F lands on Replace's
 *   Option+Cmd+F.
 */
export const MACOS_BINDING_OVERRIDES: Readonly<Record<string, readonly string[]>> = {
  'focus.cycle': ['Ctrl+`'],
  'focus.cycleBack': ['Ctrl+Shift+`'],
  'search.replace': ['Alt+Meta+F'],
  // The flag's Ctrl+Alt+F would land on Replace's Option+Cmd+F, so the flag keeps the G it shipped with.
  'panel.toggleFlag': ['Alt+Meta+G'],
  // F11 is Show Desktop on macOS; Ctrl+Cmd+F is the system's own full-screen chord.
  'view.fullscreen': ['Ctrl+Meta+F'],
  'markdown.toggleSection': ['Ctrl+M,M'],
  'markdown.toggleAll': ['Ctrl+M,L'],
  'markdown.collapseSection': ['Ctrl+M,S'],
  'markdown.collapseAll': ['Ctrl+M,A'],
  'markdown.expandSection': ['Ctrl+M,E'],
  'markdown.expandAll': ['Ctrl+M,X'],
  'markdown.collapseAllInside': ['Ctrl+M,Shift+S'],
  'markdown.expandAllInside': ['Ctrl+M,Shift+E'],
  'terminal.redraw': ['Shift+Meta+F5'],
  'preview.refresh': ['Shift+Meta+F5'],
  // Cmd never reaches the shell, so macOS keeps Cmd+Home / Cmd+End and pastes on Cmd+V.
  'terminal.scrollToTop': ['Meta+Home'],
  'terminal.scrollToBottom': ['Meta+End'],
  'terminal.paste': ['Meta+V'],
  'terminal.copy': ['Meta+C'],
  // Option+C and Option+W type characters on macOS; VS Code's find toggles there are Option+Cmd+C and Option+Cmd+W.
  'search.toggleCaseSensitive': ['Alt+Meta+C'],
  'search.toggleWholeWord': ['Alt+Meta+W'],
  'navigate.back': ['Meta+['],
  'navigate.forward': ['Meta+]'],
  'editor.columnSelectUp': ['Ctrl+Shift+Alt+ArrowUp'],
  'editor.columnSelectDown': ['Ctrl+Shift+Alt+ArrowDown'],
  'editor.columnSelectLeft': ['Ctrl+Shift+Alt+ArrowLeft'],
  'editor.columnSelectRight': ['Ctrl+Shift+Alt+ArrowRight'],
};

/**
 * macOS's shipped defaults (070 FR-029, contracts/keybindings-macos.md): derived from Windows', never hand-written,
 * so a Windows default added later reaches macOS in its Cmd form without a second edit. Option drags the column
 * selection, as it does in every Mac editor (016 FR-017e).
 */
export const MACOS_BINDINGS: PlatformBindings = {
  columnSelectModifier: 'Alt',
  bindings: {
    ...Object.fromEntries(Object.entries(WINDOWS_BINDINGS.bindings).map(([action, chords]) => [action, chords.map(ctrlToMeta)])),
    ...Object.fromEntries(Object.entries(MACOS_BINDING_OVERRIDES).map(([action, chords]) => [action, [...chords]])),
  },
};

/**
 * Shipped input defaults, KEYED BY PLATFORM (016, FR-017e — Principle II).
 *
 * Every platform joined by ADDING VALUES — no existing key moved, and no consumer of the record changed shape. That
 * is the whole point: a flat action→chords record would have to be RESHAPED to gain a platform, and by then ~19 call
 * sites read it. macOS's values are derived from Windows' by a stated rule (070 FR-029), not guessed.
 */
export const SHIPPED_KEYBINDINGS_BY_PLATFORM: Readonly<Partial<Record<OsName, PlatformBindings>>> = {
  windows: WINDOWS_BINDINGS,
  linux: LINUX_BINDINGS,
  macos: MACOS_BINDINGS,
};

/** The platform whose values this build resolves. */
export const DEFAULT_BINDING_PLATFORM: OsName = 'windows';

/**
 * The shipped bindings for `platform`. An unpopulated platform falls back to the populated one
 * rather than leaving the app with no bindings at all — a visible stopgap, not a guess baked
 * into the data.
 */
export function shippedBindingsFor(platform: OsName = DEFAULT_BINDING_PLATFORM): PlatformBindings {
  return SHIPPED_KEYBINDINGS_BY_PLATFORM[platform] ?? WINDOWS_BINDINGS;
}

/**
 * The resolved shipped bindings for this platform.
 *
 * Kept as a plain `Keybindings` — the same shape ~19 call sites (parse, reset, the editors, the
 * shipped-defaults record, the fidelity contract test) already read — so the platform key is a
 * change of SHAPE at the source and NOT at every consumer.
 */
export const DEFAULT_KEYBINDINGS: Keybindings = {
  version: 1,
  // A getter: this module loads before a process has configured its host traits.
  get bindings() {
    return shippedBindingsFor(hostTraits().os).bindings;
  },
};

/** A normalised input event (keyboard or a named mouse-zoom gesture). */
export interface KeyEvent {
  key?: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** Cmd on macOS (070 FR-029); a renderer elsewhere declines an event with it held (046 FR-104). */
  meta?: boolean;
  /** Mouse-zoom gesture token, if any. */
  gesture?: 'WheelUp' | 'WheelDown' | 'MiddleClick';
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Parse raw JSON into Keybindings, merging missing action ids from defaults.
 * Invalid binding entries are dropped; never throws.
 *
 * A two-stroke-SHAPED entry (046, FR-091/FR-092, review finding MINOR 4) is validated the same
 * way: a malformed shape (a bare first stroke, three-or-more strokes, a modifier-only stroke) is
 * dropped like any other invalid entry, and a well-formed two-stroke chord is ALSO dropped when the
 * action's own scope includes `terminal` and {@link terminalMultiStrokeAllowed} refuses it (048 FR-024,
 * Constitution IV, review R5). Without this, a
 * hand-edited `keybindings.json` could carry a two-stroke token that simply never fires, silently
 * and with nothing to tell the user why.
 */
export function parseKeybindings(raw: unknown): Keybindings {
  if (!isRecord(raw)) return cloneKeybindings(DEFAULT_KEYBINDINGS);
  const rawBindings = isRecord(raw.bindings) ? raw.bindings : {};
  const bindings: Record<string, string[]> = { ...cloneBindings(DEFAULT_KEYBINDINGS.bindings) };
  for (const [action, value] of Object.entries(rawBindings)) {
    if (Array.isArray(value)) {
      bindings[action] = value
        .filter((t): t is string => {
          if (typeof t !== 'string') return false;
          if (!isTwoStrokeToken(t)) return true;
          if (!isValidTwoStrokeToken(t)) return false;
          return terminalMultiStrokeAllowed(action, t);
        })
        // A saved space-separated two-stroke token (unreleased 046 builds) reads as its comma
        // form (FR-124); every other token is kept exactly as written.
        .map((t) => (isTwoStrokeToken(t) && /\s/.test(t) ? normalizeToken(t) : t));
    }
  }
  return {
    version: typeof raw.version === 'number' ? raw.version : DEFAULT_KEYBINDINGS.version,
    bindings,
  };
}

/** Build the canonical binding token for an event: `Ctrl+Shift+Alt+Meta+<key|gesture>`. */
export function eventToToken(ev: KeyEvent): string | null {
  const raw = ev.gesture ?? ev.key;
  if (!raw) return null;
  // The spacebar reports DOM key ' ' — canonicalise to 'Space' so chords resolve
  // consistently and reserved combos (e.g. Alt+Space) can be matched (007, FR-032a).
  const tail = raw === ' ' ? 'Space' : raw;
  const parts: string[] = [];
  if (ev.ctrl) parts.push('Ctrl');
  if (ev.shift) parts.push('Shift');
  if (ev.alt) parts.push('Alt');
  if (ev.meta) parts.push('Meta');
  parts.push(tail);
  return parts.join('+');
}

/** How each modifier reads on macOS, in Apple's order (Control, Option, Shift, Command). */
const MACOS_MODIFIER_LABELS: readonly (readonly [string, string])[] = [
  ['Ctrl', 'Ctrl'],
  ['Alt', 'Option'],
  ['Shift', 'Shift'],
  ['Meta', 'Cmd'],
];

/**
 * A binding token as the user reads it on `os` (070 FR-029): on macOS `Meta` reads `Cmd` and `Alt` reads `Option`,
 * in Apple's modifier order; elsewhere the token is its own label. Display only — never stored or matched.
 */
export function chordLabel(token: string, os: OsName = hostTraits().os): string {
  if (os !== 'macos') return token;
  const strokes = splitStrokes(token);
  if (!strokes) return token;
  return strokes
    .map((stroke) => {
      const mods = strokeMods(stroke);
      const key = strokeKey(stroke);
      const labelled = MACOS_MODIFIER_LABELS.filter(([m]) => mods.includes(m)).map(([, label]) => label);
      const unknown = mods.filter((m) => !MACOS_MODIFIER_LABELS.some(([known]) => known === m));
      return [...labelled, ...unknown, key].join('+');
    })
    .join(',');
}

/**
 * Canonicalise a SINGLE-STROKE binding token so a single-letter key matches case-insensitively
 * (a DOM keydown reports "b" while users naturally write "Ctrl+B"). Only the final key segment is
 * touched, and only when it is a lone A–Z letter — gestures, digits, "F11", and the "+" key are
 * left as-is.
 */
function normalizeSingleStroke(token: string): string {
  const plus = token.lastIndexOf('+');
  const head = plus >= 0 ? token.slice(0, plus + 1) : '';
  const tail = plus >= 0 ? token.slice(plus + 1) : token;
  return tail.length === 1 && /[a-z]/i.test(tail) ? head + tail.toUpperCase() : token;
}

/**
 * Read ONE stroke of a written token starting at `from`: `Mod+Mod+Key`, where the key may itself be
 * `+` or `,` (the `Ctrl++` / `Ctrl+,` precedent). Returns the stroke text and where it ended, the
 * end being either the token's end or a `,` separator. `null` when the stroke is followed by
 * anything but a separator (`Ctrl++W`).
 */
function lexStroke(token: string, from: number): { stroke: string; end: number } | null {
  let i = from;
  let end: number;
  for (;;) {
    let j = i;
    while (j < token.length && token[j] !== '+' && token[j] !== ',') j++;
    if (j > i) {
      // A named segment: a modifier when a `+` follows it, else the stroke's key.
      if (token[j] === '+') {
        i = j + 1;
        continue;
      }
      end = j;
      break;
    }
    // An empty segment: the key is a lone `+` or `,` — or, at the token's end, there is no key.
    end = i < token.length ? i + 1 : i;
    break;
  }
  if (end < token.length && token[end] !== ',') return null;
  return { stroke: token.slice(from, end), end };
}

/**
 * The strokes of a binding token AS WRITTEN (046 FR-124): `Ctrl+E,W` → `['Ctrl+E', 'W']`,
 * `Ctrl+,,W` → `['Ctrl+,', 'W']`, `Ctrl+,` → `['Ctrl+,']`. A comma separates strokes except where it
 * is itself a stroke's key. A legacy whitespace-separated token (`Ctrl+E W`, written only by
 * unreleased 046 builds) splits on its whitespace instead. `null` for a token that does not lex.
 * The second stroke is RELATIVE — it names only the modifiers it adds; see {@link parseTwoStroke}
 * for the strokes as physically pressed.
 */
export function splitStrokes(token: string): string[] | null {
  if (/\s/.test(token)) {
    const parts = token.split(/\s+/).filter((p) => p.length > 0);
    const strokes: string[] = [];
    for (const part of parts) {
      const lexed = splitStrokes(part);
      if (!lexed || lexed.length !== 1) return null;
      strokes.push(lexed[0]);
    }
    if (strokes.length < 2) return strokes.length === 1 ? strokes : null;
    // A legacy second stroke named the held modifiers again or not at all; either way it is
    // relative to the first in the comma form.
    const held = new Set(strokeMods(strokes[0]));
    return [strokes[0], ...strokes.slice(1).map((s) => joinStroke(strokeMods(s).filter((m) => !held.has(m)), strokeKey(s)))];
  }
  if (token.length === 0) return null;
  const strokes: string[] = [];
  let i = 0;
  for (;;) {
    const lexed = lexStroke(token, i);
    if (!lexed) return null;
    strokes.push(lexed.stroke);
    if (lexed.end >= token.length) break;
    i = lexed.end + 1; // skip the separator
    if (i >= token.length) {
      strokes.push(''); // a trailing separator: a keyless final stroke
      break;
    }
  }
  return strokes;
}

/** Canonical modifier order, the order {@link eventToToken} builds. */
const MODIFIER_ORDER = ['Ctrl', 'Shift', 'Alt', 'Meta'];

function orderMods(mods: readonly string[]): string[] {
  const known = MODIFIER_ORDER.filter((m) => mods.includes(m));
  const unknown = mods.filter((m) => !MODIFIER_ORDER.includes(m));
  return [...known, ...unknown];
}

function joinStroke(mods: readonly string[], key: string): string {
  return [...mods, key].join('+');
}

/**
 * Canonicalise a binding token (046, FR-091/FR-092; FR-124). A TWO-STROKE token is normalised
 * stroke by stroke and written in its comma form `Mods+K1,K2` — ONE binding, never collapsed or
 * reordered. A legacy space-separated token (`Ctrl+E W`, `Ctrl+E  W`, `Ctrl+E Ctrl+W`) is the same
 * binding and normalises to `Ctrl+E,W`; a second stroke names only the modifiers it ADDS.
 */
export function normalizeToken(token: string): string {
  const strokes = splitStrokes(token);
  if (!strokes || strokes.length < 2) return normalizeSingleStroke(token.trim());
  return strokes.map(normalizeSingleStroke).join(',');
}

/**
 * Is `token` a two-stroke-SHAPED binding (046 FR-091/FR-092; FR-124)? True for anything that lexes
 * into two or more strokes (or does not lex while carrying a separator), so validation can refuse a
 * malformed one rather than mistake it for a single stroke. `Ctrl+,` — Ctrl+comma — is one stroke.
 */
export function isTwoStrokeToken(token: string): boolean {
  const strokes = splitStrokes(token);
  if (strokes) return strokes.length >= 2;
  return /[\s,]/.test(token);
}

/** The most keys a chord may carry under its held modifiers (046 FR-126). */
export const MAX_CHORD_KEYS = 3;

/**
 * Read a chord token into its strokes AS PHYSICALLY PRESSED (046 FR-124, FR-126): one to
 * {@link MAX_CHORD_KEYS} strokes. `Ctrl+E,W,Q` → `['Ctrl+E', 'Ctrl+W', 'Ctrl+Q']`; every later key
 * carries the FIRST stroke's modifiers, still held, plus any it adds itself — that addition belongs to
 * its own key only, so `Ctrl+E,Shift+W,Q` → `['Ctrl+E', 'Ctrl+Shift+W', 'Ctrl+Q']`. Modifiers come
 * out in canonical `Ctrl+Shift+Alt+Meta` order, letters upper-cased. A legacy `Ctrl+E W` reads as
 * `Ctrl+E,W`. `null` for four or more keys (refused outright, never truncated) or a token that does
 * not lex.
 */
export function parseChordStrokes(token: string): string[] | null {
  const written = splitStrokes(token);
  if (!written || written.length > MAX_CHORD_KEYS) return null;
  const strokes = written.map(normalizeSingleStroke);
  const firstMods = strokeMods(strokes[0]);
  return strokes.map((stroke, i) => {
    const mods = i === 0 ? firstMods : [...firstMods, ...strokeMods(stroke).filter((m) => !firstMods.includes(m))];
    return joinStroke(orderMods(mods), strokeKey(stroke));
  });
}

/**
 * Write PHYSICAL strokes as the chord token (046 FR-124, FR-126) — the save and display form:
 * `['Ctrl+E', 'Ctrl+W', 'Ctrl+Q']` → `Ctrl+E,W,Q`, `['Ctrl+E', 'Ctrl+Shift+W']` → `Ctrl+E,Shift+W`.
 * The inverse of {@link parseChordStrokes}. `null` when a later stroke does not hold every modifier of
 * the first (a modifier released between the keys makes it separate presses, not one chord), for no
 * strokes, or for more than {@link MAX_CHORD_KEYS}.
 */
export function formatChord(strokes: readonly string[]): string | null {
  if (strokes.length === 0 || strokes.length > MAX_CHORD_KEYS) return null;
  const firstMods = strokeMods(strokes[0]);
  const parts = [joinStroke(orderMods(firstMods), strokeKey(strokes[0]))];
  for (const stroke of strokes.slice(1)) {
    const mods = strokeMods(stroke);
    if (!firstMods.every((m) => mods.includes(m))) return null;
    parts.push(joinStroke(orderMods(mods.filter((m) => !firstMods.includes(m))), strokeKey(stroke)));
  }
  return parts.join(',');
}

/**
 * Read a TWO-key token into its two strokes as physically pressed (046 FR-124) — {@link
 * parseChordStrokes} held to exactly two: `Ctrl+E,W` → `['Ctrl+E', 'Ctrl+W']`. `null` for any other
 * number of keys.
 */
export function parseTwoStroke(token: string): [first: string, second: string] | null {
  const strokes = parseChordStrokes(token);
  return strokes?.length === 2 ? [strokes[0], strokes[1]] : null;
}

/**
 * Write two PHYSICAL strokes as `Mods+K1,K2` (046 FR-124) — {@link formatChord} for two keys:
 * `('Ctrl+E', 'Ctrl+W')` → `Ctrl+E,W`. `null` when the second does not hold every first-stroke
 * modifier.
 */
export function formatTwoStroke(first: string, second: string): string | null {
  return formatChord([first, second]);
}

/** The modifier names a single-stroke token carries, honouring the "+" key's own literal `+`. */
function strokeMods(stroke: string): string[] {
  if (stroke === '+') return []; // the bare "+" key — a later stroke written `Ctrl+E,W,+`
  if (stroke.endsWith('++')) return stroke.slice(0, -2).split('+').filter(Boolean);
  const plus = stroke.lastIndexOf('+');
  return plus >= 0 ? stroke.slice(0, plus).split('+').filter(Boolean) : [];
}

/**
 * The KEY segment of a single-stroke token — everything after its last modifier `+`, honouring the
 * "+" key's own literal `+` (so `Ctrl++` yields the key `+`, not an empty string). Empty when the
 * stroke is modifiers with nothing after them (`Ctrl+Alt+`), which is what makes a keyless first
 * stroke detectable.
 */
function strokeKey(stroke: string): string {
  if (stroke === '+' || stroke.endsWith('++')) return '+';
  const plus = stroke.lastIndexOf('+');
  return plus >= 0 ? stroke.slice(plus + 1) : stroke;
}

/** The canonical modifier PREFIX names — never legal as a stroke's own key (046, FR-092). */
const MODIFIER_ONLY_NAMES: ReadonlySet<string> = new Set(['Ctrl', 'Shift', 'Alt', 'Meta']);

/**
 * Is `token` a VALID multi-key chord (046 FR-092, FR-124, FR-126) — two or three keys under held
 * modifiers? The first stroke MUST carry a modifier — a bare first stroke would swallow ordinary
 * typing the moment it becomes a prefix key — and EVERY stroke must carry a real KEY: a stroke that
 * is modifiers with nothing after them (`Ctrl+Alt+`, review finding MINOR 8's "keyless first
 * stroke"), or that is itself just a bare modifier name (`Ctrl`, `Shift`, … MINOR 8's
 * "modifier-only second stroke"), is not a real keystroke. False for a single-stroke token and for
 * four or more keys. The name is historical: it predates FR-126's third key.
 */
export function isValidTwoStrokeToken(token: string): boolean {
  const strokes = parseChordStrokes(token);
  if (!strokes || strokes.length < 2) return false;
  if (strokeMods(strokes[0]).length === 0) return false;
  return strokes.every((stroke) => {
    const key = strokeKey(stroke);
    return key.length > 0 && !MODIFIER_ONLY_NAMES.has(key);
  });
}

/**
 * Is `token` valid as the FIRST stroke of a two-stroke capture (046 FR-092, review finding CRITICAL
 * on c0d85941)? Unlike an ordinary single-stroke chord — bindable bare since the 016 reversal — a
 * first stroke MUST carry a modifier, the same rule {@link isValidTwoStrokeToken} already applies to
 * a complete two-stroke token's first half, exposed here so a capture UI can refuse a bare first
 * stroke BEFORE it is ever held pending, rather than only once the (already-wrong) pair is complete.
 */
export function isValidTwoStrokeFirstStroke(token: string): boolean {
  if (strokeMods(token).length === 0) return false;
  const key = strokeKey(token);
  return key.length > 0 && !MODIFIER_ONLY_NAMES.has(key);
}

/** One shipped or saved two-stroke binding that violates FR-092: never legal on a terminal-live command. */
export interface TwoStrokeTerminalViolation {
  action: string;
  token: string;
}

/**
 * Constitution IV's RESERVED tier: the Ctrl+letter chords with a dominant terminal meaning and no
 * equivalent by another route. Taking one in a terminal-live scope is a defect, not a trade-off.
 */
export const RESERVED_TERMINAL_CHORDS: ReadonlySet<string> = new Set(
  ['C', 'D', 'Z', 'A', 'E', 'W', 'U', 'K', 'R', 'L', 'Q'].map((k) => `Ctrl+${k}`),
);

/**
 * Is a multi-stroke token's FIRST stroke in the reserved tier (048 FR-024, Constitution IV)? The
 * first stroke is judged by the terminal tiers as though it were the whole chord: `Ctrl+E,W` is
 * reserved, `Ctrl+Shift+Alt+End,ArrowDown` (tier 1) is not. False for a token that does not lex.
 */
export function firstStrokeIsReserved(token: string): boolean {
  const first = parseChordStrokes(token)?.[0];
  return first !== undefined && RESERVED_TERMINAL_CHORDS.has(first);
}

/**
 * The actions the WINDOW owns — intercepted and stopped in the capture phase by the renderer's window
 * dispatcher, so they fire wherever DOM focus happens to be. The single source of truth (048 T060):
 * the dispatcher imports it, and {@link terminalMultiStrokeAllowed} reads it.
 *
 * Everything not listed is left for the focused widget, which is why `Ctrl+S` in an editor and
 * `Ctrl+C` in a terminal still work.
 *
 * ══ WHY `file.undo` AND `file.redo` ARE HERE ══
 *
 * Because the explorer's undo must work from anywhere in the File Explorer pane, not only with a
 * tree ROW focused. Rename through the context menu and dismiss it with the mouse, and focus is on
 * the pane rather than on a row — at which point a scoped handler would hand `Ctrl+Z` to whatever
 * widget had focus, and the user's rename would stand. That is the defect
 * `fileop-undo.e2e.ts:117` was written for.
 *
 * The four `panel.split*` commands (048 FR-003) are here for a user who rebinds one to a SINGLE
 * stroke; their two-stroke chords run through the window chord engine, as any window command's
 * multi-stroke rebind does (FR-024).
 *
 * `panel.destroy` (048 FR-131) is here so the dispatcher captures it ahead of xterm: a focused
 * terminal must never receive the chord.
 *
 * Written as one string literal per entry: `ui/tests/shared/window-chords.ts` reads this declaration
 * as text.
 */
export const WINDOW_HANDLED_ACTIONS: ReadonlySet<ActionId> = new Set<ActionId>([
  'zoom.in',
  'zoom.out',
  'zoom.reset',
  'panel.zoomIn',
  'panel.zoomOut',
  'panel.zoomReset',
  'focus.left',
  'focus.right',
  'focus.up',
  'focus.down',
  'focus.cycle',
  'focus.cycleBack',
  'focus.notice',
  'view.fullscreen',
  'view.toggleProjects',
  'view.toggleExplorer',
  'view.resourceMonitor',
  'help.open',
  'menu.open',
  'file.undo',
  'file.redo',
  'project.next',
  'project.previous',
  'focus.explorer',
  'focus.projects',
  'focus.workspace',
  'focus.nextMarkedPanel',
  'focus.nextSection',
  'focus.previousSection',
  'focus.panel',
  'tabs.openPicker',
  'navigate.quickOpen',
  'navigate.gotoLine',
  'search.findInFiles',
  'search.replaceInFiles',
  'navigate.back',
  'navigate.forward',
  'panel.splitDown',
  'panel.splitUp',
  'panel.splitRight',
  'panel.splitLeft',
  'panel.destroy',
  'tabs.rename',
  'tabs.next',
  'tabs.previous',
  'panel.toggleMaximise',
  'panel.toggleFlag',
  'app.settings',
  'app.installCommandLine',
  'app.uninstallCommandLine',
  'terminal.toggleRememberCommand',
  'terminal.toggleRememberDirectory',
  'terminal.toggleNotifications',
]);

/**
 * The commands a multi-stroke chord can actually run on in a terminal (048 R4, widened by T060 /
 * FR-024): every window-handled command, because the window chord engine sits in the dispatcher
 * ahead of the terminal. The SAME set as {@link WINDOW_HANDLED_ACTIONS}, not a copy. Any OTHER
 * terminal-live command given a multi-stroke chord would validate, never fire, and hand its first
 * stroke to the shell (review R5).
 */
export const WINDOW_MULTI_STROKE_ACTIONS: ReadonlySet<ActionId> = WINDOW_HANDLED_ACTIONS;

/**
 * May `action` carry `token` as far as the terminal is concerned (046 FR-092, 048 FR-024)? The ONE
 * rule `parseKeybindings`, {@link twoStrokeTerminalViolations} and the chord-capture UI share. True
 * for a single-stroke token and for a command never live in a terminal; for a multi-stroke token on a
 * terminal-live command, true only when the command has a window multi-stroke engine
 * ({@link WINDOW_MULTI_STROKE_ACTIONS}) AND the first stroke is not in the reserved tier.
 */
export function terminalMultiStrokeAllowed(
  action: string,
  token: string,
  scopes: CommandScopes = COMMAND_SCOPES,
): boolean {
  if (!isTwoStrokeToken(token) || !scopes[action as ActionId]?.has('terminal')) return true;
  return WINDOW_MULTI_STROKE_ACTIONS.has(action as ActionId) && !firstStrokeIsReserved(token);
}

/**
 * Every multi-stroke chord bound to a command whose {@link CommandScopes} entry contains `terminal`
 * and that {@link terminalMultiStrokeAllowed} refuses (046 FR-092, narrowed by 048 FR-024 to what
 * Constitution IV forbids). A reserved prefix key would be swallowed from the shell the instant it
 * became live there; a tier-1 prefix such as `Ctrl+Shift+Alt+End` takes nothing a shell uses.
 */
export function twoStrokeTerminalViolations(
  bindings: Record<string, string[]>,
  scopes: CommandScopes = COMMAND_SCOPES,
): TwoStrokeTerminalViolation[] {
  const violations: TwoStrokeTerminalViolation[] = [];
  for (const [action, tokens] of Object.entries(bindings)) {
    for (const token of tokens) {
      if (!terminalMultiStrokeAllowed(action, token, scopes)) violations.push({ action, token });
    }
  }
  return violations;
}

/**
 * The FR-105 "same binding" fold: the key segment a physical resolver treats as identical to
 * another. `Equal` (the `=` key, unshifted) folds onto `+`, and the keypad `+`/`-` fold onto their
 * main-row key — never a second, distinct token. Applied to the LAST segment of a single-stroke
 * token only; the modifier prefix is untouched.
 *
 * `Numpad0` is deliberately NOT one of these folds (046 iterate round 2, FR-114/FR-115,
 * branch-review fix round). Before this round it folded onto `'0'`, so `sameBindingToken` — and
 * everything built on it (`chordCollisions`, the FR-108 shipped-defaults upgrade guard in
 * `shipped-defaults.ts`) — treated `Ctrl+Shift+Alt+Numpad0` and `Ctrl+Shift+Alt+0` as the SAME
 * chord. FR-114 moved `zoom.reset`/`panel.zoomReset` onto the physical `Numpad0` key SPECIFICALLY
 * so the main-row `0` would stop firing either reset — "The main-row 0 key MUST NOT fire either
 * reset, in any tier, in any scope" — so keeping the fold here would have silently reintroduced the
 * exact ambiguity FR-114 exists to remove, at the ONE layer that still checked bindings as static
 * strings rather than physical events: a v11 user with an unrelated command already saved on the
 * main-row `Ctrl+Shift+Alt+0` was wrongly refused the `zoom.reset` upgrade to
 * `Ctrl+Shift+Alt+Numpad0`, because the guard believed the two collided. `Numpad0` now compares as
 * its own, genuinely distinct token everywhere `sameBindingToken` is used.
 */
const SAME_BINDING_KEY: Readonly<Record<string, string>> = {
  '=': '+',
  NumpadAdd: '+',
  Minus: '-',
  NumpadSubtract: '-',
};

function splitBindingKey(stroke: string): { head: string; key: string } {
  if (stroke.endsWith('++')) return { head: stroke.slice(0, -1), key: '+' };
  const plus = stroke.lastIndexOf('+');
  return plus >= 0 ? { head: stroke.slice(0, plus + 1), key: stroke.slice(plus + 1) } : { head: '', key: stroke };
}

function sameBindingStroke(stroke: string): string {
  const { head, key } = splitBindingKey(stroke);
  return head + (SAME_BINDING_KEY[key] ?? key);
}

/**
 * Fold a binding token onto its FR-105 "same binding" canonical form, so `Ctrl+Alt+=` and
 * `Ctrl+Alt++` — and a keypad `+`/`-`/`0` and its main-row equivalent — compare equal wherever a
 * collision or an upgrade guard needs to know they are the SAME chord, never two. Applied
 * per-stroke for a two-stroke token. Call it AFTER {@link normalizeToken} for the letter-casing fold
 * too; {@link chordCollisions} does both.
 */
export function sameBindingToken(token: string): string {
  const strokes = splitStrokes(token);
  if (strokes && strokes.length >= 2) return strokes.map(sameBindingStroke).join(',');
  return sameBindingStroke(token);
}

/**
 * Resolve the action bound to an input event WITHIN a dispatch scope, or null if unbound there
 * (016, FR-017b0).
 *
 * The scope is REQUIRED, and that is the fix. Resolution returns the first match in map order and
 * `file.*` precedes `editor.*`, so a scope-blind resolver hands `Ctrl+X` inside an editor to the
 * Explorer's `file.cut` — and `editor.cutLine` never fires at all. A command is only a candidate
 * where it is live.
 */
export function resolveAction(
  kb: Keybindings,
  ev: KeyEvent,
  scope: DispatchScope,
  scopes: CommandScopes = COMMAND_SCOPES,
): ActionId | null {
  const token = eventToToken(ev);
  if (!token) return null;
  const norm = normalizeToken(token);
  for (const [action, tokens] of Object.entries(kb.bindings)) {
    if (!scopes[action as ActionId]?.has(scope)) continue;
    if (tokens.some((t) => normalizeToken(t) === norm)) return action as ActionId;
  }
  return null;
}

/**
 * The FIRST bound chord token for a command (US1, #125), or undefined if it is unbound. Context
 * menus render this in brackets after the label (e.g. "Copy (Ctrl+C)"). Tokens are already the
 * display form the keybindings editor shows, read through {@link chordLabel} so macOS shows Cmd and
 * Option (070 FR-029); only the first is used even when a command has several (FR-002).
 */
export function firstBinding(kb: Keybindings, action: ActionId): string | undefined {
  const token = kb.bindings[action]?.[0];
  return token === undefined ? undefined : chordLabel(token);
}

/** Two commands that want the same chord in a context where both are live (FR-017b1). */
export interface ChordCollision {
  token: string;
  actions: ActionId[];
}

/** The clashing subset of `actions` (in intersecting scopes), or `[]` when fewer than two clash. */
function scopeClashes(actions: readonly ActionId[], scopes: CommandScopes): ActionId[] {
  const unique = [...new Set(actions)];
  const clashing = unique.filter((a) =>
    unique.some((b) => a !== b && scopesIntersect(scopes[a], scopes[b])),
  );
  return clashing.length > 1 ? clashing : [];
}

/**
 * Every real chord clash: two commands sharing a chord whose scope sets INTERSECT (FR-017b1).
 *
 * Enumerated from the command registry, never from a hand-listed set of features — a hand list
 * silently stops covering whatever command is added after it was written. Disjoint scopes are
 * NOT a clash: `editor.cutLine` ({editor}) and `file.cut` ({explorer}) share `Ctrl+X`
 * legitimately, and a flat uniqueness rule would forbid the coexistence the app already relies on.
 *
 * Tokens are compared through {@link normalizeToken} THEN {@link sameBindingToken} (046, FR-105 /
 * FR-109 bullet 2), so `Ctrl+Alt+=` and `Ctrl+Alt++` — and a keypad key and its main-row
 * equivalent — are the SAME chord for collision purposes, never two that happen to look different.
 *
 * A multi-key binding's every PROPER PREFIX collides with anything ELSE bound to that EXACT chord as
 * a WHOLE binding (046, FR-092's first-stroke rule, widened by FR-126): pressing `Ctrl+E` — or, with
 * a three-key `Ctrl+E,W,Q`, pressing `Ctrl+E,W` — is genuinely ambiguous between "fire that other
 * command now" and "wait for the next key". Two DIFFERENT multi-key bindings merely SHARING a prefix
 * are NOT a clash (review finding MINOR 9) — the next key is what disambiguates which one fires. The
 * prefix is looked up only among WHOLE tokens, so a shared prefix never matches by itself.
 */
export function chordCollisions(
  bindings: Record<string, string[]>,
  scopes: CommandScopes = COMMAND_SCOPES,
): ChordCollision[] {
  const wholeTokenOwners = new Map<string, ActionId[]>();
  for (const [action, tokens] of Object.entries(bindings)) {
    for (const token of tokens) {
      // Normalised to the comma form (FR-124), so a legacy "Ctrl+E  W" and "Ctrl+E,W" are the
      // same binding, not two (review finding MINOR 9).
      const norm = sameBindingToken(normalizeToken(token));
      wholeTokenOwners.set(norm, [...(wholeTokenOwners.get(norm) ?? []), action as ActionId]);
    }
  }

  const collisions: ChordCollision[] = [];

  for (const [token, actions] of wholeTokenOwners) {
    const clashing = scopeClashes(actions, scopes);
    if (clashing.length > 0) collisions.push({ token, actions: clashing });
  }

  for (const [action, tokens] of Object.entries(bindings)) {
    for (const token of tokens) {
      const strokes = splitStrokes(sameBindingToken(normalizeToken(token)));
      if (!strokes || strokes.length < 2) continue;
      for (let k = 1; k < strokes.length; k++) {
        const prefix = strokes.slice(0, k).join(',');
        const owners = wholeTokenOwners.get(prefix);
        if (!owners) continue;
        const clashing = scopeClashes([action as ActionId, ...owners], scopes);
        if (clashing.length > 0) collisions.push({ token: prefix, actions: clashing });
      }
    }
  }

  return collisions;
}

/**
 * Is the column-select gesture's modifier held? (FR-017e, FR-025.)
 *
 * The modifier is declared per platform in the shipped-defaults record — and a declared value that
 * nothing reads is a lie: change it to `Ctrl` and the gesture would carry on answering to Alt,
 * because CodeMirror's `rectangularSelection()` hardcodes Alt as its default. It matched the shipped
 * Windows value by pure coincidence, which is the kind of agreement that silently stops holding the
 * day a second platform ships.
 *
 * Takes plain booleans rather than a MouseEvent: core has no DOM (Principle II).
 */
export function columnSelectHeld(
  modifier: ColumnSelectModifier,
  mods: { alt: boolean; ctrl: boolean; meta: boolean },
): boolean {
  if (modifier === 'Alt') return mods.alt;
  if (modifier === 'Ctrl') return mods.ctrl;
  return mods.meta;
}

/** What each context is called, where a user can see it. */
const SCOPE_NAMES: Record<DispatchScope, string> = {
  editor: 'Editor',
  preview: 'Preview',
  terminal: 'Terminal',
  findInFiles: 'Find in Files',
  explorer: 'File Explorer',
  projects: 'Projects',
};

/**
 * Canonical order, so two commands with the same scope set always read identically.
 *
 * Its LENGTH is load-bearing, not just its order: `scopeNames` collapses a full set to the single
 * word "Everywhere" by comparing sizes, so a scope added here and forgotten in `EVERYWHERE` would
 * turn every window command's one pill into a list of contexts.
 */
const SCOPE_ORDER: readonly DispatchScope[] = [
  'editor',
  'preview',
  'terminal',
  'findInFiles',
  'explorer',
  'projects',
];

/**
 * Where a command's chord is live, in words (016, FR-017b0).
 *
 * The Key Bindings editor shows this beside every command, and it is the ONLY thing that explains
 * why `Ctrl+X` appears twice in the list without being a mistake: one of them cuts a line in an
 * editor, the other cuts a file in the tree, and they never both fire. Without it, a user looking at
 * a duplicated chord has to conclude that either throng is broken or one of the two does nothing —
 * and a user who "fixes" the duplicate by rebinding one has broken something that worked.
 */
export function scopeLabel(scopes: ReadonlySet<DispatchScope> | undefined): string {
  return scopeNames(scopes).join(' · ');
}

/**
 * The contexts a command is live in, as SEPARATE names — one per pill in the Key Bindings editor.
 *
 * Joined into a single pill, "Editor · Terminal" reads as one exotic scope called "Editor-Terminal"
 * rather than as two ordinary ones. The pills are the unit of meaning: a command is live in the
 * editor, AND in the terminal.
 *
 * A command live everywhere collapses to one pill rather than three: listing every context is
 * technically the same statement, but "Everywhere" is the thing the user actually wants to know, and
 * three pills on most rows would drown the two-pill rows that carry the real information.
 */
export function scopeNames(scopes: ReadonlySet<DispatchScope> | undefined): string[] {
  if (!scopes || scopes.size === 0) return [];
  if (scopes.size === SCOPE_ORDER.length) return ['Everywhere'];
  return SCOPE_ORDER.filter((scope) => scopes.has(scope)).map((scope) => SCOPE_NAMES[scope]);
}

/** True when two commands are live in at least one common context — the collision rule (FR-017b1). */
export function scopesIntersect(
  a: ReadonlySet<DispatchScope> | undefined,
  b: ReadonlySet<DispatchScope> | undefined,
): boolean {
  if (!a || !b) return false;
  for (const scope of a) if (b.has(scope)) return true;
  return false;
}

function cloneBindings(b: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(Object.entries(b).map(([k, v]) => [k, [...v]]));
}

function cloneKeybindings(kb: Keybindings): Keybindings {
  return { version: kb.version, bindings: cloneBindings(kb.bindings) };
}
