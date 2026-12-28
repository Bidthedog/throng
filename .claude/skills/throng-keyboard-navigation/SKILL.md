---
name: throng-keyboard-navigation
description: Load before changing how anyone moves around throng by keyboard — Tab and Shift+Tab, the window's section ring, arrow keys inside a header, list, toolbar or tab strip, Enter on a tab or panel, the section chords (Ctrl+Shift+Alt+S/A), focus rings and section highlight boxes, what takes or keeps focus on a tab or project switch, and adding any new pane, header, toolbar, list or panel control the keyboard must reach. Triggers include "Tab goes to the wrong place", "arrows don't move here", "the highlight is the wrong colour / covered / cut off / doubled", "focus jumps into the editor", "add a button to this header", "make this reachable by keyboard", a new side pane or panel type, and any keyboard-review work. Use it even when the request only names a visual symptom of focus.
---

# throng — keyboard navigation

These are the rules the maintainer agreed for moving around throng by keyboard. This skill is their home: it states them
in full, so nothing else needs reading to apply them. Chord choice, the modifier tiers and the reserved terminal keys
belong to **throng-config-preferences** (constitution Principle IV); this skill owns where focus goes and how it is
drawn.

**Keep this skill current.** When the maintainer settles a new keyboard rule, or a bug teaches a new trap, add it here
in the same change as the code, written out in full. A rule that lives only in a commit message or a conversation is
lost to the next session.

## Where the code is

