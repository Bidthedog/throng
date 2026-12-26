/**
 * The chord scopes and families (083 FR-001; constitution Principle IV, *Three chord families*).
 *
 * Every command has one scope, named for what it changes, never for where it is live:
 * - `app`: the window or the application;
 * - `pane`: a pane, which one has focus, or the layout inside it (tabs, split, close, moves between panels);
 * - `panel`: one panel's own state, whatever its type, without changing the layout around it;
 * - `content`: what one panel type shows.
 *
 * Each scope has a chord family: app and pane share the window family (`Ctrl+Shift+Alt+<key>`, matched on the
 * physical key), panel has the panel family (`Ctrl+Alt+<key>`), content has the content family (one modifier or
 * none). A default outside its family is either on {@link CHORD_FAMILY_EXCEPTIONS} or a defect. Pure; zero OS/DOM.
 */
import type { ActionId } from './keybindings.js';

export type ChordScope = 'app' | 'pane' | 'panel' | 'content';
export type ChordFamily = 'window' | 'panel' | 'content';

export const FAMILY_OF_SCOPE: Readonly<Record<ChordScope, ChordFamily>> = {
  app: 'window',
  pane: 'window',
  panel: 'panel',
  content: 'content',
};

/** Every command's scope. A `Record`, so a command added to `ActionId` without a scope fails to compile. */
export const CHORD_SCOPE: Readonly<Record<ActionId, ChordScope>> = {
  // App: the window and the application.
  'zoom.in': 'app',
  'zoom.out': 'app',
  'zoom.reset': 'app',
  'view.fullscreen': 'app',
  'view.resourceMonitor': 'app',
  'help.open': 'app',
  'app.settings': 'app',
  'app.installCommandLine': 'app',
  'app.uninstallCommandLine': 'app',
  'project.next': 'app',
  'project.previous': 'app',
  'focus.notice': 'app',

  // Pane: which pane has focus, the side panes, and the layout inside the centre pane.
  'focus.left': 'pane',
  'focus.right': 'pane',
  'focus.up': 'pane',
  'focus.down': 'pane',
  'focus.explorer': 'pane',
  'focus.projects': 'pane',
  'focus.workspace': 'pane',
  'focus.nextMarkedPanel': 'pane',
  'focus.nextSection': 'pane',
  'focus.panel': 'pane',
  'focus.previousSection': 'pane',
  'focus.cycle': 'pane',
  'focus.cycleBack': 'pane',
  'view.toggleProjects': 'pane',
  'view.toggleExplorer': 'pane',
  'tabs.openPicker': 'pane',
  'tabs.rename': 'pane',
  'tabs.next': 'pane',
  'tabs.previous': 'pane',
  'navigate.quickOpen': 'pane',
  'search.findInFiles': 'pane',
  'search.replaceInFiles': 'pane',
  'panel.destroy': 'pane',
  'panel.splitDown': 'pane',
  'panel.splitUp': 'pane',
  'panel.splitLeft': 'pane',
  'panel.splitRight': 'pane',
  'panel.toggleMaximise': 'pane',

  // Panel: one panel's own state.
  'panel.zoomIn': 'panel',
  'panel.zoomOut': 'panel',
  'panel.zoomReset': 'panel',
  'panel.toggleFlag': 'panel',
  'menu.open': 'panel',

  // Content: editor.
  'editor.save': 'content',
  'editor.saveAll': 'content',
  'editor.saveAs': 'content',
  'editor.cutLine': 'content',
  'editor.indentLines': 'content',
  'editor.outdentLines': 'content',
  'editor.print': 'content',
  'editor.toggleWordWrap': 'content',
  'editor.toggleWhitespace': 'content',
  'editor.changeEncoding': 'content',
  'editor.setLanguage': 'content',
  'editor.copyLineUp': 'content',
  'editor.copyLineDown': 'content',
  'editor.reopenWithEncoding': 'content',
  'editor.convertLineEndingsToLf': 'content',
  'editor.convertLineEndingsToCrlf': 'content',
  'editor.convertLineEndingsToCr': 'content',
  'editor.insertLineBreakLf': 'content',
  'editor.insertLineBreakCrlf': 'content',
  'editor.insertLineBreakCr': 'content',
  'editor.columnSelectUp': 'content',
  'editor.columnSelectDown': 'content',
  'editor.columnSelectLeft': 'content',
  'editor.columnSelectRight': 'content',
  'navigate.gotoLine': 'content',
  'navigate.back': 'content',
  'navigate.forward': 'content',

  // Content: find and replace inside a panel.
  'search.find': 'content',
  'search.replace': 'content',
  'search.replaceCurrent': 'content',
  'search.replaceAll': 'content',
  'search.findNext': 'content',
  'search.findPrevious': 'content',
  'search.close': 'content',
  'search.toggleCaseSensitive': 'content',
  'search.toggleWholeWord': 'content',

  // Content: previews.
  'preview.open': 'content',
  'preview.toggleSyncScroll': 'content',
  'preview.followLink': 'content',
  'preview.goToHeading': 'content',
  'preview.print': 'content',
  'preview.refresh': 'content',
  'preview.caretBrowsing': 'content',
  'markdown.toggleSection': 'content',
  'markdown.toggleAll': 'content',
  'markdown.collapseSection': 'content',
  'markdown.expandSection': 'content',
  'markdown.collapseAll': 'content',
  'markdown.expandAll': 'content',
  'markdown.collapseAllInside': 'content',
  'markdown.expandAllInside': 'content',
  'grid.insertRowAbove': 'content',
  'grid.insertRowBelow': 'content',
  'grid.insertColumnLeft': 'content',
  'grid.insertColumnRight': 'content',
  'grid.insertRowsAbove': 'content',
  'grid.insertRowsBelow': 'content',
  'grid.insertColumnsLeft': 'content',
  'grid.insertColumnsRight': 'content',
  'grid.deleteRows': 'content',
  'grid.deleteColumns': 'content',

  // Content: terminal.
  'terminal.scrollLineUp': 'content',
  'terminal.scrollLineDown': 'content',
  'terminal.scrollPageUp': 'content',
  'terminal.scrollPageDown': 'content',
  'terminal.scrollToTop': 'content',
  'terminal.scrollToBottom': 'content',
  'terminal.pageUp': 'content',
  'terminal.pageDown': 'content',
  'terminal.paste': 'content',
  'terminal.copy': 'content',
  'terminal.selectionMode': 'content',
  'terminal.redraw': 'content',
  'terminal.toggleRememberCommand': 'content',
  'terminal.toggleRememberDirectory': 'content',
  'terminal.toggleNotifications': 'content',

  // Content: File Explorer.
  'file.cut': 'content',
  'file.copy': 'content',
  'file.paste': 'content',
  'file.undo': 'content',
  'file.redo': 'content',
  'file.delete': 'content',
  'file.rename': 'content',
  'file.newFolder': 'content',
  'file.newFile': 'content',
};

