# Research: v1.0.0 review fixes

Each decision closes a choice the spec leaves to the plan. Following Q4, the decisions name each mechanism by the
guarantee it gives. The private findings record holds the code leads.

## D1. Executable classification (FR-003, FR-003a, FR-004)

- **Decision**: One pure function in `packages/core/src/links/executable.ts` takes the file name, a stat summary
  (`isDirectory`, `mode`) and the first 4 bytes of content, plus the platform's fixed tables. Windows: PATHEXT (read
  once at start-up, with the shipped default list as the fallback when unset) plus a fixed shipped high-risk list
  (`.lnk .url .msi .msp .chm .hta .jar .appref-ms .application .settingcontent-ms .scr .pif .cpl .msc .vbs .vbe .js
  .jse .wsf .wsh .ps1 .reg .inf`). Linux and macOS: any execute bit, an ELF, Mach-O (all four magics) or `#!` header,
  or the extension `.command`, `.terminal` or `.desktop`. A directory counts only when it is an application bundle
  (`.app` suffix on macOS). The platform seam supplies the stat and header read, and a contract test runs the same
  table on every OS.
- **Rationale**: FR-003a requires a fixed rule with no lookup of installed file associations. One function and one
  table keep a single source.
- **Alternatives**: query the OS association database (rejected by FR-003a), or a name list alone (misses
  extensionless binaries on POSIX).

## D2. Followed link to an executable (FR-001, FR-002, FR-004)

- **Decision**: The main-process link follow returns a new outcome, `revealed-not-run`. Main calls the existing reveal
  (`shell.showItemInFolder`), and the renderer raises one inline panel notice keyed by panel and path, so a repeat
  flashes it. Folder follows run the bundle test first: a bundle reveals and is never opened.
- **Alternatives**: a confirm-to-run prompt (rejected by Q1).

## D3. Implicit hand-off prompt (FR-001a to FR-001c)

- **Decision**: A new setting, `confirmations.openFileInOs` (boolean, default `true`), sits in the Confirmations group.
  The renderer's single hand-off helper (`openInOsWithConsent`) wraps every implicit route: explorer double-click and
  Enter, Quick Open, panel drop, and a followed link to a non-executable the editor refuses. It shows the
  external-link dialog (080 FR-070) with title "Open in the OS?", the file name, **Open in the OS**, **Cancel** and
  **Change in Preferences**. The explicit Open in OS Default Program route calls the hand-off directly.
- **Rationale**: One helper is one place to test, and the dialog is the one the spec names.

## D4. Another machine (FR-005 to FR-007, FR-005a)

- **Decision**: `packages/core/src/links/host-locality.ts` classifies a target as `local`, `remote(host)` or
  `undecidable` from its spelling: a UNC path, a `//host` path, a `file://host` URI, a mapped drive or a network mount.
  It uses two injected seams: `localIdentity()` returns the host name, interface addresses, the loopback ranges and the
  WSL host names (`wsl$`, `wsl.localhost`); `networkVolumes()` lists mapped drive letters (Windows) or network mount
  points (POSIX `/proc/self/mounts`, or `mount` output on macOS through the resolver). The resolver's plan step runs
  this test before any stat. A remote target with `confirmations.openExternalLink` on returns `needs-confirm(host)`.
  The renderer shows the external-link prompt with the full target, then re-follows with `confirmed: true`. The menu
  builder skips the existence check for remote targets. The project root's host and the terminal's observed or
  reported directory host are exempt (FR-007).
- **Rationale**: Classifying by spelling contacts nothing, which FR-005a requires.

## D5. Directory reports (FR-008 to FR-010)

- **Decision**: In `use-terminal.ts`, the OSC 9;9 and OSC 7 handlers accept a report only when the panel's flavour
  declares shell-integration directory reporting and integration is on. They then require an absolute local or share
  path, else ignore it. The start path checks whether the remembered directory lies within the project root before any
  existence check; outside, it starts at the root with no stat.
