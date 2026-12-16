/**
 * Key Bindings editor metadata (feature 007, FR-025a/030). One
 * {@link FieldDescriptor} per `ActionId`, grouped into labelled sections, driving
 * the grouped bindings list. Each descriptor's `control` is `'chord'` — the value
 * is edited via the capture modal, not a generic form control. The completeness
 * test asserts every action has a descriptor (FR-047). Pure; zero OS/DOM.
 */
import { COMMAND_SCOPES, type ActionId } from './keybindings.js';
import type { FieldDescriptor, MetadataRegistry } from './metadata.js';

/**
 * The scope is READ from the command registry, never restated here (016, FR-017b0). Restating it
 * would create a second place to be wrong: the editor could show `Ctrl+X` as editor-scoped while
 * dispatch believed otherwise, and the row explaining why two commands coexist would be the row
 * that lies about it.
 */
function chord(key: ActionId, group: string, label: string, description: string): FieldDescriptor {
  return { key, label, description, group, control: 'chord', scope: [...COMMAND_SCOPES[key]].sort() };
}

export const KEYBINDINGS_METADATA: MetadataRegistry = [
  // Zoom — 046 iterate round 2 (FR-113): the title bar's cog menu carries no Zoom row (the
  // maintainer's own words, mid-build: "Remove the new 'Zoom' options from the menu"). These three
  // chords are the window zoom's ONLY route — keyboard-only, no mouse or menu route at all.
  chord('zoom.in', 'Zoom', 'Zoom in', 'Increase the interface zoom level.'),
  chord('zoom.out', 'Zoom', 'Zoom out', 'Decrease the interface zoom level.'),
  chord('zoom.reset', 'Zoom', 'Reset zoom', 'Return the interface zoom to 100%.'),

  // Focus & Zoom (012) — per-panel-type text zoom, routed to the active panel's
  // type; distinct from the app-wide zoom above. 046 iterate round 1 (FR-106): each also answers
  // to holding Ctrl and using the mouse wheel or middle-click over a panel, never the window zoom.
  chord(
    'panel.zoomIn',
    'Focus & Zoom',
    'Zoom panel type in',
    'Increase the text size of every panel of the active panel\'s type.',
  ),
  chord(
    'panel.zoomOut',
    'Focus & Zoom',
    'Zoom panel type out',
    'Decrease the text size of every panel of the active panel\'s type.',
  ),
  chord(
    'panel.zoomReset',
    'Focus & Zoom',
    'Reset panel type zoom',
    'Return the active panel\'s type to its default text size.',
  ),
  // 048 FR-001/FR-020 — the four split commands, beside the other commands that act on the active
  // panel. Descriptions name no chord: a rebind would make them false.
  chord(
    'panel.splitDown',
    'Focus & Zoom',
    'Split Down',
    'Split the active panel in two and put a new empty panel below it.',
  ),
  chord(
    'panel.splitUp',
    'Focus & Zoom',
    'Split Up',
    'Split the active panel in two and put a new empty panel above it.',
  ),
  chord(
    'panel.splitRight',
    'Focus & Zoom',
    'Split Right',
    'Split the active panel in two and put a new empty panel to its right.',
  ),
  chord(
    'panel.splitLeft',
    'Focus & Zoom',
    'Split Left',
    'Split the active panel in two and put a new empty panel to its left.',
  ),
  // 048 FR-131 — beside the splits; the description names no chord, for the same reason.
  chord(
    'panel.destroy',
    'Focus & Zoom',
    'Destroy Panel',
    'Destroy the focused panel, as its Destroy menu item does. A preview closes instead.',
  ),
  // 054 FR-071 — beside Destroy Panel. In a terminal this chord no longer reaches the program; Shift+Enter
  // still sends a line break.
  chord(
    'panel.toggleMaximise',
    'Focus & Zoom',
    'Toggle Focus Mode',
    'Focus Mode: let the focused panel fill its tab\'s middle section, or step back out of it.',
  ),
  // 057 FR-125, v1 review — beside Focus Mode: the title menu's Flag / Unflag row, from the keyboard.
  chord('panel.toggleFlag', 'Focus & Zoom', 'Flag or unflag', 'Mark the focused panel for attention, or clear its mark.'),
  chord(
    'focus.left',
    'Focus & Zoom',
    'Focus panel to the left',
    'Move the active panel focus to the adjacent panel on the left.',
  ),
  chord(
    'focus.right',
    'Focus & Zoom',
    'Focus panel to the right',
    'Move the active panel focus to the adjacent panel on the right.',
  ),
  chord(
    'focus.up',
    'Focus & Zoom',
    'Focus panel above',
    'Move the active panel focus to the adjacent panel above.',
  ),
  chord(
    'focus.down',
    'Focus & Zoom',
    'Focus panel below',
    'Move the active panel focus to the adjacent panel below.',
  ),
  chord(
    'focus.cycle',
    'Focus & Zoom',
    'Cycle focus forward',
    'Move focus to the next panel in layout order, wrapping at the end.',
  ),
  chord(
    'focus.cycleBack',
    'Focus & Zoom',
    'Cycle focus backward',
    'Move focus to the previous panel in layout order, wrapping at the start.',
  ),
  chord(
    'focus.notice',
    'Focus & Zoom',
    'Focus the most recent notice',
    'Move focus to the newest notice on screen, so its list can be read and scrolled by keyboard.',
  ),
  // 046 iterate round 1 (FR-087) — beside every other `focus.*` command, rather than in `View` with
  // the pane toggles and the project-cycling pair: a user hunting for "jump focus somewhere" finds
  // all of them in one place.
  chord(
    'focus.explorer',
    'Focus & Zoom',
    'Focus File Explorer',
    'Move keyboard focus straight to the File Explorer pane.',
  ),
  chord(
    'focus.projects',
    'Focus & Zoom',
    'Focus Projects',
    'Move keyboard focus straight to the Projects pane.',
  ),
  // 046 iterate round 3 (FR-116) — keyboard-only, so this row is its one discoverable home. The
  // description names no chord (FR-119): a rebind would make it false.
  chord(
    'focus.workspace',
    'Focus & Zoom',
    'Focus Workspace',
    'Move keyboard focus back to the active panel in the centre workspace.',
  ),

  // 057 (R15) — also the cog menu's "Go to Next Marked Panel" row, so the description names no chord.
  chord(
    'focus.nextMarkedPanel',
    'Navigate',
    'Go to next flagged panel',
    'Focus the next panel marked as needing you, switching project if it is in another.',
  ),

  // 083 FR-037 — the keyboard way out of a terminal or an editor, where Tab is the content's.
  chord(
    'focus.nextSection',
    'Navigate',
    'Go to next section',
    'Move focus to the next section of the window, as Tab does outside a panel; works from inside one.',
  ),
  // One keyboard mode out, from wherever focus is (the renderer's `common/keyboard-mode.ts`).
  chord(
    'focus.panel',
    'Navigate',
    'Select panel',
    'Step out one keyboard mode: Caret Selection, Panel Body, Panel, Workspace, then App Mode.',
  ),
  chord(
    'focus.previousSection',
    'Navigate',
    'Go to previous section',
    'Move focus to the previous section of the window, as Shift+Tab does outside a panel.',
  ),

  // View
  chord('view.fullscreen', 'View', 'Toggle fullscreen', 'Enter or leave fullscreen mode.'),
  chord(
    'view.toggleProjects',
    'View',
    'Toggle Projects sidebar',
    'Show or hide the Projects & Sub-workspaces sidebar pane.',
  ),
  chord(
    'view.toggleExplorer',
    'View',
    'Toggle File Explorer',
    'Show or hide the File Explorer pane.',
  ),
  chord(
    'view.resourceMonitor',
    'View',
    'Resource Monitor',
    'Open the Resource Monitor: what throng and everything it started is using.',
  ),
  // 046 US2 (FR-015/019/020/022) — step the active project, or jump focus straight to a side pane,
  // from anywhere in the window.
  chord(
    'project.next',
    'View',
    'Next Project',
    'Switch to the next project in the Projects pane, skipping any minimised category.',
  ),
  chord(
    'project.previous',
    'View',
    'Previous Project',
    'Switch to the previous project in the Projects pane, skipping any minimised category.',
  ),
  chord(
    'menu.open',
    'View',
    'Open context menu',
    'Open the focused item’s context menu from the keyboard.',
  ),

  // Application (070 FR-027, FR-024a) — the macOS app menu's commands, each rebindable here (Principle VI). The two
  // command-line commands are macOS's only (FR-039); Settings ships Ctrl+, on Windows and Linux too (083 Phase 1).
  // 080 FR-010 — the cog menu's Help row, from the keyboard.
  chord('help.open', 'Application', 'Help', "Open the user guide's start page in throng's Help window."),
  chord('app.settings', 'Application', 'Open Settings', 'Open Preferences at its Settings tab.'),
  {
    ...chord(
      'app.installCommandLine',
      'Application',
      "Install 'throng' command",
      'Put the throng command on your PATH, so throng opens a folder from a terminal.',
    ),
    onlyOn: 'macos',
  },
  {
    ...chord(
      'app.uninstallCommandLine',
      'Application',
      "Uninstall 'throng' command",
      'Take the throng command off your PATH. throng removes it only when it points at throng.',
    ),
    onlyOn: 'macos',
  },

  // Tabs (031, FR-032b). Grouped under the SAME heading the Settings editor gives the tab options,
  // so a user hunting for anything about tabs finds one word in both windows rather than two.
  chord(
    'tabs.rename',
    'Tabs',
    'Rename tab',
    'Start renaming the active tab from any panel, a terminal included.',
  ),
  chord(
    'tabs.openPicker',
    'Tabs',
    'Open tab picker',
    'Open a searchable list of every tab in the window and jump to the one you choose.',
  ),
  // 083 Phases 2b and 3 (decision 2) — unbound by default; the tab menu's Next Tab and Previous Tab rows run them too.
  chord('tabs.next', 'Tabs', 'Next tab', 'Show the tab to the right of the active one, wrapping round to the first.'),
  chord('tabs.previous', 'Tabs', 'Previous tab', 'Show the tab to the left of the active one, wrapping round to the last.'),

  /*
   * Navigate (033, FR-064) — getting to a place, rather than changing what is there.
   *
   * Its own group rather than a home in `View` or `File Explorer`: both of the commands that land
   * here answer "take me to X" from anywhere, and filing them under a pane's heading would suggest
   * they belong to that pane. The heading matches the `navigate.` namespace and the constitution's
   * **Navigate** menu section, so one word means one thing in all three places.
   */
  chord(
    'navigate.quickOpen',
    'Navigate',
    'Quick Open',
    'Open any file in the current project by typing part of its path.',
  ),
  chord(
    'navigate.gotoLine',
    'Navigate',
    'Go To Line',
    'Jump to a line number in the focused editor. Editors only.',
  ),
  // 044 (#10, #136). Navigate for the same reason as the two above: each one takes you somewhere —
  // to a file's rendering, back or forward through a panel's files, or to where a link points.
  chord(
    'preview.open',
    'Navigate',
    'Open Preview',
    'Open a rendered preview of the focused editor\'s file or the selected file. Unbound by default.',
  ),
  chord(
    'navigate.back',
    'Navigate',
    'Back',
    'Show the previous file in the focused editor or preview\'s history.',
  ),
  chord(
    'navigate.forward',
    'Navigate',
    'Forward',
    'Show the next file in the focused editor or preview’s history, after going Back.',
  ),
  // "Open Link", not "Follow link": the same words as the preview body menu item this accelerates
  // (FR-095), so the key binder and the menu name one command once.
  //
  // 045 FR-062 (#394): it no longer says "Live in a preview only" — the command is live in editors
  // too, and the description was the only place that claim was written down. The Scope column is
  // derived from COMMAND_SCOPES by `chord()` and needs no edit here. In a TERMINAL it stays dead
  // (FR-046), which is why the sentence names the two surfaces rather than saying "everywhere".
  chord(
    'preview.followLink',
    'Navigate',
    'Open Link',
    'Open the link under the caret in an editor, or the focused link in a preview.',
  ),
  // 047 (research R7) — opens the Go to Heading pop-down, preview-only. Shares Ctrl+G with
  // navigate.gotoLine on a disjoint scope, the same "no clash" story navigate.gotoLine already has
  // with a terminal's own Ctrl+G.
  chord(
    'preview.goToHeading',
    'Navigate',
    'Go to Heading, Page or Row…',
    'Jump to a heading in a preview; in a PDF, Go to Page; in a CSV or spreadsheet, Go to Row.',
  ),
  // 073 FR-038 — the CSV Preview Editor's insert commands, each also on its row or column menu.
  chord('grid.insertRowAbove', 'CSV grid', 'Insert Row Above', 'Insert an empty row above the active cell in the CSV Preview Editor.'),
  chord('grid.insertRowBelow', 'CSV grid', 'Insert Row Below', 'Insert an empty row below the active cell in the CSV Preview Editor.'),
  chord('grid.insertColumnLeft', 'CSV grid', 'Insert Column Left', 'Insert an empty column left of the active cell in the CSV Preview Editor.'),
  chord('grid.insertColumnRight', 'CSV grid', 'Insert Column Right', 'Insert an empty column right of the active cell in the CSV Preview Editor.'),
  chord('grid.insertRowsAbove', 'CSV grid', 'Insert Rows Above…', 'Ask how many, then insert that many empty rows above the active cell in the CSV Preview Editor.'),
  chord('grid.insertRowsBelow', 'CSV grid', 'Insert Rows Below…', 'Ask how many, then insert that many empty rows below the active cell in the CSV Preview Editor.'),
  chord('grid.insertColumnsLeft', 'CSV grid', 'Insert Columns Left…', 'Ask how many, then insert that many empty columns left of the active cell in the CSV grid.'),
  chord('grid.insertColumnsRight', 'CSV grid', 'Insert Columns Right…', 'Ask how many, then insert that many empty columns right of the active cell in the CSV grid.'),
  chord('grid.deleteRows', 'CSV grid', 'Delete Rows', 'Delete every row the selection spans in the CSV Preview Editor.'),
  chord('grid.deleteColumns', 'CSV grid', 'Delete Columns', 'Delete every column the selection spans, from every row, in the CSV Preview Editor.'),
  // 075 FR-064 — Print Preview for the active preview; Print Preview's own Print button sends the job.
  chord(
    'preview.print',
    'Navigate',
    'Print…',
    'Open Print Preview for the active preview. Previews only.',
  ),
  // #849 — the same Refresh the preview's title menu runs.
  chord(
    'preview.refresh',
    'Navigate',
    'Refresh Preview',
    'Read the active preview\'s document and its images from disk again, keeping your place.',
  ),
  chord(
    'preview.caretBrowsing',
    'Navigate',
    'Caret browsing',
    'Move a text caret through the active preview’s text; Shift+arrows select.',
  ),

  // File Explorer (resolved while the File Explorer pane has focus)
  chord('file.rename', 'File Explorer', 'Rename', 'Rename the selected file or folder.'),
  chord('file.newFolder', 'File Explorer', 'New folder', 'Create a folder in the selected folder, or beside the selected file.'),
  chord('file.newFile', 'File Explorer', 'New file', 'Create a file in the selected folder, or beside the selected file. Unbound by default.'),
  chord(
    'file.undo',
    'File Explorer',
    'Undo file operation',
    'Reverse the last move, rename, delete or replacing paste made in the file tree.',
  ),
  chord(
    'file.redo',
    'File Explorer',
    'Redo file operation',
    'Redo the last file operation you undid.',
  ),
  chord('file.cut', 'File Explorer', 'Cut', 'Cut the selected file or folder.'),
  chord('file.copy', 'File Explorer', 'Copy', 'Copy the selected file or folder.'),
  chord('file.paste', 'File Explorer', 'Paste', 'Paste into the selected folder, from this project or another.'),
  chord('file.delete', 'File Explorer', 'Delete', 'Delete the selected file or folder.'),

  // Editor (resolved while the active pane is a workspace editor panel)
  chord('editor.save', 'Editor', 'Save', 'Save the active editor document.'),
  chord('editor.saveAll', 'Editor', 'Save all', 'Save all open editor documents in scope.'),
  chord('editor.saveAs', 'Editor', 'Save as', 'Save the active document to a new location.'),
  chord(
    'editor.print',
    'Editor',
    'Print…',
    'Open Print Preview for the active editor\'s document, unsaved changes included.',
  ),

  // Editor text editing (016). These are live only inside an editor, which is why `Cut line`
  // can share Ctrl+X with the File Explorer's Cut without either shadowing the other.
  chord(
    'editor.cutLine',
    'Editor',
    'Cut line',
    'Cut the selection, or the cursor\'s whole line when you have no selection.',
  ),
  chord(
    'editor.indentLines',
    'Editor',
    'Indent',
    'Indent every line the selection touches, or insert one level of indentation at the cursor.',
  ),
  chord(
    'editor.outdentLines',
    'Editor',
    'Outdent',
    'Remove one level of indentation from every line the selection touches.',
  ),
  chord(
    'editor.columnSelectUp',
    'Editor',
    'Column select up',
    'Extend a rectangular selection one line upwards.',
  ),
  chord(
    'editor.columnSelectDown',
    'Editor',
    'Column select down',
    'Extend a rectangular selection one line downwards.',
  ),
  chord(
    'editor.columnSelectLeft',
    'Editor',
    'Column select left',
    'Extend a rectangular selection one column to the left.',
  ),
  chord(
    'editor.columnSelectRight',
    'Editor',
    'Column select right',
    'Extend a rectangular selection one column to the right.',
  ),
  chord(
    'editor.toggleWordWrap',
    'Editor',
    'Toggle word wrap',
    "Wrap or unwrap long lines in the focused editor's document.",
  ),
  // 044 FR-122d — beside the other view toggle, and in the menu item's own words, so the key binder
  // and the four menus name one command once.
  chord(
    'preview.toggleSyncScroll',
    'Editor',
    'Synchronise Scrolling',
    'Turn synchronised scrolling between editors and previews on or off, everywhere. Unbound by default.',
  ),
  // 059 FR-041 — the document's own format, in the menu items' own words (FR-040).
  chord(
    'editor.reopenWithEncoding',
    'Editor',
    'Reopen with Encoding…',
    'Read the focused editor\'s file again in an encoding you choose. Unbound by default.',
  ),
  chord(
    'editor.changeEncoding',
    'Editor',
    'Change Encoding…',
    'Choose the encoding throng saves the focused editor\'s document in. Unbound by default.',
  ),
  chord('editor.setLanguage', 'Editor', 'Set Language…', 'Choose the language the focused editor highlights its file as. Unbound by default.'),
  chord('editor.copyLineUp', 'Editor', 'Copy line up', 'Duplicate the current line or selection above it. Unbound by default.'),
  chord('editor.copyLineDown', 'Editor', 'Copy line down', 'Duplicate the current line or selection below it.'),
  chord(
    'editor.convertLineEndingsToCr',
    'Editor',
    'Convert to CR',
    'Change every line ending in the focused editor to CR, as one undo step. Unbound by default.',
  ),
  chord(
    'editor.insertLineBreakLf',
    'Editor',
    'Insert Line Break (LF)',
    'Start a new line ending in LF at the cursor, whatever the other lines end in. Unbound by default.',
  ),
  chord(
    'editor.insertLineBreakCr',
    'Editor',
    'Insert Line Break (CR)',
    'Start a new line ending in CR at the cursor, whatever the other lines end in. Unbound by default.',
  ),
  chord(
    'editor.insertLineBreakCrlf',
    'Editor',
    'Insert Line Break (CRLF)',
    'Start a new line ending in CRLF at the cursor, whatever the other lines end in. Unbound by default.',
  ),
  chord(
    'editor.toggleWhitespace',
    'Editor',
    'View Whitespace',
    'Show or hide a symbol for every space, tab, line break and invisible character. Unbound by default.',
  ),
  chord(
    'editor.convertLineEndingsToLf',
    'Editor',
    'Convert to LF',
    'Change every line ending in the focused editor to LF, as one undo step. Unbound by default.',
  ),
  chord(
    'editor.convertLineEndingsToCrlf',
    'Editor',
    'Convert to CRLF',
    'Change every line ending in the focused editor to CRLF, as one undo step. Unbound by default.',
  ),

  // Markdown (047, research R5) — section folding, live in a Markdown editor and a preview, on the
  // same chord and id in both. Toggle This Section and Toggle All have no menu item of their own
  // (contracts/menus-commands-controls.md "Commands" — reachable through their Collapse/Expand
  // equivalents, which is what Principle VI's rule asks for).
  chord(
    'markdown.toggleSection',
    'Markdown',
    'Toggle this section',
    'Collapse or expand the section containing the caret (editor) or the top of the view (preview).',
  ),
  chord(
    'markdown.toggleAll',
    'Markdown',
    'Toggle all sections',
    'Collapse every section if any is open, otherwise expand them all.',
  ),
  chord(
    'markdown.collapseSection',
    'Markdown',
    'Collapse this section',
    'Collapse the section containing the caret (editor) or the top of the view (preview).',
  ),
  chord(
    'markdown.expandSection',
    'Markdown',
    'Expand this section',
    'Expand the section containing the caret (editor) or the top of the view (preview).',
  ),
  chord('markdown.collapseAll', 'Markdown', 'Collapse all sections', 'Collapse every heading section.'),
  chord('markdown.expandAll', 'Markdown', 'Expand all sections', 'Expand every heading section.'),
  chord(
    'markdown.collapseAllInside',
    'Markdown',
    'Collapse all inside this section',
    'Collapse every section nested under the current one, leaving that section itself open.',
  ),
  chord(
    'markdown.expandAllInside',
    'Markdown',
    'Expand all inside this section',
    'Expand the current section and every section nested under it.',
  ),

  // Search (013) — one shared find bar routed to the active panel. A terminal
  // searches its scrollback (read-only); an editor searches and replaces its file.
  chord('search.find', 'Search', 'Find', 'Open find on the active panel.'),
  chord('search.findNext', 'Search', 'Find next', 'Move to the next match, wrapping at the end.'),
  chord(
    'search.findPrevious',
    'Search',
    'Find previous',
    'Move to the previous match, wrapping at the start.',
  ),
  chord('search.close', 'Search', 'Close find', 'Close the find bar and clear its highlights.'),
  chord('search.toggleCaseSensitive', 'Search', 'Toggle match case', 'Turn match case on or off while focus is in a find bar.'),
  chord('search.toggleWholeWord', 'Search', 'Toggle whole word', 'Turn whole-word matching on or off while focus is in a find bar.'),
  chord('search.replace', 'Search', 'Replace', 'Open find with replace on the active editor.'),
  chord(
    'search.replaceCurrent',
    'Search',
    'Replace match',
    'Replace the current match and move to the next one.',
  ),
  chord(
    'search.replaceAll',
    'Search',
    'Replace all',
    'Replace every match in the file as a single undoable step.',
  ),

  // Find in Files (043) — the same section, one level up: these search the whole project rather
  // than the active panel's content, and are live from any surface.
  chord(
    'search.findInFiles',
    'Search',
    'Find in files',
    'Search every file in the project and show the matches in a results panel.',
  ),
  chord(
    'search.replaceInFiles',
    'Search',
    'Replace in files',
    'Search every file in the project with the replacement row already open.',
  ),

  // Terminal scrollback navigation (013) — view-only movement through retained
  // output; these keys are never delivered to the running program.
  chord(
    'terminal.scrollLineUp',
    'Terminal',
    'Scroll line up',
    'Scroll the terminal view up by one line.',
  ),
  chord(
    'terminal.scrollLineDown',
    'Terminal',
    'Scroll line down',
    'Scroll the terminal view down by one line.',
  ),
  chord(
    'terminal.scrollPageUp',
    'Terminal',
    'Scroll page up',
    'Scroll the terminal view up by one screen.',
  ),
  chord(
    'terminal.scrollPageDown',
    'Terminal',
    'Scroll page down',
    'Scroll the terminal view down by one screen.',
  ),
  chord(
    'terminal.scrollToTop',
    'Terminal',
    'Scroll to top',
    'Jump to the oldest retained line of scrollback.',
  ),
  chord(
    'terminal.scrollToBottom',
    'Terminal',
    'Scroll to bottom',
    'Jump to the newest output and resume following it.',
  ),
  chord('terminal.pageUp', 'Terminal', 'Page up', 'Scroll the scrollback up a page while no program is reading input.'),
  chord('terminal.pageDown', 'Terminal', 'Page down', 'Scroll the scrollback down a page while no program is reading input.'),
  chord('terminal.paste', 'Terminal', 'Paste', 'Paste the clipboard into the focused terminal.'),
  chord('terminal.copy', 'Terminal', 'Copy', 'Copy the focused terminal’s selected text. With nothing selected the key reaches the shell.'),
  chord(
    'terminal.selectionMode',
    'Terminal',
    'Select text',
    'Select text in the focused terminal by keyboard: Shift+arrows extend, Enter copies, Esc leaves.',
  ),
  chord(
    'terminal.redraw',
    'Terminal',
    'Refresh / redraw terminal',
    'Ask the running program to redraw its screen. Changes no content, scrollback, selection or layout.',
  ),
  // 076 FR-006 — the status-bar toggles, named as the toggles and their menu items name them.
  chord(
    'terminal.toggleRememberCommand',
    'Terminal',
    'Remember the last running command',
    'Turn on or off whether the focused terminal saves its running command at exit. Unbound by default.',
  ),
  chord(
    'terminal.toggleRememberDirectory',
    'Terminal',
    'Reopen in the last directory',
    'Turn on or off whether the focused terminal reopens in its last folder. Unbound by default.',
  ),
  chord(
    'terminal.toggleNotifications',
    'Terminal',
    'Terminal notifications',
    'Turn on or off whether the focused terminal can raise marks and notifications. Unbound by default.',
  ),
];
