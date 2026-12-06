# Feature Specification: Keyboard review

**Feature Branch**: `feature/S083-I442-keyboard-review`

**Created**: 2026-11-30

**Status**: Phases 0 and 1 built (PRs #796, #797); Phase 2a built, in hand testing (PR #802); Phases 2b and 3
decisions approved, not started; Phases 4 and 5 not started

**Input**: User description: "Issue #442, Keyboard review: audit every default key binding (command, scope, chord,
menu equivalent), resolve conflicts/shadowing, one modifier scheme per spec 046's chord families, layout matrix
(US, UK, German, AZERTY, Swiss-German, Nordic, Czech) plus compact/laptop keyboards, VS Code-first convention
divergences recorded as decisions, and a keyboard route between every important surface. Spec number 083, branch
feature/S083-I442-keyboard-review. The maintainer must hand-test every shortcut created, changed or removed."

Issue [#442](https://github.com/Bidthedog/throng/issues/442) holds the intent and acceptance criteria. It blocks
v1.0.0 under the 2026-11-23 freeze, so this spec reviews, corrects and verifies what ships, and adds no feature.

The work runs as a **phase per scope**. This file stays short: it holds the phase list, the rules every phase
follows, and the decisions as they are approved. The scope model lives in [scope-model.md](./scope-model.md). Each
phase's detail lives in its own folder, `phases/NN-<name>/`, created when that phase starts.

## Clarifications

### Session 2026-11-30

- Q: Which editors set the conventions? → A: VS Code, Visual Studio and ReSharper together, VS Code first
  ([scope-model.md](./scope-model.md), *Conventions*).
- Q: How are chords organised? → A: Four scopes (app, pane, panel, content), one chord convention each, fewer
  modifiers as the scope narrows, with recorded exceptions. The modifiers come from what ships today by the route
  of least resistance; scopes may share a family. The proposal is in [scope-model.md](./scope-model.md).
- Q: How does the work land? → A: One PR per phase, each merged to master with its own pipeline run.
- Q: How does the maintainer take part? → A: Scope by scope. Phase 0 settles the scope model; each later phase
  drills into one scope, breaks down further as the scope grows more granular, and carries its own manual test plan.
  No single large test plan, and no question-by-question review.

### Session 2026-12-03

- Q: Is the scope model approved? → A: Yes, as written in [scope-model.md](./scope-model.md): three families (window,
  panel, content) over four scopes, no moves to fit the model, and the Linux desktop guard. Phase 0 starts.
- Q: Is the Principle IV amendment (constitution 9.2.0) approved? → A: Yes ("the principle is fine").
- Q: Are the Phase 1 decisions approved? → A: Yes, all four rows of
  [phases/01-app/decisions.md](./phases/01-app/decisions.md).

### Session 2026-12-04

- Q: Are the Phase 2a decisions approved? → A: Yes, as written in
  [phases/02a-side-panes/decisions.md](./phases/02a-side-panes/decisions.md): no chord changes, and the five routes.
- Q: Find in Files is the active panel once opened, so `Ctrl+Shift+Alt+N` cannot take focus back out. What is its
  way back? → A: Escape in its inputs returns to the panel it was opened from (FR-018). Find in Files is just
  another panel, so the `Ctrl+Shift+Alt` panel moves (Phase 2b) reach it too.
- Q: How should Tab move? → A: Only inside the current panel or pane, wrapping at the ends. The side panes are the
  exception: the project list runs on into the sub-workspaces and back to the top (FR-017).
- Q: Should tooltips show while moving through the project list by keyboard? → A: No, by keyboard or any other
  method (FR-019).
- Q: How does the keyboard reach the sub-workspaces? → A: After the panel's action buttons, Tab moves to the list,
  and the arrow keys move between sub-workspaces with the project list's highlight (FR-020).
- Q: Shift+Tab from Find in Files' search box, and Tab after Minimise Notifications, land on an empty-looking stop. What
  should they reach? → A: The next real control: the panel's X, or the next control in the pane (FR-021).
- Q: Should a marked project or category header open its attention popover when the keyboard reaches it? → A: No.
  No popover shows in keyboard mode (FR-022).
- Q: What should a right-click on a sub-workspace offer? → A: Not Minimise, which the header's button does; the
  sub-workspace's own actions: Open, Rename, Change Colour and Destroy (FR-023).
- Q: How does the keyboard reach a project's or sub-workspace's own buttons? → A: Left and Right move between them
  once the row is focused, Up and Down stay between rows, and the buttons show as soon as the row is focused (FR-024).
- Q: What should Escape do while a colour picker is open? → A: Close it, everywhere in the app (FR-025).
- Q: What should Enter do on a File Explorer toolbar button reached by Tab? → A: Press that button, acting on the
  selection as a click does, never open the tree's focused file (FR-026).
- Q: Dismiss all is skipped by Tab with no notifications. Should it look unavailable too? → A: Yes, greyed out
  (FR-027).
- Q: How does the keyboard move through notifications? → A: Tab goes from notification to notification; Left and
  Right select a notification's actions (FR-028).
- Q: In what order does Tab reach the top of the File Explorer? → A: Project settings, then the pane's Hide control,
  then the toolbar (FR-029).
- Q: Should each side pane header be its own Tab stop? → A: Yes: Projects', Sub-workspaces', File Explorer's and
  Notifications' buttons are one stop each, walked with Left and Right; Tab goes on to the list below (FR-030).
- Q: Only File Explorer's bin turns red on hover. Should every delete, remove and destroy control? → A: Yes, buttons
  and context-menu rows alike, in the same colour (FR-031).
- Q: How does a pane header show that the keyboard is in it? → A: Its border takes the highlight colour; a header is
  a selected element of its own, as a focused row is (FR-032).
- Q: Should File Explorer's header and toolbar be one Tab group? → A: No, two. And Ctrl+Shift+Alt+M with no project
  open must draw no stray line under the toolbar (FR-033).
- Q: A tab's ✕ lost its danger hover once the tab popover appeared; which hover wins on the ✕? → A: On the ✕, only
  its own "Destroy Tab" title and the danger colour; on the rest of the tab, only the tab popover (FR-034).
- Q: How does an empty pane say so? → A: One message per pane, centred across and down it, ending in an inline (?)
  to that pane's guide section (FR-035).
- Q: How does the Notifications panel reach its settings? → A: A cog, left of its other buttons, opening Preferences at
  Settings → Notifications, unfolded, its heading at the top of the view (FR-036).
- Q: What does Tab do across the window? → A: It walks the window's sections in one fixed ring, each highlighted on
  its own; arrows move inside a section; nothing takes focus from a section until Enter or an arrow (FR-037).
- Q: How does Tab leave a terminal or an editor, which use Tab themselves? → A: The Workspace body's stop is the
  active panel's frame and Enter goes in. A window chord that no panel uses, Ctrl+Shift+Alt+S (next) and
  Ctrl+Shift+Alt+A (previous), moves on from anywhere. On the frame, the arrow keys alone do nothing; only the
  Ctrl+Shift+Alt arrows move between panels (FR-037).

## Phases

| Phase | Scope | Holds | Status |
|---|---|---|---|
| 0 | Scope model | Scope definitions, conventions, exceptions, constitution amendment draft, the audit generator and the layout-matrix harness | Amendment approved; PR #796 |
| 1 | App | 12 commands: window zoom, full screen, Resource Monitor, Help, Settings, project cycling, notices | Built; PR #797 |
| 2a | Pane: side panes | Projects, File Explorer, workspace focus and toggles; Find in Files; Quick Open | Built; PR #802, in hand testing |
| 2b | Pane: centre | Tabs, panel-to-panel moves (`focus.left`, `focus.right`, `focus.up`, `focus.down`), marked panels, close, split, maximise | Decisions approved, with Phase 3; not started |
| 3 | Panel | Flag, panel zoom, panel menu | Decisions approved, with Phase 2b; not started |
| 4a | Content: terminal | Scrolling, redraw, copy/paste, find; reserved-key check against every shell | Not started |
| 4b | Content: editor | Save family, editing, selection, go to, word wrap, outlining, the editor's built-in keys | Not started |
| 4c | Content: previews | Markdown, CSV grid, Mermaid, PDF, print, follow link | Not started |
| 4d | Content: File Explorer and Projects list | File operations, tree keys | Not started |
| 4e | Content: find bars, notices, menus, dialogs, Preferences | Transient surfaces and the way back out | Not started |
| 5 | Close-out | Route table end to end, docs and user guide, follow-up issues, full pipeline | Not started |

A phase that grows past roughly 15 commands or 25 manual test rows splits again before it starts.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Approve the scope model before anything moves (Priority: P1)

The maintainer reads one page, [scope-model.md](./scope-model.md), and approves or amends the four scopes, their
modifiers, the convention order and the allowed exceptions.

**Why this priority**: Every later phase applies this page. Changing it mid-way would re-open finished phases.

**Independent Test**: The page exists, every registered command falls into exactly one scope, and the approval is
recorded under Clarifications.

**Acceptance Scenarios**:

1. **Given** the scope model is unapproved, **When** a phase would change a default, **Then** the phase waits.
2. **Given** the audit generator runs, **When** a registered command has no scope, **Then** the drift test fails.

---

### User Story 2 - One scope's bindings, reviewed and settled (Priority: P1)

For one scope at a time, the maintainer reads a short decisions file listing only the rows that change or break the
model, approves it, and gets those changes implemented and tested on Windows, Linux and macOS.

**Why this priority**: This is the unit of work. Each phase leaves its scope consistent, tested and documented.

**Independent Test**: The phase's decisions file matches the shipped defaults for its scope, its automated tests
pass on all three platforms, and its manual test plan is signed off.

**Acceptance Scenarios**:

1. **Given** a phase starts, **When** its decisions file is written, **Then** it lists only changed, flagged or
   exception rows; unchanged rows that fit the model appear in the generated audit table, not in the file.
2. **Given** the maintainer approves the decisions, **When** the changes land, **Then** tests prove each chord
   resolves on all ten reference layouts, collides with nothing, and steals nothing a shell or editor needs.
3. **Given** a decision moves a default, **When** a user had rebound that command, **Then** their binding stays.

---

### User Story 3 - The maintainer hand-tests one scope at a time (Priority: P1)

Each phase ends with a manual test plan covering only the bindings and routes that phase created, changed or
removed. The maintainer presses each on their own keyboard and signs each row off.

**Why this priority**: Simulated key events cannot prove what a real keyboard, desktop or input method does, and a
plan sized to one scope gets read.

**Independent Test**: A check compares each phase's plan with the before/after difference of that scope's
defaults and fails on any missing or extra row.

**Acceptance Scenarios**:

1. **Given** a phase changes a default, **When** its plan is generated, **Then** it holds a row for the old chord
   and a row for the new one, each with the starting focus, the keys and the expected result.
2. **Given** an unsigned row, **When** the phase is proposed for merge, **Then** it is not done.

---

### User Story 4 - Every surface reachable from the keyboard (Priority: P2)

A keyboard-only user moves between the project list, File Explorer, Find in Files, the centre pane's tabs and
panels, a panel's editor or terminal content, find bars, notices, menus, dialogs and Preferences, and gets back.

**Why this priority**: Phases 2 to 4 each add their scope's routes; Phase 5 proves the whole table end to end.

**Independent Test**: For each route in the table, a test starts focus on the source, presses the keys and asserts
focus lands on the target, then presses the way back.

**Acceptance Scenarios**:

1. **Given** focus in a terminal or editor, **When** the user presses a route out, **Then** the shell or editor
   does not receive the chord.
2. **Given** a transient surface, **When** the user presses Escape, **Then** focus returns to where it came from.

### Edge Cases

- A new default collides with a chord the user bound: the upgrade leaves that row alone and the user keeps theirs.
- A chord is free on Windows but the Linux desktop or macOS takes it: that platform gets a recorded alternative.
- An AltGr character or a dead key is mid-composition: the character is typed and no command fires.
- A two-stroke chord's second key does not exist on a layout: the phase records an alternative.
- A command reached only through a context menu: the menu opens from the keyboard.

## Requirements *(mandatory)*

### Functional Requirements

**Phase 0**

- **FR-001**: Every registered command MUST belong to exactly one scope in [scope-model.md](./scope-model.md), and a
  test MUST fail when one does not.
- **FR-002**: An audit table of every command (scope, chord per platform, menu route, VS Code equivalent, flags)
  MUST be generated from the shipped defaults, and a test MUST fail when the table and the defaults disagree.
- **FR-003**: A layout-matrix test MUST resolve every default on every platform against the ten reference layouts
  (the issue's seven, US, UK, German, AZERTY, Swiss-German, Nordic and Czech, plus the AltGr check's Spanish,
  Italian and Polish), failing any default that is keypad-only or unreachable there and not on its recorded gap
  list. The list only shrinks.
- **FR-004**: No phase MUST change a default before the maintainer approves the scope model, recorded under
  Clarifications.
- **FR-005**: The Principle IV amendment (the three tiers restated as chord families over four scopes) MUST land
  in Phase 0's PR, as a constitution change with its version bump argued.

**Every phase from 1 on**

- **FR-006**: A phase MUST write `phases/NN-<name>/decisions.md` listing only the rows it changes, flags or keeps
  as exceptions, each with the spec and FR that introduced the old chord, stated as a supersession.
- **FR-007**: No phase MUST change a default before the maintainer approves its decisions file.
- **FR-008**: Every changed default MUST reach saved configurations through the shipped-defaults generator and its
  version upgrade, leaving user-set bindings untouched, and MUST stay rebindable with its menu item intact.
- **FR-009**: Every changed default MUST keep the layout, collision, terminal-tier and compact-keyboard guards in
  [scope-model.md](./scope-model.md) green on Windows, Linux and macOS.
- **FR-010**: A phase MUST add the keyboard routes its scope owns to the route table, with a test per route at the
  lowest layer that can observe the focus move.
- **FR-011**: A phase MUST write `phases/NN-<name>/manual-tests.md` covering exactly the bindings and routes it
  created, changed or removed, and a check MUST fail when the plan and the defaults difference disagree.
- **FR-012**: A phase is done only when the maintainer has signed off every row of its manual test plan.
- **FR-013**: A phase MUST update the key bindings docs, the user guide and the in-app help for every binding it
  changes.
- **FR-014**: Every finding a phase does not fix MUST become a filed issue linked from its decisions file.
  Findings for #26, #148 or #170 go to those issues.

**Phase 5**

- **FR-015**: Every surface in the route table MUST reach every other by keyboard alone, and back.
- **FR-016**: No default MUST depend on a numpad key, the Menu key or a dedicated navigation key without an
  alternative a compact or laptop keyboard types.

**Phase 2a**

- **FR-017**: Tab and Shift+Tab MUST stay inside the panel or side pane that holds focus, wrapping from its last
  control to its first and back. A side pane is one loop across its sections: past the last sub-workspace, Tab
  returns to the top of the project list. A surface that handles Tab itself (an editor indenting, a terminal, the
  CSV grid) keeps it. Moving between panels and panes is the `focus.*` chords' job. *(Supersedes 044 FR-096b's
  "past the last link, focus leaves the preview", and the v1 review's T11 (082), which stopped Tab at a panel's
  edge without wrapping.)*