- **Refinement (convergence)**: each report also carries a per-session token that the daemon holds with the session,
  so output that does not know it cannot move the terminal. PowerShell keeps the token in the session. Bash stops
  exporting it at the first prompt. Accepted residual: a program the user's own startup files launch before that
  first prompt can read it. Closing that would need a login-emulating rcfile wrapper for git-bash (bash ignores
  `--rcfile` for a login shell) or a write to the terminal that echoes. Both cost more than the gain.

## D6. External programs (FR-014 to FR-018, constitution X 8.6.0 to 9.1.0)

- **Decision**:
  - **Catalogue**: `packages/core/src/config/external-programs.ts` lists each program: id, platforms, purpose text,
    what fails without it, system-folder candidates and the features that depend on it. The helper ids are `git`,
    `xcodeSelect`, `reg`, `powershell`, `taskkill`, `whoami`, `explorer`, `rundll32`, `osascript`, `fcList`,
    `getconf`, `mount`, `stat`, `id`, `dscacheutil` and `sh`. Shells use `shell:<flavourId>` for each built-in flavour
    the platform has.
  - **Setting**: `externalPrograms.paths`, a record from program id to string, defaults to `{}` and is never written
    by shipped defaults. A key present with a path means confirmed; a key present with `""` means confirmed, not set;
    a key absent means unconfirmed. One descriptor and a custom Preferences editor list every catalogue entry with
    Browse and Clear. Custom flavours (`terminals.flavours`) keep their own field, now rejecting a bare name.
  - **Detection** (`*-program-detection.ts`, per platform behind one seam): absolute candidates from the catalogue,
    then absolute PATH entries, skipping relative entries, `.`, the launch folder (`process.cwd()` at start) and every
    open project root. Detection only stats files and never runs one.
  - **Gate**: main computes the unconfirmed set at start. When it is non-empty, the renderer shows the dialog before
    the workspace restores terminals: modal, no close button, Esc and backdrop inert, one **Confirm** button. Confirm
    writes every shown entry through the config write path. Until the set is empty, main holds terminal attach and
    every helper call, and the background component receives no path map, so it starts nothing.
  - **Daemon side**: the UI sends the confirmed map at connect and on every change (new contract message
    `externalPrograms.configure`). The daemon's resolver starts nothing before the map arrives, and its orphan sweep
    waits for it.
  - **Guard**: `resolveProgram(id)` returns `{ path }`, `{ notSet }` or `{ missing(path) }`. Each call site handles the
    last two by degrading. `missing` raises one notice per program id (deduplicated) with a Show setting button.
    `notSet` features render disabled with a link to the setting.
  - **Later finds**: each start re-detects only absent keys and keys whose value is `""` with the `autoEmpty` marker
    (stored as `externalPrograms.autoEmpty: string[]`, written by Confirm for entries the dialog showed with nothing
    detected and the user left empty). A path the user cleared is never re-detected.
  - **Seeded settings**: when every catalogue id for the platform has a key, the dialog does not show (FR-014b3). The
    E2E harness seeds the map from the runner's own detection.
  - **Static guard** (FR-018): a unit test scans `packages/*/src` and `packaging/` for `spawn`, `execFile`, `exec` and
    `fork` calls and NSIS `nsExec`/`ExecWait`. It fails on any call whose program argument is not a resolver result, a
    throng binary, or an absolute OS-tool path the installer allowlist names.
- **Rationale**: This meets every bullet of the 8.6.0 to 9.1.0 rule, and one record setting satisfies the
  editor-completeness gate without dynamic keys.
- **Alternatives**: a setting key per program (rejected: shells are per-flavour and vary by platform), or replacing
  helpers with FFI (deferred: wider change, same guarantee).

## D7. Installers (FR-017, FR-020 to FR-023)

