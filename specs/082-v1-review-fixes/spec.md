# Feature Specification: v1.0.0 review fixes

**Feature Branch**: `feature/S082-I694-v1-review-fixes`

**Created**: 2026-11-30

**Status**: Draft

**Input**: User description: "For all discovered issues, and ask me any clarifying questions about how we implement
them." The discovered issues are the findings of the pre-release security review and adversarial code review tracked
in [#694](https://github.com/Bidthedog/throng/issues/694).

This spec covers every finding of the v1.0.0 security review and adversarial code review. The review numbers its
items R-0 to R-86; the private findings record holds their repro detail and code leads, and this spec records only
what must hold when the work merges and which earlier requirements it changes. Requirements for findings that a
person could exploit state the guarantee alone (Q4): GitHub security advisories publish the detail after the
release. The *Review item traceability* table maps every R-id to the requirements that close it.

| Story | Review items | Surface |
|---|---|---|
| US1 | R-0, R-7 | Following links to executables |
| US2 | R-8, R-24 | Links to other machines, terminal directory reports |
| US3 | R-1, R-30, R-67 | Helper programs, installers, start-up clean-up |
| US4 | R-6, R-28, R-73 | Background component and terminal host endpoints |
| US5 | R-12, R-14 | Terminal paste and drop |
| US6 | R-11 | Terminal keyboard-mode history |
| US7 | R-10, R-27, R-38, R-60, R-69, R-85, R-86 | Previews under hostile content |
| US8 | R-62, R-65 | Release signing and tagging |
| US9 | R-33, R-36, R-63 | Windows installers |
| US10 | R-2, R-41, R-68 | Undo of a paste or drop |
| US11 | R-25, R-26, R-74 | Undo of a delete |
| US12 | R-9, R-29, R-34, R-42, R-77 | Saves, copies, pastes, Find in Files |
| US13 | R-18, R-76 | Stored per-file state, store migrations |
| US14 | R-19, R-22, R-31, R-47 | Editor documents |
| US15 | R-58, R-59 | Quit and session end |
| US16 | R-3, R-4, R-51 | Destroying tabs and sub-workspaces |
| US17 | R-48, R-49, R-50, R-56 | Edits made in previews |
| US18 | R-5, R-54, R-55 | Preferences revert and edits |
| US19 | R-20 | Theme upgrade |
| US20 | R-15 | Find in Files replace |
| US21 | R-16, R-37 | Link detection on long lines |
| US22 | R-32, R-57, R-80, R-83 | Diagnostic log names |
| US23 | R-82 | Background component output in the logs folder |
| US24 | R-71, R-84 | Link prompt text, OS drag |
| US25 | R-17, R-39, R-66, R-75, R-78, R-79 | Terminal start, resource monitor, timing |
| US26 | R-13 | Terminal remount |
| US27 | R-21, R-46 | Save All, auto-save |
| US28 | R-43, R-44, R-52, R-72 | Sub-workspace windows, window placement |
| US29 | R-45 | Multi-file drop on an editor |
| US30 | R-23, R-70 | PDF and Spreadsheet preview resources |
| US31 | R-53 | Opening a Find in Files result |
| US32 | R-81 | Logs folder size cap |
| US33 | R-61 | Bundled runtime |
| US34 | R-40 | Drive roots from the file manager |
| US35 | R-35 | Theme link underline |
| US36 | R-64 | Workflow inputs |

## Clarifications

### Session 2026-11-30

- Q: What does throng do when the user follows a link to an executable file or an application bundle? → A: It never
  runs it. throng reveals the item in the OS file manager with it selected, and shows an inline notice in the panel
  saying it did not run it. Consistent with 045 FR-111 and FR-039. (FR-001, FR-002, FR-004)
- Q: What does undo of a paste or an OS drop do when the user has changed the copies since? → A: It refuses and
  changes nothing when any copy has been modified or added to since the paste (024 FR-008). Otherwise it moves the
  copies to the Recycle Bin or Trash and never deletes them permanently. (FR-080, FR-081, FR-082)
- Q: How does throng guard a terminal paste that holds a line break? → A: It honours bracketed paste whenever the
  shell enables it. When the shell has not enabled it and the paste holds a line break, throng asks first, in the
  same dialog as the external-link prompt, and that dialog links to the setting. A new preference, on by default,
  turns the warning off. (FR-042 to FR-047)
- Q: How much does the public spec say about the exploitable findings? → A: Their requirements state generic
  guarantees with no exploit detail: no payloads, no endpoint names, no exact missing check and no attack steps.
  GitHub security advisories follow the release. (Assumptions; applies to every requirement traced to an item the
  private findings record flags as exploitable)
- Q: Should opening an executable from inside throng by other routes (File Explorer double-click or Enter, Quick
  Open, a drop) also stop running it? → A: Only an explicit command hands anything to the OS: Open in OS Default
  Program (and the link menu's Open Program, chosen by name). It always hands the file to the OS and never decides
  which program opens it or how. Every implicit route to the OS (File Explorer double-click or Enter, Quick Open, a
  drop, and a followed link to a file that is not an executable) first asks in the external-link prompt's dialog,
  which carries a button that shows the setting in Preferences; on confirm throng hands the file over as Open in OS
  Default Program does, executable or not, as an OS file manager would. A new setting, on by default, turns the
  question off. A followed link to an executable still reveals it and never runs it (Q1). (FR-001a, FR-001b, FR-001c)
- Q: Which locations count as another machine for the link prompt? → A: Any spelled host other than this computer,
  plus mapped network drives and network file system mounts. This computer is `localhost`, any loopback address,
  this computer's host name, any address of its own network interfaces, and the WSL hosts. (FR-005a, Key Entities)
- Q: How do the fixes reach master, and which commit proves the work done? → A: Area PRs merge straight to master,
  each with green PR CI and a narrowed `pipeline.yml` dispatch. A full `pipeline.yml` run on master's head after the
  last spec 082 PR merges closes #694. (SC-061, Assumptions: Delivery)
- Q: What happens to an undo entry for a paste whose undo is refused because a copy changed or a replaced item is
  gone? → A: throng removes it from the undo stack as it raises the notice, and the notice says the paste can no
  longer be undone. A refusal that can clear by itself (the Trash cannot take a copy) keeps the entry. (FR-083a)
- Q: Where may throng start a helper program from? → A: Every external program throng starts, helpers and shells
  alike, runs from a path stored in Preferences. throng detects the paths on startup when none is stored; on the
  first start it shows a dialog in which the user confirms each one; the user can change them in Preferences at any
  time. throng bundles no helpers and never maintains the paths; it guards each call, and a missing or invalid path
  raises a notice that links to its setting. The user guide explains each helper, what it is for and what fails
  without it. The maintainer states this as a constitutional rule; the amendment goes through `/speckit-constitution`.
  (FR-014 to FR-014e, FR-016)
- Q: What if the user tries to close the first-start program-path dialog, or leaves a path unconfirmed? → A: The
  dialog cannot be dismissed, only confirmed. Confirm stores every path as shown; the user is responsible for the
  choices. A program whose path is left empty is not set, and the features that rely on it are disabled.
  (FR-014b, FR-014b1)
- Q: What happens when a program throng could use appears after the first start, or a release adds a helper? → A:
  The next start shows the same dialog listing only those new programs; confirmed and user-cleared paths are never
  touched. (FR-014b2)
- Q: How do automated runs and pre-configured machines get past the non-dismissable dialog? → A: A settings file
  seeded with a path, or an explicit empty path, for every program counts as confirmed and the dialog does not
  appear. The shipped app has no other bypass. (FR-014b3)
- Q: How does throng decide that a file is executable? → A: A fixed rule shipped with throng, the same on every
  machine: on Windows PATHEXT plus the OS's own high-risk launch types; on Linux and macOS the execute bit, executable
  binary headers and launcher types; application bundles per FR-004. Macro-capable documents do not count. (FR-003a)
- Q: What access protection does a saved file keep? → A: All of it, on every platform: permission bits, group,
  Linux and macOS ACLs and the Windows explicit access list. Where throng cannot reproduce it on a replacement file,
  it writes into the existing file under its existing protection. (FR-090a)
- Q: Does a terminal's reported folder on a network share count as on this machine? → A: Yes. Any absolute path this
  machine can open counts, shares included; throng ignores only relative paths, other schemes and malformed reports.
  (FR-009)
- Q: What does the first-start program dialog look like and say? (MT-06 feedback) → A: It is wide, and it opens with
  the maintainer's text: "Thank you for choosing throng!", then "throng runs other programs in the background, and has auto-detected the following paths. Please confirm, change, or deny each program."
  Programs sit in groups under headers, terminals together. Each entry shows its state in the theme's colours: green
  with a tick when the path names a program, orange with a warning triangle when nothing was found, the path names
  nothing or it is not set, red with a stop circle when denied. The dialog uses the selected theme's styles.
  (FR-014f to FR-014i)
- Q: How does the user refuse a program? (MT-06 feedback) → A: Each entry has a Deny button. throng stores a denied
  program as denied, never detects or offers it again, and disables what relies on it, saying so with a link to its
  setting. A denied program raises no missing-program notice. Confirm stays the dialog's only way out. (FR-014j)
- Q: What does F1 do in the dialog? (MT-06 feedback) → A: It opens throng's help on the section that describes the
  dialog and each of its entries, wherever focus is in the dialog. (FR-014k)
- Q: Can the user see the dialog again? (MT-06 feedback) → A: A Preferences button shows it again at the next start.
  The button changes no setting; it only clears the record that the dialog was seen. The dialog then lists every
  program with its stored value. *Derived: the next start, because the dialog gates every program start at startup.*
  (FR-014l)
- Q: Can the user put the program dialog off? (MT-06 second pass) → A: Yes: **I'll do this later** closes it without
  storing anything; throng starts no program until Confirm, and the dialog returns at every start until then.
  (FR-014m)
- Q: What does the dialog's layout and each entry look like? (MT-06 second pass) → A: The content fills the dialog in
  up to three responsive columns; each entry's actions are icon buttons with popovers, including restoring the
  detected path after a Clear; the consequence reads "Without it, ...". (FR-014n to FR-014p)
- Q: What does Deny do to the path? (MT-06 second pass) → A: It keeps the path and only withdraws throng's
  permission to start it. (FR-014q)
- Q: Where do the program settings live in Preferences? (MT-06 second pass) → A: One entry that opens the dialog,
  plus **Reset / show program dialog at startup**. A feature turned off by a program shows a card with a cog button
  to the dialog and a dismiss button. (FR-014r to FR-014t)

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A link never runs a program (Priority: P1)

You clone a repository and open it in throng. Its README mentions a tool in the repo, and a program you run in a
terminal prints a link to it. You Ctrl+click both to see what they point at. throng shows you the item in the OS
file manager with it selected, and tells you in the panel that it did not run it. If you do want to run it, you
choose Open Program by name from the link's menu.

**Why this priority**: A security boundary. Today a followed link can start a program that came with a cloned
repository, with no prompt, while the user believes they are opening a file.

**Independent Test**: In a project holding an executable the editor cannot show as text, and on macOS an
application bundle, Ctrl+click a link to each from an editor, a terminal and a preview with Open unsupported files in
the OS on. No process starts, the OS file manager shows each item selected, and the panel shows one not-run notice
per click. Open Program from the link menu still runs the executable.

**Acceptance Scenarios**:

1. **Given** Open unsupported files in the OS is on and the project holds an executable the editor refuses as
   binary, **When** the user Ctrl+clicks a link to it in an editor, a terminal, a preview body or front matter,
   **Then** nothing runs, the OS file manager opens with the file selected, and one inline notice in that panel names
   the file and says throng did not run it.
2. **Given** a link to an executable throng can open as text, such as a script, **When** the user Ctrl+clicks it in
   the project, **Then** it opens in throng as its text, as 045 FR-114 says.
3. **Given** a file the operating system would run when opened, whatever its name, **When** throng classifies it on
   Windows, Linux or macOS, **Then** it counts as executable.
4. **Given** an application bundle on macOS, in the project or not, **When** the user Ctrl+clicks a link to it or
   chooses Open in OS Explorer on its File Explorer row, **Then** the OS file manager shows the bundle selected and
   the application does not start.
5. **Given** a link to a missing location outside the project whose parent folder is an application bundle, **When**
   the user follows it, **Then** throng reveals the bundle and does not launch it.
6. **Given** an executable, **When** the user chooses Open Program by name from the link menu, **Then** it runs, as
   045 FR-170 says.
7. **Given** Open unsupported files in the OS is on and the ask-first setting is on, **When** the user double-clicks
   or presses Enter on a file throng cannot open in File Explorer, opens one from Quick Open, or drops one on a panel,
   **Then** the external-link prompt names the file and offers to open it in the OS, with a button that shows the
   setting in Preferences; nothing reaches the OS until the user confirms.
8. **Given** that prompt, **When** the user confirms, **Then** throng hands the file to the OS exactly as Open in OS
   Default Program does, executable or not, as an OS file manager's double-click would.
9. **Given** the ask-first setting is off, **When** the user opens such a file the same way, **Then** throng hands it
   to the OS with no prompt.
10. **Given** any file, **When** the user chooses Open in OS Default Program from a menu, **Then** throng hands it to
    the OS with no prompt.

---

### User Story 2 - Links and terminal output stay on this machine until you say otherwise (Priority: P1)

A link in a terminal or a file can point at a location on another computer. When you Ctrl+click it, throng asks
first, in the prompt it uses for web links, and names the machine. throng contacts that machine only after you choose
Open. Separately, only your shell's own integration can tell throng where the terminal is, so program output cannot
change where the terminal starts next time.

**Why this priority**: A security boundary. throng must not contact another machine on the user's behalf until the
user agrees to it.

**Independent Test**: With a file system that records every access, follow a link to a location on another machine
from a terminal and from an editor; no access reaches that location before the prompt's Open, and none after Cancel.
Feed a terminal output that its shell's integration did not produce, restart the panel, and confirm the start
directory is unchanged and throng checked no location outside the project.

**Acceptance Scenarios**:

1. **Given** a terminal or editor link whose target is on another machine, **When** the user Ctrl+clicks it,
   **Then** the link prompt appears naming the full target with its host, and throng has not contacted that machine.
2. **Given** that prompt, **When** the user chooses Cancel, presses Esc or closes it, **Then** throng contacts nothing
   and opens nothing.
3. **Given** that prompt, **When** the user chooses Open, **Then** the link follows the existing rules for its class
   (045 FR-157, FR-158a).
4. **Given** a link to another machine, **When** the user opens its link menu, **Then** throng contacts nothing to
   draw the menu and draws the rows that need a check disabled, as for an unresolved link (045 FR-170a).
5. **Given** a project whose root is on a network share, **When** the user follows a link to a file on that same
   share, **Then** no prompt appears and the link behaves as today.
6. **Given** a terminal whose flavour does not report its directory through shell integration, or has integration
   off, **When** its output contains anything at all, **Then** the panel's directory and remembered directory do not
   change.
7. **Given** a terminal whose shell integration is on, **When** a program's output, rather than the shell's
   integration, carries a directory, **Then** the panel's directory does not change.
8. **Given** a remembered directory that lies outside the project, **When** the panel starts, **Then** it starts at
   the project root and throng does not check whether that directory exists.

---

### User Story 3 - Opening a folder or running an installer never runs a program planted there (Priority: P1)

You clone a repository you do not trust, open a shell in it and type `throng .`, or right-click the folder in
Explorer and choose Open as throng project. throng opens the folder, lists it in the explorer and starts terminals in
it, and runs no program that came with the repository. Later you run the throng setup from a Downloads folder full of
other downloads. The setup runs only its own payload and the operating system's own tools, at user level or
elevated. When throng's background component tidies up after an earlier run, it ends only what throng's earlier run
left behind for your account.

**Why this priority**: A security boundary. A hostile repository or download folder must never run code as the user,
or as administrator during a machine-wide install. The clean-up half guards other accounts' and other applications'
processes on a shared machine.

**Independent Test**: On each platform, place a stand-in program that records whether it starts in the launch
folder, an opened project folder and the folder an installer runs from. Launch throng from that folder by every entry
point, open the explorer and a terminal of each flavour, end the terminal, quit, then install and uninstall. The
stand-in never starts. Separately, start a headless terminal host from another application, let its parent exit, and
start throng's background component: the foreign host keeps running.

**Acceptance Scenarios**:

1. **Given** a folder that holds programs that came with it, **When** the user starts throng from a shell in that
   folder, **Then** throng opens the folder and runs none of those programs.
2. **Given** the same folder, **When** the user opens it through the file-manager item, a shortcut that starts in it,
   or a second launch handed to a running throng, **Then** throng runs none of those programs for the life of throng
   and its background component.
3. **Given** an opened project that holds such programs, **When** the explorer lists the project and the user opens,
   uses and ends a terminal of every flavour, **Then** throng runs none of them.
4. **Given** the setup in a folder that holds other downloaded programs, **When** the user installs per-user or
   machine-wide, or uninstalls, **Then** none of those programs runs and the install or uninstall completes.
5. **Given** a headless terminal host that another application started and whose parent has exited, **When**
   throng's background component starts, **Then** the clean-up leaves that host running.
6. **Given** an elevated throng on a machine where another account has processes, **When** the clean-up runs,
   **Then** no process of the other account ends.
7. **Given** terminal hosts that throng's own crashed background component left behind, **When** the next background
   component starts, **Then** the clean-up ends them, as it does today.
8. **Given** a first start with no confirmed program paths, **When** throng opens, **Then** one dialog lists each
   helper program and shell with the path throng detected and what throng uses it for; Esc, clicking outside and
   closing do nothing; Confirm stores every path as shown, and throng starts none of them before that.
9. **Given** a confirmed path the user later changes in Preferences, **When** throng next needs that program,
   **Then** it starts it from the new path, and throng never changes the path on its own.
10. **Given** a stored path that no longer names a program, **When** a feature needs it, **Then** throng starts
    nothing in its place, raises one notice naming the program and what will not work, with a button that shows its
    setting in Preferences, and the feature degrades as it does when the program is absent.
11. **Given** the user cleared a program's path in that dialog, **When** they reach a feature that relies on it,
    **Then** the feature is disabled and says so, with a link to the setting.
12. **Given** the first-start program dialog, **When** it opens, **Then** it begins with "Thank you for choosing
    throng!" and the confirm, change or deny instruction, lists programs under group headers with terminals together,
    and shows each full path without cutting it short at a window width of 1280 pixels.
13. **Given** a program detected at a path that names a program, one with nothing found, and one the user denies,
    **When** the dialog shows them, **Then** the first is green with a tick, the second orange with a warning
    triangle, the third red with a stop circle, and switching theme beforehand changes those colours to the theme's.
14. **Given** the user denies a program and confirms, **When** they reach a feature that relies on it or start throng
    again, **Then** the feature is disabled and says so with a link to the setting, no missing-program notice
    appears, and no later start offers that program again.
15. **Given** focus anywhere in the dialog, **When** the user presses F1, **Then** throng's help opens on the section
    describing the dialog and its entries, and the dialog stays open.
16. **Given** the user has confirmed the dialog, **When** they click the Preferences button that shows it again and
    restart throng, **Then** the dialog lists every program with its stored value, and no setting changed before
    they confirmed.
17. **Given** the first-start dialog, **When** the user clicks **I'll do this later**, **Then** it closes, nothing is
    stored, features that need a program say it is not set, and the dialog shows again at the next start; only
    Confirm stops it showing.
18. **Given** a 1920-pixel window, **When** the dialog opens, **Then** its groups fill the width in three columns,
    and narrowing the window stacks them into two, then one.
19. **Given** an entry with a detected path, **When** the user clears it and then clicks the restore icon, **Then**
    the detected path is back; each entry action is an icon whose popover names it.
20. **Given** a program with a path, **When** the user denies it and confirms, **Then** Preferences still shows its
    path as denied, and allowing it again uses that path.
21. **Given** a feature off because a program is denied, **When** the user reaches it, **Then** a card says so with a
    cog button that opens the program dialog and a dismiss button; dismissed, it stays away until the next start.

---

### User Story 4 - Your background component and terminals answer only to you (Priority: P1)

You share a machine with other accounts: a lab box, a remote desktop server, a family PC. You start throng, it
reaches its background component, and your terminals open. Nothing another account runs can stand in for your
background component, read your terminal output, end your terminals or stop throng from starting. When throng runs as
administrator, the host behind your non-elevated terminals serves your background component alone. If throng cannot
reach its own background component, one notice says so in plain words.

**Why this priority**: A security boundary between accounts (020 FR-013). A breach would expose typed passwords and
terminal output, and would let another account end your work or keep throng from starting.

**Independent Test**: On each platform, sign in as two accounts and start throng in each, in both orders. Each
reaches only its own background component, and each account's channels refuse the other account. On Windows, the
elevated case's terminal host keeps serving terminals while other processes on the machine try to reach it. Contract
tests on each platform seam prove the owner guarantee without a second account.

**Acceptance Scenarios**:

1. **Given** another account on the machine runs throng or any other program first, **When** you start throng,
   **Then** throng starts, reaches your own background component, and your terminals work.
2. **Given** throng cannot confirm that a background component it reached is your own, **When** it connects,
   **Then** it sends nothing, ends no process, and raises one notice saying it could not reach its own background
   component.
3. **Given** a local account and a domain account on one machine, **When** both run throng, **Then** each has its own
   background component and neither sees the other's terminals.
4. **Given** throng runs as administrator with non-elevated terminals open, **When** any other process on the
   machine tries to reach their terminal host, **Then** it receives nothing, and the terminals keep running and
   delivering output to your panels.
5. **Given** the per-user runtime folder throng would use on Linux or macOS is unavailable to you, **When** you start
   throng, **Then** throng starts, and nothing tells you to remove a folder you lack the rights to remove.

---

### User Story 5 - Paste and drop into a terminal never run a command you did not submit (Priority: P1)

You copy two lines from a README, a web page or a preview and press Ctrl+V at a bash prompt. Both lines sit on the
command line until you press Enter. If your shell has not turned on bracketed paste, throng shows you the text first
and asks, in the dialog it uses before opening an external link, with a button that takes you to the setting. You drag
a file onto the terminal, and its path lands on the command line as one argument, whatever the file is called.
Nothing runs until you press Enter.

**Why this priority**: A pasted or dropped line that runs at once executes code the user never chose to run. That
crosses a security boundary.

**Independent Test**: At a bash prompt with bracketed paste on, paste a two-line command through Ctrl+V,
Shift+Insert and the menu's Paste; neither line runs. Turn bracketed paste off in the shell and paste again: the
prompt appears, and Cancel sends nothing. On Linux, drop files with a range of unusual names onto the terminal:
nothing runs.

**Acceptance Scenarios**:

1. **Given** a shell that has enabled bracketed paste, **When** the user pastes text holding line breaks through any
   paste route, **Then** the shell receives it as one bracketed paste and runs nothing until the user presses Enter.
2. **Given** a shell that has enabled bracketed paste, **When** the user pastes any text at all, **Then** the whole
   paste arrives inside one bracketed paste and runs nothing.
3. **Given** a shell that has not enabled bracketed paste and the multi-line paste setting on, **When** the user
   pastes text holding a line break, **Then** throng shows the confirm dialog with the text, Change in Preferences,
   Cancel (focused) and Paste, and sends nothing yet.
4. **Given** that dialog, **When** the user picks Cancel, presses Esc or the window closes, **Then** nothing reaches
   the terminal.
5. **Given** that dialog, **When** the user picks Paste, **Then** throng sends the text once, exactly as copied, and
   returns focus to the terminal.
6. **Given** that dialog, **When** the user picks Change in Preferences, **Then** Preferences opens revealing the
   multi-line paste setting.
7. **Given** the multi-line paste setting off, **When** the user pastes multi-line text into a shell without
   bracketed paste, **Then** throng sends it with no prompt.
8. **Given** a paste with no line break, **When** the user pastes it into any shell, **Then** throng sends it with no
   prompt.
9. **Given** a file with any name, **When** the user drops it onto a terminal, **Then** either its path lands on the
   line as one argument naming that file, or the drop inserts nothing and one notice says the name cannot be
   inserted; in neither case does a command run.
10. **Given** an ordinary file name, **When** the user drops it onto a terminal, **Then** throng inserts the path as
    before: bare, or double-quoted when it holds whitespace, followed by a space with the cursor before it (024
    FR-004b, FR-005).

---

### User Story 6 - Terminal output cannot freeze throng's terminals (Priority: P1)

You run cat on a large file from a repository you cloned, or ssh to a host that prints a stream of keyboard-mode
changes. The terminal prints it and carries on. Every other terminal in every project and window keeps echoing what
you type, resizing and attaching while it does.

**Why this priority**: Half a megabyte of output can block the background component for about 40 seconds today, and
the cost grows with the square of the output. Principle XII (Responsive UI) is non-negotiable.

**Independent Test**: Feed 100,000 keyboard-mode saves (about 500 KB of output) through the terminal's keyboard-mode
handling, in the background component and in the view. Both finish well under 100 ms and the saved history stays at
its bound. Print the same file in one terminal while typing in another; echo stays prompt.

**Acceptance Scenarios**:

1. **Given** a program that saves its keyboard mode more times than the history holds, **When** the history is full
   and another save arrives, **Then** throng drops the oldest entry and keeps the newest, as the kitty keyboard
   protocol specifies.
2. **Given** 100,000 keyboard-mode saves in one terminal's output, **When** throng processes them, **Then** the work
   takes time proportional to the output's length and the history holds no more than its bound.
3. **Given** one terminal printing that output, **When** the user types in another terminal, **Then** echo latency
   stays within 061 SC-002's bound.
4. **Given** a terminal whose history reached its bound, **When** a view reattaches or the app restores the
   terminal's keyboard mode, **Then** the restored history holds no more than the bound.
5. **Given** a program that restores more modes than remain after eviction, **When** it does, **Then** the terminal
   falls back to no keyboard enhancement, never an error.

---

### User Story 7 - A hostile file cannot freeze, exhaust or escape a preview (Priority: P1)

You clone a repository or download a file and open it in a preview. Someone built the file to hurt: a small workbook
that claims thousands of columns per row, a Markdown file full of unclosed link brackets, a task list with one
enormous blank line, a PDF with an enormous page box, an SVG that declares a huge size, a Mermaid embed with a
disguised path, or a theme file whose colour values hold markup. You open it, scroll it, tick a checkbox or copy it.
throng stays responsive in every window. The preview shows the content, draws it at a bounded resolution, or shows
one inline notice saying why it will not, and nothing in the file reaches beyond the preview or the project.

**Why this priority**: A file of a few hundred kilobytes, well under every size limit, can crash a window and every
panel in it, or hold the whole app for minutes. Principle XII is non-negotiable and 074 FR-025 already promises this
bound for images.

**Independent Test**: Generate each hostile fixture (sparse wide workbook, unclosed-bracket Markdown,
long-whitespace task file, oversized PDF page, oversized SVG, disguised embed path, theme with a non-colour value) and
open it in a preview. Each opens, draws bounded or shows its notice within the success-criteria budgets, the window
answers input throughout, and throng touches no file outside the project.

**Acceptance Scenarios**:

1. **Given** a workbook of about 1 MB whose rows hold cells only in the first and the last possible column, **When**
   the user opens it in a Spreadsheet preview, **Then** the preview shows the sheet or one inline notice naming the
   bound, and the window keeps answering input and does not crash.
2. **Given** a Markdown file of several MB that holds unclosed wikilink or embed brackets, **When** the user opens its
   preview or edits its parent editor, **Then** the preview renders in time that grows in line with the file's size,
   and the window keeps answering input.
3. **Given** a Markdown file with a task list and one line of 200,000 spaces, **When** the user ticks a checkbox in
   its preview, **Then** the toggle lands within the toggle budget and no window stops answering.
4. **Given** a PDF page whose drawing at the current zoom and display density would exceed the page pixel bound,
   **When** the page paints, **Then** it paints at the highest resolution inside the bound, stretched to its
   laid-out size, and the window keeps answering.
5. **Given** an SVG of a few hundred bytes that declares a size far above the picture pixel bound, **When** the user
   chooses Copy Image or copies a rich-text selection holding it, **Then** the clipboard receives an image no larger
   than the bound and the window keeps answering.
6. **Given** a Markdown embed whose path, once fully decoded, points outside the project, **When** the preview
   resolves it, **Then** it shows the outside-project notice whether or not that file exists, and throng never
   inspects the outside path.
7. **Given** a theme file whose colour value is not a colour, **When** any window draws with that theme, **Then**
   throng ignores that value as a colour and nothing in it becomes markup, style rules or script in any window.

---

### User Story 8 - Only master can sign or publish, and the signing key meets no third-party code (Priority: P1)

The maintainer cuts a release by tagging a commit on master, and the pipeline signs the package repository indexes
and publishes without anyone approving it (065). That bargain holds only while two things stay true: a release tag
can only point at reviewed master history, and the key that signs the apt and dnf indexes never shares a job with
code fetched from the package registry. Today the first rests on a refusal inside the workflow file that the tagged
commit itself supplies, and the second fails because the signing job installs packages after the key is in place.
The maintainer wants both guarantees held by something a branch commit or a poisoned dependency release cannot
change.

**Why this priority**: The signing key vouches for every Linux install and upgrade, and the on-master rule is 065's
only stand-in for human review.

**Independent Test**: Static tests over the release workflow fail when the signing job installs packages or loads a
module beyond the runtime's built-ins anywhere in the job. The release preflight, run against the live repository,
reports a missing or too-loose release-tag rule.

**Acceptance Scenarios**:

1. **Given** the repository as configured for release, **When** an account without the maintainer role tries to
   create, move or delete a release-version tag, **Then** the repository refuses it and no release workflow starts.
2. **Given** a release-version tag, **When** the release run reaches the job that holds the repository signing key,
   **Then** that job installs no package and runs no code beyond the platform runtime's built-ins and the system
   signing tool, from its first step to its last.
3. **Given** the release-tag rule is missing or admits more than the maintainer role, **When** the release preflight
   runs, **Then** it reports the drift, and the runbook applies the rule itself before the version is settled.
4. **Given** the signing job needs the names of the package files it indexes, **When** it receives them, **Then** they
   arrive as data from a job that holds no secret, and the signing job refuses any value that is not a plain file
   name of the declared form.
5. **Given** the maintainer re-cuts an unpublished tag under 065 FR-011, **When** they delete and push it again,
   **Then** the release-tag rule allows it.

---

### User Story 9 - Installing and uninstalling change only what throng owns (Priority: P1)

You keep PATH entries that name variables, such as one that follows JAVA_HOME. You install throng with the default
Add to PATH option, and later uninstall it. Your PATH keeps every other entry as you wrote it, and switching
JAVA_HOME still switches java in a new terminal. A colleague whose profile or download folder has a dollar sign or a
backtick in its name installs the MSI, asks for an all-users install and accepts the administrator prompt: the
elevated install proceeds, and an upgrade while throng is open still names who is using it. On a shared machine, the
installer writes nothing where another account can read or plant it.

**Why this priority**: Silent damage to the user's environment that survives uninstall, plus an installer step that
leaves the user with no wizard and an error. Both break the install boundary 020 and 058 set.

**Independent Test**: Seed a user and a machine PATH that hold variable-named entries and record their exact text and
value kind. Install and uninstall with the PATH option at each scope: both values come back identical in text and
kind, apart from throng's own entry while installed. Run the MSI from, and install into, folders whose names contain
each awkward character, and drive the elevation and in-use paths. On a two-account machine, have one account
pre-create files in the shared locations and run an install as the other: the installer writes nothing to them.

**Acceptance Scenarios**:

1. **Given** a PATH whose entries name environment variables, **When** the setup adds throng to PATH, **Then** every
   other entry keeps its exact text and PATH still expands variables.
2. **Given** that install, **When** the user uninstalls, **Then** PATH loses only throng's entry and keeps its value
   kind.
3. **Given** an MSI saved in, or installing into, a folder whose name contains a dollar sign, a backtick or a single
   quote, **When** the user chooses all users and accepts the administrator prompt, **Then** the elevated install
   opens the same package and proceeds.
4. **Given** a per-user or machine-wide install under such a folder with throng running, **When** the user starts an
   upgrade, **Then** the in-use check finds the running copy and behaves as 058 FR-016a and 020 FR-018 require.
5. **Given** another account has created a file in a location every account can write, **When** any account
   installs or uninstalls throng, **Then** the installer writes nothing to that file.

---

### User Story 10 - Undoing a paste or drop never destroys work (Priority: P1)

You drag a folder from the OS file manager into a project, or paste a file over one that already exists and choose
Replace. Over the next days you edit the pasted files and add new ones inside the folder. Later you press Ctrl+Z in
the File Explorer, perhaps by accident, perhaps after a restart brought the old undo entry back. Today throng deletes
every pasted copy for good, your edits and new files with it, and nothing lands in the Recycle Bin. When the bin was
emptied in between, throng deletes the copies first and only then finds it cannot bring back the replaced originals,
so the path holds neither version. After this story an undo either reverses the whole paste, sending the copies to
the Recycle Bin, or tells you why it cannot and changes nothing.

**Why this priority**: Data loss on a single keystroke, from an undo entry that can be weeks old because the stacks
persist across restarts.

**Independent Test**: Against a real temp folder, run an inbound copy, then write a new file inside the placed folder
and undo: the undo refuses, every file is byte-identical to before, and one warning names the changed item. Repeat
without the change: the copies are in the Recycle Bin or Trash and nothing was deleted permanently. Repeat a Replace
paste with a Recycle Bin that cannot give the original back: the undo refuses and the pasted copy is still there.

**Acceptance Scenarios**:

1. **Given** a folder dropped in from the OS file manager, **When** the user edits a file inside it, saves, and
   presses Ctrl+Z in the explorer, **Then** nothing changes on disk and an error notice names the edited file and
   says the undo cannot run because it changed since the paste.
2. **Given** a folder pasted into a project, **When** the user adds a new file inside it and presses Ctrl+Z, **Then**
   nothing changes on disk and the error notice names the folder.
3. **Given** a paste or drop whose copies are unchanged, **When** the user presses Ctrl+Z, **Then** every copy goes
   to the Recycle Bin (the Trash on Linux and macOS), any item it replaced comes back, and no copy is deleted
   permanently.
4. **Given** a Replace paste whose replaced original no longer sits in the Recycle Bin, **When** the user presses
   Ctrl+Z, **Then** the pasted copy stays in place, nothing else changes, and the error notice says the original can
   no longer be recovered.
5. **Given** an undo that passes validation, **When** one of its steps fails part-way, **Then** throng puts back the
   steps it already took and names any item it could not put back.
6. **Given** a copy that fails part-way, **When** another program had created an item of the same name at the
   destination, **Then** that item stays as it was.

---

### User Story 11 - Undo of a delete brings back your own file (Priority: P1)

You select three files and press Delete. Another program has one of them locked, so throng reports it, and the other
two go to the Recycle Bin. You press Ctrl+Z to get them back, and today throng undoes an earlier operation instead,
because the partly failed delete recorded no undo entry. On Windows set to German or French, every undo of a delete,
and every undo of a Replace paste, fails even though the item sits in the bin. After this story, Ctrl+Z restores
exactly the items you deleted, from your own trash, in any display language.

**Why this priority**: A broken undo of a delete takes away the user's way back to their files, and the shared-machine
case is a security boundary between accounts.

**Independent Test**: Delete three files with one of them locked, then undo: the two recycled files return. On
Windows with a non-English display language, delete a file and undo: it returns. On Linux, on a machine where another
account has also placed items, delete a project file and undo: throng restores the user's own trashed copy, or
refuses, and never anything else.

**Acceptance Scenarios**:

1. **Given** three selected files with one locked by another program, **When** the user deletes them and then presses
   Ctrl+Z in the explorer, **Then** the two files that reached the Recycle Bin return to their paths and no earlier
   operation is undone.
2. **Given** a partly failed delete, **When** it completes, **Then** each removed file loses its manual language
   override, as a fully successful delete's files do.
3. **Given** Windows with a non-English display language, **When** the user deletes a file from the explorer and
   presses Ctrl+Z, **Then** the file returns from the Recycle Bin to its original path.
4. **Given** Windows with a non-English display language, **When** the user undoes a paste that replaced a file,
   **Then** the replaced file returns from the Recycle Bin.
5. **Given** a Linux machine shared with other accounts, **When** the user deletes a project file and presses Ctrl+Z,
   **Then** throng restores only the item the user's own account trashed, and refuses under 024 FR-008 when it finds
   none.

---

### User Story 12 - Saves, copies and searches respect what a file is (Priority: P1)

You keep an owner-only secrets file in a project on a shared Linux server and save it from throng. You paste a build
script into another folder and expect it to stay executable. You paste a folder into a cloned repository, not knowing
that a link in the repository points somewhere outside it. You run Find in Files over a project that happens to
contain a link to a device or a named pipe. After this story, each of these operations keeps the file's permissions,
stays inside the project, and finishes. A power cut seconds after a save leaves the old content or the new, never an
empty file.

**Why this priority**: Covers a confidentiality boundary between local accounts, the project-root confinement rule
(Principle I), and a hang that blocks saves, so the user can lose work.

**Independent Test**: Save an owner-only file and confirm that no other account can read any of the new content at
any moment of the save. Paste a 0755 script and an owner-only file and compare modes. Paste a same-named folder into a project root
holding a link to an outside folder and confirm nothing outside changes. Run Find in Files over a temp project holding
a link to a device and a named pipe: the scan completes, counts both as skipped, and an editor save still finishes.

**Acceptance Scenarios**:

1. **Given** an owner-only file on Linux or macOS, **When** the user saves it, **Then** no other account can read any
   of the new content at any moment of the save, and the saved file keeps its permissions.
2. **Given** a save that completed, **When** the machine loses power seconds later, **Then** the file holds either
   the content before the save or the saved content, never an empty or partial file.
3. **Given** an executable script and an owner-only file, **When** the user copies and pastes them, or moves them
   across volumes or with Keep both, **Then** each result keeps its source's permissions, and a moved item keeps its
   modified time.
4. **Given** a project holding a link that resolves outside the project root, **When** the user pastes or drops a
   folder whose name clashes with the link, **Then** nothing outside the project root changes, the clash prompt
   offers the link as one item, and Replace replaces the link itself.
5. **Given** a project holding a link to a device and a named pipe, **When** the user runs Find in Files, **Then**
   the scan completes, counts both in the one skipped count, and other file operations keep working.
6. **Given** the same project, **When** the user opens either entry in an editor from the tree, Quick Open or a link,
   **Then** throng refuses it as a file it cannot open as text.

---

### User Story 13 - Stored state survives an offline drive and an interrupted upgrade (Priority: P1)

Your project lives on a USB drive, a network share or a mounted volume. You unplug the drive or the VPN drops, and you
open throng. Your manual language choices and CSV column widths are still there when the drive comes back.
Separately, throng is killed or the machine loses power while it upgrades its store. On the next start, throng
finishes the upgrade and opens normally, with no store to delete by hand.

**Why this priority**: Data loss. An offline drive wipes per-file state for a whole project with no way back, and an
interrupted upgrade can leave throng unable to start at all.

**Independent Test**: Integration: set overrides for files in a project whose root then becomes unreachable, run the
prune, and confirm every row survives; make the root reachable with one file deleted and confirm only that row goes.
Integration: for every migration, stop between the step and its version record, restart, and confirm the store
reaches the latest version; replay every migration against a store that already has its changes and confirm it
succeeds and changes nothing.

**Acceptance Scenarios**:

1. **Given** a project whose root folder is unreachable, **When** throng prunes stored per-file state, **Then** it
   removes nothing for that project.
2. **Given** a reachable project in which the user deleted one file with an override, **When** throng prunes,
   **Then** it removes that file's row only.
3. **Given** throng stops at any point while it upgrades the store, **When** it starts again, **Then** the background
   component starts and the store ends at the latest version with no data duplicated or lost.
4. **Given** a store an earlier build left part-upgraded, **When** throng starts, **Then** it heals the store and
   opens normally.
5. **Given** two background components start at the same moment on a fresh store, **When** one wins, **Then** the
   other exits as the expected loser, and no migration error reaches the user or the log as a failure.

---

### User Story 14 - One file stays one document, and every edit command changes what it says (Priority: P1)

You keep AGENTS.md in a repo with CLAUDE.md as a symbolic link to it, and you open both from the File Explorer.
throng focuses the one editor it already has rather than opening a second, so a save through either name can never
write stale text over the other. You mirror that editor into a sub-workspace window and set its language to Go; both
windows switch language and indentation together, and a Tab press in either window inserts the same character. When
main is busy, you type a character straight after a large paste and press Ctrl+Z: throng undoes the character first,
and Ctrl+Y brings it back. You press Ctrl+X twice on a line: throng removes two lines, and each one it removed went to
the clipboard.

**Why this priority**: Every defect here corrupts or loses file content without telling you. Principle XI (one
document, one state) is the rule each one breaks.

**Independent Test**: With a real temporary folder holding a file and a symbolic link to it, open both spellings and
check throng holds one document. With two views of one document in two windows, change the language in one and check
the other. With the authority's replies delayed, drive undo after buffered typing and a double cut, and compare the
view's text, the authority's text and the clipboard.

**Acceptance Scenarios**:

1. **Given** AGENTS.md is open and CLAUDE.md links to it, **When** the user opens CLAUDE.md from the File Explorer,
   **Then** throng focuses the existing AGENTS.md editor and opens no second editor.
2. **Given** a file open under one spelling and a clean editor, **When** another program or another path writes the
   same real file, **Then** the editor reloads the new content; if the editor holds unsaved changes, it shows the
   changed-on-disk notice instead.
3. **Given** an editor mirrored into a sub-workspace window, **When** the user sets the language override in either
   window, **Then** both windows show the new language and both insert the same indentation unit on Tab, without
   reopening.
4. **Given** an empty file with no inferable indentation mirrored across two windows, **When** the user pastes
   indented text in one window and the second view mounts afterwards, **Then** both views use the one indentation the
   document inferred.
5. **Given** buffered typing still on its way to the document's authority, **When** the user presses Ctrl+Z,
   **Then** throng undoes the newest typing first, and Ctrl+Y restores it.
6. **Given** deletions still on their way to the authority, **When** the user presses Ctrl+Z, **Then** the view's
   text equals the document's text and the caret stays inside the document.
7. **Given** the caret on line N and a slow clipboard reply, **When** the user presses Ctrl+X twice, **Then** the
   document loses exactly lines N and N+1, and the clipboard holds line N+1.

---

### User Story 15 - Closing throng, or the operating system ending the session, keeps every edit and the window (Priority: P1)

You type a line and press Alt+F4 at once. throng does not warn you about unsaved editors (006 FR-040), so it writes
your last keystroke to the recovery file before it exits, and the next launch restores it. On Windows you move the
window, change a split and then sign out, or let Windows Update restart the machine with throng still open. When you
sign back in, throng opens where you left it, with the layout, the recovery content and the terminal attention marks
you had.

**Why this priority**: A close without warning is safe only because throng promises the recovery file holds
everything you typed. Losing the last keystrokes on close, or every save-on-quit step on a Windows sign-out, breaks
that promise and loses typed text with no notice.

**Independent Test**: Dispatch an editor change and run the shutdown path without letting any timer fire, then read
the recovery file. On Windows, raise the operating system's end-of-session signal on a running instance and check
that geometry, layout, recovery content and attention marks reach disk.

**Acceptance Scenarios**:

1. **Given** a document with an edit made a moment ago, **When** the user closes throng by any route (window close,
   the system quit, a Linux power-off or logout), **Then** the recovery file holds that edit and the next launch
   restores it.
2. **Given** throng open on Windows after the user moved and resized the main window, **When** the user signs out,
   restarts or shuts down, **Then** the next launch opens the window at that size and position.
3. **Given** throng open with changed layout, unsaved editors and terminal attention marks, **When** the operating
   system ends the session on any platform, **Then** the next launch restores the layout, the editors' unsaved
   content and the marks.
4. **Given** the operating system ends the session, **When** throng runs its save-on-quit, **Then** throng shows no
   question and does not stop the sign-out, restart or shutdown.

---

### User Story 16 - Destroying a tab or a sub-workspace ends what it holds and keeps unsaved text (Priority: P1)

You destroy a tab that holds a terminal running a dev server and an editor with typed but unsaved text. throng asks
whether to save the file first, names it, and lets you cancel. Once you confirm, the server stops, the port frees,
and any copy of that tab's panels you synced into a sub-workspace disappears from that window too. Deleting a
sub-workspace from the Sub-workspaces panel does the same for the terminals and editors that sub-workspace owns,
whether its window is open or not. Every route that destroys a tab or a sub-workspace behaves the way destroying its
panels one at a time already does.

**Why this priority**: Today a destroyed tab or sub-workspace leaves its shells and their child processes running
with nothing left to show or end them, and destroys unsaved editor text with no save prompt. One is a resource and
port leak the user cannot see; the other is silent data loss.

**Independent Test**: In a project, put a terminal running a long sleep and a dirty editor in a second tab, sync the
terminal panel into a sub-workspace, then Destroy Tab. The save prompt names the file. After confirming, the shell and
its child are gone from the OS process list and the sub-workspace no longer shows the panel, live or after a restart.
Repeat for Destroy Other Tabs, the last tab of a sub-workspace, the last panel of a sub-workspace, and Destroy on a
sub-workspace row with its window open and closed. A component test per route asserts the session ends and the dirty
prompt runs before throng releases any document.

**Acceptance Scenarios**:

1. **Given** a project tab holding a terminal with a running process, **When** the user destroys the tab and accepts
   the confirmations, **Then** the terminal session and every process under it end exactly once.
2. **Given** a project tab whose panel the user also synced into a sub-workspace, **When** the user destroys the tab
   in the main window, **Then** the confirmation carries the highlighted warning naming that sub-workspace, and the
   panel leaves the sub-workspace's open window and its saved layout.
3. **Given** that synced panel was the sub-workspace's only panel, **When** the user destroys the tab from the
   project, **Then** throng deletes the sub-workspace.
4. **Given** a tab destroyed inside a sub-workspace window that holds a cloned project terminal and an owned terminal,
   **When** the destroy completes, **Then** the project's terminal keeps running and the owned terminal ends.
5. **Given** a tab, or several tabs under Destroy Other Tabs, holding dirty editors, **When** the user starts the
   destroy, **Then** one save, discard or cancel prompt names every dirty file before any destroy confirmation.
6. **Given** that prompt, **When** the user chooses Cancel, or chooses Save and a save fails or is cancelled,
   **Then** no tab, panel, terminal or document changes.
7. **Given** the Destroy Tab confirmation level set to none, **When** the user destroys a tab with a dirty editor,
   **Then** the save prompt still appears.
8. **Given** a dirty editor whose document another surviving panel still shows, **When** the user destroys its tab,
   **Then** no prompt asks about that file and the document stays open in the other panel.
9. **Given** a sub-workspace that owns a running terminal and a dirty editor, with its window open or closed,
   **When** the user chooses Destroy on its row in the Sub-workspaces panel, **Then** the save prompt names the file,
   and after confirming the owned terminal ends and throng releases the owned editor, while cloned project panels
   keep running in the project.

---

### User Story 17 - An edit made in a preview lands where the user aimed (Priority: P1)

You work in a CSV Preview Editor or tick tasks in a Markdown preview. You delete a row in a large CSV and type into the
next cell before the grid finishes redrawing. You insert a column to the left of a column you widened. You tick a
checkbox whose source line is written in an unusual way. You double-click Open in Editor. Each time, the change goes
to the record, column, task or panel you chose, or throng refuses it with one notice. A write never lands on a
different record or line, including text the preview does not show.

**Why this priority**: A misplaced edit is data loss. A task toggle on a clean file saves to disk at once, so a wrong
line, possibly inside a comment the reader cannot see, reaches the file before anyone notices.

**Independent Test**: Drive each case at the component or unit layer: a CSV grid with a held re-parse and a
committed edit; a column insert after a width change; the task-toggle fixtures with a no-break space, a nested marker
on the parent's line and a marker alone on its line; two Open in Editor requests before the first answer. Assert the
edit targets the visible record, widths follow columns, the toggle is refused, and throng places one editor.

**Acceptance Scenarios**:

1. **Given** a large CSV whose grid still shows the previous parse after a row was deleted, **When** the user commits
   an edit in a cell they can see, **Then** the value lands in the record shown in that row, or the grid refuses the
   edit with one notice, and no other record changes.
2. **Given** a CSV with a widened column B, **When** the user inserts a column to the left of column A, **Then** the
   widened column, now C, keeps its width, the new column has the default width, and the same widths come back after
   a restart.
3. **Given** a CSV with a widened column, **When** the user deletes a column to its left, then undoes, **Then** the
   width moves with the column both times.
4. **Given** a Markdown preview of '- [ ] Approve release' written with a no-break space, followed by the same text
   inside an HTML comment, **When** the user clicks the visible checkbox, **Then** throng refuses the toggle with one
   notice, the file on disk is unchanged, and the hidden line stays unticked.
5. **Given** a standalone preview of a large file, **When** the user double-clicks Open in Editor, **Then** exactly
   one editor panel opens beside the preview, and the preview becomes its child.

---

### User Story 18 - Revert and edits in Preferences touch only what the user asked for (Priority: P1)

You open Preferences, pick a different theme on the Themes tab and look around. Nothing shows as changed, because you
changed nothing. Later you press Revert All Preferences to undo the session: throng re-activates the theme you started
with and leaves the theme you only looked at exactly as it was on disk. On Key Bindings you reset one action and then
remove a chord from another straight away; the reset sticks. On Notifications you turned error Toast and Panel back
on, then press the row's Revert; throng asks whether error notices should stop showing before it turns both off.

**Why this priority**: Today an ordinary undo can overwrite a custom theme with another theme's content, and a custom
theme has no shipped copy to restore from, so the loss is permanent. The other two defects skip a mandatory consent or
undo a reset the user just made, on the same surface.

**Independent Test**: Component test of the Preferences window over a stub configuration bridge that answers a theme
switch before the theme content arrives: switch to a second theme, then confirm the theme Revert is disabled and that
Revert All writes nothing to the second theme's file. Component test of the Key Bindings tab where a reset completes
in the background: reset one action, edit another before the background change arrives, and check the written
document keeps the reset. Component test of the Notifications row: entry both off, current both on, press the row's
Revert and check the Never display question appears before any write.

**Acceptance Scenarios**:

1. **Given** theme A active when Preferences opened and a custom theme B with its own colours, **When** the user picks
   B in the Theme list and makes no edit, **Then** the theme Revert is disabled and no row of B shows as changed.
2. **Given** the user switched from A to B in this Preferences session without editing B, **When** the user confirms
   Revert All Preferences, **Then** A is active again and B's file holds exactly the content it held when Preferences
   opened.
3. **Given** the user switched from A to B, **When** the user edits one token of B at once, **Then** B's file gains
   that one change on top of B's own content and holds nothing of A's.
4. **Given** the user switched from A to B and then edited B, **When** the user confirms the theme Revert, **Then**
   B's file returns to the content B held when Preferences opened.
5. **Given** actions A and B both rebound, **When** the user resets A and removes a chord from B before throng has
   finished reloading key bindings, **Then** A carries its shipped chord and B has lost only the removed chord.
6. **Given** the user pressed Reset to Defaults on Key Bindings, **When** the user edits any binding straight after,
   **Then** every other binding keeps its shipped chord.
7. **Given** error Toast and Panel both off when Preferences opened and both turned on since, **When** the user
   presses the error row's Revert, **Then** throng asks whether error notices should stop showing, and declining
   leaves both on.
8. **Given** warning Toast and Panel both off on entry and only Toast turned on since, **When** the user presses the
   warning row's Revert, **Then** throng asks once, as it does today.

---

### User Story 19 - An upgrade leaves a theme file the user is still fixing alone (Priority: P1)

You customise a built-in theme by hand and save it with a stray comma. throng draws that theme with its defaults and
leaves your file alone, so you can come back and fix it. You install the next throng release before you get round to
it. When it starts, your file still holds your text, comma and all. You fix the comma, and your colours come back.

**Why this priority**: Today the unattended upgrade replaces the broken file with the shipped theme, with no backup
and no notice, so every customisation in it is gone for good.

**Independent Test**: Integration test over a temporary configuration folder holding a built-in theme file with a
syntax error and an applied-defaults record one version behind: run the startup upgrade and check the file's bytes are
unchanged and the upgrade does not report the theme as added.

**Acceptance Scenarios**:

1. **Given** a built-in theme file that does not parse and an older applied-defaults version, **When** throng starts
   after an upgrade, **Then** the file's contents are byte for byte what the user left.
2. **Given** that same file, **When** the upgrade finishes, **Then** the diagnostic log records that throng left the
   theme alone because it could not read it.
3. **Given** a built-in theme file that does not parse, **When** the user chooses Restore All Themes to Default,
   **Then** that theme returns to its shipped values, as before.
4. **Given** the user deleted a built-in theme file, **When** throng starts after an upgrade, **Then** the upgrade adds
   the shipped theme, as before.

---

### User Story 20 - Replace writes only the match you chose (Priority: P1)

You run Find in Files for `foo`, turn on Replace and type `food`. Before committing, you retype the first occurrence as
`bar` in its editor, or another program changes the file. You click Replace on that first row. throng refuses that
row and tells you the match has gone. It leaves the second occurrence alone, even though it sits where a one-character
shift could have moved the first. A match you skipped stays a pending preview until you commit it yourself.

**Why this priority**: A replace that lands on an occurrence you never chose corrupts text. For a file with no open
editor the write reaches disk after the irreversible-write confirmation, with no in-app undo, and the panel then
records the wrong row as written.

**Independent Test**: At the lowest layer, re-check a single edit against text in which the scanned match was
overtyped and one later occurrence remains, with replacements that lengthen the term by one and by two characters:
throng refuses the edit and writes nothing. The existing re-resolution cases for matches moved by the panel's own
earlier commits stay green.

**Acceptance Scenarios**:

1. **Given** a scanned match the user has edited away and exactly one other occurrence of the term later in the file,
   **When** the user commits Replace on the edited-away row with a replacement whose length differs from the term,
   **Then** throng refuses that row as gone, writes nothing anywhere in the file, and the other occurrence's row stays
   pending.
2. **Given** a row the user skipped, **When** the user commits a different row whose match has gone, **Then** the
   skipped row's text is unchanged and it is still listed as a pending preview.
3. **Given** a match moved only by this panel's own earlier commit in the same file, **When** the user commits it,
   **Then** throng writes it at its moved position, as today.
4. **Given** a Replace All in which one row's match has gone, **When** the commit finishes, **Then** the outcome
   reports that row as refused and every other row as written or refused, and no row goes unreported.
5. **Given** a file with no open editor that changed outside throng after the scan, **When** the user commits a row
   whose match the change removed, **Then** throng writes nothing to the file for that row.

---

### User Story 21 - A long line never freezes the window (Priority: P1)

You open a build artifact holding one 100,000-character line of contract bytecode, or `cat` a long hex dump, a
base64url token or a line of 40,000 brackets into a terminal. The line draws, you keep typing and scrolling, and links
on ordinary lines still underline. Typing on that long line costs a keystroke's worth of work, not seconds.

**Why this priority**: Ordinary content and hostile content alike reach link detection from the editor, the terminal
and the Markdown preview. A scan whose cost grows with the square of a run's length freezes the renderer thread for
seconds per pass, which breaks the non-negotiable Responsive UI principle.

**Independent Test**: At the lowest layer, time the line scan on lines of 20,000, 40,000 and 80,000 characters each
made of hex digits, dots, letter-dot pairs, and each of the opening and closing bracket kinds. Each scan stays under a
fixed budget, and doubling the length no more than about doubles the time.

**Acceptance Scenarios**:

1. **Given** an editor showing a line of 100,000 hex characters with no spaces, **When** the line first scrolls into
   view and when the user types one character on it, **Then** the editor responds to the next input with no
   perceptible stall from link detection.
2. **Given** a terminal with a long wrapped line of bracket characters or local-part characters in view, **When**
   output arrives, the user scrolls or the panel resizes, **Then** each link-marking pass finishes within the frame
   budget and the terminal keeps accepting input.
3. **Given** a Markdown preview of a file holding such a line, **When** it renders, **Then** rendering does not stall
   on link detection.
4. **Given** ordinary lines holding web links, allowlisted protocol links, bare email addresses and bracketed or
   punctuated paths, **When** detection runs after the fix, **Then** it finds the same spans with the same edges as
   before.

---

### User Story 22 - A log a user can send without exposing names (Priority: P1)

You hit a failure, raise the log level to debug as a bug report asks, and attach the logs folder. Today the log can
carry the names of your tabs, panels and files in clear: in a consolidated notice that grew, in the per-item detail of
a failed paste, in the target folder of a paste progress card, in a panel crash record, and in the debug line a failed
print writes. After this change every one of those records names the project by its internal ID and each tab, panel,
file and folder by a stable token. The notice on screen and its Copy still show the real names.

**Why this priority**: The diagnostic log is the file users are asked to send. A name in clear breaks the privacy
promise 068 made for every line, and a confidential document title leaves the machine with the report.

**Independent Test**: Seed a project with distinctive tab, panel, file and folder names. Drive each of the five
records (grow a consolidated notice, fail a paste of several items, show the paste progress card, throw from a panel
body, fail a print at debug level), then search the whole logs folder for each seeded name. None appears; each record
still shows a token or internal ID in its place.

**Acceptance Scenarios**:

1. **Given** a consolidated notice that gains a second panel, **When** throng writes its growth record, **Then** the
   record identifies each joined panel by token and no tab or panel name appears in clear on any line of that record.
2. **Given** the same panel named in the growth line and in its affected-panel lines, **When** throng writes both to
   one log file, **Then** both carry the same token.
3. **Given** a paste in which several items fail, **When** throng logs the failure notice, **Then** each item's reason
   appears with the item identified by token, and the notice on screen and Copy still name each item.
4. **Given** a paste large enough to show the progress card, **When** throng logs the card, **Then** the target folder
   appears only as a token.
5. **Given** a panel whose body throws while rendering, **When** throng writes the fatal crash record, **Then** the
   project appears by internal ID and the tab and panel by token.
6. **Given** the log level set to debug and a document too large to print, **When** the user chooses Print, **Then**
   the debug line names no file in clear.

---

### User Story 23 - The logs folder is safe to zip while throng runs (Priority: P1)

You zip the logs folder while throng is still running, or days after the window that started the background
component has closed. Today that component's start-up and error output sits raw in that folder until a window reads it
back after the component exits, so a failed log roll-over can leave the full home folder path, and with it your
username, in a file you send. After this change throng anonymises that output as it writes it, for as long as the
component runs.

**Why this priority**: A privacy boundary: the username and home path leave the machine in a file the cog menu opens
for the user to attach.

**Independent Test**: Start the background component with a logs folder, make it report its own write failure naming
a path under the home folder, leave it running with no window open, and read every file in the logs folder. No file
contains the home path or the username.

**Acceptance Scenarios**:

1. **Given** the background component running with no window open, **When** it writes to its error output, **Then**
   the copy in the logs folder holds no home path, username or machine name.
2. **Given** the log writer fails to roll a file over, **When** it reports its own failure as a last resort, **Then**
   throng anonymises that report before writing it.
3. **Given** start-up output larger than throng can anonymise in one pass, **When** it reaches the logs folder,
   **Then** throng cuts or drops the excess and records the cut, and no part of it stays raw.

---

### User Story 24 - What you hand over is what you saw (Priority: P2)

When throng asks whether to open a link, the address in the prompt reads in the same order as the address the other
app will receive. When you drag a File Explorer row out to another app, the other app gets that row's file from the
project, never a file outside it that a link in the project points at.

**Why this priority**: No user reaches either defect with ordinary use; both close a gap against a guarantee throng already makes.

**Independent Test**: Render the link prompt for a protocol link containing direction-override and invisible
formatting characters and assert that throng refuses the link or the prompt shows the characters in stored order.
Start an OS drag on a row that links to a file outside the project and assert no drag carries it.

**Acceptance Scenarios**:

1. **Given** text whose protocol link carries direction-changing or invisible formatting characters, **When** throng
   detects links in it, **Then** that text is not a link, as control characters are not (045 FR-156).
2. **Given** any external link reaching the prompt, **When** the prompt shows it, **Then** the characters it shows, in
   reading order, are the characters throng hands over.
3. **Given** a File Explorer row that is a link to a file outside the project, **When** the user drags it out of the
   window, **Then** throng hands over no OS drag and says, in one notice, which item lies outside the project.
4. **Given** a drag of several rows where one resolves outside the project, **When** the pointer leaves the window,
   **Then** throng hands over none of them and names the one that lies outside.
5. **Given** rows whose real locations lie inside the project, **When** the user drags them out, **Then** the OS drag
   carries them as a copy, as 067 FR-114 says.

---

### User Story 25 - Every process throng starts is one it tracks, ends, and times truly (Priority: P2)

You open terminals, the terminal host is slow to arrive, and some report a failure. Those terminals stay failed: no
hidden copy of a dev server or agent starts later. You press Retry on a terminal still starting and get one shell, and
the project folder unlocks when you close the last terminal. The resource monitor lists only processes that belong to
your panels, offers to end only those, and names the terminal host after it restarts. An elevated collector leaves no
system-wide trace behind. When the system clock changes, your typing still echoes at once and attention marks keep
their timing.

**Why this priority**: Correctness and resource hygiene (Principle III). Hidden shells hold folders open and duplicate
work, and the monitor could offer to end an unrelated process. None crosses an account boundary.

**Independent Test**: Integration against the background component with a fake terminal host: lapse the connect
budget with terminals queued, connect a host later, and confirm no shell starts for the failed terminals; overlap two
attaches for one panel and confirm one shell and a balanced folder lock; relaunch the host mid-message and confirm
throng identifies it. Unit: build the monitor hierarchy from a stale roster whose shell id now belongs to another
process and confirm throng neither attributes it nor offers to end it; step the clock backwards and forwards and
confirm output delivery and attention intervals are unchanged.

**Acceptance Scenarios**:

1. **Given** terminals that failed because the terminal host did not connect in time, **When** a host connects later,
   **Then** none of those terminals starts.
2. **Given** a terminal still starting for a panel, **When** a second start request for that panel arrives before the
   first finishes, **Then** exactly one shell runs and both requests attach to it.
3. **Given** a project's last terminal closes, **When** throng checks the folder lock, **Then** the folder is unlocked
   and root edits are allowed.
4. **Given** the terminal host died mid-message and throng relaunched it, **When** the resource monitor opens,
   **Then** it lists the new host under Helpers.
5. **Given** the monitor shows a stale roster and a terminal's old shell id now belongs to an unrelated process,
   **When** the monitor draws the hierarchy, **Then** that process does not appear under the panel and no action can
   end it.
6. **Given** an elevated collector ended without running its clean-up, **When** the next elevated collector starts,
   **Then** it stops the trace the earlier collector left, even if another process now has the earlier owner's
   process id.
7. **Given** an idle prompt, **When** the system clock steps backwards by a minute, **Then** typed characters still
   echo within 061 SC-005's bound and Output went quiet fires after its own interval.

---

### User Story 26 - Coming back to a terminal leaves your clipboard alone (Priority: P2)

A program in a terminal copied some text to your clipboard. Later you copy something else in an editor, switch to
another tab or project and back, or reopen a torn-off window. The terminal redraws its history, and when you paste you
get what you copied last, not the program's older text.

**Why this priority**: The overwrite loses what the user copied and can hand them a hostile program's earlier text on
the next paste. It needs a remount to reach, so it ranks below the P1 terminal stories.

**Independent Test**: In a terminal, have a program write `first` to the clipboard. Copy `second` from an editor.
Switch tabs away and back so the terminal remounts. Paste anywhere and confirm `second`.

**Acceptance Scenarios**:

1. **Given** a terminal whose history holds a program's clipboard write, **When** a view attaches and presents that
   history, **Then** throng leaves the clipboard as it was.
2. **Given** a view that has finished presenting the history, **When** the program writes the clipboard again,
   **Then** throng applies the write (005's program clipboard delivery).
3. **Given** a terminal whose history holds several clipboard writes, **When** the view remounts, **Then** none of
   them apply.
4. **Given** a shell that reported its working directory in the history and again since, **When** a view presents the
   history, **Then** the terminal's known working directory is the newest the shell reported, never an older one from
   the history.

---

### User Story 27 - Save All and auto-save reach every editor, shown or not (Priority: P2)

You edit a file in one tab, switch to a second tab, edit another file and press Ctrl+Shift+S. throng saves both files,
including the one in the tab you cannot see, and tells you about any editor it could not save. With auto-save on, you
type in a file and switch tabs within the debounce: throng still writes the edit to disk, and the tab loses its
unsaved dot.

**Why this priority**: The edits survive in the recovery file, so nothing is lost outright, but the file on disk
differs from what you believe you saved, and a build, a commit or an agent then reads the old content. Save All also
skips the editor with no message, which Principle XIII forbids.

**Independent Test**: Mount two tabs, make an editor dirty in the tab that is not showing, and run Save All under each
scope. Separately, with auto-save on, edit a file and unmount its view before the debounce ends, then check the file
on disk.

**Acceptance Scenarios**:

1. **Given** dirty pathed editors in the active tab and in a background tab of the current project, **When** the user
   presses Ctrl+Shift+S with the scope set to current project, **Then** throng writes both files and clears both
   unsaved dots.
2. **Given** the scope set to all projects and a dirty editor in a project tab that is not showing, **When** the user
   runs Save All, **Then** throng writes that file too.
3. **Given** an editor in scope that throng cannot save, **When** the user runs Save All, **Then** throng reports that
   editor by name and saves the rest.
4. **Given** auto-save on and an edit in a saved file, **When** the user switches tab, drags the panel to another tab
   or split, or hides it with Focus Mode before the debounce ends, **Then** throng writes the edit to disk after the
   debounce and the editor shows clean when the user returns.

---

### User Story 28 - One window per sub-workspace, always reachable, detached only on purpose (Priority: P2)

You click a sub-workspace's Open control twice while throng is busy and get one window, not two. You close the main
window and throng exits. A window you left half on a monitor you have since unplugged comes back with its whole title
bar on screen, so you can drag it and reach its controls, and launching throng again brings it within reach too. A
quick click on a tab after an earlier tear-off selects the tab and never spawns a sub-workspace. Opening the
Properties dialog over and over in one window leaves nothing behind.

**Why this priority**: Each fault strands or confuses the user, but none loses data, and each needs a specific
geometry or timing to trigger.

**Independent Test**: Fire two opens of one closed sub-workspace before its saved bounds load: one window opens, and
closing the main window exits throng. Restore a window saved so only its bottom 50 px overlap the remaining display:
its whole title bar lands on that display. Tear a tab off, then press and release another tab with one small
movement: no sub-workspace appears. Open and close Properties 20 times in one window: no listener warning appears and
the window holds no per-open cleanup.

**Acceptance Scenarios**:

1. **Given** a sub-workspace whose window is not open, **When** the user asks to open it twice before the first window
   appears, **Then** exactly one window opens and it comes to the front.
2. **Given** a sub-workspace whose window is open, **When** the user opens it again, **Then** throng brings that
   window forward and opens no other.
3. **Given** the main window and one or more sub-workspace windows, **When** the user closes the main window,
   **Then** every sub-workspace window closes and throng exits.
4. **Given** a main or sub-workspace window saved with its title bar off every connected display, **When** throng
   restores it, **Then** its whole title bar, window controls included, lies on a connected display.
5. **Given** a running throng whose window has its title bar off every connected display, **When** the user launches
   throng again, **Then** that window comes forward with its whole title bar on a connected display.
6. **Given** a window whose title bar is fully visible but whose lower part hangs off the display, **When** throng
   restores or raises it, **Then** throng leaves its position alone.
7. **Given** an earlier drag that tore a tab off past the window edge, **When** the user presses a tab, moves it just
   past the drag threshold in one movement inside the window and releases, **Then** throng creates or changes no
   sub-workspace and the tab stays in its strip.
8. **Given** one window, **When** the user opens and closes the Properties dialog 20 times, **Then** no warning is
   printed and each closed dialog has released what it held, while closing the window during a calculation still
   stops it.

---

### User Story 29 - A multi-file drop opens every file (Priority: P2)

You select three files in the OS file manager and drop them on an editor panel. The first replaces the editor's
document, the other two open in their own editor panels beside it, and all three stay open. If the editor had unsaved
changes, throng asks once, about the file that would replace it, and your answer settles that file only.

**Why this priority**: The shipped drop opens one file and discards the rest, and on a dirty editor it shows one
prompt for the last file while earlier requests never settle. The user loses work they asked for, though no saved
data is lost.

**Independent Test**: Drop three files from the OS file manager onto a clean editor panel: three editors result, the
target shows the first file, and its back history gains one entry. Repeat on a dirty editor: one unsaved-changes
prompt names the first file, and the other two open whatever the user chooses. A component test dispatches a
three-path OS drop at an editor panel and asserts three opens.

**Acceptance Scenarios**:

1. **Given** a clean editor panel, **When** the user drops three files on it, **Then** the panel shows the first file
   and the second and third each open in a new editor panel in the same tab, in the order dropped.
2. **Given** one of the dropped files is already open elsewhere, **When** the drop lands, **Then** throng focuses that
   existing editor for it and opens the others.
3. **Given** one of the dropped files breaks the panel's ownership rule, **When** the drop lands, **Then** one
   rejection notice names it and the other files still open.
4. **Given** a dirty editor panel, **When** the user drops three files on it, **Then** exactly one unsaved-changes
   prompt appears, naming the target editor and the first file, and the second and third files open in new editor
   panels whatever the user chooses.
5. **Given** that prompt, **When** the user chooses Cancel opening, **Then** the target editor keeps its unsaved
   document unchanged.

---

### User Story 30 - Long reading sessions release what they no longer show (Priority: P2)

You read a 400-page manual in a PDF preview, page by page, on a high-density display. Later you close a Spreadsheet
preview while a big workbook is still parsing, or point it at another file. throng keeps memory near what the visible
pages need, repaints a page when you scroll back to it, and stops work that no panel will use.

**Why this priority**: No security boundary and no data loss, but reading a long PDF to the end can run the window out
of memory, which 074 FR-065 and SC-004 rule out.

**Independent Test**: With a fake PDF engine, scroll pages 1 to N and assert the number of painted pages stays within
a bound and pages far from the view hold no drawing. With a stub worker, close a Spreadsheet preview mid-parse and
assert the parse stops.

**Acceptance Scenarios**:

1. **Given** a 400-page PDF open in a preview, **When** the user steps from the first page to the last, **Then** the
   window's memory stays within the bound for the pages near the view and does not grow with pages visited.
2. **Given** a PDF page the user scrolled past, **When** they scroll back to it, **Then** it shows its spinner by 074
   FR-065c and repaints, and the page keeps its size throughout.
3. **Given** a Spreadsheet preview parsing a large workbook, **When** the user closes the panel, opens another file in
   it, or the file changes on disk, **Then** the earlier parse stops at once and holds no further CPU or memory.

---

### User Story 31 - Opening a result after a Replace lands on the match (Priority: P2)

In a file holding `foo foo foo`, you replace the first `foo` with `longer-text`, then double-click the third row. The
editor selects the third `foo`, not three letters inside the replacement. Double-clicking the row you just committed
selects the replacement text you wrote.

**Why this priority**: A misplaced selection loses no data, but it sends you to the wrong text with nothing on screen
to warn you, because 043 FR-083 has the panel's own commit leave the file unmarked.

**Independent Test**: At the component layer, seed the panel's commit ledger with one committed replacement of a
different length, open a later row and the committed row in the same file, and assert the range sent to the opener is
the match's current position and the replacement's span.

**Acceptance Scenarios**:

1. **Given** a file in which this panel committed a replacement of a different length before a later match, **When**
   the user opens that later row by double-click or Enter, **Then** the editor selects exactly the later match at its
   current position.
2. **Given** a row this panel committed, **When** the user opens it, **Then** the editor selects the whole replacement
   text the commit wrote.
3. **Given** a file whose only changes since the scan came from this panel, **When** the user opens any row in it,
   **Then** the selection lands on the row's text whether or not an editor was already open on the file.
4. **Given** a file another writer changed after the scan, **When** the user opens a row in it, **Then** throng still
   marks the file stale as before, and this story changes nothing about that marking.

---

### User Story 32 - The logs folder stays inside its size cap all day (Priority: P2)

You set the log level to debug to help with a bug report and leave a busy terminal open all day, or a pair of
different failures keeps recurring. Today throng checks the folder's total-size cap only at start-up and on the first
write of a new day, so the folder can grow past the cap, and on a small disk fill it, before midnight. After this
change throng applies the cap each time a log rolls over.

**Why this priority**: A full disk is a real consequence, but it needs a long session at a high logging rate; it is
not a privacy boundary.

**Independent Test**: With a small file size limit and a small total cap, and a fixed clock inside one day, write
several times the cap in alternating distinct lines. The folder's total never exceeds the cap plus the files being
written, and the log records each trim.

**Acceptance Scenarios**:

1. **Given** the logs folder at its total-size cap, **When** a log rolls over during the same day, **Then** throng
   deletes the oldest files until the folder is back under the cap and records that it trimmed history and by how
   much.
2. **Given** any amount of logging within one day, **When** the user checks the folder size, **Then** it exceeds the
   cap by no more than the files throng is writing at that moment.
3. **Given** a file throng is writing, **When** throng enforces the cap, **Then** it never deletes that file.

---

### User Story 33 - The runtime bundled in each installer is the current patch (Priority: P2)

Every throng installer carries its own copy of the runtime that runs the background component and the terminal host
(020 FR-009). The packaging jobs take whatever patch of that runtime's major line the build machine already has
cached, which can trail a security release by days, and nothing checks. The maintainer wants each release to bundle
the newest patch available when it packages, and the release notes to say which one shipped.

**Why this priority**: Hardening for a shipped binary. No caller reaches a runtime defect today, since the background
component serves only its owner, but a stale runtime ships to every user and nobody would notice.

**Independent Test**: A full pipeline dispatch's packaging jobs each report the bundled runtime version, all equal,
and equal to the newest patch in the runtime project's release index when the run started. The rendered release body
names that version.

**Acceptance Scenarios**:

1. **Given** a packaging run, **When** it stages the bundled runtime, **Then** the runtime is the newest released
   patch of the supported major line, and every platform's artifacts in that run carry the same version.
2. **Given** the runtime project's release index cannot be read, **When** packaging starts, **Then** packaging fails
   with a message naming the outside fault, and ships nothing on a version it could not confirm.
3. **Given** a rendered release body, **When** the maintainer reads its footer, **Then** it names the bundled runtime
   version beside the source revision.

---

### User Story 34 - Open a drive root from the file manager (Priority: P3)

You plug in a USB stick or open a second drive in Windows Explorer, right-click the drive root's background and choose
Open as throng project. throng opens the drive root as a project, as it does for any other folder.

**Why this priority**: A visible defect in a 067 entry point with a simple workaround (open a subfolder or type the
path). No data or security impact.

**Independent Test**: With the file-manager item installed at each scope, choose Open as throng project on a drive
root from the folder item and from the folder-background item, with throng closed and with it running. The root opens
as a project each time.

**Acceptance Scenarios**:

1. **Given** the file-manager item installed per-user or machine-wide, **When** the user chooses Open as throng
   project on a drive root's background, **Then** throng opens that drive root as a project.
2. **Given** throng already running, **When** the user chooses the same item, **Then** the running throng opens the
   drive root and no second instance starts (067 FR-024).
3. **Given** a launch from a shell naming a drive root with a trailing separator inside quotes, **When** throng
   starts, **Then** it opens that drive root.

---

### User Story 35 - A theme's link underline keeps its own colour on hover (Priority: P3)

You write a short custom theme that sets only its accent colour, red. Links in terminals and editors show a faint red
dashed underline. You point at one and the solid hover underline is red too, at full strength, not throng's blue.

**Why this priority**: A cosmetic mismatch with no lost work and no security boundary, but it breaks the documented
inheritance of the link colours, and the upgrade writes the wrong colour into the user's file for good.

**Independent Test**: Unit test: complete a custom theme that sets only its accent and check the hover underline
equals that accent at full opacity, and that the resting underline is the same colour at the resting strength.

**Acceptance Scenarios**:

1. **Given** a custom theme file that sets accent and neither link underline, **When** the user activates it and
   points at a link, **Then** the solid hover underline is the theme's accent at full strength.
2. **Given** a custom theme that sets its resting link underline and not its hover underline, **When** the user points
   at a link, **Then** the hover underline is the resting colour at full strength, never the faded resting strength.
3. **Given** a custom theme without a hover underline on disk, **When** an upgrade writes the missing token into the
   file, **Then** it writes the value derived from that theme's own link colour.
4. **Given** the user deletes the hover underline on a custom theme's JSON tab, **When** the theme reloads, **Then**
   the hover underline follows that theme's own link colour.
5. **Given** a built-in theme, **When** it lacks either link token, **Then** it draws its own shipped value, as
   before.

---

### User Story 36 - Workflows treat tag names and step outputs as data (Priority: P3)

The site deployment workflow builds the package repositories and the website for the newest release. It writes that
release's tag name straight into a shell command, and the site build accepts any tag that merely starts with a
version. Every other workflow already passes such values as data. The maintainer wants one convention everywhere, so a
strange tag name can never change what a build step runs.

**Why this priority**: Hygiene. Only the maintainer can create a release, and the tagged tree already decides what the
step runs, so nobody gains anything today.

**Independent Test**: A unit case over the site build's release selection refuses a tag with characters beyond a
well-formed version; a static test over the workflows finds no command text that interpolates a tag, release name,
branch name or step output.

**Acceptance Scenarios**:

1. **Given** a published release whose tag carries characters beyond a well-formed version, **When** the site build
   selects the release to build, **Then** it refuses that tag and does not build from it.
2. **Given** any workflow step that needs a tag, release name, branch name or earlier step's output, **When** the step
   runs, **Then** the value reaches it as data, never as part of the command text.
3. **Given** a well-formed prerelease tag such as a beta, **When** the site build selects it, **Then** it accepts it
   as before.

---

### Edge Cases

**Links and handing files to the OS (US1, US2, US24)**

- An executable whose content is text, such as a shell script or a batch file, in the project: it opens in throng as
  its text (045 FR-114). Only executables the editor refuses as binary take the reveal and notice.
- An executable outside the project: throng reveals it, as 045 FR-110 already says, and raises the not-run notice,
  because the click was a follow of an executable.
- A link that names an application bundle in any form throng treats as a folder: throng reveals it and never launches
  it.
- Open unsupported files in the OS off: an executable the editor refuses still reveals with the not-run notice, and
  067 FR-137's preference-off notice does not also appear (one condition, one notice).
- A link to another machine while the link prompt's setting is off: throng follows it with no prompt, as for every
  external link (080 FR-063); the user chose that.
- A link to another machine activated while a prompt is already open: throng drops it and brings the open prompt
  forward (080 FR-063's one prompt at a time).
- A project rooted on a network share, and a link to a different share on the same host: no prompt, because the user
  already works on that host.
- A cmd terminal whose observed directory is on a network share: links relative to it do not prompt.
- A directory report from a flavour with shell integration whose value is not an absolute location on this machine:
  throng ignores it and does not remember it; the panel keeps its last good directory.
- A remembered directory saved by an earlier build that now lies outside the project or on another machine: the panel
  starts at the project root and throng does not touch the saved path.
- A protocol link whose address contains right-to-left letters but no formatting characters: still a link; only
  invisible formatting characters disqualify it.
- An editor or Markdown preview link whose parser has already percent-encoded such characters: unaffected.
- A File Explorer row that is a link to a file inside the project: the OS drag carries it.
- A dragged folder whose contents include a link to outside the project: the drag hands over the folder and the OS
  copies it by its own rules; throng confines only the dragged items' own real locations.

**Helper programs and installers (US3, US9, US34)**

- A shortcut whose Start in folder is a project folder launches throng: the helper guarantee still holds.
- A second launch hands a folder to a running throng: the running instance and its background component must not
  take on the new folder as a place helpers come from.
- The user's PATH holds a relative entry or a '.' entry, on any platform: helpers still never come from the opened
  folder.
- The version-control tool is a portable install reachable only through PATH: the explorer's ignore query still finds
  it; with no such tool installed the explorer behaves as today.
- Shell detection probes at start-up count as helper programs and fall under the same guarantee.
- The 32-bit setup runs on 64-bit Windows: the PATH edit still succeeds with the operating system's own tools, and a
  long PATH is not truncated.
- The user PATH value does not exist yet: adding throng creates it with the expandable kind; removing the only entry
  leaves no stray separators.
- PATH already lists throng's folder twice, or with different case or a trailing separator: removal takes only
  throng's entries.
- An entry in machine PATH names a variable the elevated installer does not have: it stays as written and still
  expands for the accounts that define it.
- An install folder name contains a single quote as well as a dollar sign.
- An elevated throng runs while another account has an open throng: start-up clean-up leaves that account's terminals
  and hosts alone.
- throng's own previous background component crashed and left terminal hosts: the next start still ends them (005
  hygiene must not regress).
- Another application (an editor, another terminal, a remote shell session) leaves a headless terminal host whose
  creator has exited: clean-up leaves it.
- A file in a shared location that another account created before the install: release installers ignore it.
- A drive root of a mapped network drive or removable drive; a network share root opened from Explorer.
- A drive root typed from a shell as a quoted path with a trailing separator.

**Background components (US4, US13, US25)**

- A local account and a domain account run throng on one machine at once.
- Another account's program is already running when the user signs in.
- throng runs as administrator and the user also runs a non-elevated copy; each reaches its own background component
  and neither ends the other's.
- The user starts throng under su or sudo -u with no per-user runtime directory set, or on macOS with no usable
  temporary folder.
- The project root is on a USB drive that is unplugged, a drive letter that was removed, an unmounted volume, or a
  network share with the VPN down, when throng prunes per-file state.
- The project root is reachable but one subfolder is a mount that is offline: throng must not read files under it as
  deleted.
- The machine loses power, or the user ends throng from Task Manager, between a migration step and its version record.
- A store from a build older than the earliest migration fix opens on the new build.
- The terminal host connects after its budget lapsed, while new terminals are queued behind failed ones: only the new
  ones start.
- The user presses Retry on a terminal still starting while the first request waits for the project folder lock.
- The terminal host dies mid-message and throng relaunches it.
- A terminal's shell exits and the OS reuses its process id within one roster refresh.
- The host's grace-period kill, orphan clean-up or the user ends the elevated collector, and the OS reuses its process
  id before the next elevated start.
- The system clock steps backwards or forwards (NTP correction, manual change, resume from sleep) while a terminal
  sits at an idle prompt or is producing output.

**Terminal input and output (US5, US6, US26)**

- A paste of a single line that ends in one line break, into a shell without bracketed paste: it would submit, so
  throng asks.
- Clipboard text with CR-only or CRLF line breaks counts as holding a line break.
- A program on the alternate screen that has not enabled bracketed paste (a REPL or a TUI) gets the same prompt as a
  shell.
- The shell turns bracketed paste on or off between the paste gesture and the send: throng uses the state at the
  moment it sends, after the user answers any prompt.
- A multi-line paste of thousands of lines: the prompt shows the first lines and the total line count and stays responsive.
- A second paste while the prompt is open: throng drops it and brings the open prompt forward. The terminal exiting
  or the window closing while the prompt is open counts as Cancel.
- An empty paste sends nothing and shows no prompt, as today.
- A multi-item drop where one name cannot be inserted: throng refuses the whole drop, never a partial list (024
  FR-004a).
- A drop from the OS file manager onto a terminal follows the same rules as a drop from Files & Folders (067 FR-014
  keeps drops on terminals one behaviour).
- A program restores more keyboard modes than remain after eviction: the terminal falls back to no enhancement, as
  underflow does today.
- A clipboard write that arrives while a view is attaching but after the history's end position (061 FR-011, FR-012)
  applies once.
- A torn-off window, project switch, background-tab switch and window reopen all count as a remount for the clipboard
  rule.

**Previews (US7, US17, US30)**

- A workbook whose real cell count sits below the cell bound but whose last column is the sheet maximum opens
  normally; only cells present cost memory.
- A workbook with one sheet over the cell bound and others under it: the over-bound sheet shows its notice when
  selected, and the other sheets stay usable through the sheet switcher.
- A Markdown paragraph mixing many unclosed `[[` with one closing `]]` at its end: the wikilinks still resolve as 047
  FR-050 has them, in linear time.
- A wikilink whose closing `]]` sits past the end of its own inline run is not a wikilink; it stays literal text.
- A task list containing a line of tabs rather than spaces behaves as the spaces case.
- A PDF zoomed to 800% on a high-density display, and a PDF page with an enormous page box at 100%, both paint inside
  the pixel bound; a zoom back below the bound draws sharp again per 074 FR-065b.
- A page scrolled past during a paint has its paint cancelled (074 FR-065a) and its drawing released once beyond the
  margin.
- Copying a rich-text selection that holds several diagrams: each image respects the bound on its own.
- An SVG preview of a picture larger than the bound still draws as a vector in the panel; throng scales only the copy.
- An embed reference written with percent-escapes that decodes to a path inside the project resolves as today.
- A theme colour written in any format the theme editor accepts still applies; only values that are not colours fall
  back.
- A CSV row deleted by Undo, Redo or a linked text editor while the grid still shows the old parse is the same case as
  a grid delete.
- A column Cut removes a column with a stored width: the width goes with the column and comes back with it on Undo.
- A task item written in a form the toggle cannot locate shows the same one notice each time the user clicks it,
  flashed rather than stacked (one condition, one notice).
- Open in Editor chosen from two routes at once (chord plus status-bar click) places one editor, as two clicks do.
- A Spreadsheet preview torn off into a sub-workspace window while it parses keeps one parse running, not two.

**CI, release and distribution (US8, US33, US36)**

- The maintainer deletes and re-pushes an unpublished tag (065 FR-011): the release-tag rule lets the maintainer role
  do it and nobody else.
- The deployment job that dispatches the site build runs on the workflow's own token and pushes no tag, so the
  release-tag rule never blocks it.
- A lockfile bump adds a dependency to a shared package: the signing job still installs nothing, so the new code never
  runs beside the key.
- An earlier job passes a package file name that contains a path separator or shell character: the signing job
  refuses it before importing the key.
- The runtime project publishes a new patch while a run is packaging: the run keeps the version it resolved at its
  start, and every platform ships that one.
- The runtime project's release index is unreachable: packaging fails as an outside fault, retried once under the
  release runbook's stop conditions, and never falls back to the cached runtime.
- A tag with SemVer build metadata or a prerelease suffix (beta, rc) still counts as well-formed for the site build; a
  tag with anything else after the version does not.

**File operations (US10, US11, US12)**

- An undo entry persisted before this change carries no record of what the paste placed, so throng cannot tell whether
  a copy changed. throng treats such a copy as changed and refuses under 024 FR-008.
- The user deletes one file inside a pasted folder and changes nothing else. An undo cannot lose anything they made,
  so it proceeds and sends the rest of the folder to the Recycle Bin.
- The paste ran with the replace setting set to permanent (050 FR-018f). Its entry holds no replaced items, and undo
  still sends the copies to the Recycle Bin.
- Two copies of one paste have changed. The notice names the first one and says that others may have changed too
  (one condition, one notice).
- A redo after a refused undo still validates under 024 FR-008 as before.
- A delete where every item fails records nothing, so Ctrl+Z still undoes the operation before it.
- A delete of a folder and a file inside it: the file counts as already gone, so the undo entry covers the folder
  alone, and restoring the folder brings the file back.
- Windows with a mixed display language (English UI, other-language shell) still restores from the Recycle Bin.
- On Linux, the user's own trash at the mount point and the home trash both stay trusted.
- A save on a filesystem that cannot sync data, such as some network shares, still completes; the durability
  guarantee holds wherever the filesystem offers it.
- A save of a new file, whose permissions throng cannot know beforehand: no other account can read its content
  before the file takes the permissions a new file would get.
- On Windows, copies take the destination folder's inherited permissions as File Explorer's copies do; the
  permission-mode requirement covers Linux and macOS.
- A link inside the project that resolves to another folder inside the same project still counts as one item in a
  clash, never merged into.
- A link nested deep inside a merged folder, at any depth, gets the same treatment as one at the top.
- A broken link counts as a file for the clash prompt, and Find in Files reports its failed read as skipped (043
  FR-045e).
- A named pipe that another program is writing to is still skipped; Find in Files reads regular files only.
- A socket or device file reached through Quick Open is refused the same way as one opened from the tree.

**Editors, documents, save and quit (US14, US15, US27)**

- A chain of links (A links to B, B links to C) resolves to C; opening any of the three focuses the one editor.
- A link whose target throng cannot resolve (dangling, or no permission to read the target) opens or fails as it does
  today; throng does not invent an identity for it.
- A link repointed while the editor is open: the document keeps the file it opened, and the change reaches it through
  the existing moved or deleted-while-open handling.
- Two spellings that differ only in case on a case-insensitive file system already count as one file; the real-file
  identity does not change that.
- A link and its target with different file names or extensions (for example CLAUDE.md and AGENTS.md): the focused
  editor keeps the name, title and detected language of the spelling that opened first.
- The language override changes while a mirrored view's window is minimised or not yet mounted: that view shows the
  new language and indentation when it next draws, before it accepts input.
- Undo with nothing pending behaves as today.
- Undo of a change whose restored selection sat inside text a later in-flight deletion removed: the caret lands at the
  nearest valid position inside the document.
- A cut whose text another view deletes before the clipboard write finishes: throng removes nothing more than what
  remains of that text, and never text outside it.
- Save All when a background-tab editor's file was deleted or moved outside the project: throng reports that editor
  and saves the rest.
- Save All under the current-tab scope with sub-workspace-owned editors keeps 006 FR-023's tab-membership rule.
- Auto-save when the user closes the editor's tab inside the debounce: the close path that already runs for a dirty
  editor decides, not a lost timer.
- Auto-save turned off while a save is pending: the pending save does not run (006 FR-061).
- A session end that the operating system cuts short before the drain finishes: throng has saved the window geometry
  first, and 019 FR-011's documented limit covers whatever the drain had not reached.
- A session end while the user's own close waits on the running-terminals question: the session end replaces that
  question, as the #699 system quit does today.
- A session end with sub-workspace windows open: their geometry and layout save as the main window's does.
- On macOS every quit already routes through its own lifecycle (070 FR-028); a session end there must reach the same
  save-on-quit.

**Tabs, panels, sub-workspaces and windows (US16, US28, US29)**

- Destroy Other Tabs with dirty editors in several of the removed tabs raises one prompt listing every file, not one
  prompt per tab.
- A dirty editor in the destroyed tab whose file a CSV Preview Editor or synced clone in a surviving panel also shows:
  no prompt for that file, and the document stays open there.
- A Tab destroyed in the main window holds a panel cloned into a closed sub-workspace: the panel leaves that
  sub-workspace's saved layout, and if it was its last panel, throng deletes the sub-workspace.
- Deleting a sub-workspace from the Sub-workspaces panel while its window is closed but throng still retains its owned
  editors with unsaved text: the main window shows the save prompt and names those files.
- A save chosen in the dirty prompt targets a moved-out editor and the user cancels Save As: the whole destroy aborts.
- The Destroy Tab confirmation level is none and the tab holds no dirty editor and no running terminal: the tab goes
  with no dialog, and still ends its sessions and cascade.
- A second open of a sub-workspace arrives while the background component is slow to answer its saved bounds: the
  second open waits for and raises the one window.
- A saved window's title bar straddles two adjacent connected displays with no gap: it counts as visible.
- A saved window is wider or taller than every remaining display: it shrinks to fit, never below the minimum window
  size, with its title bar on screen.
- A drag that activates and ends with no further pointer movement, after an earlier drag ended outside the window: no
  detach.
- A multi-file drop on an untyped panel: the panel becomes an editor for the first file, and the others open in new
  editor panels.
- A multi-file drop on a dirty editor where the user chooses Keep changes and open in a new editor: the first file
  opens in a new editor too, and the target keeps its unsaved document.
- A multi-file drop mixing a folder with files: the drop's one rejection notice names the folder, and the files open.
- The window closes while a Properties calculation is still running: the calculation stops.

**Preferences, themes and shipped defaults (US18, US19, US35)**

- The user switches themes several times in one Preferences session (A to B to C and back to A): each theme's
  baseline is its own content when first activated, and Revert All re-activates A and writes nothing to B or C if the
  user did not edit them.
- The user switches to B in the Themes tab while the main window also switches theme: the baseline still belongs to
  the theme it is named after.
- The user edits B, then switches to C, then chooses Revert All: B returns to its on-entry content and C is left alone.
- A Notifications row's Revert where only one of Toast and Panel differs from entry: throng asks the single question
  once, as today.
- A Notifications row's Revert for info or success leaving both clear: no question, per 030 FR-008.
- Reset to Defaults on Key Bindings followed within the reload window by a pill removal, a Clear, a row Revert or a
  capture Add or Reassign: every one keeps the reset.
- A malformed built-in theme that is the active theme: throng draws it on defaults, the upgrade leaves the file alone,
  and fixing the file brings the user's colours back.
- A built-in theme file that is present but empty, or unreadable for a permission error: throng treats it as
  unreadable, leaves it alone and logs it.
- A malformed built-in that an upgrade left alone misses that version's newly-added tokens on disk; once the user
  repairs it, it draws its own shipped value for each missing token at load (069 FR-071).
- A custom theme that already holds throng's blue hover underline from an earlier upgrade keeps it: the upgrade does
  not change a value already present (010 FR-015a).
- A custom theme that sets a translucent accent: the hover underline is that colour made fully opaque.

**Find, replace and link detection (US20, US21, US31)**

- The replacement has the same length as the term, so no row shifts: re-resolution never runs and throng refuses an
  edited-away row, as today.
- The panel's own earlier commit moved a match and the user then also edited the file elsewhere: the panel's shift
  still applies, and throng writes the row only if its match is still at the moved position.
- An edited-away row whose shift would land on a match another row in the same Replace All already covers: the outcome
  reports the edited-away row refused, never drops it.
- The user overtypes a match with identical text: the match still holds at its position and throng writes it.
- Two later occurrences sit at positions a shift could explain: refused, as today.
- Opening a committed row whose replacement was empty: the editor places the caret at the replacement point with an
  empty selection.
- Opening a row after the summed shifts push it past the end of a shorter line: the selection lands on the match's
  current position, never past the line.
- A line of 100,000 hex digits, a long base64url token, a long dotted run, and a run of each bracket kind with no
  whitespace.
- A terminal logical line wrapped across the maximum number of rows at a wide column count, held in view while output
  keeps arriving.
- A minified or generated one-line file dense in real mailto: links and emails: detection still finds them, capped per
  line as 045 FR-071 says, at linear cost.
- A long bracket run followed by a real path, and a long local-part run that ends in a real email address: detection
  still finds both real links.

**Logs and diagnostics privacy (US22, US23, US32)**

- A tab name is a common word such as "Notes": throng tokenises it because it is a tab name, whatever it says.
- A name contains the list separator, a quote or the subject separator: the token replaces the whole name, and the
  record stays parseable.
- A panel-less casualty (a refused open) joins a consolidated notice: throng tokenises its label like a panelled row.
- A project loaded without an internal ID: 068 FR-034e gives it one before any record names it.
- A panel crashes before its tab or panel has a name: the record identifies it by internal identifier alone and still
  writes.
- The background component outlives every window for days and writes to its error output: the folder stays anonymised
  the whole time.
- Native modules or the runtime write warnings to the background component's error output before its logger exists:
  that text still reaches the folder anonymised, or not at all.
- The total-size cap is smaller than one log file's size limit: throng keeps only the files being written and records
  the trim.
- Two processes roll over at the same moment: neither deletes a file the other is writing, and the folder still ends
  under the cap.
- The log level changes from debug back to a higher level mid-session: earlier debug lines stay anonymised and nothing
  rewrites them.

## Requirements *(mandatory)*

### Functional Requirements

Each requirement ends with its trace: the review items it closes, then the earlier requirement it restores, extends
or supersedes.

#### Links and handing files to the OS (US1, US2, US24)

- **FR-001**: No followed link MUST start a program or hand an executable to the OS to open: not a Ctrl+click, not
  the Open Link chord, not the plain Open Link item, from any terminal, editor, preview body or preview front matter,
  in the project or not, whatever Open unsupported files in the OS is set to. Open Program, chosen by name from the
  link menu, MUST stay the only link route that runs an executable. (R-0; restores 045 FR-111 and FR-039; supersedes
  067 FR-131 and FR-137's followed-link clause for executables; keeps 045 FR-170 for Open Program)
- **FR-002**: A followed link to an executable that throng cannot open as text MUST reveal it in the OS file manager
  with the item selected, and MUST raise one inline notice in the panel the link came from that names the item and
  says throng did not run it. A second follow of the same link while that notice shows MUST flash it, not raise
  another. The notice carries no Run button. (R-0, R-7; Q1; supersedes 045 FR-114 for an executable the editor
  refuses as binary; reveal follows 045 FR-110's out-of-project row and 023 FR-024)
- **FR-001a**: Open in OS Default Program, and the link menu's Open Program, MUST be the only routes on which throng
  hands a file to the OS without asking. Each MUST hand the file to the OS's own open action and MUST NOT choose,
  look up or run a program itself. (Clarification 2026-11-30; keeps 045 FR-170 and 067 FR-137's explicit command)
- **FR-001b**: Every implicit route that would hand a file to the OS (File Explorer double-click or Enter, Quick
  Open, a file dropped on a panel, and a followed link to a file that is not an executable) MUST first ask in the
  external-link prompt's confirm dialog. The dialog MUST name the file, offer Open in the OS and Cancel, and carry a
  button that shows the controlling setting in Preferences. Cancel, Esc or closing the dialog MUST hand nothing to the
  OS. Confirming MUST behave exactly as Open in OS Default Program, executable or not. (Clarification 2026-11-30;
  supersedes 067 FR-116, FR-131 and FR-137 for the moment of hand-off; dialog per 080 FR-070)
- **FR-001c**: A new setting, **Ask before opening a file in the OS**, in Preferences' Confirmations group and on by
  default, MUST control FR-001b's prompt. Off, implicit routes hand the file over with no prompt while Open
  unsupported files in the OS is on. It MUST NOT change FR-001 or FR-002: a followed link to an executable reveals it
  whatever this setting is. (Clarification 2026-11-30; new)
- **FR-001d**: Open in OS Default Program (File Explorer menu, panel title) and the link menu's Open Program MUST ask
  in FR-001b's confirm dialog before handing a file to the OS, through the same request and prompt as a double-click,
  under FR-001c's setting. Confirming still runs an executable on these routes. With no way to ask, they still hand
  the file over. *(added 2026-12-03, #792, maintainer: "All methods of opening a file in the default OS program
  should go down the same code route and present the same options.")* (Supersedes FR-001a's "without asking" and
  FR-001c's "Off, implicit routes hand the file over" for these routes; FR-001a's rule that throng chooses no
  program itself stands)
- **FR-003**: The executable classification MUST count as executable every file that the operating system runs, or
  passes to a program that runs its content, when asked to open it, on Windows, Linux and macOS, whatever the file is
  named. It MUST stay one rule behind the platform abstraction, with a contract test every platform implementation
  answers. (R-0; supersedes in part 045 FR-039a's classification rule; its single rule, platform abstraction and
  contract test stand)
- **FR-003a**: The classification MUST be a fixed rule shipped with throng, the same on every machine, and MUST NOT
  consult the file associations installed on the machine. On Windows it MUST count the extensions in PATHEXT and the
  operating system's own set of types it launches or hands to a program that runs their content (shortcuts, internet
  shortcuts, installer packages, compiled help, HTML applications, Java archives, application references and
  packages, and settings shortcuts). On Linux and macOS it MUST count any file with an execute permission bit, any
  file whose content starts with an executable binary header, and launcher types (`.command`, `.terminal`,
  `.desktop`). Macro-capable documents MUST NOT count. (Clarification 2026-11-30; refines FR-003)
- **FR-004**: An application bundle, a folder the OS launches as a program, MUST count as executable. Every route that
  shows a folder in the OS file manager MUST reveal a bundle selected in its parent and MUST NOT launch it: a followed
  link to it, the reveal of a missing out-of-project location whose parent is a bundle, and the File Explorer's Open
  in OS Explorer. A followed link to a bundle also raises the FR-002 notice. (R-7; Q1; supersedes 045 FR-039a's "a
  folder is never executable" for bundles; restores 045 FR-111 against 045 FR-157 and FR-160a's folder row, FR-158's
  parent reveal and 023 FR-019 and FR-024's Open in OS Explorer)
- **FR-005**: Following a link to a location on another machine MUST show the link prompt, naming the full target with
  its host, before throng contacts that machine in any way. Cancel, Esc and closing the prompt MUST leave that machine
  uncontacted. Open MUST then follow the link's existing class rule. The prompt MUST be the one external links use,
  governed by the same setting. (R-8; supersedes in part 080 FR-063's derived clause that opening a file is not an
  external link, and 045 FR-158a, for locations on another machine; 045 FR-012 and FR-157 row 2 stand)
- **FR-005a**: throng MUST decide whether a link's location is on another machine (Key Entities) from the link's
  spelling and the OS's own record of drives and mounts, without contacting any host. A spelled host MUST count as
  this computer when it is `localhost`, a loopback address, this computer's host name, an address of one of this
  computer's network interfaces, or a WSL host; any other spelled host, a mapped network drive and a network file
  system mount MUST count as another machine. (Clarification 2026-11-30; R-8)
- **FR-006**: Opening the link menu for a link to another machine MUST NOT contact that machine. The rows that need a
  check MUST draw disabled, as for a link not yet resolved. (R-8; supersedes in part 045 FR-161 and FR-170 for
  locations on another machine; follows 045 FR-170a and FR-170c)
- **FR-007**: A link to the machine that holds the active project's root, or to the machine of the working directory
  the terminal panel observed or its shell integration reported, MUST NOT prompt. (R-8; keeps 045 FR-022 to FR-024 for
  projects and terminals on a share)
- **FR-008**: Only a terminal flavour that reports its directory through shell integration, with that integration on,
  MUST be able to change a panel's working directory by report. Terminal output the shell's integration did not
  produce MUST NOT change the panel's directory, its remembered directory or the directory its relative links resolve
  against. No built-in flavour loses directory reporting. (R-24; restores 025 FR-032a and 045 FR-142 and FR-143)
- **FR-009**: throng MUST ignore, and MUST NOT remember, a reported directory that is not an absolute path this machine
  can open: a relative path, a URI of another scheme, or a malformed report. An absolute path on a network share
  counts as one this machine can open; FR-008 decides which reports throng accepts at all, and FR-010 decides what a
  remembered directory outside the project does. (R-24; Clarification 2026-11-30; extends 025 FR-032f; keeps 025
  FR-030's fallback)
- **FR-010**: When a remembered directory lies outside the project, the panel MUST start at the project root without
  checking whether that directory exists, and MUST NOT report it as vanished. (R-24; restores 025 FR-030 and FR-048;
  029 FR-005a and FR-005b stand for a vanished folder inside the project)
- **FR-011**: A link target that carries characters which change how text displays without being visible themselves,
  such as direction overrides, direction isolates and invisible marks, MUST NOT be a link, in any panel or hyperlink
  target, as control characters are not. (R-84; extends 045 FR-156)
- **FR-012**: The link prompt MUST show the address with its characters in the order throng hands them over, and
  nothing in the address MUST be able to reorder or hide part of what the prompt shows. (R-84; restores 080 FR-063)
- **FR-013**: An OS drag MUST carry only items whose real location, with every link resolved, lies inside the active
  project's root. A drag that includes any other item MUST hand over nothing and MUST raise one notice naming the item
  that lies outside the project. (R-71; restores 004 FR-022 and FR-037 for 067 FR-114's OS drag)

#### Helper programs, installers and the Windows shell integration (US3, US9, US34)

- **FR-014**: Every external program that throng, its background component or its terminal hosts start (each helper
  program, and each detected shell) MUST run from the absolute path stored for it in Preferences, which the user
  confirmed (FR-014b) or set. throng MUST NOT start an external program by bare name, and MUST NOT run one found in
  the folder it was launched from or in any opened project folder. (R-1; Clarification 2026-11-30; new; 067 FR-022
  and FR-029 stay)
- **FR-014a**: throng MUST detect each external program's path when no path is stored for it, by looking in the
  operating system's own folders and in absolute search-path entries, skipping relative entries, the folder throng was
  launched from and every opened project folder. Detection MUST NOT run the program it finds. (R-1; Clarification
  2026-11-30; new)
- **FR-014b**: On the first start with no confirmed paths, including the first start after upgrading to this release,
  throng MUST show one dialog listing each external program throng uses, with the path it detected (or none) and what
  throng uses it for. The user can edit or clear any path in the dialog. The dialog MUST NOT be dismissable: no close
  button, Esc or click outside closes it, and its only action is Confirm, which stores every path exactly as the
  dialog shows it. throng MUST start no external program before the user confirms. (Clarification 2026-11-30; new;
  partly superseded by FR-014f to FR-014l: the dialog also offers Deny, and FR-014f to FR-014i set its wording and look; its non-dismissable form is superseded by FR-014m)
- **FR-014b1**: A program whose stored path is empty is not set. Every feature that relies on it MUST be disabled
  while it is not set, and MUST say so where the user would reach it, with a link to the setting. FR-014d's notice
  covers a path that is set but no longer names a program. (Clarification 2026-11-30; new)
- **FR-014b2**: On every later start, throng MUST detect each external program that has no stored path, or whose path
  is empty only because nothing was found when the user confirmed, including a helper a newer release adds. When it
  finds any, it MUST show the FR-014b dialog listing only those programs. It MUST NOT list, re-detect or change a
  program whose path the user confirmed, or one whose path the user cleared. (Clarification 2026-11-30; new)
- **FR-014b3**: When the settings already hold a path, or an explicit empty path, for every external program throng
  uses, the FR-014b dialog MUST NOT appear: a settings file seeded before the first start counts as confirmed. The
  shipped app MUST have no other way past the dialog (no switch, flag or environment variable), and automated tests
  and pre-configured machines get past it by seeding settings. (Clarification 2026-11-30; new)
- **FR-014c**: Each external program's path MUST be a setting in Preferences that the user can change at any time.
  throng MUST NOT change a stored path itself: it MUST NOT re-detect, repair or replace a path the user confirmed.
  (Clarification 2026-11-30; new; Principle X; inline form superseded by FR-014r)
- **FR-014d**: Before starting an external program, throng MUST check that its stored path names an existing program.
  When it does not, throng MUST NOT start anything in its place and MUST raise one notice naming
  the program, what will not work without it, and a button that shows its setting in Preferences. The feature that
  needed the program MUST degrade as it does today when the program is absent. (Clarification 2026-11-30; new;
  one condition, one notice)
- **FR-014e**: throng MUST NOT bundle any helper program. The user guide MUST name each external program throng uses,
  what throng uses it for, and what does not work when it is not installed. (Clarification 2026-11-30; new;
  docs-currency gate)
- **FR-014f**: The FR-014b dialog MUST open with this text, exactly: "Thank you for choosing throng!", then "throng
  runs other programs in the background using an exact path and has attempted to auto-detect what it needs below.
  Please confirm, change, or deny each program." It MUST be wide enough that a full path shows without cutting it
  short at a window width of 1280 pixels, and narrower windows MUST still show every control. (Clarification
  2026-11-30, MT-06; supersedes the dialog wording that shipped with FR-014b) The second sentence now reads, exactly:
  "throng runs other programs in the background, and has auto-detected the following paths. Please confirm, change, or
  deny each program." (Clarification 2026-12-01, maintainer's wording; supersedes the second sentence above)
- **FR-014g**: The dialog MUST list programs in groups under headers, each program in one group the catalogue names,
  in this order: Terminals, Version control, Files and folders, Fonts, System. A group with no program on this
  platform MUST NOT appear. (Clarification 2026-11-30, MT-06; group names derived) Each group MUST sit in its own card
  with a colour distinct from every other group's, taken from the selected theme and never one of the entry state
  colours (FR-014h); a group that continues into the next column keeps its card look in each column.
  (Clarification 2026-12-01, MT-06 fifth pass)
- **FR-014h**: Each entry MUST show its state with a colour and an icon taken from the selected theme: green with a
  tick when its path names a program (the theme's success colour); orange with a warning triangle when nothing was
  found, its path names nothing, or it is not set (the theme's warning colour); red with a stop circle when denied
  (the theme's danger colour). The state MUST update as the user edits, browses, clears or denies, and MUST NOT rely
  on colour alone: the icon and an accessible name carry it too. (Clarification 2026-11-30, MT-06)
- **FR-014i**: The dialog MUST use the selected theme's styles: the shared themed controls, fonts and colours that
  every other throng dialog uses. (Clarification 2026-11-30, MT-06; Principle VII)
- **FR-014j**: Each entry MUST have a Deny button, and a denied entry a way to undo the denial before Confirm. throng
  MUST store a denied program as denied, distinct from a cleared path; MUST NOT detect, list (FR-014b2) or start it
  afterwards; MUST disable every feature that relies on it, saying so where the user reaches it with a link to the
  setting (as FR-014b1); and MUST NOT raise FR-014d's notice for it. The user can lift a denial in Preferences.
  Confirm remains the dialog's only exit. (Clarification 2026-11-30, MT-06; partly supersedes FR-014b's "edit or
  clear" as the only choices; storage partly superseded by FR-014q)
- **FR-014k**: F1, or whatever the user bound to `help.open`, pressed anywhere in the dialog MUST open throng's help on
  the section that describes the dialog and each of its entries, and MUST leave the dialog open. That section MUST
  exist in the user guide. (Clarification 2026-11-30, MT-06; FR-014e)
- **FR-014l**: Preferences MUST have a button that shows the dialog again at the next start. It MUST change no setting:
  it only clears the record that the dialog was seen, kept outside the settings file. At that start the dialog MUST
  list every program with its stored value, including confirmed, cleared and denied ones, and MUST NOT re-detect a
  program whose value is stored. throng MUST record the dialog as seen when the user confirms; a settings file seeded
  before the first start (FR-014b3) still counts as seen. (Clarification 2026-11-30, MT-06; wording and the deny controls superseded by FR-014r and FR-014s)
- **FR-014m**: The FR-014b dialog MUST have an **I'll do this later** button beside Confirm. It closes the dialog and
  stores nothing; Esc does the same, and a click outside still does nothing. Until the user confirms, throng MUST
  start no external program (FR-014b), every feature that needs one MUST say it is not set (FR-014b1), and the
  dialog MUST show again at every start. Only Confirm records the dialog as seen. (Clarification 2026-11-30, MT-06
  second pass; supersedes FR-014b's "MUST NOT be dismissable" and "its only action is Confirm"; Esc derived)
- **FR-014n**: The dialog's content MUST fill the dialog's width. Program groups MUST flow into up to three columns,
  which stack into fewer as the window narrows, down to one. (Clarification 2026-11-30, MT-06 second pass;
  refines FR-014f's width) The groups MUST use column flow: each column fills top to bottom before the next begins,
  no group splits across columns, and the columns re-flow live as the window resizes. The dialog's buttons (Confirm,
  I'll do this later) MUST stay pinned at the bottom right, visible at every scroll position; only the program list
  scrolls. (Clarification 2026-12-01, MT-06 fourth pass; supersedes the row-by-row grid) Every available column MUST
  fill before the list scrolls: a group MAY continue into the next column, its header MUST stay with its first entry,
  and no entry splits. (Clarification 2026-12-01, MT-06 fifth pass; supersedes "no group splits across columns")
- **FR-014o**: Each entry's actions MUST be icon buttons with hover popovers naming the action: Browse, Clear,
  Restore the detected path, and Deny or Allow. Restore the detected path MUST put back the path throng detected
  after the user cleared or changed it, and MUST be unavailable when throng detected nothing. (Clarification
  2026-11-30, MT-06 second pass; Principle VII's themeable icon controls) Each time the dialog opens, throng MUST
  detect every program to offer its detected path, and MUST NOT store a detected path the user did not choose; FR-014l's
  "no re-detection" governs stored values only. (Clarification 2026-11-30, MT-06 third pass)
- **FR-014p**: Each entry MUST state what stops working as one sentence beginning "Without it, ", for example
  "Without it, PowerShell terminals cannot start." (Clarification 2026-11-30, MT-06 second pass)
- **FR-014q**: Denying a program MUST keep its stored path and only withdraw throng's permission to start it. Allowing
  it again MUST restore use of that same path. A denied program keeps FR-014j's other guarantees. (Clarification
  2026-11-30, MT-06 second pass; supersedes FR-014j's storage of a denial in place of the path)
- **FR-014r**: In Preferences, **External programs** MUST be one entry that opens the FR-014b dialog, as the other
  large settings that moved into dialogs do; it MUST NOT show per-program controls inline. Opened from Preferences,
  the dialog's **I'll do this later** button closes it without storing anything. (Clarification 2026-11-30, MT-06
  second pass; supersedes FR-014c's inline form and FR-014l's placement of the deny controls)
- **FR-014s**: FR-014l's button MUST read **Reset / show program dialog at startup**. (Clarification 2026-11-30, MT-06
  second pass; supersedes FR-014l's wording; its note superseded by FR-014u)
- **FR-014u**: The **Reset / show program dialog at startup** button MUST show no note beside it. While the dialog is
  set to appear at the next start (after the button is used, or while the user has not yet confirmed), the button
  MUST be disabled and greyed out; otherwise it MUST be enabled. (Clarification 2026-11-30, MT-06 third pass;
  supersedes the next-start note that shipped with FR-014s)
- **FR-014v**: Programs that are the same file for different uses MUST be one catalogue entry and one setting: on Linux
  the `sh` helper and the POSIX sh terminal, on Windows the `powershell` helper and the Windows PowerShell terminal.
  The entry's purpose and its "Without it, ..." sentence MUST name every use, and one Deny or path covers them all.
  (Clarification 2026-12-01, maintainer approved; refines FR-014g)
- **FR-014w**: Every message about a program (FR-014b1, FR-014d, FR-014j, FR-014t) MUST start with the problem,
  addressed to the user, then what it stops, then, where one exists, what to do. For example: "git is not set, so the
  explorer does not dim ignored files. Choose its path in the program settings." It MUST NOT open with the program's
  purpose. (Clarification 2026-12-01, maintainer: "All notification messages should address the user starting with the
  problem, then - if appropriate - a solution.")
- **FR-014x**: A program that is not set MUST be reported as "<Name> is not configured." followed, where it stops
  something, by what it stops, then "Set its path in Settings." A terminal whose shell is not set reads exactly
  "<Name> is not configured. Set its path in Settings." (Clarification 2026-12-01, maintainer; refines FR-014w's
  wording for a program that is not set)
- **FR-014y**: Every notice about a program (FR-014b1, FR-014d, FR-014j, FR-014x) MUST carry a cog icon control in its
  top-right control group, left of the others, that opens the program dialog at that program's entry. (Clarification
  2026-12-01, maintainer; Constitution "Toast controls")
- **FR-014z**: The blank panel form MUST show no inline notices. A terminal whose shell is not set, missing or denied
  MUST stay selectable there; choosing it MUST raise one app warning notice (FR-014x, FR-014y) instead. (Clarification
  2026-12-01, maintainer; supersedes FR-014t's inline card on that form)
- **FR-014aa**: The explorer's program card (FR-014t) and every other message the explorer shows MUST have comfortable
  spacing around its text, matching the app's other notice cards. (Clarification 2026-12-01, maintainer)
- **FR-014ab**: When the program dialog opens from inside throng (a button, a notice, Preferences: anywhere but the
  start), it MUST NOT show "Thank you for choosing throng!", and its buttons MUST read **Cancel** and **Save** in place
  of **I'll do this later** and **Confirm**, with the same behaviour (Cancel stores nothing; Save stores every choice).
  At the start it keeps FR-014f's text and FR-014m's buttons. (Clarification 2026-12-01, maintainer)
- **FR-014ac**: Opened from inside throng (FR-014ab), the program dialog MUST be a modal of the Preferences window, as
  the list editor for glob exclusions is: throng opens or focuses Preferences at **External programs** and shows the
  dialog there, scrolled to the program asked for (FR-014y). It MUST NOT appear in the main window or a sub-workspace.
  At the start it stays in the main window (FR-014b). (Clarification 2026-12-01, maintainer; supersedes the in-app
  opening in the main window that FR-014r's first build used)
- **FR-014t**: Where a feature is off because a program is not set, missing or denied (FR-014b1, FR-014j), throng MUST
  say so in a card styled like the app's other inline notices, with a cog icon button that opens the FR-014b dialog
  and a dismiss button. A dismissed card MUST stay hidden until the next start or until that program's value
  changes. (Clarification 2026-11-30, MT-06 second pass; dismissal scope derived; "one condition, one notice") The card
  MUST wear the warning look, in the theme's warning colours, as a warning notice does. (Clarification 2026-12-01,
  maintainer)
- **FR-015**: FR-014 MUST hold however throng started (from a shell in the folder, from the file-manager item, from a
  shortcut, or as a second launch handed to a running instance), and MUST hold for the background component for its
  whole life, on Windows, Linux and macOS. (R-1; new; covers 067 FR-022, FR-024 and FR-029's entry points and 020
  FR-010's background component; Principle II)
- **FR-016**: A helper program that has no fixed system location, such as the version-control tool behind the
  explorer's ignore query, MUST still be detected under FR-014a when the user installed it anywhere an absolute
  search-path entry reaches outside the opened folders, and the explorer MUST behave as today when it is absent. (R-1;
  new; guards against a regression while FR-014 narrows where helpers come from)
- **FR-017**: Both Windows installers and their uninstallers MUST run only their own payload and the operating
  system's own tools, at every scope and in silent runs. They MUST NOT run a program found in the folder the installer
  runs from or in the current folder. (R-30; new; 067 FR-031 stays)
- **FR-018**: An automated check MUST fail the build when product or installer code can start a helper program from a
  location FR-014 or FR-017 forbids. (R-1, R-30; new; Principle V guard)
- **FR-019**: Clean-up of processes left from an earlier run MUST end only processes it can attribute to an earlier
  throng background component of the same account. It MUST NOT end another application's terminal host, and MUST NOT
  end any process of another account, including when throng runs elevated. throng's own leftovers MUST still end.
  (R-67; extends 062 FR-018 to Windows; restores 020 FR-013; keeps 005's conhost hygiene)
- **FR-020**: Adding throng to PATH and removing it from PATH MUST change only throng's own entry, at the install's
  scope. Every other entry MUST keep its exact text, and PATH MUST keep its value kind, so an entry that names an
  environment variable keeps following that variable. (R-33; refines 067 FR-031 and FR-032)
- **FR-021**: The MSI's in-use check and its elevation step MUST work for an install folder, profile folder or package
  location whose name contains any character Windows allows in a folder name, including a dollar sign, a backtick and
  a single quote. (R-36; restores 058 FR-016a, 020 FR-018 and 058 FR-005)
- **FR-022**: When the MSI's elevation step cannot start the elevated install, the wizard MUST stay open, say why the
  machine-wide install did not proceed, and return the user to the scope choice. (R-36; restores 058 FR-010a)
- **FR-023**: A released installer or uninstaller MUST NOT write to, or append to, any file in a location another
  account can create or read. Verification hooks MUST be absent from released builds, or write only inside the
  installing account's own folders. (R-63; new; keeps 020 FR-023)
- **FR-024**: Open as throng project MUST open a drive root as a project from the folder item and the
  folder-background item, at both install scopes, with throng closed or running. (R-40; restores 067 FR-022 and
  FR-029)
- **FR-025**: A launch argument naming a drive root MUST resolve to that root whatever quoting the file manager or
  shell applied to its trailing separator. (R-40; restores 067 FR-036; 067 FR-023 stays)

#### Background components, endpoints, process identity and persistence (US4, US13, US25)

- **FR-026**: On every platform, only the account that owns a background component MUST be able to serve or connect to
  its endpoint and to throng's single-instance endpoint. Two different accounts on one machine MUST never share either
  endpoint. (R-6; restores 020 FR-013 on Windows; the Linux and macOS counterparts are 062 FR-011 and 070 FR-016)
- **FR-027**: Before throng sends any request to a background component it reached, it MUST confirm that the component
  runs as the same account. When it cannot confirm that, throng MUST send nothing and end no process. (R-6; restores
  020 FR-013)
- **FR-028**: throng MUST NOT end, or ask the OS to end, any process on the word of a background component whose
  identity it has not confirmed. Replacing a component of a different build or elevation applies only to a confirmed
  component. (R-6; narrows 058 FR-021a)
- **FR-029**: When throng cannot reach its own background component or single-instance endpoint, throng MUST raise one
  notice that says it could not reach its own background component. It MUST NOT report the condition as running as
  administrator, and MUST NOT wait out its start-up budget before saying so. (R-6; restores 001 FR-010)
- **FR-030**: The terminal host that runs an elevated throng's non-elevated terminals MUST serve only the background
  component that started it. No other process MUST receive terminal output, exits or process information from it, and
  nothing another process does MUST end, pause or redirect a running terminal. (R-28; restores 020 FR-013 for the
  elevated case; keeps 019 FR-014)
- **FR-031**: On Linux and macOS, when the per-user runtime folder throng would use is unavailable to the user, throng
  MUST still start, with its channel in a location only the user can reach. throng MUST NOT tell the user to take an
  action their account cannot perform. (R-73; restores 062 FR-011, 070 FR-016 and 020 FR-013)
- **FR-032**: Pruning stored per-file document state MUST remove a row only when throng can reach the project's root
  folder and the row's file is absent from it. When the root folder is unreachable, the prune MUST remove nothing for
  that project. (R-18; restores 016 FR-028e's lifecycle clause; protects 073 FR-040's stored column widths)
- **FR-033**: Each store migration step and the record of the version it reaches MUST commit together, so a stop at any
  point leaves the store at the version before the step or the version after it. (R-76; restores the constitution's
  idempotent data migrations rule and 001 FR-012)
- **FR-034**: Every migration, the earliest included, MUST succeed and change nothing when replayed against a store
  that already holds its changes. The start-up repair MUST be able to restore every column a migration adds after its
  table's creation to a store that lacks it. (R-76; restores the constitution's idempotent data migrations rule and 016
  FR-028e's migration discipline)
- **FR-035**: When two background components start at once on the same store, the one that loses MUST exit as the
  expected loser of the start-up race, never with a migration failure. (R-76; restores 058 FR-021)
- **FR-036**: A terminal the background component has reported as failed to start MUST never start later. Nothing
  queued for that terminal, including its launch, input or resize, MUST reach any terminal host after the failure.
  (R-17; restores 019 FR-012)
- **FR-037**: Overlapping start requests for the same panel MUST produce exactly one shell, with every requester
  attached to it, including a retry that arrives while the first request still waits for the project folder. throng
  MUST hold the project folder lock once per running terminal and release it when the last one closes. (R-75; restores
  008 FR-008 and 005 FR-022)
- **FR-038**: When throng relaunches the terminal host, it MUST read the new host's messages unaffected by anything the
  previous host left unfinished, so it identifies the new host from its first message and the resource monitor lists
  it. (R-66; restores 055 (resource monitor) FR-020)
- **FR-039**: The resource monitor MUST place a process under a terminal panel only when it is the same process that
  terminal started, not merely one with the same process id. While the monitor shows a stale roster, it MUST NOT
  attribute, or offer to end, a process it cannot confirm. (R-78; restores 055 (resource monitor) FR-021 and FR-062)
- **FR-040**: A system-wide network trace that throng's elevated collector starts MUST NOT outlive throng. The next
  elevated collector MUST stop any trace an earlier throng collector left, whether or not another process now has that
  collector's process id, and MUST NOT stop a trace that throng did not start. (R-79; new; extends 055 (resource monitor) FR-113)
- **FR-041**: Terminal output batching and terminal attention timing MUST measure intervals with a clock that changes
  to the system time do not move. A step of the system clock in either direction MUST NOT delay output beyond 061
  SC-005's bound, and MUST NOT suppress Unseen output or shift Output went quiet. (R-39; restores 061 FR-021, 057
  FR-060 and FR-067)

#### Terminal input and output (US5, US6, US26)

- **FR-042**: Every route that pastes into a terminal (the paste key chords and the menu's Paste) MUST deliver the text
  as a bracketed paste whenever the program running in that terminal has enabled bracketed paste, judged from throng's
  tracked mode state at the moment it sends the text. (R-12; Q3; new)
- **FR-043**: Pasted text MUST NOT be able to end a bracketed paste early, whatever it contains: the shell MUST receive
  the whole paste inside one bracketed paste. (R-12; new)
- **FR-044**: When the program has not enabled bracketed paste and the text holds a line break (LF, CR or CRLF) and the
  FR-046 setting is on, throng MUST ask before sending anything, using the confirm dialog the external-link prompt
  uses, inline in the terminal's window. The dialog shows the text (the first lines and the total line count when
  long), Change in Preferences, Cancel (focused) and Paste. Esc, Cancel, the window closing or the terminal going away
  MUST send nothing; Paste MUST send the text once, unchanged, and return focus to the terminal. One prompt at a time:
  throng MUST drop a paste made while one is open and bring the open prompt forward. (R-12; Q3; new; reuses 080 FR-070
  and FR-063's one-prompt-at-a-time rule)
- **FR-045**: The paste prompt's Change in Preferences MUST open Preferences revealing the multi-line paste setting,
  through the standard reveal. (R-12; Q3; applies 080 FR-064)
- **FR-046**: A new setting, **Ask before a multi-line paste**, in Preferences' Confirmations group beside the
  external-link prompt setting, on by default, MUST control the paste prompt. On, throng asks under FR-044; off, throng
  sends a multi-line paste with no prompt. The setting MUST NOT turn bracketed paste off: a shell that enabled it
  always receives a bracketed paste. The setting MUST appear in the visual preferences editor with a label and
  description. (R-12; Q3; new; follows 080 FR-063's Confirmations-group pattern)
- **FR-047**: A paste with no line break MUST reach the terminal with no prompt, as one write per paste gesture.
  (R-12; new; keeps today's single-line behaviour)
- **FR-048**: A drop onto a terminal MUST NOT run a command, whatever the dropped items' names contain: each dropped
  path MUST reach the shell as exactly one argument naming that item. A name that 024 FR-005's form cannot carry as one
  literal argument MUST take the shell flavour's own quoting. (R-14; restores 024 FR-004b and SC-002; supersedes 024
  FR-005's "no further escaping" for such names)
- **FR-049**: When throng cannot express a dropped name as one literal argument for that terminal's shell flavour, it
  MUST refuse the whole drop, insert nothing, and raise one notice through the single notification model naming the
  item and saying its name cannot be inserted into a terminal. (R-14; restores 024 FR-004 and FR-004a)
- **FR-050**: throng MUST deliver a drop as a bracketed paste whenever the program has enabled bracketed paste,
  followed by 024 FR-004b's one-place cursor reposition. (R-14, R-12; extends 024 FR-004; keeps 024 FR-004b)
- **FR-051**: A dropped name that 024 FR-005's form carries as one literal argument MUST keep that form: bare, or
  double-quoted when it holds whitespace. (R-14; restores 024 FR-005 for ordinary names)
- **FR-052**: Each terminal's saved keyboard-mode history MUST hold at most a fixed number of entries, a named
  constant. When it is full, a new save MUST evict the oldest entry and keep the newest, as the kitty keyboard
  protocol specifies. (R-11; new)
- **FR-053**: Processing a terminal's keyboard-mode changes MUST take time proportional to the length of the output
  that carries them, in the background component and in the view. No output a program prints may block the background
  component long enough to delay another terminal's echo past 061 SC-002's bound. (R-11; restores 061 US1 and SC-002;
  Principle XII)
- **FR-054**: The FR-052 bound MUST hold on every path that carries the keyboard-mode history: the history a
  reattaching view adopts and the history throng remembers for a terminal MUST each hold no more than the bound.
  (R-11; new)
- **FR-055**: Presenting a terminal's history to an attaching view MUST NOT write the clipboard: throng MUST drop a
  program's clipboard write held in that history. A clipboard write that arrives after the history MUST still apply.
  (R-13; extends 008 FR-006a; keeps 005's program-to-clipboard delivery for live output)
- **FR-056**: After a view presents a terminal's history, the terminal's known working directory MUST be the newest one
  the shell reported; a report replayed from the history MUST NOT replace a newer one. (R-13; extends 008 FR-006a)

#### Previews: hostile content, resource bounds and preview editing (US7, US17, US30)

- **FR-057**: A workbook preview MUST hold memory in proportion to the cells the sheet holds, never in proportion to
  the rows times the furthest column. A sheet whose cells exceed a bounded count MUST show one inline notice naming the
  bound in place of the grid (044 FR-026). The bound is a plan constant, not a setting. (R-10; restores 073 FR-055;
  applies 074 FR-025's bounded-size rule to workbooks)
- **FR-058**: A parsed workbook MUST reach the panel at a size bounded by the FR-057 cell bound, so handing the result
  to the window cannot exhaust the window's memory. (R-10; restores 073 FR-055)
- **FR-059**: Rendering a Markdown preview MUST take time that grows in line with the document's size for any input,
  including unclosed wikilink and embed brackets. Recognising a wikilink or embed MUST look no further than the inline
  run that holds it. (R-27; new; extends 047 FR-050 and 054 FR-049b under Principle XII)
- **FR-060**: Finding a task item's source line for a checkbox toggle MUST take time that grows in line with the
  document's size, whatever the line's whitespace, and no toggle MUST hold any process that serves other windows past
  the toggle budget. (R-38; new; extends 054 FR-022 and FR-027 under Principle XII)
- **FR-061**: A PDF page's drawing MUST NOT exceed a bounded pixel count, whatever the page box, the view zoom, the
  panel zoom and the display density. A page that would exceed it MUST paint at the highest resolution inside the
  bound, stretched to its laid-out size. The bound is a plan constant, not a setting. (R-85; extends 074 FR-025;
  supersedes 074 FR-065b's "draw the pages sharp at the new scale" above the bound)
- **FR-062**: Copy Image, and a rich-text copy of a selection holding a picture or diagram, MUST produce an image no
  larger than the picture pixel bound. throng MUST scale a picture whose natural size exceeds it down to fit inside
  the bound, keeping its aspect ratio. (R-86; extends 074 FR-025 to 074 FR-028 and FR-033; supersedes 054 FR-049a's
  "at its natural size" above the bound)
- **FR-063**: throng MUST confine a Mermaid embed reference to the project in its fully decoded form before it checks
  whether the file exists. A reference outside the project MUST report outside whether or not the file exists, and
  throng MUST NOT inspect any path outside the project for it. (R-69; restores 054 FR-049b; Principle I)
- **FR-064**: Every window MUST use a colour value read from a theme only as a colour. A value that is not a valid
  colour MUST fall back to that token's default, and no theme value MUST be able to add markup, style rules or script
  to any window. (R-60; extends 018 FR-026 to theme values read from a file)
- **FR-065**: A CSV grid edit, insert, delete, clear or paste MUST apply to the records and fields the grid showed the
  user when they made it. Where the document has changed since the grid's view was taken, throng MUST either hold the
  input until the grid shows the current document, or refuse it with one notice. It MUST NOT apply to a different
  record or field. (R-48; new; mirrors 054 FR-027's "never change a different line")
- **FR-066**: A stored CSV column width MUST stay with its column when the user inserts, deletes, cuts or inserts
  copied columns, and when the user undoes or redoes any of those. A new column MUST take the default width, and a
  restart MUST restore the shifted widths. (R-49; restores 073 FR-040)
- **FR-067**: A task checkbox the preview draws MUST toggle its own source item, or throng MUST refuse the toggle with
  one notice and change nothing. A toggle MUST NOT land on a line the preview does not show as that item, including a
  line in a code block or an HTML comment. The preview MUST draw as a task only what the toggle can locate, or the two
  MUST agree on which lines are tasks. (R-56; restores 054 FR-027 and FR-023)
- **FR-068**: Open in Editor on a standalone preview MUST place exactly one editor panel however many times the user
  asks before the first editor opens. A repeated request while one is under way MUST join it and focus the resulting
  editor. (R-50; restores 044 FR-015c and FR-013a)
- **FR-069**: A PDF preview MUST release the drawing, the text layer and the PDF engine's per-page data of a page once
  it moves beyond the paint margin, and MUST repaint that page when it returns. Memory held for page drawings MUST
  depend on the pages near the view, not on the pages visited. (R-23; restores 074 FR-065 and SC-004; repaint follows
  FR-065a and FR-065c)
- **FR-070**: Closing a Spreadsheet preview, showing another file in it, or starting a newer parse of its file MUST
  stop the earlier parse at once, so it uses no more CPU or memory. (R-70; new; completes 073 FR-055, matching 073
  FR-023's CSV behaviour)

#### CI, release and distribution (US8, US33, US36)

- **FR-071**: The rule that only a commit on master can sign the repository indexes or create a release MUST hold even
  against a tagged commit that alters the release workflow. A repository setting that no commit can change MUST
  enforce it, alongside the workflow's own refusal: only the maintainer role MAY create, update or delete a
  release-version tag. (R-65; restores 065 FR-003; keeps 065 FR-001 and FR-005, since it adds no reviewer or human act)
- **FR-072**: The release preflight MUST refuse when the release-tag rule is missing, does not cover every
  release-version tag, or lets anyone beyond the maintainer role bypass it. The runbook MUST apply the rule itself
  without asking, as it applies the release Environment's setting. (R-65; extends 065 FR-013)
- **FR-073**: The job that can read the repository signing key MUST run no third-party package code at any step: no
  package install, no compiler or build tool fetched from the package registry, and no script that loads a module
  beyond the platform runtime's built-ins. Only built-ins and the system signing tool MAY run in that job. (R-62;
  extends 064 FR-009 as amended by 065 FR-003)
- **FR-074**: Every value the signing job needs from the build, such as which package files to index, MUST reach it as
  data from a job that holds no secret. The signing job MUST refuse a value that is not a plain file name of the form
  the artifact set declares. (R-62; new; keeps 042's declared artifact set as the only source of artifact names)
- **FR-075**: A static test MUST fail when the signing job installs packages or runs code beyond built-ins, judged over
  the whole job rather than the order of its steps. (R-62; new)
- **FR-076**: Each packaging run MUST bundle the newest released patch of the runtime's supported major line, resolved
  once per run so every platform's artifacts carry the same version. Packaging MUST fail when it cannot confirm that
  version. (R-61; extends 020 FR-009)
- **FR-077**: Every release body MUST name the bundled runtime version beneath the notes, beside the source revision.
  (R-61; extends 042 FR-007's footer list)
- **FR-078**: Every workflow MUST pass a value derived from a tag, release name, branch name or earlier step's output
  to a step as data, never as part of the command text. (R-64; new)
- **FR-079**: The site build MUST accept as its release only a tag that is a complete, well-formed version with nothing
  after it, and MUST refuse any other. (R-64; new; narrows the release selection behind 064 FR-007 and FR-008)

#### File operations, undo, trash and atomic writes (US10, US11, US12)

- **FR-080**: Undoing a paste or an OS drop MUST move each copy it placed to the Recycle Bin (the Trash on Linux and
  macOS). No undo MAY delete a copy permanently. (R-2; Q2; supersedes 050 FR-018b's "undo removes the pasted items";
  applies to 067 FR-009's inbound copies; follows 024 FR-007)
- **FR-081**: Before an undo of a paste or OS drop changes anything, throng MUST compare each copy it would remove with
  what the paste placed. When any copied file has changed since the paste, or any copied folder holds an item the
  paste did not place, the undo MUST change nothing and MUST raise the 024 FR-008a error notice naming the first
  changed item and the reason. (R-2; Q2; restores 024 FR-008)
- **FR-082**: When the Recycle Bin or Trash cannot take a copy, an undo of a paste or drop MUST refuse under 024 FR-008
  and change nothing. It MUST NOT fall back to a permanent delete, and MUST NOT ask to make one. (R-2; Q2; restores
  024 FR-008; 062 FR-024 governs a delete the user starts, not an undo)
- **FR-083**: An undo of a paste that replaced items MUST confirm, before it moves or removes anything, that throng can
  still recover every replaced item it must bring back from the Recycle Bin or Trash. When one cannot be recovered, the
  undo MUST change nothing and raise the 024 FR-008a error notice naming that item. (R-41; restores 024 FR-008;
  completes 050 FR-018b)
- **FR-083a**: When an undo of a paste or drop is refused under FR-081 or FR-083, throng MUST remove that entry from the
  project's undo stack as it raises the notice, and the notice MUST say the paste can no longer be undone, so the next
  undo reaches the entry below it. A refusal under FR-082, whose cause can clear without the user's help, MUST leave
  the entry in place. (Clarification 2026-11-30; new; extends 024 FR-008 and FR-008a)
- **FR-084**: When a step of an undo or redo fails after validation passed, throng MUST put back every step it already
  took, so the user finds the state before the undo or the state after it, never a mix. The error notice MUST name any
  item throng could not put back. (R-41, R-2; restores 024 FR-008 and its US3 note)
- **FR-085**: A copy that fails MUST remove only what that copy created. An item that already existed at the
  destination, or that another program created there while the copy ran, MUST stay as it was. (R-68; new; sits beside
  050 FR-013)
- **FR-086**: A delete in which some items fail MUST record one undo entry covering exactly the items that reached the
  Recycle Bin or Trash, so one undo restores all of them. A delete in which every item fails MUST record nothing. The
  failure notice MUST still name each item that failed. (R-25; restores 024 FR-006 and FR-007; applies 050 FR-023's
  partial-failure rule to delete)
- **FR-087**: Each item a partly failed delete removed MUST lose its manual language override, as an item removed by a
  fully successful delete does. (R-25; restores 016 SC-013a)
- **FR-088**: Undoing a delete, and undoing a paste that replaced items, MUST restore each item from the Windows
  Recycle Bin whatever display language Windows uses. (R-26; restores 024 FR-007 and 050 FR-018b)
- **FR-089**: Undo of a delete MUST restore only an item the user's own account placed in the trash, from a trash
  location the desktop trash standard trusts for that account. When no trusted entry matches, the undo MUST refuse
  under 024 FR-008 and change nothing. (R-74; restores 062 FR-024 and 024 FR-007)
- **FR-090**: While throng saves a file (an editor save, Replace All, a task toggle or a configuration write), no
  account that the saved file's permissions refuse MAY read any of the new content, at any moment of the save. (R-29;
  restores 062 FR-023 for the whole save)
- **FR-090a**: After a save, the file MUST keep the access protection it had before: its permission bits, its group
  where the user may set it, its Linux and macOS access control lists, and its Windows explicit access control list.
  When throng cannot reproduce that protection on a replacement file, it MUST write the new content into the existing
  file under its existing protection instead, still meeting FR-091's all-or-nothing guarantee wherever the platform
  allows. (Clarification 2026-11-30; extends 062 FR-023 to every platform and every form of protection)
- **FR-091**: A save that replaces a file MUST make the new content durable on disk before it replaces the old content,
  so a crash or power loss at any moment leaves the old content or the new content, never an empty or partial file.
  This covers every save that replaces a file: editor saves, Replace All, task toggles and configuration writes.
  (R-77; new for editor saves; extends 032 FR-007 to the crash case)
- **FR-092**: A copy-paste, a cut-paste that throng carries out as copy-then-remove (another volume, or Keep both), and
  an undo that moves an item back across volumes MUST give each file its source's permissions, the execute permission
  included. (R-42; restores 062 FR-023)
- **FR-093**: A cut-paste that throng carries out as copy-then-remove MUST keep each item's modified time, so the
  result matches a move. (R-42; restores 050 FR-014)
- **FR-094**: A paste, drop or folder merge MUST NOT create, write, move, replace or dispose of anything outside the
  target project's root, at any depth, including through a link inside the project that resolves outside it. throng
  MUST confirm every location an item lands in, not only the folder the user pasted into, and MUST report an item it
  refuses as outside the project. (R-34; restores 004 FR-022, FR-037 and 067 FR-007)
- **FR-095**: An existing link that clashes with an incoming item MUST count as one item in the clash prompt. throng
  MUST NOT merge into it, and Replace MUST dispose of the link itself, never the item it points at. (R-34; narrows 050
  FR-018c to real folders)
- **FR-096**: Find in Files MUST skip every entry that is not a regular file, whether the entry is one itself or is a
  link that resolves to one, and MUST count it in the scan's one skipped count. (R-9; extends 043 FR-045e; counted
  under 043 FR-045f)
- **FR-097**: A Find in Files scan MUST finish, or stop when cancelled or superseded, whatever the project holds. No
  single entry MAY hold a scan open, grow its memory without bound, or delay other file operations such as saves and
  explorer listings. (R-9; restores 043 FR-043)
- **FR-098**: Opening an entry that is not a regular file in an editor, from the tree, Quick Open or a link, MUST refuse
  it as a file throng cannot open as text, without reading it. (R-9; extends 041 FR-015's refusal set)

#### Editors, documents, save and quit (US14, US15, US27)

- **FR-099**: throng MUST treat every path that resolves to the same real file as one document. Opening a file through
  a symbolic link while the real file is open under another spelling, or the reverse, MUST focus the existing editor,
  as opening the same spelling does. (R-19; restores 006 FR-011a)
- **FR-100**: Every decision throng makes on whether a file is already open MUST use that same real-file identity:
  opening a file, enabling Open In targets, refusing Save As onto an open file, and committing Replace in Files into an
  open file. (R-19; restores 006 FR-011a and 043 FR-052)
- **FR-101**: A write to an open file that does not come from its own document MUST reach that document as an external
  change, whichever path the writer used: a clean editor MUST reload the new content and a dirty editor MUST show the
  changed-on-disk notice. (R-19; restores 006 FR-028)
- **FR-102**: A manual language override, and the effective indentation it decides, MUST reach every view of the
  document, mirrored views in other windows included, without reopening and before that view accepts another
  keystroke. (R-22; restores 016 FR-028 and FR-028b)
- **FR-103**: throng MUST infer a document's indentation once per document and share that result with every view. A
  view MUST NOT infer its own indentation from the text it happened to load. (R-22; restores 016 FR-028a)
- **FR-104**: Undo and Redo MUST act on the newest change the user made in any view, including keystrokes still on
  their way to the document's authority. Undo straight after typing MUST revert that typing, and Redo MUST then
  restore it. (R-31; restores 016 FR-026c)
- **FR-105**: After Undo or Redo every view's text MUST equal the document's canonical text, and the selection Undo
  restores MUST lie inside the document. An edit in flight MUST NOT leave a view showing text that Save would not
  write. (R-31; restores 016 FR-026a and FR-028f)
- **FR-106**: A cut MUST remove exactly the text it placed on the clipboard, even when the document changes between
  the key press and the clipboard write: a second cut, a typed key, an edit from a mirrored view or a reload. Two cuts
  in quick succession on line N MUST remove lines N and N+1 and leave line N+1 on the clipboard. (R-47; restores 016
  FR-015, FR-016 and FR-016a)
- **FR-107**: Save All MUST save every dirty pathed editor in its scope, whether its tab is showing or not, whether it
  sits in another window, and whether Focus Mode hides it. (R-21; restores 006 FR-023)
- **FR-108**: Save All MUST report by name each editor in its scope that it did not save, beside the unpathed editors
  it already reports. It MUST NOT skip an editor without telling the user. (R-21; restores 006 FR-023 and Principle
  XIII)
- **FR-109**: With auto-save on, an edit MUST reach disk one debounce after the user stops editing even when its editor
  stops showing first: a tab switch, a panel move to another tab or split, Focus Mode, or a sub-workspace window
  closing. Hiding or moving an editor MUST NOT cancel or postpone a pending auto-save beyond its debounce. (R-46;
  restores 006 FR-060)
- **FR-110**: Every exit path that closes throng MUST write the latest content of each editor with unsaved changes to
  its recovery file before the process ends, including an edit made in the instant before the close. The next launch
  MUST restore that content. The save MUST NOT depend on a timer outlasting the recovery debounce. (R-59; restores 006
  FR-041 and FR-042, on which 006 FR-040 relies; applies 019 FR-010 and FR-011 to editor recovery)
- **FR-111**: When the operating system ends the user's session with throng open (sign-out, restart or shutdown) on
  any platform, throng MUST run the same save-on-quit as any other close: save the window's size and position, drain
  pending layout and settings writes, write editor recovery content and keep terminal attention marks. (R-58; restores
  002 FR-047, 019 FR-010, 006 FR-041 and 057 FR-091a)
- **FR-112**: On a session end throng MUST NOT show a question or a warning, and MUST NOT stop or delay the sign-out,
  restart or shutdown beyond the time its save takes. It MUST save the window's size and position before slower work,
  so a short operating-system allowance still keeps them. (R-58; new; extends #699's system-quit handling to the
  operating system's end-of-session signal)

#### Tabs, panels, sub-workspaces and windows (US16, US28, US29)

- **FR-113**: Destroying a Tab, and each Tab that Destroy Other Tabs removes, MUST tear down every Panel in it the way
  destroying that Panel alone does: its terminal session and every process under it end exactly once, and throng
  releases its editor document, preview, history, find state and attention mark. (R-3; restores 005 FR-026 at Tab
  scope)
- **FR-114**: A Tab destroyed in the main window MUST remove each of its Panels from every sub-workspace that holds a
  clone of it, in open sub-workspace windows at once and in the saved layout of closed ones, so the Panel does not
  reappear when they next open. (R-3; restores 005 FR-026's cascade for Tab destroy)
- **FR-115**: When a Tab destroy's cascade removes the last Panel from a sub-workspace, throng MUST delete that
  sub-workspace. (R-3; restores 005 FR-026b for the Tab route)
- **FR-116**: A Tab destroyed inside a sub-workspace window MUST stay local to that window: a cloned project Panel in it
  MUST keep its session running in the project, and a Panel the sub-workspace owns MUST end its session. (R-3; restores
  005 FR-026 at Tab scope)
- **FR-117**: The Destroy Tab confirmation MUST describe what the destroy will end, and, when any Panel in the Tab also
  appears in a sub-workspace, MUST carry the highlighted warning that names those sub-workspaces and says the Panels
  leave them. (R-3; restores 003 FR-022; extends 005 FR-026a to Tab destroy)
- **FR-118**: Before Destroy Tab, Destroy Other Tabs, destroying the last Tab or last Panel of a sub-workspace, or
  deleting a sub-workspace from the Sub-workspaces panel removes any dirty editor, throng MUST show the save, discard
  or cancel prompt once for the whole action, naming every dirty file it would remove, before any destroy
  confirmation. (R-4; restores 006 FR-006a)
- **FR-119**: A dirty document that a Panel outside the destroyed set still shows MUST NOT count as removed: the prompt
  MUST NOT name it and the destroy MUST leave the document open in that Panel. (R-4; restores 073 FR-033)
- **FR-120**: Choosing Cancel, or choosing Save when any save fails or the user cancels it, MUST abort the whole
  destroy and leave every Tab, Panel, session and document unchanged. Choosing Discard MUST drop the named buffers and
  their recovery copies. (R-4; restores 006 FR-006a)
- **FR-121**: The dirty-editor prompt MUST appear whatever the destroy confirmation level is set to, including none.
  (R-4; restores 006 FR-006a; 003 FR-023's levels govern the destroy confirmations only)
- **FR-122**: Deleting a sub-workspace from the Sub-workspaces panel, destroying its last Tab and destroying its last
  Panel MUST have one and the same effect: every terminal the sub-workspace owns ends with its processes, throng
  releases every editor it owns, and every cloned project Panel keeps running in its project. This MUST hold whether
  the sub-workspace's window is open or closed. (R-51; restores 003 FR-014, 005 FR-029 and 005 FR-026)
- **FR-123**: Once any destroy of a Panel, Tab or sub-workspace completes, no terminal session, editor document or
  sub-workspace record that it removed MUST remain running or registered with no layout naming it. (R-3, R-51; new;
  states the invariant 005 FR-026's cascade implies)
- **FR-124**: Each sub-workspace MUST have at most one window. Opening a sub-workspace whose window is open, or still
  opening, MUST bring that one window forward and MUST NOT create another. (R-43; restores 003 FR-015)
- **FR-125**: Closing the main window MUST close every sub-workspace window, and throng MUST then exit. (R-43; restores
  003 FR-017)
- **FR-126**: throng MUST count a restored or raised window as visible only when its whole title bar, window controls
  included, lies on connected displays. A window that fails this MUST move the shortest distance that puts its whole
  title bar on one display, and MUST shrink to fit that display when larger than it, never below the minimum window
  size. This MUST hold for the main window's restore, a sub-workspace window's restore and a second launch that brings
  the window forward. (R-44; restores 002 FR-028, FR-047, 003 FR-017a and 058 FR-018)
- **FR-127**: A Tab or Panel drag MUST detach to a sub-workspace only when the pointer lies outside the window at that
  same drag's release. A pointer position recorded during an earlier drag MUST NOT count. (R-52; restores 003 FR-011
  and 002 FR-020)
- **FR-128**: Opening and closing the Properties dialog any number of times in one window MUST leave nothing held for a
  closed dialog, and closing the window while a dialog's calculation runs MUST still stop that calculation. (R-72;
  restores 067 FR-049; the no-accumulation half is new)
- **FR-129**: A drop of several files onto an editor panel MUST open every file: the first in the target panel, and
  each further file in its own new editor panel in the same tab, in the order dropped. The target's back history MUST
  gain one entry, for the first file. (R-45; restores 018 FR-065; supersedes 006 FR-010 in part)
- **FR-130**: Within a multi-file drop, a file already open in an editor anywhere MUST focus that editor, a file the
  panel's ownership rule rejects MUST appear in a single rejection notice for the drop, and every other file MUST still
  open. (R-45; restores 018 FR-064 and FR-061 per file)
- **FR-131**: When a multi-file drop lands on an editor with unsaved changes, throng MUST raise the unsaved-changes
  prompt once, naming the target editor and the first file, and its choice MUST apply to the first file only. Every
  file of the drop MUST reach a settled outcome: opened, focused, rejected or cancelled. (R-45; restores 006 FR-032)

#### Preferences, themes and shipped defaults (US18, US19, US35)

- **FR-132**: A theme's baseline for the theme Revert, the per-row Revert and the row's changed flag MUST be that
  theme's own content as it stood when the Preferences window opened, or when the user first activated that theme in
  this Preferences session. throng MUST NOT record one theme's content as another theme's baseline. Switching to a
  theme and making no edit MUST leave its Revert disabled and none of its rows marked changed. (R-5; restores 015
  FR-016)
- **FR-133**: Revert All Preferences MUST write to a theme file only the content that theme held on entry, and MUST
  NOT write to a theme the user activated but did not edit. It MUST NOT write one theme's content into another theme's
  file. (R-5; restores 007 FR-024 and 015 FR-012)
- **FR-134**: An edit to the active theme in the Themes tab MUST apply to that theme's own current content, including
  an edit made at once after switching themes. throng MUST NOT write the previously active theme's content to the
  newly active theme's file. (R-5; restores 007 FR-016)
- **FR-135**: When one action changes several settings at once, such as a row's Revert on a notification type, throng
  MUST decide whether to ask the Never display question from the state the whole action leaves, not from each setting
  on its own. If the action leaves both Toast and Panel clear for error or warning, throng MUST ask once before writing
  anything, and declining MUST change nothing. (R-54; restores 030 FR-008 and 068 FR-092)
- **FR-136**: A key-binding edit made in Preferences MUST apply to the key-bindings document as it stands on disk, so
  it never undoes a change made since the tab last refreshed, including a per-action Reset or Reset to Defaults that
  throng carried out in the background. The edit MUST change only the actions the user edited. The Key Bindings JSON
  tab keeps its whole-document write. (R-55; extends 032 FR-002 to key bindings; supersedes 032's assumption that key
  bindings keep whole-document writes)
- **FR-137**: After a Reset or Reset to Defaults on the Key Bindings tab succeeds, the tab MUST show the reset bindings
  before it accepts another edit to them. (R-55; restores 015 FR-004a and 032 FR-001c)
- **FR-138**: The startup upgrade MUST NOT write to a built-in theme file that exists but cannot be read or parsed. It
  MUST leave the file's contents unchanged and record in the diagnostic log which theme it left alone and why. Adding
  a shipped theme MUST apply only to a built-in whose file is absent. (R-20; restores 010 FR-015a and 007 FR-043; 010
  US2 scenario 5's Restore All Themes stays)
- **FR-139**: A custom theme that does not set its hover link underline MUST draw it from its own resting link
  underline at full strength, and from its own accent at full strength when the resting underline is also unset.
  throng MUST NOT fill it from the base theme, and MUST NOT draw it at the resting underline's faded strength. (R-35;
  restores 045 FR-138; supersedes 069 FR-071's base-theme fill for a custom theme's hover link underline)
- **FR-140**: When an upgrade writes a missing hover link underline into a custom theme's file, it MUST write the value
  FR-139 gives for that theme, never the base theme's value. An upgrade MUST NOT change a hover link underline already
  present in the file. (R-35; supersedes 010 FR-015a's base-theme source for this token only; FR-015a's ban on changing
  a present value stands)

#### Find, replace and link detection (US20, US21, US31)

- **FR-141**: A replace commit MUST write each match only at the occurrence its row names. When a row's scanned
  position no longer holds a match, throng MAY re-resolve it only to the position this panel's own earlier commits in
  that file moved it to. Any other displacement, including an edit by the user, another view or another program since
  the scan, MUST refuse the row as gone and write nothing for it. (R-15; narrows 043 FR-054's re-resolution; restores
  043 acceptance scenario 9)
- **FR-142**: A replace commit MUST NOT write at the position of any other row's match on behalf of a refused row,
  whether that other row is pending, skipped or not part of the commit. (R-15; restores 043 FR-050)
- **FR-143**: A commit's outcome MUST report every row it was asked to commit as written or refused, and MUST
  attribute each write to the row whose match it changed. No row may be reported as written when a different
  occurrence was changed, and no row may be left out of the report. (R-15; restores 043 FR-054a; keeps 043 FR-083)
- **FR-144**: Opening a result row MUST select the row's text at its current position after every commit this panel
  has made in that file. A pending row MUST select its match where the panel's own earlier commits moved it; a
  committed row MUST select the whole replacement text the commit wrote. (R-53; restores 043 FR-038; extends 043
  FR-083; 043 FR-045a's staleness for other writers stands)
- **FR-145**: The cost of detecting links in one line MUST grow no faster than linearly with that line's length,
  whatever characters the line holds, in editors, terminals and Markdown previews alike, for declared addresses and
  guessed paths both. (R-16, R-37; extends 045 FR-073 from document size to the length of one line; Principle XII)
- **FR-146**: Detecting declared addresses (web links, allowlisted protocol links and bare email addresses) MUST keep
  its cost linear on long runs of characters that could begin an address but never complete one. (R-16; restores 045
  FR-071; keeps what 045 FR-185 and FR-159 detect)
- **FR-147**: Removing unbalanced enclosing brackets and trailing punctuation from a path candidate MUST cost time
  linear in the candidate's length, including a candidate made entirely of brackets. (R-37; keeps 045 FR-005 and
  FR-173c's edge rules)
- **FR-148**: A test MUST time the line scan on long runs of each character class that can begin a link or a
  bracketed path and assert both a fixed budget and no worse than linear growth when the run length doubles. (R-16,
  R-37; new)

#### Logs and diagnostics privacy (US22, US23, US32)

- **FR-149**: Every line throng writes to the diagnostic log, at every level and from every process, MUST replace each
  tab name, panel name, and file or folder name with its stable token, including where the name sits inside a
  sentence, a joined list of names or a per-item detail line. One name MUST get the same token wherever it appears in
  one log file. (R-32, R-57, R-80, R-83; restores 068 FR-034b and FR-034f)
- **FR-150**: When a consolidated notice grows, throng MUST still write one growth record that identifies each panel
  that joined, by token or internal identifier, so a reader can tell the new panels apart. The record MUST carry no tab
  or panel name in clear. (R-32; supersedes 030 FR-006a in part; extends 068 FR-034a's supersession of 030 FR-007)
- **FR-151**: A notice that reports several failed items MUST log each item's reason with the item identified by
  token. A paste progress record MUST identify its target folder by token or leave it out. The notice on screen and
  its Copy MUST still show the real names. (R-57; restores 068 FR-034b; keeps 068 FR-061)
- **FR-152**: A panel crash record MUST identify its project by internal project ID and its tab and panel by token or
  internal identifier, never by name. (R-80; restores 068 FR-034b, FR-034c and FR-034f)
- **FR-153**: A record written only when the log level is debug MUST meet FR-149. Raising the log level to collect a
  report MUST NOT add any name in clear to the log. (R-83; restores 068 FR-034f)
- **FR-154**: throng MUST anonymise every file in the diagnostic log folder from the moment it writes the text,
  including the background component's start-up and error output, for as long as that component runs and whether or
  not the window that started it is still open. (R-82; restores 068 FR-034f)
- **FR-155**: throng MUST anonymise the log writer's own last-resort report of a failure to write before writing it.
  (R-82; restores 068 FR-034f over 066 FR-013, which exempts this report from logging, not from anonymising)
- **FR-156**: throng MUST cut or drop output too large to anonymise and record the cut in the log; no part of it MUST
  stay in the logs folder raw. (R-82; restores 068 FR-034f; consistent with 066 FR-014)
- **FR-157**: throng MUST apply the logs folder's total-size cap each time a log rolls over, not only at start-up and
  on the first write of a new day. The folder MUST exceed the cap by no more than the files being written, throng MUST
  never delete the file being written, and it MUST record each trim with how much it removed. (R-81; restores 066
  FR-019a)

#### Cross-cutting

- **FR-158**: Every review item MUST land with a test at the lowest layer that fails before its fix and passes after
  it (Principle V, `replicating-bugs`). A privacy test MUST feed a real anonymiser a known name or path and assert it
  is absent from what throng writes; the log size-cap test MUST use a fixed clock within one day. (all review items;
  Principle V, in the form 081 FR-100 uses)
- **FR-159**: A change that touches Windows-specific or macOS-specific behaviour MUST pass a `pipeline.yml` dispatch on
  that platform before merge, since PR CI cannot see it. This covers at least the fixes for R-6, R-7, R-26, R-28, R-30,
  R-33, R-36, R-40, R-58, R-63, R-67, R-73 and R-79. (cross-cutting; project done-ness rule in CLAUDE.md)
- **FR-160**: `README.md`, `docs/`, `docs/threat-model.md` and the user guide MUST change in the same change as every
  user-visible behaviour this spec adds or changes: the not-run notice, the other-machine link prompt, the multi-line
  paste prompt and its setting, the multi-file drop and the destroy prompts. `docs/threat-model.md`'s residual-risk
  lines on helper lookup, process-ending attribution and installer helpers MUST change once their fixes land, in words
  that carry no more detail than FR-014 to FR-019. (cross-cutting; docs-currency gate)
- **FR-161**: Each requirement this spec supersedes, listed under *Supersessions*, MUST carry a supersession note in its
  own spec pointing to the FR here. (cross-cutting; as 081 FR-102)
- **FR-162**: Every modal dialog and window that has a section in the user guide, including the program dialog, MUST
  show a (?) control at its top right that opens the same section F1 opens there. It is 080 FR-055's (?) (a themeable
  icon control, smaller than a standard one, with a hover title naming where it goes, reachable from the keyboard)
  and MUST NOT move the dialog's own controls. A modal or window without a guide section shows none. (Clarification
  2026-12-01, maintainer; extends 080 FR-017's audit to modals and windows) In a window title bar and at a modal's top
  right the (?) MUST be a full-size icon control, level with the controls beside it, not 080 FR-055's small, offset
  (?). (Clarification 2026-12-01, maintainer; supersedes FR-055's size for these placements only) The main window's title
  bar MUST also show this (?), immediately right of the cog menu, opening the page F1 opens there. (Clarification
  2026-12-01, maintainer)
- **FR-163**: A notice MUST name its place once. When it shows 068 FR-061's place (`Project › Tab › Panel`), its heading
  MUST NOT repeat the place or the panel's title, and its Details MUST NOT repeat the heading or the place; the heading
  says what went wrong (for example "Terminal not started"). The notice's Copy control MUST copy the place once too.
  (Clarification 2026-12-01, maintainer: "why are we seeing
  two lines for the path in notifications? Only one should exist."; refines 068 FR-077's heading)
- **FR-164**: In the main window and every sub-workspace, F1 MUST open the guide at what has focus: a focused pane (left
  or right) opens the section that describes panels and panel types; a focused panel opens its panel type's page; a
  blank panel opens the generic panel section; a focused inline element (a Mermaid diagram, an image, or another
  embedded preview) opens that element's section. Anything else opens the start page. A focused terminal still passes
  F1 to the program in it (080 FR-010). (Clarification 2026-12-01, maintainer; supersedes 080 FR-010's start page for
  those windows)
- **FR-165**: An expected condition (one throng handles, logged as expected) MUST reach the log once per run for each
  subject it names. A repeat of the same condition about the same subject MUST NOT be logged again. Program detection
  MUST NOT log a candidate it did not find; it MAY log one summary line per detection pass. (Clarification 2026-12-01,
  maintainer: "log errors like this only once")
- **FR-166**: The Preferences **External programs** entry MUST NOT have its own reset button (supersedes FR-014l,
  FR-014s and FR-014u's button). The entry's standard **Reset** control MUST set the program dialog to show at the next
  start, the state FR-014l's button set. Its standard **Revert** control MUST put that flag back to what it was when
  Preferences opened. Both follow the rules every other setting's Reset and Revert follow: each is enabled only when it
  would change something. (Clarification 2026-12-01, maintainer)
- **FR-167**: The External programs entry's summary ("13 programs, 1 not set, 12 denied") MUST be right-aligned, as
  the glob exclusions entry's summary is. (Clarification 2026-12-01, maintainer)
- **FR-168**: **General** MUST be the first category in Preferences' Settings list. (Clarification 2026-12-01,
  maintainer)
- **FR-169**: Under native Wayland, Preferences MUST open as a panel inside the main window, not as a window of its own:
  it stays above the main window's content, the user can drag it by its title bar to anywhere inside the main window,
  and the main window stays usable while it is open. Every other platform (Windows, macOS, X11, XWayland) keeps the
  separate window 007 FR-013 describes. Everything Preferences shows and does is the same in both. Sub-workspaces have
  no Preferences. (Clarification 2026-12-01, maintainer; supersedes 007 FR-013 under native Wayland only. Reason,
  measured: Electron 45.5.0 never sends `xdg_toplevel.set_parent` on Wayland, for `parent`, `modal` or
  `setParentWindow`, so no compositor can keep the separate window above throng)
- **FR-170**: About throng MUST block the rest of throng while it is open, on every platform. Under native Wayland it
  MUST be a modal inside the main window, for FR-169's reason; elsewhere it keeps its own app-modal window.
  (Clarification 2026-12-01, maintainer)
- **FR-171**: F1 in a sub-workspace window MUST open the guide's sub-workspaces page, whatever has focus there; a
  focused terminal still passes F1 to its program (080 FR-010). (Clarification 2026-12-01, maintainer; supersedes
  FR-164 for sub-workspace windows)
- **FR-172**: Each side-pane panel (Projects, Sub-workspaces, File Explorer and Notifications) MUST take focus the way
  Projects and File Explorer do today: by click and by keyboard, with the same focus highlight. (Clarification
  2026-12-01, maintainer)
- **FR-173**: F1 with a side-pane panel focused MUST open that panel's own guide page, superseding FR-164's single
  panes section: Projects opens **Projects**, File Explorer opens **File Explorer**, Sub-workspaces opens **More windows:
  sub-workspaces**, and Notifications opens **Notifications**. The guide page titled "Files" MUST be titled
  **File Explorer**, and Notifications MUST have a page of its own, holding the Notifications panel sections that today
  sit in "Knowing when something needs you". (Clarification 2026-12-01, maintainer; the separate Notifications page is
  derived from "if there are no relevant help pages … they should be created")
- **FR-174**: The program dialog MUST have a close (X) control in its header, at the start and in-app, and it cancels
  the dialog. However the user closes it without saving (X, Esc, **Cancel**, **I'll do this later**), a dialog with
  changes not yet stored MUST first ask whether to save them, offering **Save** (store them, then close), **Discard**
  (close without storing) and **Keep editing** (stay in the dialog). A dialog with no pending changes closes at once.
  At the start, **I'll do this later** keeps FR-014m's meaning once the question is answered. (Clarification 2026-12-01,
  maintainer; supersedes FR-014ab's "Cancel and Esc store nothing" where changes are pending)
- **FR-175**: In Preferences, F1 with a setting, theme or key-binding control focused (by keyboard or by a click) MUST
  open the same help its (?) opens. With no such control focused, F1 keeps its current target. (Clarification
  2026-12-01, maintainer)
- **FR-176**: A dialog or panel that opens inside a window MUST animate in by expanding from the control that opened it:
  About throng and the in-window Preferences panel from the cog menu; any other dialog from its own trigger (for
  example a project's settings). A dialog that opens with no trigger (the program dialog at the start) appears as it
  does today. A separate OS window MUST open as it does today: under native Wayland an app cannot place or animate its
  own window. The animation MUST be skipped when the system asks for reduced motion. (Clarification 2026-12-01,
  maintainer; the reduced-motion clause is derived)
- **FR-177**: F1 over a focused editor MUST open the top of the guide's Editing page, not one of its sections. A help
  target MAY name a page without a section, meaning the top of that page. (Clarification 2026-12-01, maintainer;
  refines FR-164's editor row)
- **FR-178**: Preferences MUST hold one setting per preview type (PDF, CSV, SVG, image, HTML), each on by default,
  that makes throng remember that type's view. While a type's setting is on, the last zoom or view change the user makes
  in any preview panel of that type (for a PDF: its zoom and its page layout, such as two pages; for the others: their
  zoom and any other view control the preview offers) MUST be stored per user, outside `settings.json`, and MUST become
  the starting view of the next preview panel of that type that opens with no view of its own, in any project. A preview
  that already has its own view (an open panel, a restored panel) MUST keep it; a change in one preview MUST NOT change
  another that is open. With the setting off, nothing is recorded and new previews open at the shipped default; the
  stored view is kept for when it is turned on again. (Clarification 2026-12-01, maintainer; storage outside settings,
  "no view of its own" and the off behaviour are derived)
- **FR-179**: FR-178 MUST NOT touch inline previews (an image, diagram or other preview embedded in another preview,
  such as a Markdown preview); they keep their current defaults. (Clarification 2026-12-01, maintainer)
- **FR-180**: F1 with the Projects panel focused MUST open the top of the guide's Projects page, and F1 over a preview
  panel MUST open the top of its preview type's page, unless an inline element inside it is focused (FR-164's inline
  rows stand). (Clarification 2026-12-01, maintainer; refines FR-164 and FR-173's Projects row)
- **FR-180a**: F1 with File Explorer, Sub-workspaces or Notifications focused MUST also open the top of that panel's
  page, as FR-180 says for Projects. (Clarification 2026-12-01, maintainer approval; supersedes FR-173's section
  anchors for those panels)
- **FR-181**: In Preferences, with no control focused and no row hovered, F1 MUST open the top of the tab's page:
  Settings opens **Preferences**, Themes opens **Themes and icons**, Key Bindings opens **Key bindings**. With the
  Settings search field focused it MUST open the section that describes finding a setting. (Clarification 2026-12-01,
  maintainer)
- **FR-182**: Each setting, theme and key-binding row in Preferences MUST highlight while the pointer is over it, as Key
  Bindings rows do today. (Clarification 2026-12-01, maintainer)
- **FR-183**: F1 with the pointer over a single setting, theme or key-binding row and no control focused MUST open that
  row's help, as its (?) does. Precedence: a focused control (FR-175), then a hovered row, then the tab's page
  (FR-181). (Clarification 2026-12-01, maintainer; the precedence is derived)
- **FR-184**: A PDF preview's scroll position MUST belong to a history entry for one file, never to the panel. A file
  opened into a PDF preview other than by back or forward (from the explorer by click or double-click, a link, an open
  command) MUST open at the top of the file, even when it is the file already shown or one shown before in that panel.
  Back and forward MUST restore the scroll position their entry recorded (044 FR-101). (Clarification 2026-12-01,
  maintainer)
- **FR-185**: In Preferences, on every tab, F1 with the pointer over a section's title (a group heading in the list,
  or that group's entry in the outline) and no control focused MUST open that section's help: the guide page or
  reference page that describes the group. It ranks with a hovered row in FR-183's precedence. (Clarification
  2026-12-01, maintainer; "outline title" read as both the heading and its outline entry, derived)

### Supersessions

| Earlier requirement | Replaced by | Why |
|---|---|---|
| 045 FR-114, for an executable the editor refuses as binary | FR-002 | FR-114 says such a file opens as its text, which cannot happen; Q1 sends it to a reveal with a not-run notice. |
| 067 FR-131 and FR-137's followed-link clause, for executables | FR-001, FR-002 | They send a binary in-project file to the OS default program without excepting executables, contradicting 045 FR-111 and FR-039 (Q1). |
| 067 FR-116, FR-131 and FR-137, the moment of hand-off on implicit routes | FR-001b, FR-001c | They hand a refused file to the OS at once; the 2026-11-30 clarification puts the external-link prompt in front of every implicit hand-off, behind a setting that is on by default. |
| 005 FR-024, use of a detected shell | FR-014, FR-014a, FR-014b | Detection still finds each shell, but only absolute search-path entries outside the launch and project folders count, and a detected shell runs only once the user has confirmed its path; the path is then a setting the user owns. |
| 045 FR-039a, its classification rule | FR-003 | The classification must cover every file the OS runs on open; its single rule, seam and contract test stay. |
| 045 FR-039a, "a folder is never executable" | FR-004 | An application bundle is a folder the OS launches as a program (Q1). |
| 045 FR-157 and FR-160a's folder row, FR-158's parent reveal, 023 FR-019 and FR-024's Open in OS Explorer, for bundles | FR-004 | Each opens a folder in the OS, which launches a bundle; they must reveal it instead. |
| 080 FR-063's derived clause that opening a file is not an external link, for another machine | FR-005 | throng must ask before it contacts another machine on the user's behalf. |
| 045 FR-158a, for another machine | FR-005 | Its follow-time check must wait until the user chooses Open. |
| 045 FR-161 and FR-170's check on menu open, for another machine | FR-006 | Drawing a menu must not contact another machine. |
| 029 FR-005b, for a remembered directory outside the project | FR-010 | Reporting it as vanished means checking it; throng starts at the root without looking. |
| 058 FR-021a | FR-028 | Replacing a background component applies only to one confirmed as the user's own. |
| 024 FR-005's "no further escaping", for names its form cannot carry | FR-048, FR-051 | Inserting such a name unescaped breaks 024 FR-004b's guarantee that a drop never runs a command. |
| 074 FR-065b's "draw the pages sharp at the new scale", above the page pixel bound | FR-061 | Sharp at any scale is what exhausts the window's memory. |
| 054 FR-049a's "at its natural size", above the picture pixel bound | FR-062 | Copying at natural size has no bound, against 074 FR-025. |
| 050 FR-018b's "undo removes the pasted items" | FR-080 | Undo removals go to the Recycle Bin or Trash, as 024 FR-007 says for tree removals (Q2). |
| 050 FR-018c, a folder clashing with a folder merges | FR-095 | A link is not a folder to merge into; merging through it can reach outside the project. |
| 006 FR-010, in part | FR-129 | A multi-file drop counts as an explicit request for further editor panels in a tab. |
| 032's assumption that key bindings keep whole-document writes | FR-136 | That assumption rested on no reported defect; R-55 is that defect. |
| 069 FR-071's base-theme fill, for a custom theme's hover link underline | FR-139 | The hover underline must inherit from the theme's own link colour (045 FR-138), as #750 did for the resting underline. |
| 010 FR-015a's base-theme source for a newly added property, for the hover link underline | FR-140 | The upgrade must write the value FR-139 derives, not the base theme's blue. |
| 043 FR-054's "re-resolved", narrowed | FR-141 | Only the panel's own commits explain a shift; anything else can land on an occurrence the user never chose. |
| 030 FR-006a's "naming the panels", in part | FR-150 | Panel names in a log record break 068 FR-034b; the record identifies the panels by token. |

### Key Entities

- **Followed link**: a Ctrl+click, the Open Link chord or the plain Open Link item, from a terminal, an editor, or a
  preview body or its front matter (045 FR-110, 067 FR-131).
- **Executable**: a file the operating system runs, or hands to a program that runs its content, when asked to open
  it; also an application bundle, a folder the OS launches as a program (045 FR-039a as amended here).
- **Not-run notice**: one inline notice in the panel the link came from, naming the item and saying throng did not run
  it.
- **Another machine**: a location whose path spells a host (a UNC or `//host` path, or a `file://host` URI) other
  than this computer, or a location on a mapped network drive or a network file system mount. This computer means
  `localhost`, any loopback address, this computer's own host name, any address of this computer's own network
  interfaces, and the WSL hosts. A local drive letter or a local volume is never another machine. (FR-005a)
- **Link prompt**: the themed modal of 080 FR-063 with Open, Cancel and the button that reveals its setting (080
  FR-064). The multi-line paste prompt reuses it.
- **Directory report**: the working directory a shell's own integration tells throng (025 FR-032a), as opposed to
  text a program prints.
- **Helper program**: a tool throng, its background component, its terminal hosts or its installers start on the
  user's behalf, as distinct from the user's chosen shell.
- **External program path**: the absolute path, stored as a setting, from which throng starts one helper program or
  shell. throng detects it once, the user confirms or sets it, and only the user changes it.
- **Background component endpoint**: the per-user channel the application connects to, and the single-instance
  channel that keeps one application instance per data folder.
- **Terminal host**: the non-elevated process that runs an elevated throng's non-elevated terminals.
- **Store version record**: the persisted schema version a migration advances.
- **Terminal roster**: the background component's list of terminals and their shell processes, read by the resource
  monitor.
- **Bracketed paste mode**: per-terminal state the program sets, telling throng to wrap pastes so the shell holds them
  until Enter.
- **Keyboard-mode history**: the bounded list of keyboard modes a program saved under the kitty keyboard protocol.
- **Paste undo entry**: the persisted record of a paste or OS drop, extended with a record of what each copy looked
  like when placed.
- **Trash entry**: an item in the Recycle Bin or a desktop trash location, with its original path; trusted only in a
  location the trash standard trusts for the user's account.
- **Document**: the one state an open file has (text, dirty state, undo history, effective language, effective
  indentation), keyed by the real file it resolves to, whatever path opened it.
- **Save-on-quit**: the steps every close runs before the process ends (window geometry, layout and settings drain,
  recovery content, attention marks).
- **Window title bar**: the top band of a frameless throng window holding the drag region and window controls; the unit
  that decides visibility.
- **Theme baseline**: a theme's content as it stood when Preferences opened or when the user first activated it in
  this session.
- **Commit ledger**: the Find in Files panel's record of its own committed replacements and the offsets they shifted
  (043 FR-083).
- **Stable token**: the stand-in for a name or path in the diagnostic log, the same within one log file.
- **Release-tag rule**: the repository setting that limits who may create, move or delete a release-version tag.
- **Signing job**: the release job that can read the repository signing key.

### Review item traceability

Every review item also falls under FR-158 (a failing test first) and FR-161 (supersession notes) where it
supersedes an earlier requirement.

| Review item | Requirements |
|---|---|
| R-0 | FR-001, FR-002, FR-003 |
| R-1 | FR-014, FR-014a, FR-015, FR-016, FR-018 |
| R-2 | FR-080, FR-081, FR-082, FR-084 |
| R-3 | FR-113, FR-114, FR-115, FR-116, FR-117, FR-123 |
| R-4 | FR-118, FR-119, FR-120, FR-121 |
| R-5 | FR-132, FR-133, FR-134 |
| R-6 | FR-026, FR-027, FR-028, FR-029 |
| R-7 | FR-002, FR-004 |
| R-8 | FR-005, FR-006, FR-007 |
| R-9 | FR-096, FR-097, FR-098 |
| R-10 | FR-057, FR-058 |
| R-11 | FR-052, FR-053, FR-054 |
| R-12 | FR-042, FR-043, FR-044, FR-045, FR-046, FR-047, FR-050 |
| R-13 | FR-055, FR-056 |
| R-14 | FR-048, FR-049, FR-050, FR-051 |
| R-15 | FR-141, FR-142, FR-143 |
| R-16 | FR-145, FR-146, FR-148 |
| R-17 | FR-036 |
| R-18 | FR-032 |
| R-19 | FR-099, FR-100, FR-101 |
| R-20 | FR-138 |
| R-21 | FR-107, FR-108 |
| R-22 | FR-102, FR-103 |
| R-23 | FR-069 |
| R-24 | FR-008, FR-009, FR-010 |
| R-25 | FR-086, FR-087 |
| R-26 | FR-088 |
| R-27 | FR-059 |
| R-28 | FR-030 |
| R-29 | FR-090 |
| R-30 | FR-017, FR-018 |
| R-31 | FR-104, FR-105 |
| R-32 | FR-149, FR-150 |
| R-33 | FR-020 |
| R-34 | FR-094, FR-095 |
| R-35 | FR-139, FR-140 |
| R-36 | FR-021, FR-022 |
| R-37 | FR-145, FR-147, FR-148 |
| R-38 | FR-060 |
| R-39 | FR-041 |
| R-40 | FR-024, FR-025 |
| R-41 | FR-083, FR-084 |
| R-42 | FR-092, FR-093 |
| R-43 | FR-124, FR-125 |
| R-44 | FR-126 |
| R-45 | FR-129, FR-130, FR-131 |
| R-46 | FR-109 |
| R-47 | FR-106 |
| R-48 | FR-065 |
| R-49 | FR-066 |
| R-50 | FR-068 |
| R-51 | FR-122, FR-123 |
| R-52 | FR-127 |
| R-53 | FR-144 |
| R-54 | FR-135 |
| R-55 | FR-136, FR-137 |
| R-56 | FR-067 |
| R-57 | FR-149, FR-151 |
| R-58 | FR-111, FR-112 |
| R-59 | FR-110 |
| R-60 | FR-064 |
| R-61 | FR-076, FR-077 |
| R-62 | FR-073, FR-074, FR-075 |
| R-63 | FR-023 |
| R-64 | FR-078, FR-079 |
| R-65 | FR-071, FR-072 |
| R-66 | FR-038 |
| R-67 | FR-019 |
| R-68 | FR-085 |
| R-69 | FR-063 |
| R-70 | FR-070 |
| R-71 | FR-013 |
| R-72 | FR-128 |
| R-73 | FR-031 |
| R-74 | FR-089 |
| R-75 | FR-037 |
| R-76 | FR-033, FR-034, FR-035 |
| R-77 | FR-091 |
| R-78 | FR-039 |
| R-79 | FR-040 |
| R-80 | FR-149, FR-152 |
| R-81 | FR-157 |
| R-82 | FR-154, FR-155, FR-156 |
| R-83 | FR-149, FR-153 |
| R-84 | FR-011, FR-012 |
| R-85 | FR-061 |
| R-86 | FR-062 |

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Across every file type the executable classification reports on each platform, and an application
  bundle on macOS, 0 followed links start a process, from every link route, with Open unsupported files in the OS on
  and off. 100% of those follows show the item selected in the OS file manager and exactly one not-run notice.
- **SC-002**: Open Program still runs 100% of the executables it ran before this change.
- **SC-003**: With a file system that records every access, following a link to another machine makes 0 accesses to
  that machine before Open is chosen, 0 after Cancel, Esc or close, and 0 when its link menu opens. Links to the
  machine holding the project root raise 0 prompts.
- **SC-004**: Terminal output that the shell's integration did not produce changes 0 panel directories and 0
  remembered directories across every built-in flavour, and a panel start with a remembered directory outside the
  project makes 0 checks of that directory.
- **SC-005**: throng detects 0 links in text whose target carries an invisible formatting character, in 100% of
  prompts the shown address equals the handed-over address character for character, and 0 OS drags carry an item
  whose real location lies outside the project root.
- **SC-006**: In a test on each platform, a stand-in program placed in the launch folder, an opened project folder and
  the installer's own folder starts 0 times across launch by every entry point, explorer listing, a terminal of every
  flavour started and ended, quit, install and uninstall. A seeded violation of the helper-location rule fails the
  build in 100% of runs.
- **SC-007**: In a start-up clean-up test with a foreign headless terminal host and another account's process present,
  clean-up ends 0 processes it cannot attribute to throng and still ends 100% of throng's own leftovers.
- **SC-008**: After install then uninstall with the PATH option, at each scope, user and machine PATH match their
  pre-install text and value kind exactly; while installed they differ only by throng's one entry.
- **SC-009**: The MSI's elevation step and in-use check succeed for folder names containing each of 3 characters
  (dollar sign, backtick, single quote), at both scopes, and a release installer run as one account writes to 0 files
  that a second account pre-created in shared locations.
- **SC-010**: Open as throng project on a drive root opens it as a project in 1 action, from both items, at both
  scopes, with throng closed and running.
- **SC-011**: With two accounts on one machine, on each of Windows, Linux and macOS, 0 requests from either account's
  throng reach the other's background component, in either start order and with a local and a domain account.
- **SC-012**: When throng cannot reach its own background component, the user sees one notice naming that condition
  within 5 seconds, and throng ends 0 processes.
- **SC-013**: An elevated throng's non-elevated terminals keep running and delivering output in 100% of trials in which
  another process tries to reach the terminal host, and that process receives 0 bytes of terminal output.
- **SC-014**: On Linux and macOS, throng starts in 100% of trials in which its usual runtime folder is unavailable to
  the user.
- **SC-015**: Pruning a project whose root is unreachable removes 0 rows; pruning a reachable project removes exactly
  the rows whose files are absent.
- **SC-016**: Stopping throng at every point between each migration step and its version record, then restarting,
  leaves the store at the latest version and the background component running in 100% of cases, with no manual step;
  replaying each migration against a store that already holds its changes succeeds and changes nothing.
- **SC-017**: After a connect-budget lapse with N terminals queued, a terminal host that connects later starts 0 of
  those N terminals. Overlapping start requests for one panel yield exactly 1 shell, and the project folder unlocks
  within 1 second of the last terminal closing.
- **SC-018**: With a stale roster and a reused shell process id, the monitor attributes 0 unrelated processes to a
  terminal panel and offers 0 actions on them; after an elevated collector ends without clean-up and its process id
  is reused, 0 throng network traces remain once the next elevated collector has started.
- **SC-019**: A system clock step of up to one hour in either direction adds no more than 061 SC-005's 20 ms to output
  latency at the 95th percentile, and shifts Output went quiet by no more than one capture of its interval.
- **SC-020**: At a bash prompt with bracketed paste on, pasting a two-line command through each paste route runs
  neither line until Enter, 100% of the time. With bracketed paste off and the setting on, a paste holding a line break
  sends nothing until the user picks Paste, and Cancel, Esc or closing sends nothing, 100% of the time; with the setting
  off, it sends with no prompt.
- **SC-021**: Dropping any file onto a bash, zsh, fish or PowerShell terminal never runs a command: the line gains
  exactly the dropped paths as one argument each, or nothing and one notice.
- **SC-022**: Processing 100,000 keyboard-mode saves (about 500 KB of output) completes in under 100 ms in the
  background component and in the view, the saved history never exceeds its bound, and typed echo in another terminal
  meanwhile stays within 061 SC-002's 1.2x bound.
- **SC-023**: After a remount by tab switch, project switch, torn-off window or reopened window, the clipboard holds
  what the user copied last, 100% of the time.
- **SC-024**: A generated workbook of about 1 MB with cells only in the first and last columns of 40,000 rows shows its
  grid or its bound notice within 5 seconds, and the window answers input throughout with no frame longer than 100 ms.
- **SC-025**: Rendering a pathological Markdown file of N bytes of unclosed brackets, then one of 2N bytes, takes no
  more than 2.5 times as long for the larger file, and a 2.5 MB file renders in under 2 seconds on reference hardware.
  Ticking a checkbox in a file holding a 200,000-character whitespace line lands the toggle within 200 ms.
- **SC-026**: No PDF page drawing exceeds the page pixel bound at any zoom from the smallest to 800% on a display of
  density 2, and stepping through all pages of a 400-page PDF keeps the memory held for page drawings within the bound
  for the pages near the view, a figure that does not grow after the first screenful.
- **SC-027**: Copy Image on an SVG that declares 16,000 by 16,000 completes in under 1 second and places an image no
  larger than the picture pixel bound.
- **SC-028**: 0 file-system calls reach a path outside the project while resolving any embed reference in the hostile
  embed fixture, and a theme fixture whose colour values hold markup produces no element, style rule or script beyond
  the window's own in any window.
- **SC-029**: In 100 runs of a CSV edit committed during a held re-parse, 100 land on the visible record or are refused
  with one notice; after a column insert or delete and a restart, 100% of stored widths sit on the columns the user
  sized.
- **SC-030**: For every task-toggle fixture the preview draws as a task, the toggle changes that item's own line or
  refuses; 0 toggles change any other line. Two Open in Editor requests issued before the first answers place exactly
  one editor panel.
- **SC-031**: On the live repository the release preflight reports zero findings for the release-tag rule, and an
  account without the maintainer role cannot push a release-version tag.
- **SC-032**: The static test over the signing job finds 0 package installs and 0 loads of non-built-in modules in that
  job, and a static test over every workflow finds 0 command lines that interpolate a tag, release name, branch name or
  step output.
- **SC-033**: In 100% of releases after this change, the bundled runtime in every artifact matches the newest patch of
  its major line published when packaging began, and the release body names that version.
- **SC-034**: The site build refuses 100% of test tags carrying characters beyond a well-formed version and accepts
  every well-formed release and prerelease tag it accepted before.
- **SC-035**: An undo of a paste or drop after any copy was edited or added to leaves 100% of files on disk
  byte-identical and raises exactly one error notice; across every undo path, 0 items are deleted permanently; an undo
  of a Replace paste whose original can no longer be recovered changes 0 files.
- **SC-036**: After a delete of N items where one fails, one Ctrl+Z restores all N-1 recycled items. On Windows in at
  least two non-English display languages, an undo of a delete restores the item in every attempt. On Linux, an undo
  restores an item from a trash location the standard does not trust for the user in 0 attempts.
- **SC-037**: During a save of an owner-only file, no other account can read any of the new content at any moment
  checked, and every save syncs the new content to disk before it replaces the old file.
- **SC-038**: After a paste, a cross-volume move and a Keep both move on Linux and macOS, 100% of resulting files carry
  their source's permission bits and moved items keep their modified time; a paste or drop into a project holding a
  link to an outside folder changes 0 bytes outside the project root.
- **SC-039**: A Find in Files scan over a project holding a link to a device and a named pipe completes within 10
  percent of the time of one without them, its memory grows by no more than a scan of the regular files alone, and an
  editor save issued during the scan completes.
- **SC-040**: Opening a file through a symbolic link while its real path is open produces one editor and one document
  in 100% of attempts on Linux, macOS and Windows, and no save through one name writes text the other name had
  replaced.
- **SC-041**: After a language override in one window, every mirrored view in every other window shows the new
  language and inserts the same indentation unit on its next keystroke, in 100% of runs.
- **SC-042**: Across 1,000 scripted undo and redo steps taken while the authority's replies are delayed, every view's
  text equals the authority's text after each step, and no step throws; in a scripted run of two quick cuts with a
  delayed clipboard, the text removed equals the clipboard text in every run.
- **SC-043**: Save All writes 100% of the dirty pathed editors in its scope, counted across showing tabs, background
  tabs, other windows and Focus Mode, and names every editor it did not write. With auto-save on, an edit followed by
  a tab switch inside the debounce reaches disk within one debounce plus one second in 100% of runs.
- **SC-044**: After a close made with no pause after the last keystroke, the next launch restores that keystroke in
  100% of runs. After a Windows sign-out or restart with throng open, the next launch restores the window geometry,
  layout, unsaved editor content and attention marks from the moment of the session end.
- **SC-045**: On each of the destroy routes (Destroy Tab, Destroy Other Tabs, last tab of a sub-workspace, last panel
  of a sub-workspace, Destroy in the Sub-workspaces panel with the window open and closed), 0 shells or child
  processes the destroy removed remain in the OS process list 5 seconds after it completes, and the sub-workspaces that
  held clones show none of the removed panels, live and after a restart.
- **SC-046**: On every destroy route that removes a dirty editor, the save prompt appears before throng releases any
  document in 100% of runs, at every confirmation level; Cancel leaves the layout, every terminal session and every
  document byte-for-byte unchanged.
- **SC-047**: Ten opens of one closed sub-workspace fired before its first window appears produce exactly one window,
  and closing the main window afterwards ends throng in 100% of runs.
- **SC-048**: For every saved geometry in the test set where any part of the title bar lies off the connected
  displays, the restored window and the window a second launch raises have their whole title bar on a display.
- **SC-049**: After a tear-off, 100 press-and-release clicks on tabs that pass the drag threshold inside the window
  create 0 sub-workspaces, and 20 Properties open-and-close cycles in one window print no listener warning and leave
  no cleanup held for closed dialogs.
- **SC-050**: A drop of N files on an editor panel produces N settled outcomes (opened, focused, rejected or
  cancelled) and at most one unsaved-changes prompt.
- **SC-051**: Switching to any theme in the Themes tab and making no edit leaves the theme Revert disabled and 0 rows
  marked changed, and after a session in which the user only switched themes, Revert All Preferences leaves every
  non-active theme file byte for byte as it was when Preferences opened.
- **SC-052**: Every row-level change that leaves error or warning with Toast and Panel both clear asks the Never display
  question first, on 100% of the paths that can reach that state; a key-binding reset survives any edit the user makes
  after it, at any clicking speed.
- **SC-053**: Across a startup upgrade, a built-in theme file that does not parse keeps 100% of its bytes, and the
  diagnostic log names it.
- **SC-054**: For a custom theme that sets only its accent, the resting and hover link underlines share that accent's
  hue, with the hover at full opacity.
- **SC-055**: Committing a row whose match the user edited away changes 0 characters in the file, across replacements
  that lengthen the term by 1 to 5 characters with one later occurrence present, and every row in a commit appears in
  the outcome exactly once, as written or refused.
- **SC-056**: After one or more commits of a different length in a file, opening any row in that file selects the row's
  current text in 100% of cases checked, for pending and committed rows alike.
- **SC-057**: Link detection over a 100,000-character line of any single character class finishes within 50 ms on the
  reference CI runner, doubling a line from 40,000 to 80,000 characters raises detection time by a ratio of no more
  than 2.5 for every class tested, and with a 100,000-character hex line in view the editor answers a keystroke on that
  line within 100 ms.
- **SC-058**: With distinctive tab, panel, file and folder names seeded and each of the five affected records driven
  at debug level, a search of the whole logs folder finds 0 occurrences of any seeded name, and Copy on each affected
  notice still includes every name the notice shows.
- **SC-059**: While the background component runs with no window open, 0 files in the logs folder contain the user's
  home path, username or machine name at any moment checked.
- **SC-060**: During one simulated day of writing several times the cap in alternating distinct lines, the logs folder
  never exceeds the cap plus the files being written, and every trim leaves one record of how much it removed.
- **SC-061**: Every review item has a test that fails before its fix and passes after it, and a full `pipeline.yml` run
  on master's head after the last spec 082 PR merges is green on Windows, Linux and macOS.
- **SC-062**: In the first-start program dialog, every entry shows the colour and icon of its state under every
  shipped theme, F1 opens the dialog's help section, and a denied program is never started, listed again or reported
  missing.

## Assumptions

- **Delivery**: the fixes land on master in PRs grouped by area (the thirteen requirement groups above, or finer),
  each with green PR CI and a `pipeline.yml` dispatch narrowed to the stages and platforms its change touches. An area
  PR carrying an exploitable fix is pushed only when that fix is complete. A full `pipeline.yml` run on master's head
  after the last spec 082 PR merges closes [#694](https://github.com/Bidthedog/throng/issues/694); its run URL and
  SHA are quoted when reporting done.
- **Disclosure (Q4)**: requirements, stories, edge cases and scenarios for the items the private findings record flags
  as exploitable state guarantees only, and this spec does not say which items those are. The plan, research and tests may carry the mechanism
  only where they stay private until the advisories publish; anything pushed before the release carries no more detail
  than this spec.
- No new key bindings. New settings: **Ask before a multi-line paste** (FR-046) and **Ask before opening a file in
  the OS** (FR-001c), both in Preferences' Confirmations group and on by default, and the external program paths
  (FR-014c). Locations on another machine reuse the external-link prompt's existing setting (080 FR-063) and get
  none of their own, because turning off the link prompt already means the user accepts handing links on unasked.
- The machines a user already works on are the host of the active project's root and the host of the terminal's
  observed or integration-reported working directory. throng does not remember a host the user confirmed once in a
  prompt; each follow asks again, as web links do.
- The not-run notice reveals the item through the OS file manager's select-in-folder behaviour (023 FR-024); on a
  platform whose file manager cannot select, it opens the parent folder.
- Q1's reveal applies to followed links to executables only. File Explorer double-click, Enter, Quick Open and a
  file drop still hand a file the editor refuses to the OS, executables included, as an OS file manager does; FR-001b
  adds the ask-first prompt in front of that hand-off. Open unsupported files in the OS keeps its meaning: off, those
  routes raise 067 FR-137's notice and hand nothing over.
- FR-014 binds Windows, Linux and macOS alike (Principle II), and each platform proves it with the same test.
- The installer verification gate (020 FR-023) can get its diagnostics through a test-only build or a location the
  harness passes in, so dropping the shared log from release builds costs verification nothing.
- The account boundary is the OS account identity. throng does not defend against an administrator or root on the same
  machine.
- An unreachable project root means throng cannot list the root folder at prune time. Existing stores that earlier
  builds part-migrated heal through the start-up repair, without a new migration version where possible.
- The keyboard-mode history bound, the workbook cell bound, the PDF page pixel bound and the copy bound are named plan
  constants, not settings, following 074 FR-025. The plan picks their values (the PDF bound near the 16 to 33 million
  pixels a mainstream PDF viewer uses, the copy bound no higher than the picture pixel bound).
- An over-bound workbook sheet shows a notice rather than a truncated grid; an over-bound PDF page and an over-bound
  copy scale down rather than refuse, because the content stays legible.
- The CSV grid may meet FR-065 by holding input until the current parse shows or by refusing a stale edit; the plan
  chooses.
- To judge whether a copy changed (FR-081), throng records what each paste or drop placed in the undo entry and
  persists that record with it (024 FR-010a); the plan chooses the record. A file the user removed from inside a
  copied folder does not block an undo, since the undo cannot lose it and Q2 names only modified or added items.
  Undo entries persisted before this change cannot be verified and refuse.
- The trusted Linux trash locations are those the freedesktop Trash specification permits for the user.
- Treating every clashing link as one item, never merged into, keeps the paste predictable; a user who wants to fill
  the folder a link points at can paste into that folder directly.
- Hard links stay out of FR-099's scope: a hard link has no single path to resolve to.
- The tab title and language detection for a focused document follow the spelling that opened it first.
- A save-on-quit on session end runs within whatever time the operating system allows; throng does not ask for more
  time. 019 FR-011's accepted loss under termination throng cannot intercept stays as written; a sign-out, restart or
  shutdown announces itself, so that limit does not cover it.
- Every destroy route reuses the single-panel destroy's rules for which sessions end (005 FR-026), and the dirty prompt
  runs before the destroy confirmations, as Panel destroy does today. When throng restores an off-screen window it
  moves it the shortest distance rather than re-centring it.
- Revert All Preferences keeps its own confirmation (007 FR-025) and raises no second Never display question. A
  skipped malformed built-in theme gets a diagnostic log entry and no on-screen notice, since the theme row already
  shows it drawing on defaults (007 FR-043). The upgrade still records the new applied-defaults version when it skips
  one.
- The key-bindings fix may use a key-scoped write or a refresh after a background reset; the spec requires the
  outcome.
- The panel's commit ledger (043 FR-083) is the only trusted source of match movement. Linear cost is the bar for link
  detection; this spec sets no maximum line length and does not change which spans throng detects, except that text
  inside one pair of brackets or quotes longer than 4,096 characters is not read as a path (FR-145).
- The diagnostic log's stable token scheme from 068 stays as it is; what a notice shows on screen and what its Copy
  holds do not change.
- On hosted runners the job is the isolation boundary, so FR-073 binds the whole signing job. A compromised registry
  package would already run in the build jobs that produce the signed packages; keeping it out of the signing job is
  defence in depth. A repository tag rule, not an Environment reviewer, closes R-65, since a reviewer would break 065
  FR-001 and FR-005. The repository's only collaborator holds the admin role.
- The runtime stays on its current major line for v1.0.0, and the runtime project's public release index is the
  authority on its newest patch.
- R-66, R-68 and the other HARDENING items get a requirement and a test but no issue of their own.