- **FR-018**: Escape in Find in Files' search or replacement input MUST return focus to the panel Find in Files was
  opened from, when that panel still exists; otherwise Escape does nothing there.
- **FR-019**: No hover popup (a tooltip, a project, tab or tree row popover) MUST appear while the user moves by
  keyboard, or after a project or tab switch, until the pointer really moves. Content changing under a still
  pointer is not pointing. A lone modifier key does not count as moving (the follow modifier over a link, #755).
- **FR-020**: The sub-workspaces list MUST be one Tab stop after the panel's header actions, as the project list
  is: the arrow keys, Home and End move between sub-workspaces with the same focus highlight as a project row,
  and Enter opens the focused one. A row's own controls leave the Tab order.
- **FR-021**: Every Tab stop inside a panel or pane MUST be a control that acts when focused. A panel's header (the
  drag handle) and the Notifications list container are not stops; their buttons and entries are.
- **FR-022**: A project row's or category header's attention popover MUST open on hover alone, never because the
  keyboard reached the row, and never while FR-019 holds hover popups back. Supersedes the keyboard-focus clause of
  057 FR-097 and FR-098: the row's accessible name already lists every marked panel, and FR-019 keeps popovers out
  of keyboard moves. The tab strip's overflow mark is its own Tab stop and keeps its focus route (057 FR-104).