/** A shipped default outside its scope's family, and the Principle IV clause that records it. */
export interface ChordFamilyException {
  readonly action: ActionId;
  /** The chord as `normalizeToken` writes it. */
  readonly chord: string;
  readonly clause: string;
}

const FUNCTION_KEYS = 'Recorded exceptions: the function keys';
const EDITOR_CARRIED = 'Recorded exceptions: the chords every editor a user arrives from carries';

/**
 * Exhaustive, as Principle IV's recorded-exception list is. Keyed by action and chord, so a later command shipping
 * the same chord gets no free pass. Multi-stroke chords and mouse gestures are outside the families and never
 * listed here.
 */
/** The terminal's own chords: Windows Terminal's and the Linux terminals', on `Ctrl+Shift` so no shell loses a key. */
const TERMINAL_CHORDS = 'Recorded exceptions: the terminal’s Ctrl+Shift chords';

export const CHORD_FAMILY_EXCEPTIONS: readonly ChordFamilyException[] = [
  { action: 'help.open', chord: 'F1', clause: FUNCTION_KEYS },
  { action: 'app.settings', chord: 'Ctrl+,', clause: 'Recorded exceptions: app.settings, VS Code’s Settings chord' },
  { action: 'view.fullscreen', chord: 'F11', clause: FUNCTION_KEYS },
  { action: 'menu.open', chord: 'Shift+F10', clause: FUNCTION_KEYS },
  { action: 'menu.open', chord: 'ContextMenu', clause: 'Recorded exceptions: menu.open, the one-chord rule’s exception' },
  { action: 'focus.cycle', chord: 'Ctrl+`', clause: 'Recorded exceptions: focus.cycle and focus.cycleBack' },
  { action: 'focus.cycleBack', chord: 'Ctrl+Shift+`', clause: 'Recorded exceptions: focus.cycle and focus.cycleBack' },
  { action: 'navigate.quickOpen', chord: 'Ctrl+Shift+T', clause: EDITOR_CARRIED },
  { action: 'search.findInFiles', chord: 'Ctrl+Shift+F', clause: EDITOR_CARRIED },
  { action: 'search.replaceInFiles', chord: 'Ctrl+Shift+H', clause: EDITOR_CARRIED },
  { action: 'panel.toggleMaximise', chord: 'Shift+Alt+Enter', clause: 'Recorded exceptions: panel.toggleMaximise' },
  { action: 'editor.saveAll', chord: 'Ctrl+Shift+S', clause: 'Recorded exceptions: the Save pair' },
  { action: 'editor.saveAs', chord: 'Ctrl+Alt+S', clause: 'Recorded exceptions: the Save pair' },
  { action: 'search.replaceAll', chord: 'Ctrl+Alt+Enter', clause: 'Recorded exceptions: search.replaceAll' },
  { action: 'tabs.next', chord: 'Ctrl+Shift+PageDown', clause: 'Recorded exceptions: tabs.next and tabs.previous' },
  { action: 'tabs.previous', chord: 'Ctrl+Shift+PageUp', clause: 'Recorded exceptions: tabs.next and tabs.previous' },
  { action: 'editor.columnSelectUp', chord: 'Shift+Alt+ArrowUp', clause: 'Recorded exceptions: editor.columnSelect*' },
  { action: 'editor.columnSelectDown', chord: 'Shift+Alt+ArrowDown', clause: 'Recorded exceptions: editor.columnSelect*' },
  { action: 'editor.columnSelectLeft', chord: 'Shift+Alt+ArrowLeft', clause: 'Recorded exceptions: editor.columnSelect*' },
  { action: 'editor.columnSelectRight', chord: 'Shift+Alt+ArrowRight', clause: 'Recorded exceptions: editor.columnSelect*' },
  { action: 'file.newFolder', chord: 'Ctrl+Shift+N', clause: 'Recorded exceptions: file.newFolder, Windows’ New Folder chord' },
  { action: 'terminal.scrollLineUp', chord: 'Ctrl+Shift+ArrowUp', clause: TERMINAL_CHORDS },
  { action: 'terminal.scrollLineDown', chord: 'Ctrl+Shift+ArrowDown', clause: TERMINAL_CHORDS },
  { action: 'terminal.scrollToTop', chord: 'Ctrl+Shift+Home', clause: TERMINAL_CHORDS },
  { action: 'terminal.scrollToBottom', chord: 'Ctrl+Shift+End', clause: TERMINAL_CHORDS },
  { action: 'terminal.paste', chord: 'Ctrl+Shift+V', clause: TERMINAL_CHORDS },
  { action: 'terminal.copy', chord: 'Ctrl+Shift+C', clause: TERMINAL_CHORDS },
  { action: 'terminal.selectionMode', chord: 'Ctrl+Shift+M', clause: TERMINAL_CHORDS },
  { action: 'preview.caretBrowsing', chord: 'Ctrl+Shift+M', clause: 'Recorded exceptions: Caret Selection Mode' },
];

/** The modifier set a single-stroke token carries, honouring the `+` key's own literal `+`. */
function modifiersOf(token: string): Set<string> {
  if (token.endsWith('++')) return new Set(token.slice(0, -2).split('+').filter(Boolean));
  return new Set(token.split('+').slice(0, -1).filter(Boolean));
}

/** Whether a single-stroke chord (as `normalizeToken` writes it) has the modifiers its family allows. */
export function fitsFamily(family: ChordFamily, chord: string): boolean {
  const mods = modifiersOf(chord);
  if (family === 'window') return mods.size === 3 && mods.has('Ctrl') && mods.has('Shift') && mods.has('Alt');
  if (family === 'panel') return mods.size === 2 && mods.has('Ctrl') && mods.has('Alt');
  return mods.size <= 1;
}