- **Decision**: The NSIS PATH edit uses `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe` by absolute
  path, reads and writes the raw registry value with its kind kept (`REG_EXPAND_SZ` stays expandable; a new value is
  created expandable), and removes only entries equal to throng's install folder, case-insensitive and ignoring a
  trailing separator. The MSI custom actions pass paths as script arguments through an environment variable or a
  single-quoted literal with quotes doubled, never inside a double-quoted `-Command` string. A failed elevation shows
  the wizard's scope page with a message. The shared-location setup log is compiled only into verification builds
  (`!ifdef THRONG_VERIFY_LOG`) and writes under the installing account's `%LOCALAPPDATA%`.

## D8. Endpoints and identity (FR-026 to FR-031)

- **Decision**: Each endpoint (background component, single-instance, elevated terminal host) is created owner-only
  through the platform seam on every OS, and each client confirms the peer account through the seam before it sends
  anything. The elevated terminal host accepts only the component that started it. On Linux and macOS, an unusable
  runtime folder falls back to a per-user location only the user can reach. An unconfirmed peer raises FR-029's one
  notice at once and ends nothing. The private design note holds the mechanism.

## D9. Store migrations (FR-033 to FR-035)

- **Decision**: Each migration's `up()` and its `user_version` stamp run inside one transaction. v2 and v3 become
  idempotent by guarding with `PRAGMA table_info` and `CREATE … IF NOT EXISTS`. The start-up repair learns every
  column added after table creation. The busy or locked error from the losing racer maps to the existing loser exit.

## D10. Terminal paste and drop (FR-042 to FR-051)

- **Decision**: One renderer function, `sendPaste(panelId, text, source)`, serves every route. When the program has
  enabled bracketed paste, it sends the whole text as one bracketed paste that the content cannot end early. Otherwise
  a line break, with `confirmations.multiLinePaste` on, opens the paste prompt: the external-link dialog with a preview
  of the first 12 lines and the total line count. A drop builds each argument with the flavour's own literal quoting
  (POSIX shells, PowerShell, cmd), and refuses the whole drop with one notice when a name has no literal form for that
  flavour. Ordinary names keep 024 FR-005's form, and a drop under bracketed paste is wrapped too. The private design
  note holds the quoting tables.

## D11. Kitty keyboard stack (FR-052 to FR-054)

- **Decision**: The stack becomes a fixed-size ring capped at `KITTY_KEYBOARD_STACK_MAX`, mutated in place. A push on
  a full ring drops the oldest entry. Snapshot and adopt clamp to the bound.

## D12. File-operation undo (FR-080 to FR-086)

- **Decision**: Paste and drop undo entries gain `placed: Array<{ rel, kind, size, mtimeMs, hash? }>`, recorded at
  placement (with a hash for files of 1 MB or less, size and mtime above that, and the immediate entry list for
  folders). Undo validates every placed item against disk, checks every replaced item is restorable (trash lookup
  without restoring), then trashes copies, restores replaced items, and on a failed step reverses the steps already
  taken. Legacy entries with no `placed` record refuse. A refusal under FR-081 or FR-083 pops the entry; an FR-082
  refusal keeps it.

## D13. Atomic save (FR-090, FR-090a, FR-091)

- **Decision**: The save writes new content only into a file that already carries the target's protection, or into
  the existing file itself when the platform seam cannot reproduce that protection. It makes the content durable
  (file and, on POSIX, directory sync) before it replaces the old content. The private design note holds the
  mechanism.
- **Writes in place whenever the protection cannot be read**: where no tool can read a file's access list (the ACL
  program is not set or missing, fails or times out, or the file carries an entry the copier cannot set), throng cannot
  show that a replacement carries it, so it writes into the existing file. That route flushes the file to disk before
  the save reports success, but it is not all-or-nothing: a stop part-way leaves a partly written file. Setting the
  program in Preferences, External programs restores the atomic route.

## D14. Real-file document identity (FR-099 to FR-101)

- **Decision**: The editor coordinator keys documents by `realpath` (with the case-folded form on case-insensitive
  volumes). It keeps a spelling-to-real map, and the watcher fan-out maps events back through it. Hard links are out of
  scope.

## D15. Undo ordering and cut (FR-104 to FR-106)