- **FR-023**: A right-click on a sub-workspace row MUST open that sub-workspace's menu: Open, Rename, Change Colour
  and Destroy, each running what its button or gesture runs. The Sub-workspaces panel MUST have no panel-wide menu:
  its header's button minimises and restores it. Supersedes 068 FR-036's Minimise / Restore menu item for this panel.
- **FR-024**: With a project row or a sub-workspace row focused, Right and Left MUST move between the row's own
  controls (a project's Edit and Remove; a sub-workspace's swatch, Open and Destroy), Left from the first and Escape
  from any returning to the row; Up and Down move between rows from a control too. The row's controls MUST show while
  the keyboard has the row or one of them, as on hover. The row stays the list's one Tab stop (FR-020).
- **FR-025**: Escape MUST close the open colour picker wherever it is drawn, before any other handler takes the key,
  and return focus to the field that opened it. Only the picker closes: a form, dialog or Focus Mode around it stays.
- **FR-026**: Enter or Space on a File Explorer toolbar button MUST press that button, as a click does. The tree's
  own Enter (open a file, toggle a folder, 006 FR-013) and its root-row Space MUST act only on keys from the tree.
- **FR-027**: A disabled panel header action (Dismiss all with no notifications) MUST be drawn dimmed, as a disabled
  icon button is, and show no hover highlight.