| Piece | File (under `packages/ui/src/renderer/`) |
|---|---|
| The five keyboard modes: which one focus is in, Enter into Workspace Mode, Esc and Select panel one mode out | `common/keyboard-mode.ts` |
| The section ring, its stops, the highlight, the window Tab and Esc handlers | `common/app-sections.ts` |
| A re-render that removes the focused element keeps the mode: its replacement, else the same mode in the panel | `common/mode-keeper.ts` |
| The window status bar's pill naming the mode focus is in (outlined in App Mode, filled otherwise) and, beside it, the input last used: "(Keyboard)" or "(Mouse)", the mouse until the first input | `statusbar/keyboard-mode-pill.tsx` |
| Roving groups: one Tab stop per header/toolbar/strip, arrows inside | `common/tab-groups.ts` |
| Panel frame: Enter into a panel, frame-to-frame moves | `workspace/panel-frame.ts` |
| Enter on a tab keeps focus on its chip | `workspace/focus-hold.ts` |
| Keyboard vs pointer modality | `common/input-modality.ts` |
| Tab inside a panel's content wraps within the panel | `common/panel-tab-stop.ts` (`keepTabInPanel`) |
| Hover popups paused while the keyboard moves | `common/hover-popup.ts` |
| Section chords, `focus.left` … `focus.down` | `keybindings/window-dispatcher.tsx`; ids in `@throng/core` `config/keybindings.ts` |
| Next and previous tab (`tabs.next`, `tabs.previous`, the tab menu's rows) | `workspace/tab-step.ts` (`stepTab`) |
| Highlight and ring CSS | `theme.css` (section box, default ring), `panes/panes.css` (side-pane frames) |

## The model

The keyboard works in **five modes**, one inside the next. Name them exactly so in code, comments, docs, the guide and
the app's own text (`common/keyboard-mode.ts` owns the vocabulary):

| Mode | Focus is on | Tab | Arrows | Enter | Esc |
|---|---|---|---|---|---|
| **App Mode** | a section's stop; the workspace's is the tab body (`data-workspace-stop`), one box round the whole workspace | the next section | inside the section | into the section (on the tab body: Workspace Mode) | nothing |
| **Workspace Mode** | a panel's frame (`data-panel-host`), its border in the highlight colour | the tab's next panel, layout order, wrapping | the panel in that direction | Panel Mode | App Mode, on the tab body |
| **Panel Mode** | the panel's header, body or status bar (`panel-chrome.ts`), each boxed on its own | the panel's next stop, never out of it | along a header's or status bar's buttons | on the body: Panel Body Mode | Workspace Mode, on the frame |
| **Panel Body Mode** | inside the body: the content | the content's own, wrapping inside the body: never to the title bar or a status bar | the panel's own | the panel's own | Panel Mode, where the content leaves Esc unused; a terminal keeps it |
| **Caret Selection Mode** | a caret in the body's text: a preview's caret browsing or a terminal's Select Text, entered with Ctrl+Shift+M (macOS Shift+Cmd+M) | the content's own | move the caret, Shift selecting | the form's own (a terminal copies and leaves) | Panel Body Mode, focus where it was, the selection kept |

Caret Selection Mode is read from a mark, never from the form: the element the caret lives in carries
`data-caret-selection` while it is on, set with `enterCaretSelection(el, exit)` (`common/caret-selection.ts`), which
also says how Esc and Select panel leave it. An HTML page's caret is in its frame's document, so the lookup goes
through the frame element and the change is announced on the window (`CARET_SELECTION_CHANGE`), where the pill listens.
A new form of the mode marks its element the same way; its Esc must `preventDefault`, so the window's step out stops
at Panel Body Mode. Ctrl+C and Ctrl+Shift+C both copy in every form (`isModeCopyKey`): no key reaches a shell or a
page while the mode is on, so both are free. A preview's Ctrl+Shift+C raises the `copy` event the engine raises for
Ctrl+C, at the caret's root, so the panel's copy route (its copy format, an HTML frame's hand-on) is the only one. A
copy from the keyboard in the mode shows the Copy buttons' flyout (`showCopiedFlyout`, given a rectangle) over where
the selection ends (`caretCopyAnchor`; a terminal's moving cell), once the clipboard has taken it. A left or middle
press anywhere in the panel leaves the mode through its own exit and clears the selection: `enterCaretSelection`
listens on the panel frame (`data-panel-host`) in the capture phase, where an HTML page's press arrives as the
`pointerdown` its frame element replays, so a new form gets it by marking its element. **A context-menu press keeps
the mode and the selection** (`isContextMenuPress`: the right button, and on macOS Ctrl with the primary button, which
opens the menu there), and its `mousedown` is prevented in the capture phase, on the frame and in an HTML page's own
document, so the browser moves neither the caret (the root is editable in the mode, and Chromium puts the caret at a
right-click there) nor focus; `contextmenu` is never stopped. A form that drops the mode when its element loses focus
must hold it while focus is in the menu (`[role="menu"]`): the terminal's Select Text does, and ends only when focus
then goes anywhere but back to its textarea, on a press outside the panel, or when the window loses focus.

Select panel (`focus.panel`, Ctrl+Shift+Alt+Z) steps out one mode from any of them, a terminal included. The panel
moves (`focus.left` … `focus.down`) land in Workspace Mode on the neighbour from App, Workspace or Panel Mode, and in
the neighbour's content from Panel Body Mode. F1 in Workspace Mode or Panel Mode opens that mode's guide section; in
Panel Body Mode, the panel's own; in App Mode, the section for the part of the window focus is on (`SECTION_HELP`
in `help/help-focus.ts`, typed by `SECTION_ORDER`: a new section in the ring does not typecheck until it has help).

In App Mode the main window is a **ring of sections**, walked by Tab and Shift+Tab and wrapping at both ends. The order is
`SECTION_ORDER` in `app-sections.ts`: Projects header, project list, Sub-workspaces header, sub-workspace list, tab
strip, workspace body, File Explorer header, its toolbar, file tree, Notifications header, notification list, status
bar, window controls.

- **A section** is any element carrying `data-section="<id>"` or `data-tab-group="<id>"` with an id from the ring.
  Several elements may share an id (a pane's Hide button sits outside its header and still belongs to it).
- **Its stop** is the element Tab lands on: one marked `data-section-stop`, else the first focusable, shown element of
  the section outside any panel content. A section with no stop (hidden pane, minimised panel, every control disabled)
  drops out of the ring. Never give a section two stops.
- **A tab group** (`data-tab-group`) is a row of buttons with one roving Tab stop. Left and Right (and Home and End)
  move inside it; the member last used is the stop next time. Members are `button` and `[role="button"]`, minus
  disabled ones and `[data-tab-skip]`.
- **A list** (`data-section`) is walked with Up and Down (Home, End) by its own component, one row the stop. On a
  project or sub-workspace row, Right and Left move through the row's buttons and Escape returns to the row. On a
  project category header, Left collapses it and Right expands it (a direction, never a toggle); the default category
  never collapses, so the keys do nothing there. F2 on a project or sub-workspace row renames it and Delete
  removes it, through the same calls as its menu (confirmations included); a category header takes neither.
- **Panel content** (`data-section-content` on a panel root) is not part of the ring. Inside it Tab belongs to the
  panel (an editor indents, a terminal completes), and Tab past the panel's last control wraps inside it.

## Rules

1. **Tab walks sections; arrows walk inside one.** Left/Right along headers, the toolbar, the tab strip, the status bar
   and the window controls, wrapping round from the last member to the first and back (`moveInTabGroup`); Up/Down
   along lists, which stop at their ends. Tab never steps control by control through a header. Coming back to a group
   lands on the member it was left on (`data-tab-current`). A widget with its own Tab handling must route Tab through
   the ring (`moveToSection`) instead: react-arborist moved to the next focusable element itself, tabindex -1 or not,
   so the toolbar and the Notifications header came back on their first or last button.
2. **Nothing takes focus from a section until the user presses Enter or an arrow.** No panel, no tab switch, no
   remount may pull focus while the keyboard sits on a section stop.
3. **A control pressed from the keyboard keeps focus while the panels it changed remount.** Enter on a tab opens it
   and leaves focus on the tab; Enter on a panel's Focus Mode button leaves focus on that button, in Focus Mode and
   out. An inline preview's Focus Mode button (a diagram or picture drawn in another preview, `DiagramFrame`) does
   the same: Enter or Space leaves focus on it, now Exit Focus Mode in its toolbar in the maximise layer and the
   toolbar's Tab stop, and pressing it again puts focus back on the button in place, through the panel button's route
   (a click with `detail === 0` calls `refocusAndHold`); the drawing does not take focus on arrival then. A mouse click
   still puts focus in the drawing. The control is held by `holdFocus` (`workspace/focus-hold.ts`) until focus leaves it; anything that focuses
   itself as a panel mounts (the panel-focus sync in `app.tsx`, the editor's caret restore, the terminal's attach)
   checks `focusHeld()` first. A control its own action redraws elsewhere uses `refocusAndHold(testId)`, which
   finds the new element over the next frames. **Every tab switch the user makes leaves focus on the tab's chip**, in
   App Mode, whatever mode it came from: a click, Enter or Space on the chip, Next Tab and Previous Tab by chord or
   menu, and a tab picked with the pointer in the tab list. All of them call `showTab` (`workspace/tab-step.ts`),
   which focuses and holds the chip before the switch and puts focus back on it over the next frames, unless focus
   is inside the chip (the rename box a double-click opens). A click on a tab no longer sends focus into its panel.
   Opening a file into a tab is not a tab switch: it still lands where rule 4 says. A tab chosen in the tab list, opened from the keyboard on Show all tabs, leaves focus on that button:
   the list's modal still makes the window inert when the switch lands, so the hold starts before the button can take
   focus, with `reserveFocus(el)`.
   - **A tab made with New tab is a tab switch too.** The tab opens with its name box focused, and `holdPanelFocus`
     (`workspace/panel-focus.ts`) parks the new panel's focus request while the box is open. When Enter or Esc closes
     the box, the strip calls `showTab` on the new tab, a frame later, and then releases the hold, which finds focus
     placed and drops the parked request. Both windows share `TabGroup`, so a sub-workspace behaves the same, and so
     does a click on New tab. Two cases leave focus alone: a click away from the box, which commits the name and
     keeps focus where the click put it (only a box closed by a key leaves focus on the page), and a tab shown before
     the frame ran.
   - A choice that takes focus somewhere on purpose (a file chosen in Quick Open opens its panel) never shows the
     opener focused on the way: the picker gets a `returnFocus` that does nothing after a choice, and the choice calls
     `cancelReturnFocus()` so a toolbar control waiting in `returnFocusWhenDone` steps aside. Dismissed, focus goes
     back to the opener as before.
4. **The workspace's App Mode stop is the tab body; Enter on it is Workspace Mode on the active panel's frame.** In
   Workspace Mode the plain arrows and the panel moves (`focus.left` … `focus.down`, Ctrl+Shift+Alt with J, L, I, K,
   and the arrows too on Windows and macOS) move to the neighbouring frame, and Tab and Shift+Tab step through the
   tab's panels; both run the window dispatcher's own moves through `workspaceNavigator()`, never a copy. Linux has no
   arrow chord for the moves: GNOME takes Ctrl+Shift+Alt with the arrows, and no default may depend on the keypad.
   Enter on the frame is Panel Mode (below). The active frame carries `data-active-frame`; never look a frame up by
   `data-section-stop`, which is the tab body's. A file opened with Enter (the File Explorer, Quick Open) lands in
   Workspace Mode too, not in the content: the opener calls `preferPanelFrameFocus()` (`workspace/panel-focus.ts`),
   and the next panel focus request, or `claimPanelFrameFocus()` after an open that asks for none, selects the frame
   and holds it while the panel mounts. The preference lapses after a few seconds or on a pointer press.
   - **No surface matches a menu key itself.** The keyboard menu is the window's bindable `menu.open`, which
     re-dispatches a `contextmenu` at the focused element with `isKeyboardMenu()` true (`workspace/keyboard-menu.ts`);
     a grid opens on its active cell, a notification entry on itself, and a same-origin page (HTML Preview) on its own
     focused element (`frameMenuTarget`). A surface that matched Shift+F10 or ContextMenu in its own keydown ignored a
     rebind.
   - Shift+F10 in the File Explorer opens the menu of the row DOM focus is on (`explorer/tree-menu-target.ts`):
     after a menu closes, react-arborist no longer marks the row it returns to as focused.
   - **Panel Mode** (`common/panel-chrome.ts`): Enter on the frame lands on the body stop; the header, body and
     status bar are stops, each drawn as its own box, and Tab and Shift+Tab cycle them without leaving the panel. Left
     and Right move along the header's and status bar's buttons, wrapping inside them. Enter on the body enters Panel
     Body Mode (`enterPanel`, searching the body only). It lands on the content's own surface where the content marks
     one with `data-panel-focus-first` (`PANEL_FOCUS_FIRST`): a data grid (its active cell), a PDF's pages, an HTML
     page's frame, a drawing that fills its panel. Without one it uses the panel's registered surface, which for a
     preview is its outer body host: the arrows reach nothing there. Whichever it lands on, the ring is rule 23's.
   - **Tab in Panel Body Mode loops inside the body** (`keepTabInPanel`), skipping a status bar drawn inside it. An
     HTML page's frame is its own document, whose keys never reach the panel: `frame-input.ts` sends Tab past the
     page's edges to the body's other controls (`bodyTabStops`), or wraps inside the page when there are none, and
     replays a plain Esc on the frame element. Every key in the page, replayed or not, also reaches the window as a
     `FRAME_KEY` event on the frame element, which the modality tracker and the body box hear. A wrap that lands on the frame enters the page at its first or last stop
     (`focusTabStop`). The loop is the view's controls, then the document, then the controls: the PDF view handles
     both edges itself, because its links run on past the pages drawn.
   - **A row of view buttons inside the content is one Tab stop.** The picture and diagram frame's toolbar
     (`preview/diagram/diagram-frame.tsx`: Image, SVG, Mermaid and every preview drawn in that frame, inline
     diagrams in a Markdown preview included) is a `data-tab-group` named per frame
     (`diagram-view-<panelId>-<sectionId>`, since a document draws several), so the body's Tab loop is toolbar, then
     the drawing, and Left and Right walk the buttons and wrap. The arrows pan only on the drawing (the viewport,
     a sibling of the toolbar, owns that keydown). The window's `useTabGroups` and capture-phase arrow handler reach
     groups inside panel content too, but the frame also runs `useTabGroups` on the toolbar and `moveInTabGroup` in
     its own `onKeyDown`, so it holds wherever it is drawn. The PDF view's toolbar (`PdfViewToolbar` in
     `preview/providers/pdf/pdf-body.tsx`, group `pdf-view-<panelId>`) does the same, and the PDF's own Tab handler
     treats it as one stop: Tab from any of its buttons goes to the first link (or the pages), Shift+Tab to the last,
     and Tab past the last link, Shift+Tab before the first or Shift+Tab on the pages focuses the toolbar's current
     button (`tabIndex` 0), never its first or last. The PDF's arrows scroll only the pages (the scroller, a sibling
     of the toolbar). A group's members are buttons alone, so a text box put in such a row stays a Tab stop of its
     own and keeps Left and Right for its caret: `moveInTabGroup` returns false for a target that is not a member.
     A CSV preview has no view toolbar.
   - **Esc is heard last** (a bubbling window listener in `app-sections.ts`): anything that uses Esc (a dialog, a
     menu, the find bar while open, CodeMirror with several cursors or a completion list, Find in Files' return to its
     origin) prevents it first, and only an unused Esc steps out. A terminal (`.xterm`) never loses it. Content that
     takes Esc for itself must `preventDefault` it. Esc aimed at a menu or dialog never steps out: the context menu
     hears Esc on the window too, after the mode handler, so the handler skips `[role="menu"]` and dialogs outright.
     A control showing its list (`listOpen` in `common/open-list.ts`: a `select` matching `:open`, a combobox with
     `aria-expanded="true"`) keeps its Esc the same way, and so does Focus Mode's capture-phase step back
     (`maximise-layer.tsx`), which hears Esc before any field: the first Esc closes the list, the next steps out. A
     `select`'s picker sends no event when it opens or closes, so read `:open` at the press; never track it. throng's
     drop-downs are `appearance: base-select`: while the picker is open, focus is on one of its `option`s, so the Esc
     is aimed at the option. Ask the `select` round the target (`closest`), or the guard misses it and the
     `preventDefault` of the step out cancels the picker's own close.
   - Mark a header or status bar with `panelChrome(part, panelId)` (a `data-tab-group` plus the chrome marker) and
     the body with `panelBody(panelId)`. The body is no tab group (its buttons are the content's) and takes a
     tabindex only while it holds focus as a stop, so a click in the content never lands on it. Its box is an
     overlay that stops above a status bar drawn inside it; in Panel Body Mode the body also carries `data-panel-body-mode` (`BODY_MODE`) and the overlay is a pixel thicker, with no change to layout. Stops are found by panel id, because Focus Mode lifts the
     status bar out of its panel. The section chords step on from the frame when focus is on a Panel Mode stop.
   - A panel's own form names its first stop with `data-panel-focus-first` when DOM order would put something else
     first (the blank form's type picker sits after its guide link). In that form Enter in a text box or on a
     checkbox moves to the next control, Ctrl+Enter (Cmd+Enter) on any control submits it, as the grid's cell dialog
     commits, and Confirm comes before Clear in the Tab order. A surface marked `data-panel-focus-first` draws no outline
     of its own (the body box is its ring), but a form control carrying the marker keeps its own: the rule in
     `theme.css` excludes `input, select, textarea, button`, or the Panel Type drop-down shows no focus at all.
5. **Leaving a panel's content uses the section chords**: `focus.nextSection` Ctrl+Shift+Alt+S and
   `focus.previousSection` Ctrl+Shift+Alt+A (macOS Shift+Alt+Cmd), window family, matched on the physical key. They
   were chosen because no panel uses them; any new panel binding must leave them alone. `focus.panel`
   Ctrl+Shift+Alt+Z steps out one mode (`stepOutOneMode`), and from outside the workspace goes to the active panel in
   Workspace Mode. The same rule holds for it.
6. **A toggle button pressed from the keyboard lands focus on the control that undoes it.** Enter or Space on a side
   pane's Hide or Show focuses `pane-show-<side>` or `pane-hide-<side>` once the pane has changed
   (`panes/use-focus-pane-toggle.ts`); a mouse click leaves focus where it was. A toggle **chord** leaves focus where
   it was, so the panel moves and the pane toggles can be mixed without losing your place; only a focused control that
   went with the hidden pane hands focus to Show. A panel's minimise button is one
   element in both states, so focus stays on it. Anything else that removes the focused control must likewise hand
   focus on, never drop it to the window:
   - a tab destroyed with Delete on its chip hands focus to the chip in its place, or the one before when the last
     went (`destroyFromKeyboard` in `workspace/tab-group.tsx`); F2 on a chip hands focus back to it when the name box
     closes, on Enter or Esc, never to the panel;
   - a removed row (a destroyed sub-workspace, a removed project) hands focus to the row that moves into its place,
     the one above for the last row, or the list's New button when none is left. Do it only when focus left with the
     row or its confirmation dialog, and wait for the row to be gone before focusing, since the store may update
     before or after the call returns;
   - a name box hands focus back on Enter or Escape: to the New button that made the row, or to the row it renamed.
     Enter commits and does nothing else (it does not open the sub-workspace). A click away leaves focus alone.
   - the project chords (`project.next` / `project.previous`) focus the new project's row in the list, showing the
     Projects pane if hidden, from wherever they are pressed;
   - an Add form cancelled (Esc or Cancel) hands focus to its New button, or for an edit to the row's Edit button;
   - a toolbar control whose action passes through a box, dialog or picker (the File Explorer's New folder, Delete,
     Quick Open) calls `returnFocusWhenDone(control, scope)` (`common/return-focus-when-done.ts`) when
     pressed from the keyboard: focus returns once it settles back on the page or the scope, or wherever Escape in what
     it opened sends it, not while it is in an input, dialog, menu or list box, and stays wherever the user moved it.
     The toolbar sits inside the scope it serves, so focus reaching another member of the control's own group is the
     user moving along it and is never pulled back; the group's Left and Right handler runs before any keydown
     listener the helper could add, so the group, not the key, is the signal.
7. **A surface opened from a control hands focus back to it when it closes.** Until then Tab stays inside it:
   Preferences wraps Tab with `keepTabInPanel` on its root in both its forms (its panel host sits outside the main
   window's section root, so without it Tab ran on into the main window), and handles Left and Right for its title
   bar's group (`prefs-title` in the panel, `window-controls` in its own window) with `moveInTabGroup`, since no
   section ring runs there. Preferences closes on Esc, as a panel in
   the main window and as a window of its own, and focus returns to the control that opened it, drawn as keyboard
   focus with its section highlighted. Opened from a menu item, that is the menu's button: track the last control
   focused outside menus and the surface itself, not the element focused when the request lands, which may be the
   menu item about to vanish. In its own window nothing need hold focus, so Esc is heard on the window, not a root
   element's handler. Any new dialog, panel or window opened from a control follows the same rule. `Modal` does it
   for every dialog: it returns to what held focus when it opened, and when that is gone (a menu item) or will not
   take focus, to `settledFocus()` (`common/settled-focus.ts`), the last control focused outside a menu or dialog.
   It skips the notice stack and keeps the last few settled places, returning the newest still on the page, since the
   opener that vanished was usually the last one too. A toast is a surface of its own: **Esc** anywhere on its card
   sends focus back where it came from, and a focused toast removed for any reason (Dismiss, a clear, an update) hands focus back first.
8. **A disabled control is not a stop.** With nothing to act on, draw it disabled (Principle VI), and let the ring skip
   a section whose controls are all disabled. Never leave one live control among dead ones: with no project open the
   whole File Explorer toolbar is disabled, Follow the active file included.
9. **A row stays ringed while the keyboard is on one of its buttons** (`:has(button:focus-visible)` on project,
   sub-workspace and notification rows), so it is plain which row the button acts on. A control filled with a colour
   (the sub-workspace swatch) draws its ring outside itself, with padding round it to hold the ring, or the ring
   vanishes into the fill.
10. **One box, in one colour.** The section the keyboard is in is drawn with a border in the theme's highlight
   colour (`--throng-colour-activePanelBorder`), only while the keyboard (not the pointer) put focus there. While the
   ring is being walked the root carries `data-section-walk` and the side panes' active-pane frames are hidden, so no
   second box shows. A click clears the highlight.
11. **Every keyboard focus ring is that same colour, width and corner.** Rings and section boxes read
   `--focus-ring-width` (1px) and `--focus-ring-radius` (3px) from `theme.css`'s root; never write a width or radius
   of their own. A ring drawn as an outline rounds only with the element's `border-radius`, so a ring rule sets it
   unless the control already has one. The frames the pointer selects share the style: the active pane's frame
   reads the same width and radius, and the active panel's frame is the panel's own border in the highlight colour
   (the panel clips its content to the padding box, so nothing covers it; an outline was painted under the body, and
   the overlay that redrew it made the ring 2px). A default `:where(...):focus-visible` rule early in
   `theme.css` rings any control without its own rule. Exceptions, each deliberate: a text field's focused border, a
   context-menu row's fill, the danger ring on an invalid value, and the Markdown preview's links (that sheet may only
   use colours theme-quality measures against the editor background, `preview-css-tokens.test.ts`). `tests/unit/keyboard-ring-colour.test.ts` fails on a new stray colour.
12. **A box sits whole inside its pane.** Lists fill their pane by flex (`flex: 1 0 auto`, the project list
   included). Never size a filler with `height`/`min-height: 100%` of a pane that also holds a header or toolbar: it
   overflows by their height, into the next panel, and the box's bottom edge is clipped.
13. **A box is never covered by its rows.** An outline paints under positioned descendants, so a list whose rows are
    positioned (the file tree's absolutely, project and sub-workspace rows relatively) draws its box as an `::after`
    overlay above them, as the side panes' active-pane frame already does. Do not put such an overlay inside an
    element that scrolls itself: it scrolls away with the content (the notification list keeps its outline for that
    reason).
14. **Hover popups wait for the pointer.** A navigation key, or a project or tab switch, pauses every hover popup until
    the pointer really moves (`pauseHoverPopups`); an attention popover opens on hover alone, never because the arrows
    reached its row.
15. **Escape closes the innermost transient thing first**: an open colour picker before any other handler, leaving its
    form or dialog open; in Find in Files' inputs, Escape returns to the panel it was opened from, or to the control
    that opened it from the keyboard (the File Explorer toolbar's button, recorded with
    `openFindInFilesFromControl` in `find-in-files/find-in-files-origin.ts`), straight there with nothing between. Enter inside a
    colour picker closes it the same way, after the hex box has committed what it holds (a value that is not a colour
    keeps it open).
16. **In any dialog, Left and Right move along its buttons.** `Modal` (`common/modal.tsx`) handles them for a button,
    among the enabled buttons sharing its row, wrapping at the ends; a field, list, menu, radio set, tab row or
    `data-tab-group` keeps its own arrows, and a dialog's own `onKeyDown` that prevents them wins. A focused button's
    ring in a dialog stands 2px clear of it (`common/modal.css`): a default button is filled with the highlight
    colour, and a ring on its edge vanished into the fill.
17. **Next Tab and Previous Tab step through the strip in order and wrap at its ends.** The chords
    (Ctrl+Shift+PageDown / PageUp, a recorded exception: VS Code's Ctrl+PageDown / Ctrl+PageUp scroll the console in
    PowerShell on Windows, switch Vim's tabs and scroll Emacs sideways) and the tab menu's
    rows call one function, `stepTab`; the menu steps from the tab it opened on. A step is a tab switch like a
    click, so focus lands on the new tab's chip (rule 3).
18. **A key a shell or editor needs is taken only where neither is reading it.** The find bar's Match case and Whole
    word chords (`Alt+C` / `Alt+W`) are handled by a keydown on the bar itself (`search/find-bar.tsx`), so a shell or
    the editor behind it keeps them. Terminal paste and the pager keys resolve in the terminal's own key handler
    (`terminalKeyCommand` in `search/search-actions.ts`), not the window listener: `Ctrl+Shift+V` in a terminal's find bar
    pastes into the bar, and `PageUp` / `PageDown` scroll only while no program owns the keyboard.
19. **Inside a toast, Tab and the arrows move round its stops and wrap.** The stops are an activatable card, its
    affected list, its own controls, Copy and Dismiss (`noticeStops` in `common/notification.tsx`). Up and Down on the
    list scroll it. Esc returns to where `focus.notice` was pressed. What the keyboard focuses in a toast carries
    `data-keyboard-focus`, and the stylesheet rings that: the chord's focus is script focus, which the browser's
    `:focus-visible` heuristic did not always draw.
20. **A dialog's title bar can be one Tab stop.** `Modal`'s `titleGroup` makes its title actions, (?) and ✕ a
    `data-tab-group` walked with Left and Right; the pickers (Quick Open, the tab list) use it, so Tab goes title bar,
    the picker's header control, then the search box, whose Up and Down move the highlighted result with the caret
    left in the box. The results are never a Tab stop of their own.
21. **While the key binding capture box is listening, no app command runs.** `claimModalKeys()` makes
    `shortcutHeldByModal` hold every key, so the window dispatcher stands aside. A press in progress is dropped when
    the window loses focus, because its keyups go to another window. A conflict stops the listening: the claim is
    released (it is held only while capturing), keys reach the dialog again, and focus goes to **Reassign**, or to
    **Try again** where no reassign is offered.
22. **F2 renames and Delete deletes a project category from its header**, as on a project row. Delete asks one
    confirmation, by key or menu, through the same function as the header menu's Delete Category; the default
    category has no Delete.
23. **Every panel is drawn the same way in each mode, whatever it holds.** A panel has a title bar, a body and a
    status bar where it needs one; its type only fills them. Workspace Mode highlights the whole panel's border. Panel
    Mode boxes the stop Tab is on (title bar, body or status bar), and Panel Body Mode boxes the body, both while the
    panel's border keeps its project colour. The body box is `.panel-box__body[data-section-focus]::after`, set by
    `app-sections.ts` for the body stop and, in Panel Body Mode, for focus the keyboard put anywhere in the content
    (`InputModality.keyboard()`: a key was the last input, so focus the app moves at start draws nothing), and for a
    key pressed in content the pointer put focus in (`onKeyInBody`): that key switches to the keyboard. Only a key
    the content reads counts (`keyActsOnContent` in `common/input-modality.ts`): a lone modifier never does, and a
    function key does only in a terminal, which sends it to its program; elsewhere F1 to F24 are commands or nothing,
    so they switch nothing, in the modality tracker or the body box. No content
    draws a ring round its whole surface (a grid, a PDF, a page, a picture); a whole surface it focuses draws no
    outline; a control inside the content keeps its own ring. All of it is the keyboard's: reached with the pointer,
    only the panel's border shows, wherever the click landed.
24. **Every window gets the same model.** A sub-workspace window mounts `useTabGroups` and `useAppSections` on a root
    carrying `SECTIONS_ROOT`, as the main window does. The Help window is its own: its document mounts `useTabGroups`
    and hands Left and Right to `moveInTabGroup`, so the title bar (`window-controls`) and the toolbar
    (`help-toolbar`) are one Tab stop each. Tab crosses between that document and the guide page in the view, through
    `throng:help:focusGuide` / `throng:help:focusToolbar` and `window.__throngFocusEdge` in `site/assets/site.js`;
    Esc in either closes the window. The page's half is plain browser JS that imports nothing, so it keeps its own
    copy of the model: the site's nav (`header.top nav[aria-label="Site"]`) is one stop walked with Left and Right,
    wrapping, and the guide's page list (`.guide-nav`) is one stop walked with Up and Down (Home, End), stopping at
    its ends, Right opening a reference section and Left closing it; its stop starts on the open page's entry, and a
    section closed over the entry holding it hands it to the section's summary. Enter on a page entry loads that page,
    which starts with nothing focused, so the press sets `window.name` and the new page focuses its own entry (storage
    is not given to every scheme; the window's name survives the navigation). The header and the page list are sticky
    under the page's `scroll-padding-top`, so the browser's own focus scrolled the text up whenever Tab or an arrow
    reached a stop in them: `focusStop` moves focus there with `preventScroll` (the page list scrolls only itself), and
    Tab into either is handled by the script; a stop in the text is still the browser's. The search, while its results
    are drawn (Pagefind's drawer), is a surface of its own: Tab goes round the box, its clear control, the results and
    Load more, wrapping; Esc (or Esc in a box holding text) clears it and focuses the box, so the next Esc closes the
    window; and Load more from the keyboard focuses the first result it added. Esc closes the open results wherever
    focus is in the search, and on the page itself (`body`), where a click in the results on no control leaves it; the
    window closes only on an Esc the page left unprevented, with no results open. Both are the Help window's only (the
    `throng-help:` branch of `site.js`): the website keeps the browser's one stop per link. The Help window also drops
    the website's "Skip to content" link there, since Tab from the toolbar already lands on the page. Its stops must
    be the ones the browser's own Tab visits (a `details` summary yes, a closed section's links, a `visibility:
    hidden` control and a roving group's `tabindex="-1"` members no), and with no stop focused the edge is judged
    from the last place clicked, or Shift+Tab after a click in the text leaves the page where Tab does not.
25. **Every reorder a drag offers has a menu row.** Tabs have Move Left and Move Right; projects (within their
    category) and sub-workspaces have Move Up and Move Down, disabled at the ends. They call the store's own reorder
    (`common/move-in-list.ts` for the order).
26. **A delete from the File Explorer keeps the keyboard in the tree**, on the next row not deleted after the last
    deleted one, else the one before (`explorer/row-after-delete.ts`), when focus was in the tree or was lost.
27. **A grid selects whole rows on Shift+Space and whole columns on Ctrl+Space**, as Excel does, and the keyboard menu
    is then the rows' or columns' menu. A workbook's sheets switch on Ctrl+PageDown / Ctrl+PageUp from the grid or the
    strip; the strip is one roving stop, and every grid menu has a Sheet submenu.
28. **A focused diagram pans on the arrows**, Shift for a larger step, Home back to the middle. **The drawing moves the
    way the arrow points**, as it follows a middle-button drag: Up moves it up the screen. A picture that scrolls (an
    Image or SVG Preview) scrolls the other way to the same end; only its Page Up and Page Down page as a document's do.
    Every drawing's view toolbar has **Centre View (Home)** after Zoom Out, a picture's too, and the button and Home call
    one `centreView`: a picture scrolls to its stage's middle and drops any pan on an axis it fits.
29. **A terminal's text is reachable from the keyboard.** The body menu lists the links in view (Links ▸), one row
    per place they open (`terminal/visible-links.ts`), and a row opens its link through the function the Link menu's
    Open Link calls. `terminal.selectionMode` (Ctrl+Shift+M) is a mark mode in `terminal/selection-mode.ts`: while
    it is on every key is the mode's, and focus leaving ends it. `terminal.copy` (Ctrl+Shift+C) is taken only while
    text is selected, so PSReadLine keeps the key otherwise. Every copy goes through `copy-terminal-text.ts`.
30. **A preview's text takes a caret on Ctrl+Shift+M** (`preview.caretBrowsing`, `preview/caret-browsing.ts`): the body root is
    made editable with every edit refused, so the engine's own caret keys move and select. The Markdown, PDF and HTML
    bodies register their root; a new text preview does the same.
31. **Caret Selection Mode draws one caret, the same in every panel type**: a solid 2px bar in the highlight colour
    (`.caret-bar` in `theme.css`, `common/caret-bar.ts`). It is an element of the panel frame (`data-panel-host`),
    never of the content: a preview's root is editable while the mode is on, so a child there is text the caret could
    enter, and an HTML page's root is in its frame's document, which the theme does not reach. `showCaretBar(owner,
    locate)` places it from the caret's box in the owner's document (offset by the frame for a page) and follows
    `selectionchange`, scroll, resize and focus; it hides while the owner, or for a page the frame, lacks focus, and
    while the caret is outside every clipping ancestor. A preview hands it `selectionCaret(root)` and makes the
    engine's caret transparent (inline `caret-color`, so it reaches the frame's document); a terminal hands it the
    moving cell's edge, leading while the moving end is before the start and trailing after. A new form of the mode
    calls `showCaretBar` and removes it on every way out, the view's teardown included. The editor's own caret is not
    part of the mode and keeps the theme's caret colour.
32. **Caret Selection Mode has a body menu row wherever its chord works.** A preview whose body registers a caret
    (`caretBrowsingOffered`) and a terminal both draw **Enter Caret Selection Mode** in the body menu's Content
    section, showing the bound chord, and it runs the chord's own function (`toggleCaretBrowsing`, the terminal's
    `startSelectionMode`). In a preview a pointer's menu passes its point, and the caret starts at the text there when
    nothing is selected (a page in a frame reads it in the frame's coordinates); the keyboard's menu
    (`isKeyboardMenu()`) passes none, since its point is a stand-in, and the caret starts as the chord starts it. While
    the mode is on (`caretBrowsingOn`, the terminal's `selectionModeOn`), the row reads **Leave Caret Selection Mode**
    and leaves it as Esc does; a right-click's menu shows it, since that press keeps the mode, and in a preview the
    keyboard's menu does too (the terminal's mode takes every key, `menu.open` included). The menu's copy row copies
    the kept selection, with no flyout, as that row shows none anywhere. In a terminal every other row leaves the mode
    in the state it implies (`terminal-content-menu.ts`): Copy copies the marked text and leaves, as the mode's copy
    keys do; Paste, Find and a link leave it, keeping the selection, before they act. While the menu is open its keys
    are its own, and Esc closes it and hands focus back with the mode still on.
33. **The menu key on a button does what a right-click on it does.** A panel title-bar button opens only a menu of its
    own, by either route: Back and Forward list their side of the history (`navigation/history-menu.ts`), and every other
    button opens nothing, never the panel title menu behind it. A folded title bar has no arrows, so its Panel actions menu has **Back History…**
    and **Forward History…** rows.
34. **An arrow spent from the keyboard hands focus to the other one.** A step that reaches the end of the history disables
    the arrow it was pressed on, and a disabled button drops focus to the page. `BackForwardButtons` moves it to the
    other arrow, which is always enabled then. A control that its own action can disable needs the same.

## Adding something the keyboard must reach

1. Decide its section. A new button in an existing header joins that header's `data-tab-group`; a new row of buttons
   or list is a new section, which needs an id in `SECTION_ORDER` at the place it is drawn, and the maintainer's
   agreement on that place.
2. Mark it: `data-tab-group` for a row of buttons, `data-section` for a list (and give the list its own Up/Down
   roving), `data-section-content` for a panel root, `panelChrome('head' | 'status', panelId)` for a panel's header
   or status bar. Buttons get a hover title naming the action (themeable icon
   controls, throng-renderer-ui).
3. Hide what must not be a stop: `tabIndex={-1}` plus `data-tab-skip` for a control reached another way (a tab's ✕).
4. Test at component level first. `tests/component/tab-groups.test.ts` holds a whole-window miniature: extend it for a
   ring change; `section-chords.test.ts` covers the chords through the real `KeybindingsHandler`.
5. Then look at it in the built app (below): focus timing, z-order and clipping only show there.
6. Update the help in the same change: `site/guide/layout.md` "Move around with the keyboard", `docs/key-bindings.md`
   for any new command, this skill when a rule changed, and a manual test group (test-discipline's
   **planning-manual-tests**). A new command also needs its row in the keybinding audit (`node
   scripts/keybinding-audit.mjs` fails until it has one), a `COVERED_IN_COMPONENT` line in
   `tests/shared/window-chords.ts` with the literal key on one line (once it ships a chord: the manifest calls a
   claim for an unbound command stale), and `npx tsc -b packages/core` before the renderer
   sees its id.

## Traps already hit

| Symptom | Cause | Fix |
|---|---|---|
| Tab stuck before a section | Its chosen stop was hidden (`visibility: hidden` ✕) and `focus()` failed silently | `shown()` uses `checkVisibility({visibilityProperty:true})`; `moveSection` checks `activeElement` and moves on |
| No highlight after a mouse click, or on the first Tab after one | The modality tracker heard the key after the window Tab handler moved focus | The tracker listens on the window, registered before the section handler; the handler calls `preventDefault` only, never `stopPropagation` |
| Enter on a tab put focus in its editor | A one-shot "hold" was spent before the editor remounted and restored its caret | `focusHeld()` lasts until focus leaves the chip; self-focusing panels check it |
| New tab, then Enter in its name box, put focus in the new panel's type picker | Releasing the parked-focus hold delivered the new tab's panel request once the box had gone and focus had fallen to the page | The strip shows the new tab with `showTab` before it releases the hold, so the request finds focus placed and is dropped (rule 3). It acts only while the new tab is still the active one: without that check, a file dropped on another tab within the frame was switched back to the new tab |
| New tab, a name, Enter, then New tab again at once: the second name box closed before anything was typed | `showTab` hands focus back to its chip for three frames, and the first tab's chip took it from the second tab's name box, whose blur commits it | `keepOnChip` (`workspace/tab-step.ts`) ends once its tab is no longer the one showing. A focus hand-back that runs over frames checks that its target is still current on each one |
| Two boxes round the Projects header | Side pane's active-pane frame drawn beside the section box | `data-section-walk` hides the frames while the ring is walked |
| White focus rings in a dark theme | Controls with no ring of their own got the browser's | Default ring rule (rule 11) |
| Box ran into Notifications; Notifications' bottom edge missing | Empty-pane filler sized `min-height: 100%` of the pane | Flex only (rule 12) |
| Selected file's fill covered the tree's box | Outline under absolutely positioned rows | `::after` overlay (rule 13) |
| Focus dropped to the page after closing Preferences opened from the cog menu | The opener was captured when the request landed, while the menu item still had focus | Track the last control focused outside menus (rule 7) |
| Enter in a name box pressed the button focus returned to (a second sub-workspace appeared) | The browser delivers the key's press to the newly focused button | `preventDefault` the Enter or Escape that moves focus (rule 6) |
| Arrows "do nothing" in the File Explorer toolbar | One live button among disabled ones | Disable the lot with no project (rule 8) |
| Tab out of a panel's status bar snapped back to its button | The strip's `useFocusTrap` `onKeyDown` handles Tab whether or not the trap is active, and ignores `defaultPrevented` | Wire a trap's `onKeyDown` only while it is active |
| Esc on a dialog opened from a panel's menu left focus nowhere | The dialog opened over the menu item, which was gone when it closed | `Modal` falls back to `settledFocus()` (rule 7) |
| A blank panel's first stop was its guide link, not its type picker | The (?) link now drawn beside the label comes first in the DOM | `data-panel-focus-first` on the picker (rule 4) |
| A new Ctrl+Alt default fired from one layout and not the next | The panel family once matched the typed character | `panelPhysicalKey` (core `chord-capture.ts`): the physical key, unless Ctrl+Alt is AltGr (Windows) and types a character or a dead key there |
| Ctrl+Shift+Alt+I opened DevTools in a dev instance instead of moving to the panel above | The main process's DevTools check tested for Ctrl, Shift and I and ignored the other modifiers | Match a hard-coded main-process chord exactly: every modifier it does not name must be up (`devtools-toggle.ts`) |
| A `Ctrl+Shift+PageDown` binding never fired; the window read it as `Ctrl+PageDown` | The window listener's produced token drops Shift for keys whose character already carries it, and PageUp and PageDown were not on the keep list | `chordCandidates` keeps Shift on any key that types no character it could encode (letters, arrows, F-keys, Enter, PageUp, PageDown); a new chord on another such key goes on the list |
| Enter on a CSV, PDF or drawing's body left the arrows dead and drew no ring; Tab then reached the page's links or the title bar | `enterPanel` asked the preview's registered surface first, its outer body host, and the Tab loop was the whole panel | The content marks its own surface `data-panel-focus-first`; the Panel Body Mode Tab loop is the body |
| Esc in an editor's language or encoding picker, opened from its status bar button, put focus in the editor | The strip handed focus to the editor whenever a picker closed | The strip records what held focus when the picker opened; a Panel Mode status bar button gets it back, anything else the editor (rule 7) |
| Space on a Markdown preview's task box dropped the keyboard to App Mode | Toggling rewrites the source and the re-render replaces the box, so focus fell to the page | `mode-keeper.ts` focuses the box drawn in its place (same tag and `data-task-line`, `id`, test id or label), else keeps the mode in the panel; a rendered control that can be redrawn carries one of those |
| Tab in a PDF stopped at the last link of the pages drawn so far | Pages, and their links, are drawn only near the view | The PDF body handles Tab itself (`pdf-link-tab.ts`): past the last drawn link it reads the next pages' links, draws them and focuses the next one. A virtualised view with tabbable content needs the same |
| In Caret Selection Mode on a PDF in Two Pages, Up and Down swapped between page 1 and page 2 | `caret-lines.ts` took the nearest line by geometry alone, and in a spread the nearest line can be on the page beside the caret's | Lines are grouped by their page (`[data-pdf-page]`, in page number order), each page's in its text order: Up and Down keep to the caret's page, then go to the next page's first line or the previous page's last, keeping their place across from the page's left edge. Past the last page drawn, the next page is scrolled into view and the caret waits for its text. Any positioned text laid out in pages needs the same grouping |
| A drag or Caret Selection Mode selected nothing in a PDF zoomed below 50% | A page's text layer is laid out only at 50% and above, so scrolling a long PDF at a small zoom stays cheap, and a page below it had no text to select | Below 50% the page the pointer comes over lays its text out, and every painted page does while Caret Selection Mode is on (`layTextFor` in `pdf-body.tsx`). A threshold that skips content the reader can still act on needs the same on-demand path |
| Preferences component tests took seconds each and timed out on macOS runners | `useTabGroups` on the whole window re-normalised every group on every DOM change, each asking the whole root for every button below any holder | The observer acts only on a mutation inside, of, or holding a `data-tab-group`; members are asked of each holder. Keep any new whole-window observer as narrow |
| An editor beside its preview held a second copy of the file (renderer memory doubled) | `settled-focus.ts` kept its last eight focused elements strongly, and an editor's replaced text kept its whole old view alive | Hold remembered elements as `WeakRef`s and drop any that left the document. Any new focus memory does the same |
| Blank Panel's Confirm unclickable in a narrow split, covered by the neighbouring panel | A right-aligned (`flex-end`) button row that overflows spills at its start, and Confirm now comes first | The row wraps (`flex-wrap: wrap; justify-content: safe flex-end`); reordering buttons in a right-aligned row needs the same |
| A toolbar drawn only after its content loads would miss its group's observer | `useTabGroups` attaches its observer and `focusin` listener once, on mount, so a ref still `null` then (the PDF toolbar waits for the document) never gets them: a click or a disabled change would not move the stop | Put the group in a component of its own that mounts with the toolbar (`PdfViewToolbar`) |
| `useTabGroups` on a toolbar left every button a Tab stop | `normaliseTabGroups` and `membersOf` asked only the root's descendants, and the ref was on the group element itself | Both count the root as a holder when it carries `data-tab-group` (`holdersIn`) |
| A stylesheet guard matched the wrong rule | `indexOf('.x::after {')` also matches a longer selector ending in it | Anchor the lookup at a line start |
| Typing a capital in the file tree made a folder, and a lone Shift broke type-ahead | react-arborist runs its own search on every key, Shift named as "Shift", case-sensitive, and binds some letters | The tree's keydown capture runs throng's type-ahead (`explorer/tree-type-ahead.ts`): named keys ignored, case folded, 600 ms reset; printable keys never reach react-arborist |
| A shell lost a line-editor key to a terminal default (Ctrl+Home/Ctrl+End deleted input in PowerShell and cmd) | The reserved and shadowable tiers list only the Ctrl-letter aliases | `packages/core/tests/unit/terminal-line-editor-keys.test.ts` holds each hosted shell's bindings; a terminal-live default on one fails unless accepted there with its reason |
| Binding Ctrl+Shift+Alt+Y opened the Resource Monitor, then the capture box waited for keys already released | The capture box's claim switched the modal guard off, and the dispatcher's capture listener runs first; the Resource Monitor took focus and the keyups | The claim holds every key (rule 21); blur drops the press |
| The capture box showed `Ctrl+Shift+Alt+ShiftLeft` while the modifiers were held | Under Ctrl+Shift+Alt the capture reads the physical key, which for a modifier's own keydown is its code | Preview held modifiers from `e.key` |
| Preferences as a panel: its title bar covered the top of the keyboard ring | The focused root's outline paints under the positioned title bar | An `::after` ring stacked above the bar (rule 13) |
| Ctrl+Shift+Alt+V focused a toast with no ring | Script focus, which `:focus-visible` did not match | The `data-keyboard-focus` mark (rule 19) |
| A panel move from Panel Body Mode left a grid, PDF, HTML, SVG, image or diagram preview ringed under its content, though Enter had drawn it on top | The move focused the panel's registered surface (a preview's outer body host, ringed by an outline) where Enter focuses the content's `data-panel-focus-first` surface | The move enters through `enterPanel`, the function Enter calls |
| A click into a panel's content, then Enter, left the body unboxed though the keys acted on it | The box was drawn only on `focusin`, and a key pressed where focus already is moves nothing | `app-sections.ts` also draws it on a keydown in the content (`onKeyInBody`), after the modality tracker has said "keyboard". An HTML preview's page keeps its arrows and paging, so they never reach the window as keydowns: `frame-input.ts` sends every key in the page to the window as `FRAME_KEY`, which both hear |
| F7, or any function key, pressed after a click in a panel's content drew the Panel Body Mode box, as though the keyboard had entered the body | `onKeyInBody` and the modality tracker took every key as the keyboard in use, a lone modifier and an unbound F-key included | `keyActsOnContent` (`common/input-modality.ts`) passes over a lone modifier, and a function key outside a terminal; `FRAME_KEY` carries the page's key so an HTML page is judged the same way |
| A click in an HTML preview's page left the keyboard ring drawn | The page is the frame's own document, so the press never reached the root's `pointerdown` listener | `frame-input.ts` replays every press in the page as a `pointerdown` on the frame element; any other same-origin frame needs the same |
| A test's synthetic chord, fired with `window.dispatchEvent`, never reached the capture box | At the window every listener runs in the order it was added, capture or not, so the modal guard heard and stopped the keydown first | Dispatch a synthetic key on `document.activeElement`, where a real key starts |
| Clicking a panel's ✕ with the File Explorer focused moved the File Explorer to another file | The press bubbled to the panel frame's `pointerdown`, which made the panel active and claimed the workspace, and the button took focus; the close then left a neighbour active, which Follow active file revealed | The ✕ carries `data-panel-close`, which the frame's `pointerdown` passes by, and prevents its `mousedown`; closing the active panel while another pane is active gives the follow a one-change pass (`explorer/follow-pass.ts`). A click on a control that should not move focus does the same |
| Tab out of the key binding capture box did nothing after a conflict | The claim was still held, and `stopHeldShortcut` prevented every key | Hold the claim only while capturing (rule 21) |
| A component test of a control hidden by layout passed in jsdom but not in the app | jsdom has no layout: `offsetParent` is null for everything, so a visibility check on it rejects every element there and passes nothing in the app | Test visibility with `checkVisibility` or a class, never `offsetParent` |
| A submenu leaf that opened another menu opened nothing | The context menu runs the leaf's `onClick` and then closes, which took the new menu with it | Open the second menu on the next tick (`setTimeout(…, 0)`) |
| Caret browsing lost the reader's selection | Focusing the root moved the selection | Take the range inside the root before focusing, and put it back after |
| An empty Tab stop between the Help toolbar and the guide's logo | The guide's "Skip to content" link took focus under the sticky header (`z-index` 1 against the header's 10) | `.skip:focus` stacks above the header in `site/assets/site.css`; measure a stop with `elementFromPoint` at its centre |
| An empty Tab stop between the guide's search box and Features | Pagefind hides its clear control with `opacity: 0` alone, so the browser still tabs to it | `visibility: hidden` on `.pagefind-ui__suppressed`; a control hidden by opacity needs the same |
| Shift+Tab in the guide jumped to the Help toolbar from a section's summary, or after a click in the text | `site.js` listed its stops without `summary` (and with a closed section's links), and read "not in the list" as the first stop | The stop list matches the browser's Tab; an element not in it is placed by document position (rule 24) |
| A Help toolbar button showed no hover title | The title tooltip is drawn in the window's own document below the pointer, where main lays the guide's view over it | The Help document calls `setPopoverVisibleBottom` with the toolbar's bottom, so the tooltip opens above. Any window that lays a view over its own page needs the same |
| Shift+F10 in a terminal typed `;2~` at the bash prompt, though Chromium's own menu then opened | `menu.open` was left panel-scoped, so a focused field (xterm's textarea is one) silenced the window's dispatch and xterm wrote `CSI 21;2~` to the pty | `menu.open` is a window command in `isPanelScoped` and in the terminal's `ALWAYS_OURS` (`search/search-actions.ts`). A window command a terminal must never see goes on both |
| A middle-button drag on a diagram showed its panel active, but Ctrl+wheel zoomed the panel pressed before | The frame's `pointerdown` set the active panel only; the diagram's pan prevents its middle press, which in Chromium moves no focus, and the zoom follows DOM focus | The frame's `pointerdown` calls `focusPanelOnPress` (`workspace/press-focus.ts`): any button, and a prevented press, puts focus on the focusable element pressed, else the panel's surface, and focus a press sent to the page is moved in after the browser's own. The ✕ (`data-panel-close`) still skips it |
| Enter on a panel's ✕ (or the destroy chord) left focus on the page once the panel closed | The ✕ went with its panel, and the panel-focus sync moves focus only on a tab switch | `destroyPanel` notes whether focus was in the panel before any prompt, and `focusActiveFrameAfterClose` (`workspace/panel-focus.ts`) selects the frame left active once the closed one has gone, unless focus has moved somewhere else |
| Enter on the Help search's Load more focused the last result it added, not the first | Pagefind draws the added results as empty placeholders and fills each in as its data arrives, last first, and the script focused the first new link to appear; a result also holds a link per heading, so counting links was wrong too | `site.js` counts results (`.pagefind-ui__results > .pagefind-ui__result`) before the press and waits until the first added result holds its link. Anything that waits on Pagefind's results waits for the item it wants, not the next mutation |
| After a mouse click in the Help search's results, Esc closed the Help window instead of the results | A click on no control puts focus on `body`, outside `#search`, so the search's own keydown never heard the Esc and the page's close handler did | A window capture listener in `site.js` closes the open results for an Esc aimed at `body` and prevents it; the close handler skips a prevented Esc |
| Enter on an inline diagram's Focus Mode button dropped focus as it entered Focus Mode, and the button refocused in the layer was not its toolbar's Tab stop | The toolbar is drawn again in the maximise layer's portal, so the focused button unmounted and the drawing took focus on arrival; `useTabGroups` kept its `focusin` listener on the first toolbar element, so the new one never marked the focused button current | The button calls `refocusAndHold` when pressed from the keyboard and skips the arrival focus; `useTabGroups` re-binds whenever its ref holds a new element. A hook watching a ref's element follows it after every render |
| A forwarded scroll chord left a stray letter in bash (`Hnode`) | Under the kitty protocol `Ctrl+Shift+Home` reaches readline as `\e[1;6H`, which it does not bind, and it inserts the final byte | A test that presses one to read state clears the byte after (Backspace off macOS) |
| A sub-workspace window had no section ring: the title bar's arrows, the tab strip and Esc out of a panel did nothing | `useAppSections` binds to the element its ref holds when it mounts (`useTabGroups` did too, then), and both were mounted above `PanelStateGate`, which draws nothing until the panel state is handed over | The root and both hooks live in one component inside the gate (`SubWorkspaceRoot`). A window root that renders late mounts its keyboard hooks with it |
| A second Ctrl+Shift+M left a Markdown or PDF preview's caret on, and every preview chord was dead while it was on; the HTML page's worked | The caret makes the root `contenteditable`, and `transientInputFocused` (`keybindings/scope.ts`) read any editable focus as a text box, which withholds every panel-scoped command. The page's caret is in its frame, so the window's focus is the frame element, not editable | An editable element inside a `data-caret-selection` mark is the document, not a text box. jsdom has no `isContentEditable`, so a component test of anything editable defines the engine's getter for itself, or the guard never sees it |
| In a PDF's Caret Selection Mode the caret vanished at every line's end, Right took two presses to reach the next line, and Up and Down never reached another line's text | PDF.js draws a page's text as one absolutely positioned span per run with a positioned `<br>` between; the engine's caret keys stopped in the layer between span and `<br>`, a place with no box, and Up and Down only stepped between such places | `preview/caret-lines.ts` takes Left and Right at a run's edge and Up and Down while the caret is in positioned text, moving by the runs' boxes (Shift extending); text laid out in lines is left to the engine. A probe's screenshot never shows a caret, a plain editable box's included: measure the caret's range rects instead |
| In an HTML preview's Caret Selection Mode the caret keys moved nothing after a menu closed (a right-click's or the keyboard's), though the mode and the selection were kept | The menu took focus from the page's root, and closing it focused the frame element, which gives the frame's window focus but no element in it (`activeElement` reads `body` either way) | `caretBrowse` focuses the root again, its selection and direction kept, on the frame element's `focus` (`focusKeeping` in `preview/caret-browsing.ts`). Anything editable inside a frame needs the same |
| A terminal's Select Text stayed on when focus left the terminal, though the code ended it on blur | The textarea's `blur` listener was added before `term.open` had made the textarea, so `term.textarea?.` added nothing | Attach it after `term.open`. Anything listening on xterm's textarea or element is attached after `open` |
| In Caret Selection Mode the caret was a 1px line in the theme's caret colour, lost on a PDF page, and a terminal's Select Text showed only a selected cell | The mode used the engine's caret (`caret-color` sets only its colour, and `caret-shape` only a shape: `bar`, `block` or `underscore`, never a width) and xterm's selection | A drawn bar (rule 31). A probe's screenshot shows it, where the engine's caret never painted: read `.caret-bar:not([hidden])`'s box |
| A left-click on Back left its open history list on screen | The arrows stop their `pointerdown` (the header is the drag handle), and an open menu closes on a `pointerdown` it hears at the window | The arrows' click calls `closeMenu()`. A button that stops its press and can have a menu open over it needs the same |

## Seeing it in the built app

Component tests cannot show focus timing across a remount, paint order or clipping. For those, write a throwaway
probe `packages/ui/tests/e2e/zz-<name>.e2e.ts` (tagged `@extended @window`, never committed), run `npm run build`,
then `THRONG_E2E_RETRIES=0 npx playwright test <probe> --workers=1`, and log `document.activeElement`, the marked
elements' rects against their pane, computed `outline` colours, or `elementsFromPoint` at an edge. Screenshot a clip
to look at it. Seed a theme through a `settings.json` in `THRONG_CONFIG_ROOT`
(`{"appearance":{"theme":"Debian"}}`). Delete the probe and its `test-results/zz-*` before committing: the E2E budget,
tag and sleep ledgers fail on it. Running and cleanup rules are **throng-testing**'s.