- **Decision**: The replica flushes its pending buffer and awaits the authority's acknowledgement before it sends
  Undo or Redo; the call queues behind the flush. After the step, the view adopts the authority's text when they
  differ. A cut records the document version and the exact text; after the clipboard write it re-maps the range
  through the changes since, and deletes only what remains of that text.

## D16. Session end (FR-110 to FR-112)

- **Decision**: Every quit path awaits `editorCoordinator.flushRecovery()` (cancel the timer, write now). Windows: each
  `BrowserWindow` listens for `query-session-end` and `session-end`, saves geometry synchronously, then runs the shared
  `saveOnQuit()` without prompts. Linux and macOS: `powerMonitor` `shutdown` and the existing before-quit route call the
  same function.

## D17. Destroy routes (FR-113 to FR-123)

- **Decision**: One renderer function, `destroyPanels(panelIds, origin)`, takes over the single-panel destroy's
  rules. Tab destroy, Destroy Other Tabs, last-tab and last-panel, and the sidebar's sub-workspace delete each compute
  their panel set, run the shared dirty prompt first (not gated by the confirmation level), then the existing
  confirmation with the sub-workspace warning, then `destroyPanels`. The daemon's sub-workspace delete ends owned
  sessions. This works with the window closed too, because the daemon owns sessions and main owns retained editors.

## D18. Theme baseline and key bindings (FR-132 to FR-137)

- **Decision**: The Themes tab's baseline is a map by theme name, filled from that theme's own file when first
  activated in the session. Edits apply after the active theme's content has loaded (the edit queues until
  `activeTheme.name === activeName`). Key-binding edits send per-action patches (`setBinding(action, chords)`) to
  main, which applies them to the on-disk document. After Reset, the tab reloads before it re-enables edits.

## D19. Link detection linearity (FR-145 to FR-148)

- **Decision**: Rewrite the bare-email and scheme scanners as single-pass state machines over the line. Replace
  `trim()`'s recount with running bracket balances computed once. A timing test over 20k, 40k and 80k runs of each
  class asserts the budget and a ratio of at most 2.5.

## D20. Logs (FR-149 to FR-157)

- **Decision**: Each named record passes names through the existing token function before `fileRecord`. The daemon's
  stderr goes through a pipe into the anonymising writer (no raw file), with a byte cap per chunk and a
  `[truncated N bytes]` record. The last-resort report is anonymised before `process.stderr.write`. Size-cap retention
  runs after every rotation, excluding open files.

## D21. CI and release (FR-071 to FR-079)

- **Decision**: A repository tag ruleset on `refs/tags/v*` restricts create, update and delete to the admin role. The
  release preflight reads it with `gh api repos/{o}/{r}/rulesets` and refuses on drift; the runbook applies it with
  `gh api` when missing. The `sign-index` job gets artifact names as job outputs from the build job, validated against
  `^throng[-_][0-9A-Za-z._+~-]+\.(deb|rpm)$`, and runs only `gpg`, `apt-ftparchive` or `createrepo_c` from the image,
  plus `node` with built-ins. It never runs `npm ci`. `setup-node` takes `check-latest: true` with the version resolved
  once from `https://nodejs.org/dist/index.json` in a first job and passed as output. Pages passes the tag through
  `env:`, and `site.mjs latest-tag` requires `^v\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?(\+[0-9A-Za-z.]+)?$`. A static test parses
  every workflow and fails on `${{ … }}` inside `run:` for tag, release, ref name or step outputs.

## D22. The (?) on every modal and window with a guide section (FR-162)