- **FR-028**: Each notification MUST be one Tab stop, its buttons out of the Tab order, so Tab goes from notification to
  notification. With a notification focused, Right and Left MUST move between its buttons, Left from the first and
  Escape from any returning to the notification, as on a project row (FR-024). Its Enter, Delete and menu keys stay
  (068 FR-033).
- **FR-029**: The top of the File Explorer MUST be walked in the order it is drawn: Project settings, then Hide File
  Explorer, then the toolbar's buttons (the header and the toolbar are two groups, FR-033).
- **FR-030**: Each side pane header MUST be one Tab stop: Projects' (Hide, New project), Sub-workspaces', File
  Explorer's (Project settings, Hide), File Explorer's toolbar (FR-033) and Notifications'. Left and Right move between its enabled buttons,
  stopping at the ends, Home and End to the first and last; Tab moves on to the list or tree that follows. The header
  remembers the button last moved to or clicked; a disabled button is never the stop. Narrows FR-017's walk through
  a pane's controls and FR-020's "after the panel's header actions" to that one stop.
- **FR-031**: Every control that destroys, deletes or removes something MUST turn the theme's danger colour on hover:
  a button whole, a context-menu row's icon (also while the row has keyboard focus). What marks one is its action, a
  title or label starting Destroy, Delete or Remove, or a control that removes a list entry, never its icon alone. A
  disabled one stays as it is.
