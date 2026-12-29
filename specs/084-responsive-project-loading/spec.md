# Feature Specification: Responsive Project Loading

**Feature Branch**: `feature/S084-I922-responsive-project-loading`

**Created**: 2026-12-29

**Status**: Draft

**Input**: The three issues logged against 1.0.0-rc1:
[#922](https://github.com/Bidthedog/throng/issues/922) (throng freezes while a project or tab loads),
[#923](https://github.com/Bidthedog/throng/issues/923) (show load progress on the project's row) and
[#924](https://github.com/Bidthedog/throng/issues/924) (collapsing a project category freezes throng).

## Clarifications

### Session 2026-12-29

The issues carry the maintainer's agreement. These points they left to the spec, or stated two ways:

- Q: #923 asks for the bar "within one frame" of the click and also for no bar on a load too short to notice. Which
  wins? → A: **The threshold.** A load shows no bar for its first **250 ms**, the delay throng already uses before its
  start-up spinner. A load still running then shows the bar on the next frame. The opening glyph (#702) and the active
  highlight still answer the click at once.
- Q: What does a project the user has switched away from still load? → A: **Its layout.** The file
  tree and the panels are drawn only while their project is shown, so they are not parts of a load in the background,
  and they load when the user returns. The walk of its folders goes on.
- Q: What is a "large project" for the measured limits? → A: **15,000 folders and 70,000 files**, the size of the
  maintainer's largest. Its active tab holds two terminals, two editors and a long Markdown preview.
- Q: Where did the freeze come from? → A: Measured on 2026-12-29 with a project of that size: the project's folder
  watch, rebuilt in one go on every switch, held every window for 430–515 ms on arrival and about 260 ms on leaving
  with the disk already warm; one long Markdown preview held its window for about 1,000 ms, 570 ms of it preparing the
  document and 320 ms laying it out. The panels of a tab, mounted together, held it for 120–160 ms.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Keep working while a project opens (Priority: P1)

A user opens a large project, or returns to one opened earlier. throng keeps drawing and answering throughout. The file
tree and each panel appear as each becomes ready, and the user can switch to another project meanwhile.

**Why this priority**: The freeze stops all work in every open project, and looks like a crash.

**Independent Test**: Open the large project of the clarification above, switch away and back, and measure the longest
time throng could not answer input.

**Acceptance Scenarios**:

1. **Given** the large project is not open, **When** the user opens it, **Then** the window answers clicks and typing
   throughout, and its tree and panels draw as each becomes ready.
2. **Given** a project is still opening, **When** the user clicks a second project, **Then** the second opens at once,
   both finish loading, and returning to the first does not start its load again.
3. **Given** two loaded projects, **When** the user switches between them, **Then** the active tab draws without a
   pause and the project's folders are not walked again. (The tree lists the folders it shows, as today.)
4. **Given** a loaded project that is not the active one, **When** files change on disk in it and the user returns,
   **Then** the tree, editors and previews show the change.
5. **Given** a tab with a long preview that has not been shown, **When** the user selects the tab, **Then** the window
   stays responsive while the tab draws.
6. **Given** one panel of a project cannot load, **When** the project opens, **Then** that panel raises its usual notice
   and the others load.

---

### User Story 2 - Collapse a category at once (Priority: P1)

A user tidies the Projects list by collapsing and expanding categories. Each toggle takes effect on the next frame.

**Why this priority**: It is a many-times-a-day control, and today every use costs a pause.

**Independent Test**: With the save held open, toggle a category and see it change; then fail the save and see it go
back with one notice.

**Acceptance Scenarios**:

1. **Given** an expanded category, **When** the user clicks its header, or presses Enter or an arrow key on it, **Then**
   it collapses on the next frame, before the change is saved.
2. **Given** a toggle whose save fails, **When** the failure arrives, **Then** the category goes back and one notice says
   so.
3. **Given** several quick toggles, **When** their saves finish in any order, **Then** the category is left as the last
   toggle set it.
4. **Given** a toggled category, **When** throng restarts, or another window shows the list, **Then** it has the new
   state.

---

### User Story 3 - See how far a project has loaded (Priority: P2)

While a project loads for long enough to notice, its row shows a progress bar and what is loading in place of its path.

**Why this priority**: Story 1 removes the freeze. This explains the wait that remains.

**Independent Test**: Hold each part of a project's load open in turn and read the row.

**Acceptance Scenarios**:

1. **Given** a load still running after 250 ms, **When** the next frame draws, **Then** the row's path is replaced by a
   bar and a status line naming the part that is loading.
2. **Given** the bar is showing, **When** a part finishes, **Then** the bar advances and the status line names the next
   unfinished part.
3. **Given** the bar is showing, **When** the load finishes or fails, **Then** the path returns.
4. **Given** a load that finishes within 250 ms, **When** it finishes, **Then** no bar was ever drawn.
5. **Given** two projects loading at once, **When** the user looks at the list, **Then** each row shows its own progress.
6. **Given** the bar appears or goes, **When** the row is measured, **Then** its size and the position of everything in
   the list are unchanged.

### Edge Cases

- **The project is unloaded, removed or given another folder while it loads.** Its load stops, its row shows its path,
  and nothing from the old folder arrives later.
- **The project's folder is missing.** The tree reports it as it does today, that part counts as finished, and the bar
  goes.
- **A file changes while the project's watch is still being set up.** The change is not missed: the tree shows it once
  the watch is in place.
- **The machine's watch limit is reached.** Projects that are not active give up their share first. If that is not
  enough, the one notice that exists today is raised, for the active project.
- **The daemon cannot be reached.** A toggle or a switch is refused before anything moves, as today.
- **A toggle arrives while another window's change to the list is being read.** The user's toggle stands.
- **A terminal takes a long time to start.** Its panel says so as it does today. It stops counting towards the load once
  it reports that it is still starting, so the bar never stays for as long as a stuck shell does.
- **Reduced motion is on.** The bar changes length without animating.
- **The sidebar is collapsed to its rail.** No progress is drawn there.

## Requirements *(mandatory)*

### Functional Requirements

**Staying responsive (#922)**

- **FR-001**: While a project opens, a loaded project is switched to, or a tab is first shown, no single piece of work
  MUST stop any throng window answering input for longer than 100 ms, for a project of the size in Clarifications.
- **FR-002**: The file tree and each panel MUST load independently: each draws when it is ready, in any order, with its
  existing placeholder until then, and a failure of one MUST NOT delay or stop another.
- **FR-003**: The user MUST be able to switch to, and load, another project while one is loading. Both MUST finish, and
  returning to a project whose load is under way MUST join that load rather than start another.
- **FR-004**: Following a project's folders for changes MUST start once, when the project is first shown in a session,
  and continue until the project is unloaded, removed or given another folder. Switching projects MUST NOT stop or
  restart it, within the limit of FR-004a. A watch that fails while its project is not shown is logged, raises no notice,
  and is set up again when the project is next shown.
- **FR-004a**: Where the operating system limits how many folders a user may follow, throng MUST use at most half of
  that limit for projects that are not active. Past it, throng stops following the project shown longest ago, which is
  set up again when next shown. If the limit is reached all the same, throng MUST give up every project that is not
  active and try the active one again before it raises the notice.
- **FR-005**: Setting up and ending that following MUST be done in pieces that satisfy FR-001. A file added,
  removed or renamed while it is being set up MUST be shown once it is in place, and a write to a file open in a panel
  MUST never be missed.
- **FR-006**: A change on disk in a loaded project that is not the active one MUST be shown when the user returns to it.
- **FR-007**: A change to the project list that alters no project's hidden or excluded paths MUST NOT make throng
  re-examine any project's folders.
- **FR-008**: A long Markdown preview MUST be prepared in pieces that satisfy FR-001, on its first draw and on every
  update, and laid out in such pieces on its first draw. An update replaces only the blocks that changed. Its placeholder, or the document already shown, MUST stay until the whole of the new one is ready, so
  a half-drawn document is never seen. What the document then shows, and its find, outline, links, restored scroll
  position and printing, MUST be the same as today. Text that arrives while a draw is under way is
  drawn next, so steady typing cannot starve the preview; another file abandons the work at once.

**Categories (#924)**

- **FR-009**: Collapsing or expanding a category, by any route, MUST change the list on the next frame and save the
  change afterwards.
- **FR-010**: If the save fails, the category MUST return to its last saved state, with the one notice raised today.
- **FR-011**: After several toggles in quick succession, the shown and the saved state MUST both be those of the last
  one, whatever order the saves finish in. A list read while a toggle is unsaved MUST NOT undo it on screen.
- **FR-012**: The new state MUST survive a restart and reach other windows, as today.
- **FR-013**: A category's toggle no longer shows the row's waiting spinner. *(Supersedes, for the category toggle only,
  the rule from #860 that every action on the list marks its row while the daemon is asked: the toggle has already
  happened when the save starts.)*

**Progress (#923)**

- **FR-014**: A project's load MUST be measured in parts: its **files** (the tree's first listing), its **layout**, and
  one part for each **terminal, editor and preview** in the tab being shown. A part is finished when it has drawn, has
  failed, has nothing to load (a dormant terminal, a panel with no file) or is no longer on screen. The files are a part
  only while the File Explorer is shown.
- **FR-015**: When a load has run for 250 ms, the project's row MUST replace its path with a progress bar and a status
  line, on the next frame. A load that ends sooner MUST NOT draw either.
- **FR-016**: The bar MUST show finished parts against all parts, and MUST NOT go backwards during one load.
- **FR-017**: The status line MUST name the first unfinished part, in this order: "Restoring tabs…", "Reading files…",
  "Starting terminals…", "Opening editors…", "Opening previews…".
- **FR-018**: The path MUST return when every part has finished or failed, when the load is abandoned, and when the open
  is refused.
- **FR-019**: Every loading project MUST show its own progress, the active one or not. A project in the background
  counts only its layout.
- **FR-020**: Switching to a loaded project, and showing a tab for the first time, MUST show progress under the same
  rules when work remains, such as reattaching terminals.
- **FR-021**: The row's height, width and the position of its contents MUST NOT change when the bar appears or goes.
- **FR-022**: The bar, its track and the status text MUST take their colours from the theme and meet the theme's contrast
  rules, on an ordinary and on the active row.
- **FR-023**: Assistive technology MUST be told that the row is busy, with the status text as its description. The status
  MUST NOT be announced as an alert at each step.

### Key Entities

- **Project load**: one project's opening, or its return with work left to do. It has a start time, a set of parts and an
  end. A project has at most one at a time.
- **Load part**: something the load waits for. It has a kind (layout, files, terminal, editor, preview) and is waiting,
  finished or failed.
- **Unsaved toggle**: the state the user last gave a category, held until the save that carries it has finished.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Opening the large project, no window is unable to answer input for longer than 100 ms at a time.
- **SC-002**: Switching between two loaded projects, one of them the large one, no window is unable to answer input for
  longer than 100 ms at a time, and no project's folders are walked again, within the limit of FR-004a.
- **SC-003**: With 50 projects in 5 categories, a toggle shows on the next frame and holds no window for longer than
  100 ms, however long the save takes.
- **SC-004**: Every load longer than 250 ms shows progress from then until it ends, and no shorter load shows any.
- **SC-005**: Two projects opened one after the other both finish, and the folders of each are walked once.
- **SC-006**: The Projects list does not move by a pixel when progress appears or goes.

## Assumptions

- An edit to a long Markdown document that adds or removes blocks still lays the preview out in one piece: the reader's place
  is kept by measuring before and after in the same turn. It is outside this feature, which is about loading.
- The 100 ms limits are measured and asserted on a reference machine, and skipped on shared CI hardware, where throng's
  existing time limits are not measured there either. The behaviours behind them (one read per project, work done in pieces, a toggle that does not
  wait) are asserted everywhere.
- Panels of a project that is not shown stay unmounted, as today. Keeping them alive in the background is out of scope.
- Diagrams inside a Markdown preview keep their own rendering. One very large diagram is one piece of work, and is out of
  scope.
- The 250 ms delay is not a setting.
- No stored data changes shape.