- **Decision**: The shared `Modal` takes `help: { url, label }`. It draws 080 FR-055's (?) (`HelpLink`) in the header
  between the title and the ✕, so no control moves and a dialog with no ✕ shows it at its top right, and it opens the
  same URL on F1 (or the user's `help.open` chord) anywhere in the modal. A window's `TitleBar` takes the same prop and
  `useHelpKey(url)` makes F1 open that section. Every section is one entry of `MODAL_HELP` in
  `renderer/help/modal-help-sections.ts`, which builds its URL with `helpUrl` (so an unknown section throws), and
  `tests/unit/modal-help-audit.test.ts` fails on a `<Modal` file not listed in the audit.

| Surface | Guide section | (?) |
|---|---|---|
| Program dialog | preferences · confirm-the-programs-at-first-start | yes |
| Properties dialog | files · look-at-a-files-properties-and-folder-sizes | yes |
| Project settings dialog | projects · hide-files-in-one-project-or-keep-them-out-of-its-searches | yes |
| List editor (Preferences) | preferences · edit-lists-and-tables | yes |
| Chord capture (Key Bindings) | key-bindings · change-a-shortcut | yes |
| Cell dialog | csv-and-spreadsheets · set-column-widths-and-edit-long-cells | yes |
| Grid number prompt (column width) | csv-and-spreadsheets · set-column-widths-and-edit-long-cells | yes |
| Go to Heading | previews · move-around-a-preview | yes |
| Quick Open | finding · open-any-file-by-name | yes |
| Tab picker | layout · find-a-tab-when-you-have-many | yes |
| Preferences window | preferences · open-preferences | yes |
| Resource Monitor window | resources · find-your-way-around-the-resource-monitor | yes |
| Print Preview window | previews · print-a-preview-or-save-it-as-a-pdf | yes |
| Plain confirmations | none | no |
| Go to Line, Row and Page | none | no |
| Name prompts in Preferences | none | no |
| About window | none | no |
| Help window | none | no |

18 surfaces, 13 with a (?). A new section in the guide map is linked by adding its entry to `MODAL_HELP` and passing
`helpFor(...)` to the surface.

## D23. Notice wording audit (T339, constitution 9.1.0)

- **Decision**: Every notice, toast, card, banner and notice-style dialog that reports a problem opens with the
  problem, then what it stopped, then the fix where one exists. A message that opened with a rule, a refusal ("Cannot
  …", "… can only …", "Only …", "Choose …") or what a feature does is rewritten in that order; its placeholders, its
  surface, its severity and the control that carries its action are unchanged. A heading of the form `Couldn't {action}
  {subject}` already states a failed attempt, so it stands. Inline hints inside a dialog's own field (the chord
  capture's fourth-key refusal, the program dialog's path hint, a project-settings source fault, name-prompt checks)
  are not notices and are out of scope. Messages about an external program or a shell without a set, confirmed or
  permitted path are owned by T341 and were not touched here.
- **Count**: 147 messages audited (program and shell messages excluded), 44 rewritten.

| Surface / file | Old text or pattern | Verdict | New text |
|---|---|---|---|
| Failure causes · `core/failure/cause.ts` `causeMessage` (held, path-missing, permission-denied, not-empty, daemon-stopped, privacy-withheld) | "{it} is open in …", "{it} could not be found …", "You do not have permission …", "{it} still contains items.", "throng's daemon has stopped …", "{it} is a folder macOS has not let throng open …" | ok | |
| Live updates, watch limit · `cause.ts` `watchFailureMessage` | "Live updates have stopped for this project: this machine allows too few watched folders. Raise …" | rewritten | "This machine allows too few watched folders, so live updates have stopped for this project. Raise fs.inotify.max_user_watches with sysctl, then reopen the project." |
| Live updates, other · `watchFailureMessage` | "Live updates have stopped for this project. Reopen it …" | ok | |
| Shared heading · `notice-text.ts` `noticeHeading` | "Couldn't {action} {subject}", "An error occurred when you tried to {action}" | ok | |
| Shared banner · `notice-text.ts` | "That did not work — the condition is still there.", pointer sentences | ok | |
| Panel crash banner · `panel-error-boundary.tsx` | "This panel stopped because of an error." | ok | |
| Preview banners · `preview-panel.tsx`, `preview-notice.tsx` | "This preview could not be opened/drawn.", "This file no longer exists.", "… could not be read.", "… too large to preview: …", "This file type has no preview." | ok | |
| Editor and terminal banners · `editor-failure.ts`, `terminal-panel.tsx`, `read-notice-banner.tsx`, `encoding-save-banner.tsx`, `replaced-notice.tsx`, `moved-out-notice.tsx` | "This file could not be read", "This terminal could not be opened", read-as headlines, "{encoding} has no character for …, so the file was not saved.", "{name} was replaced by a moved file …", "This file moved to another project …" | ok | |
| Text refusals · `core/editor/text-fidelity.ts` `refusalMessage` | "That file is not text, so …", "This file is UTF-32, which throng does not open.", "That file is not valid {encoding} text." | ok | |
| Editor open refusals · `editor-missing-notice.ts` | too large, outside the project, a folder, could not be opened; binary refusal with the settings to turn on | ok | |
| Editor drop, folder · `core/editor/drop.ts` | "A folder cannot be opened in an editor." | rewritten | "That is a folder, so it cannot be opened in an editor." |
| Editor drop, outside the tree · `drop.ts` | "That file is outside this project. Editors can only open …" | ok | |
| Editor notice, reopen · `use-editor.ts` | title "Cannot reopen" | rewritten | title "File not reopened" |
| Editor notice, save · `use-editor.ts` `reportSaveError` | title "Cannot save" | rewritten | title "File not saved" |
| Editor save, sub-workspace · `reportSaveError` | "This editor belongs to a sub-workspace, so it can only be saved OUTSIDE every open project. Choose …" | rewritten | "That location is inside an open project, and this editor belongs to a sub-workspace, so the file was not saved. Choose a location outside your projects." |
| Editor save, project · `reportSaveError` | "This editor belongs to a project, so it can only be saved INSIDE that project's folder. Choose …" | rewritten | "That location is outside this editor's project, so the file was not saved. Choose a location within the project." |
| Editor save, no location · `reportSaveError` | "Choose where to save first." | rewritten | "The file has no location yet, so it was not saved. Choose where to save it." |
| Editor save refusal · `main/editor-service.ts` | "Editors can only save within their project." / "Sub-workspace editors can only save outside every project." | rewritten | "That location is outside this editor's project, so the file was not saved." / "That location is inside a project, and this editor belongs to a sub-workspace, so the file was not saved." |
| Moved file save · `main/editor-coordinator.ts` | "This file can only be saved inside the project it moved to." | rewritten | "That location is outside the project this file moved to, so the file was not saved." |
| Other editor errors · `editor-coordinator.ts`, `editor-ipc.ts` | "That file could not be read — …", "This file was replaced. Discard …", "The project list is unavailable, so …", "That file is already open in another editor." | ok | |
| File changed on disk · `file-changed-notice.ts` | title "File changed on disk", "This file was changed by another program …" | ok | |
| Save All · `save-all-notice.ts` | "Save All could not save these editors." | ok | |
| Save All, no file yet · `save-all-notice.ts` | "Save All does not save an editor that has no file yet." | rewritten | "Editors with no file yet were left unsaved. Save each one on its own to choose where it goes." |
| Daemon notices · `daemon-indicator.tsx` | stopped, unreachable, foreign checkout, restart and replace failures | ok | |
| Config write · `config-write-notices.ts`; reset · `reset-notice.tsx` | "Saving {doc} failed. {why} Nothing was changed.", "{operation} failed. Nothing was changed." | ok | |
| JSON document notice · `core/config/settings-validity.ts` | "The document must be a JSON object — it starts with { and ends with }." | rewritten | "The document is not a JSON object. Start it with { and end it with }." |
| JSON document notice, per setting · `formatSettingsProblem` | "\"{label}\" ({key}) {reason}. Found {value}." | ok | |
| Preferences number toast · `core/config/numeric-units.ts` `typedProblem` | "{label} must be a whole number" / "must be between {lo} and {hi}" / "must be at least {lo}" / "must be at most {hi}" | rewritten | "{label} is not a whole number" / "{label} is out of range: enter a value between {lo} and {hi}" / "{label} is too small: enter at least {lo}" / "{label} is too large: enter at most {hi}" |
| Preferences map key toast · `map-control.tsx` `validateKey` | "Choose a language." / "A key is required." | rewritten | "No language is chosen. Choose one." / "The key is empty. Enter one." |
| Preferences map key toast, extension · `validateKey` | "An extension must start with a dot, e.g. “.foo”." | rewritten | "“{key}” does not start with a dot. Start an extension with one, e.g. “.foo”." |
| Preferences map key toast, duplicate · `validateKey` | "“{key}” is already mapped." | ok | |
| Theme notices · `themes-tab.tsx` | "Restore failed: …", "Could not read …", "… is not valid JSON — nothing was created.", "Could not create …" | ok | |
| Theme rename · `themes-tab.tsx` | "A theme with that name already exists." / "Invalid name." | rewritten | "A theme with that name already exists, so the theme was not renamed." / "That name is not valid, so the theme was not renamed." |
| Icon set notices · `icon-section.tsx`, `open-icon-sets-folder.ts` | "Could not {act on} …: {why}", "“{set}” could not be loaded, so the default set's icons are being shown instead. …" | ok | |
| Icon set backups · `core/icons/icon-set-upgrade.ts` | title "Icon set backups", "{n} folders … hold icons from before the upgrade. Nothing was converted. To keep …" | ok | |
| File manager item · `file-manager-item-control.tsx` | "It was not changed, and is still {state}. …" | ok | |
| Notifications limit · `limit-warning.tsx` | title "Notifications are piling up", "The Notifications panel has reached its limit …" | ok | |
| Different copy · `core/config/instance-identity.ts` | "throng is already running from {root} (version {v}). To open the copy at {root}, close this one first." | ok | |
| Installed version · `core/abstractions/installed-version.ts` | "throng {v} is installed, and this window is still running {v}. Restarting …" | ok | |
| Command line · `command-line-notice.tsx` | "Couldn't install the throng command: …", "The throng command at {path} no longer opens throng, because the app has moved. …" | ok | |
| Open in browser · `open-external-failed-notice.tsx` | "Couldn't open {url} in your browser. Copy the address …" | ok | |
| Clipboard, retry · `clipboard-copy.ts`, `panel-retry.ts` | "The details could not be put on the clipboard.", "The retry could not be attempted." | ok | |
| Open folder · `open-folder-listener.tsx` | "Nothing was added.", "It is a file, not a folder, so nothing was added.", "It could not be found, so …" | ok | |
| Project creation blocked · `projects-panel.tsx` | title "Cannot create project", "A sub-workspace editor is editing a file inside this folder ({files}). Save and close it first." | rewritten | title "Project not created", "A sub-workspace editor is editing a file inside this folder ({files}), so it cannot become a project yet. Save and close that editor first." |
| Category refusal · `core/projects/categories.ts` | "The default category cannot be {deleted / minimised}" | rewritten | "That is the default category, so it was not {deleted / minimised}" |
| Category gone · `categories.ts` | "That category no longer exists" | ok | |
| Explorer rename, name check · `core/explorer/naming.ts` `nameProblem` | "Name cannot be empty." / "Invalid name." / "A name cannot contain \"/\"." / "A name cannot contain any of these characters: …" / "A name cannot end with a dot or a space." | rewritten | "The name is empty." / "\"{name}\" is not a valid name." / "The name contains \"/\", which a file or folder name cannot hold." / "The name contains a character Windows does not allow: …" / "The name ends with a dot or a space, which Windows would drop." |
| Explorer rename, reserved name · `nameProblem` | "\"{name}\" is a name Windows reserves for a device." | ok | |
| Explorer root guards · `main/files-service.ts`, `transfer-ipc.ts`, `file-clipboard.ts`, `transfer-service.ts` | "The project root cannot be renamed / moved / cut or copied / pasted." | rewritten | "That is the project folder itself, so it was not renamed / moved / cut or copied / pasted." |
| Explorer move · `files-service.ts` | "Cannot move there." | rewritten | "That destination is the item itself, inside it, or outside the project, so nothing was moved." |
| Explorer paste into itself · `transfer-service.ts` | "\"{name}\" cannot be pasted into itself." | rewritten | "The destination is inside \"{name}\", so it was not pasted." |
| Explorer other · `files-service.ts`, `transfer-service.ts`, `file-clipboard.ts` | "A file or folder with this name already exists.", "Could not delete …", "Could not restore …", "The paste was cancelled.", "The folder to paste into could not be found.", "Nothing is selected." | ok | |
| Paste notices · `paste-failure-notice.ts` | "{n} of {total} could not be pasted", "Roll back could not restore …", "This paste is too large to undo" | ok | |
| OS drag and drop · `os-drag-notice.ts`, `file-tree.tsx`, `drop-target.tsx`, `use-elevated-drop-notice.ts` | "{item} lies outside this project, so nothing was dragged.", "That item has no file on disk, so …", "The OS blocks files dragged into throng while it runs as administrator. …" | ok | |
| Links · `link-actions.ts`, `preview-link-notice.tsx` | "That file or folder is no longer there.", "{target} was not found.", "{target} is outside this project.", "This grid has unsaved changes. Save them to go back or forward." | ok | |
| Grid copy, cut and paste caps · `preview-panel.tsx` `copyCappedMessage` | "A paste sets at most {bound} cells, and the clipboard holds {n}, so …" / "A copy holds at most {bound} cells, so only …" | rewritten | "The clipboard holds {n} cells, more than the {bound} a paste can set, so nothing was pasted." / "The selection has {n} cells, more than the {bound} a copy holds, so only (the first) {copied} were copied[, and nothing was cut. Select fewer cells to cut them]." |
| Task toggle · `task-toggle.ts` | "The file was left unchanged. {refusal}" / "The file was left unchanged: {why}." | rewritten | "{refusal} The file was left unchanged." / "{Why}, so the file was left unchanged." |
| Task toggle, moved task · `task-toggle.ts` | "The task is no longer where the preview shows it — the file changed. …" | ok | |
| Replace in files, not carried out · `commit-replace.ts` | "Nothing was replaced — the replacement could not be carried out." | rewritten | "The replacement could not be carried out, so nothing was replaced." |
| Replace in files, outcome · `commit-replace.ts` | "{n} of {total} files changed — …" with per-file reasons | ok | |
| Embedded diagrams · `core/preview/embeds.ts` | "Embedded diagram not found: …", "Not a Mermaid file: …", "… too large to show: …" | ok | |
| Spreadsheet, PDF, image, print · `spreadsheet-body.tsx`, `pdf-body.tsx`, `picture.ts`, `print-failure.ts` | "This workbook is protected by a password, so …", "This PDF cannot be displayed: …", "This image is {w} × {h} pixels, more than throng draws …", "This PDF is too large to print: …" | ok | |
| Terminal exits · `core/terminal/lifecycle.ts` | "Terminal exited (code {n}): {why} — {place}" | ok | |
| Terminal notices · `terminal-panel.tsx` | "Command not remembered", "“{name}” has a name that cannot be inserted into a terminal, so nothing was inserted.", "“{label}” could not be saved, so it is still {on/off}." | ok | |
| Resource monitor · `kill-cause.ts`, `kill-confirm.tsx` | "Couldn't end {name}", "It is not one of your projects' processes, so throng will not end it.", "That process id now belongs to a different program, so it was left alone." | ok | |
| Attention toasts · `core/attention/attention-holders.ts` | the reason, "{command} has finished", "Wants your attention" | ok | |
| Program and shell messages (not set, not confirmed, missing, denied, no confirmed path) · `core/config/program-notice.ts`, `core/terminal/flavour-record.ts`, `main/terminal-ipc.ts`, `renderer/external-programs/**`, `renderer/panel-type/**` | | owned by T341 | |