- **FR-032**: A side pane header the keyboard is in (FR-030) MUST draw a border in the focused-row highlight colour,
  around the whole group. A header reached by a click draws none, and the border goes when focus leaves the header or
  the pointer presses.
- **FR-033**: File Explorer's header (Project settings, Hide File Explorer) and its toolbar MUST be separate Tab stops,
  each walked and highlighted on its own. With no project open, focusing the File Explorer MUST draw no focus ring on
  its placeholder: the pane's active outline marks it.
- **FR-034**: With the pointer on a tab's ✕, the tab popover (031 FR-051) MUST NOT show; it shows for the rest of the
  tab only, and leaving the ✕ for the tab waits out its delay afresh. The ✕ keeps the danger hover (FR-031) whether or
  not it has armed (FR-044f): no control's own hover rule may override that colour.
- **FR-035**: An empty Projects, Sub-workspaces, Workspace, File Explorer or Notifications pane MUST show its one
  message centred across and down the pane, in the muted text colour, ending in an inline (?) to that pane's guide
  section. Projects: "No projects created. Choose “New project” above to start." Sub-workspaces: "No sub-workspaces.
  Choose “New sub-workspace” or tear off a tab or panel from the main window to create one." Workspace: "Open a project
  to see its workspace here." File Explorer: "Open a project to see its files here." Notifications: "You have no
  notifications yet!"
- **FR-036**: The Notifications panel header MUST carry a cog, **Notification settings**, left of its other buttons,
  opening Preferences at Settings → Notifications with the group unfolded and its heading at the top of the view. The
  panel-limit warning's link (077) takes the same route.
