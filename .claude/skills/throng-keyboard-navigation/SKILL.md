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
| The section ring, its stops, the highlight, the window Tab handler | `common/app-sections.ts` |
| Roving groups: one Tab stop per header/toolbar/strip, arrows inside | `common/tab-groups.ts` |
| Panel frame: Enter into a panel, frame-to-frame moves | `workspace/panel-frame.ts` |
| Enter on a tab keeps focus on its chip | `workspace/focus-hold.ts` |
| Keyboard vs pointer modality | `common/input-modality.ts` |
| Tab inside a panel's content wraps within the panel | `common/panel-tab-stop.ts` (`keepTabInPanel`) |
| Hover popups paused while the keyboard moves | `common/hover-popup.ts` |
| Section chords, `focus.left` … `focus.down` | `keybindings/window-dispatcher.tsx`; ids in `@throng/core` `config/keybindings.ts` |
| Highlight and ring CSS | `theme.css` (section box, default ring), `panes/panes.css` (side-pane frames) |

## The model

The main window is a **ring of sections**, walked by Tab and Shift+Tab and wrapping at both ends. The order is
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
  never collapses, so the keys do nothing there.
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
   out. The control is held by `holdFocus` (`workspace/focus-hold.ts`) until focus leaves it; anything that focuses
   itself as a panel mounts (the panel-focus sync in `app.tsx`, the editor's caret restore, the terminal's attach)
   checks `focusHeld()` first. A control its own action redraws elsewhere uses `refocusAndHold(testId)`, which
   finds the new element over the next frames. A mouse click on a tab still sends focus into its panel (#144), so its
   caret is live. A tab chosen in the tab list, opened from the keyboard on Show all tabs, leaves focus on that button:
   the list's modal still makes the window inert when the switch lands, so the hold starts before the button can take
   focus, with `reserveFocus(el)`.
   - A choice that takes focus somewhere on purpose (a file chosen in Quick Open opens its panel) never shows the
     opener focused on the way: the picker gets a `returnFocus` that does nothing after a choice, and the choice calls
     `cancelReturnFocus()` so a toolbar control waiting in `returnFocusWhenDone` steps aside. Dismissed, focus goes
     back to the opener as before.
4. **The workspace body's stop is the active panel's frame.** On the frame the arrow keys alone do nothing; the
   Ctrl+Shift+Alt arrows (`focus.left` … `focus.down`) move to the neighbouring frame; Enter moves to panel level
   (below); Tab and Shift+Tab move on round the ring. A file opened with Enter (the File Explorer, Quick
   Open) lands there too, not in the content: the opener calls `preferPanelFrameFocus()` (`workspace/panel-focus.ts`),
   and the next panel focus request, or `claimPanelFrameFocus()` after an open that asks for none, selects the frame
   and holds it while the panel mounts. The preference lapses after a few seconds or on a pointer press.
   - Shift+F10 in the File Explorer opens the menu of the row DOM focus is on (`explorer/tree-menu-target.ts`):
     after a menu closes, react-arborist no longer marks the row it returns to as focused.
   - **A panel has two keyboard levels** (`common/panel-chrome.ts`). *App level*: the frame is one stop, the whole
     panel drawn selected, and Tab moves on to the next section. *Panel level*: Enter on the frame lands on the body
     stop; the header, body and status bar are stops, each drawn as its own box, and Tab and Shift+Tab cycle them
     without leaving the panel. Left and Right move along the header's and status bar's buttons, wrapping inside them.
     Enter on the body goes into the content (`enterPanel`, searching the body only). Select panel
     (Ctrl+Shift+Alt+Z) steps out one level: content → body stop → frame.
   - Mark a header or status bar with `panelChrome(part, panelId)` (a `data-tab-group` plus the chrome marker) and
     the body with `panelBody(panelId)`. The body is no tab group (its buttons are the content's) and takes a
     tabindex only while it holds focus as a stop, so a click in the content never lands on it. Its box is an
     overlay that stops above a status bar drawn inside it. Stops are found by panel id, because Focus Mode lifts the
     status bar out of its panel. The section chords step on from the frame when focus is on a panel-level stop.
   - A panel's own form names its first stop with `data-panel-focus-first` when DOM order would put something else
     first (the blank form's type picker sits after its guide link). In that form Enter in a text box or on a
     checkbox moves to the next control.
5. **Leaving a panel's content uses the section chords**: `focus.nextSection` Ctrl+Shift+Alt+S and
   `focus.previousSection` Ctrl+Shift+Alt+A (macOS Shift+Alt+Cmd), window family, matched on the physical key. They
   were chosen because no panel uses them; any new panel binding must leave them alone. `focus.panel`
   Ctrl+Shift+Alt+Z steps out one level: from the content to the body stop, from panel level to the frame, and from
   outside a panel to the active panel's frame. The same rule holds for it.
6. **A toggle from the keyboard lands focus on the control that undoes it.** Enter or Space on a side pane's Hide or
   Show, or the toggle chord, focuses `pane-show-<side>` or `pane-hide-<side>` once the pane has changed
   (`panes/use-focus-pane-toggle.ts`); a mouse click leaves focus where it was. A panel's minimise button is one
   element in both states, so focus stays on it. Anything else that removes the focused control must likewise hand
   focus on, never drop it to the window:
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
7. **A surface opened from a control hands focus back to it when it closes.** Preferences closes on Esc, as a panel in
   the main window and as a window of its own, and focus returns to the control that opened it, drawn as keyboard
   focus with its section highlighted. Opened from a menu item, that is the menu's button: track the last control
   focused outside menus and the surface itself, not the element focused when the request lands, which may be the
   menu item about to vanish. In its own window nothing need hold focus, so Esc is heard on the window, not a root
   element's handler. Any new dialog, panel or window opened from a control follows the same rule. `Modal` does it
   for every dialog: it returns to what held focus when it opened, and when that is gone (a menu item) or will not
   take focus, to `settledFocus()` (`common/settled-focus.ts`), the last control focused outside a menu or dialog.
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
   `tests/shared/window-chords.ts` with the literal key on one line, and `npx tsc -b packages/core` before the renderer
   sees its id.

## Traps already hit

| Symptom | Cause | Fix |
|---|---|---|
| Tab stuck before a section | Its chosen stop was hidden (`visibility: hidden` ✕) and `focus()` failed silently | `shown()` uses `checkVisibility({visibilityProperty:true})`; `moveSection` checks `activeElement` and moves on |
| No highlight after a mouse click, or on the first Tab after one | The modality tracker heard the key after the window Tab handler moved focus | The tracker listens on the window, registered before the section handler; the handler calls `preventDefault` only, never `stopPropagation` |
| Enter on a tab put focus in its editor | A one-shot "hold" was spent before the editor remounted and restored its caret | `focusHeld()` lasts until focus leaves the chip; self-focusing panels check it |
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
| A stylesheet guard matched the wrong rule | `indexOf('.x::after {')` also matches a longer selector ending in it | Anchor the lookup at a line start |

## Seeing it in the built app

Component tests cannot show focus timing across a remount, paint order or clipping. For those, write a throwaway
probe `packages/ui/tests/e2e/zz-<name>.e2e.ts` (tagged `@extended @window`, never committed), run `npm run build`,
then `THRONG_E2E_RETRIES=0 npx playwright test <probe> --workers=1`, and log `document.activeElement`, the marked
elements' rects against their pane, computed `outline` colours, or `elementsFromPoint` at an edge. Screenshot a clip
to look at it. Seed a theme through a `settings.json` in `THRONG_CONFIG_ROOT`
(`{"appearance":{"theme":"Debian"}}`). Delete the probe and its `test-results/zz-*` before committing: the E2E budget,
tag and sleep ledgers fail on it. Running and cleanup rules are **throng-testing**'s.