- **FR-037**: Tab and Shift+Tab MUST walk the main window's sections in this ring, wrapping at both ends: the Projects
  header, the project list, the Sub-workspaces header, the sub-workspace list, the workspace tab strip, the workspace
  body, the File Explorer header, its toolbar (FR-033), the file tree, the Notifications header, the notification
  list, the status bar and the window controls. A section with nothing to stop on (a hidden pane's list, a minimised
  panel) is skipped. Each section MUST be drawn selected on its own while the keyboard is in it, with no other box: a
  side pane's active-pane frame (006 FR-015, 046 FR-015) is not drawn while the keyboard walks the sections. Nothing may move
  focus out of a section until the user presses Enter or an arrow key.
  - Inside a section the arrow keys move: Left and Right along a header, the toolbar, the status bar, the window
    controls and the tab strip (its tabs, then its own buttons, never a tab's ✕); Up and Down along a list. Enter on a
    tab opens it and leaves focus on the tab.
  - The workspace body's stop is the active panel's frame. On it the arrow keys alone do nothing, the
    Ctrl+Shift+Alt arrows (`focus.left` … `focus.down`) move the frame highlight to the neighbouring panel, and
    Enter goes into the panel. Inside a panel Tab belongs to the panel (FR-017 holds there).
  - `focus.nextSection` (Ctrl+Shift+Alt+S) and `focus.previousSection` (Ctrl+Shift+Alt+A) MUST move to the next or
    previous section from anywhere in the window, a terminal or an editor included. Physical-key window-family
    chords; where AltGr+Shift types a character on S or A (Polish `Ś`, `Ą`), the chord takes that character.
  - *Supersedes FR-017 for the side panes (each pane looping Tab inside itself), FR-028's Tab from notification to
    notification (now Up and Down) and FR-030's "Tab moves on to the list or tree that follows" only where the ring
    orders it differently. Maintainer, 2026-12-05.*
- **FR-038**: With no project open, every File Explorer toolbar button MUST be drawn and disabled, the **Follow the
  active file** toggle included; its hover title says no project is open. With nothing to stop on, the toolbar drops
  out of the Tab ring (FR-037). *Supersedes 081 FR-063a's "drawn and enabled whether or not a project is open": one live
  button among dead ones read as a toolbar that worked, whose arrow keys went nowhere. Maintainer, 2026-12-05.*
- **FR-039**: Every control the keyboard reaches in throng's own interface MUST draw its focus ring as a 2px border in the
  theme's highlight colour (`activePanelBorder`), the colour of the section highlight (FR-037) and a focused row:
  never the browser's own ring, and never the accent. A text field keeps its focused border and a menu row its fill; an
  invalid value keeps its danger ring. Document content in the Markdown preview keeps the accent its contrast rule
  allows (075 SC-005). Each section's box MUST sit inside its pane, whole: a list fills its pane below the header (the
  project list included), drawn above its rows so a selected row never covers it, and an empty pane's message fills
  the room under its header and toolbar, never more. The
  first Tab after a click draws its section's box like any other. Maintainer, 2026-12-05.
- **FR-040**: The Properties dialog's **Show in file manager** control MUST sit in the dialog's header, between the
  (?) and the ✕, as it acts on the item the whole dialog describes; the OS properties control stays below the details.
  The File Explorer's row popover (#803) MUST be at most 400px wide, its path wrapping inside it. Maintainer,
  2026-12-05.
- **FR-041**: On a focused project category header, Left MUST collapse it and Right expand it, each a direction rather
  than a toggle; on the default category neither does anything. A side pane hidden from the keyboard (Enter or Space on
  its Hide button, or its toggle chord) MUST hand focus to the pane's Show button once it has collapsed, drawn as
  keyboard focus; a mouse click leaves focus where it was. Maintainer, 2026-12-05.
- **FR-042**: Esc MUST close Preferences, both as a panel in the main window and as a window of its own, unless a
  dialog, menu or field inside took the key; the JSON tab's unsaved-document gate still applies. When it closes, focus
  MUST return to the control that opened it (the menu's button when opened from a menu item), drawn as keyboard focus
  with its section highlighted. Maintainer, 2026-12-05.
- **FR-043**: Enter in a new sub-workspace's name box MUST commit the name and MUST NOT open the sub-workspace; Enter or
  Esc MUST return focus to the control that made it (New sub-workspace). Ending a rename with Enter or Esc MUST return
  focus to the renamed row; clicking away leaves focus alone. Supersedes 067 FR-124's "Enter MUST … open the
  sub-workspace". Maintainer, 2026-12-05.
- **FR-044**: Enter inside an open colour picker MUST close it as Esc does, focus returning to its field; in the hex box
  Enter MUST first commit what it holds, and a value that is not a colour MUST keep the picker open, marked invalid.
  Maintainer, 2026-12-05.
- **FR-045**: Destroying a sub-workspace or removing a project from the keyboard MUST move focus to the row that takes
  its place in the list (the row above when the last row went; New sub-workspace or New project when none is left).
  Maintainer, 2026-12-05.
- **FR-046**: `project.next` and `project.previous` MUST move focus to the new project's row in the project list, from
  wherever they are pressed, showing a hidden Projects pane. Supersedes, for these chords, 046 S26 and 023 FR-030's
  focus delivery into the new project's panel, and 046's rule that they change neither pane's visibility; Go to
  Workspace still focuses that panel. Maintainer, 2026-12-05.
- **FR-047**: Showing a side pane from the keyboard MUST focus its Hide button, as hiding it focuses Show (FR-041).
  Maintainer, 2026-12-05.
- **FR-048**: Entering or leaving Focus Mode from a panel's title-bar button with the keyboard MUST leave keyboard focus on
  that button. Maintainer, 2026-12-05.
- **FR-049**: While the keyboard is on one of a project, sub-workspace or notification row's buttons, the row MUST stay
  drawn with the keyboard ring. Maintainer, 2026-12-05.
- **FR-050**: A sub-workspace's colour swatch reached by the keyboard MUST show its ring clear of the colour, with room
  round the swatch for it. Maintainer, 2026-12-05.
- **FR-051**: Left and Right inside a group the Tab ring stops on (a header's buttons, the tab strip, the toolbar, the
  status bar, the window controls) MUST wrap round: Right on the last member focuses the first, Left on the first the
  last. Lists keep stopping at their ends. Maintainer, 2026-12-05.
- **FR-052**: Cancelling an Add form (New project by Esc or Cancel; a new sub-workspace's name by Esc) MUST return focus to
  the button that opened it, or to the project's row for an edit. Maintainer, 2026-12-05.
- **FR-053**: The File Explorer's Delete confirmation MUST list the full path of each item it will delete. Maintainer,
  2026-12-05.
- **FR-054**: The File Explorer toolbar's New folder, Delete and Quick Open, pressed from the keyboard, MUST return focus
  to that button once the name box, confirmation or Quick Open ends. Maintainer, 2026-12-05.
- **FR-054a**: Find in Files from the File Explorer toolbar, pressed from the keyboard, MUST return focus to its button
  when Escape leaves the search box. Once focus is back on a toolbar button, Left and Right MUST move from it on the
  first press. A confirmed delete MUST leave the deleted items out of the File Explorer's selection, so Delete pressed
  again asks nothing. Maintainer, 2026-12-05.
- **FR-055**: Returning to a group by Tab or Shift+Tab MUST land on the member it was left on, from every section,
  including the File Explorer's tree. Maintainer, 2026-12-05.
- **FR-056**: A link to the project's own folder MUST offer Find in File Explorer whether it is written with a trailing
  separator or not, and the row MUST select and focus the tree's root row. Supersedes #714's exclusion of the root
  ("the tree IS the root, and has no row to reveal"). Maintainer, 2026-12-05.
- **FR-057**: A section's keyboard highlight box MUST draw above the section's own contents on every edge; only
  popovers and other floating surfaces may cover it. The tab strip's tabs and the status bar's items painted over it.
  Maintainer, 2026-12-05.
- **FR-058**: Every keyboard focus ring and section box MUST be 1px wide with 3px rounded corners, set once for all of
  them. Supersedes FR-039's and FR-037's 2px. Maintainer, 2026-12-05.
- **FR-059**: A tab chosen in the tab list opened from the keyboard on Show all tabs MUST leave focus on that button,
  not the chosen tab's panel. A file chosen in Quick Open opened from the File Explorer toolbar MUST take focus to its
  panel without focusing the Quick Open button on the way; dismissed, Quick Open returns focus to the button
  (FR-054). Maintainer, 2026-12-05.
- **FR-060**: The frames the pointer selects (the active pane, the active panel, a focused diagram) MUST share the
  keyboard ring's style (FR-058): 1px, rounded. The active panel's frame is its own border in the highlight colour.
  Maintainer, 2026-12-05.
- **FR-061**: In every modal dialog, Left and Right on a button MUST move to the previous or next enabled button in its
  row, wrapping at the ends, and the focused button's ring MUST stand clear of the button so it shows on a default
  button filled with the highlight colour. Maintainer, 2026-12-05.
- **FR-062**: Drop-target highlights (a tab, New Tab, a split zone, an outer-edge band, a panel's file drop, a File
  Explorer folder), the active tab's top edge, and a panel's flash and split-mode border MUST share the highlight style
  (FR-058): 1px, rounded where they draw a box. Maintainer, 2026-12-05.
- **FR-063**: Escape in Find in Files opened from the File Explorer toolbar by keyboard MUST give focus straight back to
  the toolbar's Find in Files button, with nothing focused on the way. Supersedes FR-054a's return for Find in Files.
  Maintainer, 2026-12-05.
- **FR-064**: A file opened with Enter in the File Explorer or Quick Open MUST select its panel's frame (the Workspace
  body's stop) rather than focus its content; Enter there enters the content. Supersedes 047 FR-081's "the tree keeps
  the keyboard" for Enter (a click still leaves the keyboard in the tree), and this spec's FR-059 for a Quick Open
  choice. Maintainer, 2026-12-05.
- **FR-065**: Shift+F10 (or the menu key) in the File Explorer MUST open the menu of the row the keyboard is on, also
  after a menu has just closed on it. Maintainer, 2026-12-05.
- **FR-066**: Cancelling a project's edit form (Esc or Cancel) MUST return focus to that project's Edit button on its
  row. Supersedes FR-052's return to the row for an edit. Maintainer, 2026-12-05.
- **FR-067**: In the blank panel form, Enter in a text box (Shell arguments, Startup command) or on a checkbox MUST
  move to the next control. The Panel Type list MUST offer no empty choice: it starts on the type the panel last had
  where the form offers it, otherwise Terminal, and Clear returns it to that type's defaults. Supersedes 002 FR-016a's
  "nothing is selected" for a type the form does not offer. Maintainer, 2026-12-05.
- **FR-068**: A window-family command, Select panel (`focus.panel`, default Ctrl+Shift+Alt+Z), MUST move focus out of
  a panel's content (an editor, a terminal) onto that panel's frame, and from outside a panel onto the active panel's
  frame. It works from a focused terminal. Maintainer, 2026-12-05.
- **FR-069**: The blank panel form's Panel Type list MUST offer, after Terminal and Editor, Find in Files and one
  empty preview per enabled preview provider ("Markdown Preview", "CSV Preview", …), each only to a panel that
  belongs to a project. A confirmed preview MUST show no file and a centred line naming the files it shows. A file of
  that provider dropped on it, or opened from the File Explorer while it is the active panel, MUST fill it; any other
  file dropped on it MUST flash the panel and open nothing, with no notice. Supersedes 043 FR-017 (Find in Files not
  offered). Maintainer, 2026-12-05.
- **FR-070**: A panel that returns to the blank form from a preview MUST start on that provider's preview.
  Maintainer, 2026-12-05.
- **FR-071**: A Copy button on a notice, in the Notifications panel or on a panel banner, clicked or pressed with
  Enter, MUST show "Copied to clipboard" centred above it once the clipboard has taken the text, which then rises
  and fades out within about a second. Nothing shows when the copy failed. Maintainer, 2026-12-05.
- **FR-072**: Every dialog dismissed (Esc, Cancel, ✕) MUST return focus to the control the keyboard was on before it
  opened, including a dialog opened from a menu item, whose item is gone by then: it returns to the control the menu
  was opened from. Maintainer, 2026-12-05.
- **FR-073**: In panel focus a panel MUST have three stops, each drawn as its own box: its header, its body (the
  frame) and its status bar where it has one. Left and Right MUST move along the header's and the status bar's
  buttons; Tab MUST walk header → body → status bar and then on to the next section, Shift+Tab the reverse, arriving
  from the next section on the status bar. Select panel (Ctrl+Shift+Alt+Z) MUST land on the header. Supersedes FR-068's
  landing on the frame. Maintainer, 2026-12-05.
- **FR-074**: A panel MUST have two keyboard levels. App level: the frame is one stop, the whole panel drawn selected,
  and Tab moves on to the next section. Panel level, entered with Enter on the frame (landing on the body): the
  header, body and status bar are stops, each drawn on its own, and Tab and Shift+Tab cycle them without leaving the
  panel; Left and Right move along the header's and status bar's buttons and never leave them. Enter on the body
  enters the content. Select panel (Ctrl+Shift+Alt+Z) MUST step out one level: content → body stop → frame.
  Supersedes FR-073's Tab walk out of the panel and its landing on the header, FR-037's Enter on the frame going into
  the content, and FR-064's second Enter going into the content (it now reaches the body stop). Maintainer, 2026-12-05.

### Key Entities

- **Scope**: app, pane, panel or content; its modifiers; its allowed exceptions.
- **Decision row**: a command, its old and new chord per platform, the reason, the supersession, the approval.
- **Route**: a source surface, a target, the keys, and the way back.
- **Manual test row**: a binding or route a phase touched, the start state, the keys, the expected result, the
  platform, the maintainer's result.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every one of the 112 registered commands sits in one scope, and the audit drift test passes.
- **SC-002**: Every default either fits its scope's modifiers or carries a recorded exception.
- **SC-003**: Every default resolves on all ten reference layouts and three platforms, or is on the matrix's recorded
  gap list with the phase that removes it.
- **SC-004**: Every route in the route table is tested both ways.
- **SC-005**: Every phase's manual test plan has 25 rows or fewer and is fully signed off.

## Assumptions

- Binding fixes land in these phases; follow-up issues hold only work outside #442's scope.
- The maintainer hand-tests on Windows and Linux; macOS is covered by the automated tests on CI, per the project's
  macOS policy.
- Nordic means Swedish/Finnish, plus Norwegian or Danish where a bound key sits elsewhere.
- The layout matrix simulates each layout's key events; it does not install system layouts.
- Keys the editor and terminal components handle themselves join the audit in Phases 4a and 4b.
- Per-control focusability, ARIA and focus-visible styling stay with #26.
