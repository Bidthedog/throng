[throng](../README.md) › [Docs](README.md) › Threat model

# Threat model

This page sets out what throng 1.0.0 protects, from whom, and where the code draws each boundary. Each section
names the control meant to hold a boundary and the file that implements it, then lists the areas a reviewer
should examine first. Report vulnerabilities privately, as [SECURITY.md](../SECURITY.md) describes. This page
describes controls and review areas, not open defects.

[Architecture](architecture.md) gives the overview of the processes and packages this page refers to.

## Contents

- [Scope](#scope)
- [Assets](#assets)
- [Actors and attacker model](#actors-and-attacker-model)
- [Trust boundaries](#trust-boundaries)
- [Entry points](#entry-points)
- [Electron shell](#electron-shell)
- [Daemon and PTY agent](#daemon-and-pty-agent)
- [Untrusted content in previews](#untrusted-content-in-previews)
- [Terminal output](#terminal-output)
- [Files and configuration](#files-and-configuration)
- [Supply chain and release](#supply-chain-and-release)
- [Keeping this page true](#keeping-this-page-true)

## Scope

throng runs real shells and reads and writes the user's files by design. Anything the user can do in a shell,
throng can do on their behalf, so the model does not try to confine the user. It aims to stop **content the user
opens, output a program prints, and other accounts on the same machine from acting as the user**, and to make
the release the user installs the one the pipeline built and tested.

The four outcomes [SECURITY.md](../SECURITY.md) asks reporters to look for are the security goals:

1. No escape from a project's confinement (acting outside its root folder) through content or a link.
2. No code runs that the user did not intend.
3. No data is read across project or account boundaries.
4. No privilege beyond the explicit run-as-administrator flow.

## Assets

| Asset | Where it lives | Why it matters |
|---|---|---|
| The user's files | Project folders, opened by path | The explorer and editor read, write, move and delete them |
| The shell | PTYs hosted by the daemon (`packages/daemon/src/terminal-service.ts`) | A shell is full code execution as the user; writing to its input is equivalent |
| Credentials in the environment | The environment the daemon passes to every shell (`packages/platform-windows/src/node-pty-host.ts`, `packages/core/src/terminal/spawn-env.ts`) | Tokens and keys in `env` reach every program a terminal starts |
| Terminal input and output | The daemon RPC stream and the renderer's xterm buffers | Typed passwords, secrets printed by tools |
| Elevation | An elevated throng on Windows (`packages/platform-windows/src/windows-elevation.ts`) | An elevated daemon spawns elevated shells |
| Settings, themes, key bindings, icon packs | The config root, `~/.throng` (`packages/ui/src/main/instance-paths.ts`, `packages/daemon/src/composition-root.ts`) | Hand-edited JSON and shareable packs that the app loads |
| Layout and project database | SQLite in the platform data folder (`packages/persistence`, opened in `packages/daemon/src/composition-root.ts`) | Project roots, workspace layout, panel state |
| The clipboard | OS clipboard through `packages/ui/src/main/clipboard-ipc.ts` | OSC 52 writes it; paste reads it |
| Release signing key | `REPO_SIGNING_KEY`, a secret of the `release` Environment (`.github/workflows/release.yml`) | Signs the apt and rpm indexes every Linux install trusts |
| Release artifacts and checksums | GitHub Releases, published by `release.yml` | What users install |

## Actors and attacker model

**Trusted.** The user, and anything already running as the user. Same-user local malware is out of scope: it
already owns the account, its files and its shells.

**In scope.**

| Actor | Reaches throng through | Examples |
|---|---|---|
| (a) Author of a hostile file or repository the user opens | Previews, the editor, the explorer, link resolution, git ignore queries | Markdown, HTML, SVG, PDF, CSV and spreadsheet files; crafted filenames; symlinks and junctions; a downloaded archive with its own `.git` folder |
| (b) A program or remote host writing to a terminal | Escape sequences in PTY output | `cat` of a hostile file, an ssh session, a build tool |
| (c) Another local user on the same machine | The daemon pipe or socket, the PTY agent pipe, the instance-lock pipe, shared temp folders | A multi-user workstation or terminal server |
| (d) A hostile network resource named by content | Remote images, stylesheets and fonts a preview may load; links the user follows | A tracking pixel, a hostile URL behind a link |
| (e) The supply chain and CI | Dependencies, vendored libraries, workflow triggers, release secrets | A compromised package, a fork pull request |

**Out of scope.** Same-user malware, a user who edits their own settings to run a command (a configured shell
is the user's own choice), physical access, and platforms throng does not support.

## Trust boundaries

```text
 hostile file / repo ──▶ ┌─────────────────────────────── renderer (sandboxed, context-isolated) ──┐
 terminal output ──────▶ │  previews (sanitised, no script)   editor   explorer   xterm.js         │
                         └──────────────▲───────────────────── preload bridge ─────────────────────┘
                                        │ ipcMain channels
                         ┌──────────────┴──── UI main (Node) ───────────────┐
                         │ file services, protocol handlers, request filter │──▶ OS opener (openExternal)
                         └──────────────▲───────────────────────────────────┘
                                        │ JSON-RPC over per-user pipe / socket
                         ┌──────────────┴──── daemon (Node) ─────┐
 other local user ─ ─ ─▶ │ terminals, SQLite, project state      │
                         └──────────────▲────────────────────────┘
                                        │ line protocol over a pipe (Windows, when elevated)
                         ┌──────────────┴──── PTY agent (medium integrity) ─┐
                         │ node-pty / ConPTY, shells                         │
                         └───────────────────────────────────────────────────┘
```

| Boundary | What crosses it | Primary control |
|---|---|---|
| Content to renderer | Bytes of a file the user opens | Per-format sanitisers, CSP, request filter, sandboxed frames |
| Terminal output to renderer | Escape sequences | xterm.js parser; throng's own OSC handlers |
| Renderer to UI main | `ipcMain` messages through the preload bridge | `contextIsolation`, `sandbox`, a fixed bridge, per-channel type coercion and policy in main |
| UI main to OS | URLs and paths handed to the OS opener | Per-caller scheme policy, the link prompt, executable classification for links |
| UI main to daemon | JSON-RPC lines | A per-user endpoint name, owner-only socket folder on POSIX, a line length cap |
| Daemon to PTY agent | Spawn and I/O commands | A per-daemon pipe name, a de-elevated agent |
| OS user to OS user | Pipes, sockets, folders | Per-user endpoint names, owner-only folders, refusal to run as root |
| CI to users | Artifacts, checksums, signed indexes | Trigger allowlist, least-privilege job tokens, an Environment-scoped key, on-master checks |

The renderer is **trusted application code**. It holds the project roots, drives the file services and writes
to terminals, so a script running in a throng renderer can act as the user. Every control on untrusted content
exists to keep that content from running script in a renderer document.

## Entry points

- **Process start.** `packages/ui/src/main/main.ts` (UI main), `packages/daemon/src/main.ts` (daemon),
  `packages/daemon/src/pty-agent-entry.ts` (PTY agent), and the command-line launcher
  (`packages/ui/src/main/command-line-install-ipc.ts`, `packages/platform-macos/src/macos-command-line-install.ts`).
- **Second launch.** The instance-lock pipe (`packages/ui/src/main/instance-guard.ts`) carries a later launch's
  arguments, such as a folder to open, to the running instance.
- **IPC.** Every channel the preload exposes (`packages/ui/src/preload/preload.cts`, one `exposeInMainWorld`
  object) and its handler, one `*-ipc.ts` file per area under `packages/ui/src/main/`.
- **Custom protocols.** `throng-preview:` (`packages/ui/src/main/preview-protocol.ts`) and `throng-help:`
  (`packages/ui/src/main/help-protocol.ts`), registered in `main.ts`.
- **Files.** Anything opened in the editor or a preview, every folder the explorer lists, and the config root.
- **Terminal output.** Every byte a PTY produces, parsed in `packages/ui/src/renderer/terminal/use-terminal.ts`.
- **Release channels.** GitHub Releases and the apt and rpm repositories on `throng-ide.com`.

## Electron shell

### Controls

- **Every window is sandboxed and isolated.** The main window, sub-workspace windows, preferences, About, print
  preview, ghost and Help windows all set `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`
  (`packages/ui/src/main/main.ts`, `preferences-window.ts`, `about-window.ts`, `print-preview-window.ts`,
  `ghost-window.ts`, `help-window.ts`). The offscreen print engine also sets `javascript: false`
  (`electron-print-engine.ts`). No window enables `webviewTag`.
- **One preload bridge.** `packages/ui/src/preload/preload.cts` exposes a fixed `window.throng` object of named
  functions; no raw `ipcRenderer` reaches the page. Handlers in main coerce arguments to their types
  (`asStr`, `asStrArr` in `files-ipc.ts`) and take the calling window from `event.sender`, not from the payload
  (`file-search-ipc.ts`, `file-index-ipc.ts`). Main decides ownership from its own state, not the renderer's
  (`editor-ipc.ts`, `openInto`).
- **Content Security Policy.** `packages/ui/src/renderer/index.html` sets `script-src 'self'`, `object-src 'none'`,
  `base-uri 'none'`, `form-action 'none'` and a `frame-src` limited to the HTML preview's follow route, pinned by
  `packages/ui/tests/unit/renderer-csp.test.ts`. Printables and the HTML preview frame add stricter policies of
  their own.
- **Navigation guard.** Main attaches `installNavigationGuards` (`packages/ui/src/main/renderer-request-filter.ts`)
  on `web-contents-created`, so every web contents, including ones added later, refuses to navigate away from its
  own document. The Help view swaps it for its own narrower rule (`decideHelpNavigation`).
- **No in-app browser windows.** `denyRendererWindows` (`packages/ui/src/main/window-open-guard.ts`) denies every
  `window.open` and routes only `http:` and `https:` targets to the OS opener.
- **Request filter.** `installRendererRequestFilter` (`renderer-request-filter.ts`) applies core's
  `decideRendererRequest` to every request a renderer makes: `file:` only under the renderer's own folder, remote
  images only while the setting allows them, a sub-frame only to the safe sources its panel registered. It runs in
  main, out of reach of a compromised document.
- **External links.** `packages/ui/src/main/external-url.ts` keeps one scheme policy per channel: About, terminal
  and `window.open` open `http(s)` only; preview links add `mailto:`; terminal and editor links open web,
  loopback and allowlisted protocol links (default `mailto`, `tel`, `slack`). It refuses `javascript`, `data`,
  `vbscript`, `about`, `blob` and the platform's dangerous schemes (`packages/core/src/links/refused-schemes.ts`),
  and refuses `file:` URLs on this route. Main re-sanitises the URL rather than trusting the renderer. URLs then
  pass the link prompt (`external-link-prompt.ts`, `confirmations.openExternalLink`, on by default).
- **File links and executables.** A Ctrl+click on a path goes to main's file-link resolver, which classifies
  executables with one fixed rule shipped with throng (`packages/core/src/links/executable.ts`, over the
  `IExecutableProbe` seam), the same on every machine. A Ctrl+click never executes a file. Explorer's **Open in default program** is an explicit user action, confined to the
  project root (`files-service.ts`).
- **Custom protocols.** `throng-preview:` is registered without `bypassCSP` and without `fetch()` or CORS, resolves
  only panel ids main already knows rather than a path the renderer names, and decides containment twice: on the
  spelling of the path and again on the realpath of root and file (`preview-protocol.ts`). Every response carries
  `Content-Security-Policy: sandbox`, `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`.
  Main handles `throng-help:` only on the Help window's own session, serves the shipped guide read-only, and denies
  every permission request on that session (`help-window.ts`).
- **DevTools** opens only in an unpackaged dev instance (`main.ts`).

### Residual risks to review

- The default session has no permission request handler of its own; it relies on no page content being able
  to run script. A deny-by-default handler there is a hardening review item.
- No Electron fuses are flipped (`electron-builder.yml`, `asar: false`). The daemon depends on
  `ELECTRON_RUN_AS_NODE`, which keeps that fuse necessary; any change to packaging should revisit the fuse set.
- New IPC channels must keep the pattern above: coerce types, take identity from `event.sender`, and decide
  ownership in main.
- How every link route classifies executable files and application bundles.
- Which link routes the link prompt covers, and how file links that name a network location are handled.
- How the link prompt displays an address, so the text the user confirms matches the target that opens.
- How windows that build their own document in main (such as the drag ghost) escape values they take from
  configuration.

## Daemon and PTY agent

### Controls

- **Per-user endpoint.** `packages/core/src/config/pipe-endpoint.ts` derives the daemon's pipe name
  from a per-user token, so each account uses its own name. `THRONG_PIPE_NAME` overrides it for tests and dev
  instances.
- **Pipe access list on Windows.** Node creates a named pipe with no security descriptor, which would give it the
  named pipe default: read for Everyone and Anonymous. Once `listen` has created a pipe, and before the event loop
  accepts a connection, `windows-endpoint-security.ts` replaces the pipe's access list with a protected one: full
  access for SYSTEM and for the account allowed to use the endpoint, read-control only for the owner (through the
  OWNER RIGHTS entry), nothing for anyone else. The list covers every instance of the pipe, including the ones libuv
  creates as clients connect. A pipe whose list cannot be set is closed, not served.
- **Owner-only socket folder on Linux and macOS.** Sockets live under `$XDG_RUNTIME_DIR/throng`, or a
  `throng-<uid>` folder in the temp directory, or `$TMPDIR/throng` on macOS. `ensureOwnerOnlyDir`
  (`packages/platform-node/src/posix/owner-only-dir.ts`) refuses a folder that is a symlink or belongs to another
  user, and tightens its mode to `0700`. Data folders take the same check (`LinuxUserDirectories.prepare`,
  `macos-user-directories.ts`). The daemon removes a stale socket only when nothing answers on it
  (`packages/platform-node/src/stale-socket.ts`).
- **Refusal to run as root** on Linux and macOS (`posixStartupRefusal`,
  `packages/platform-node/src/posix/posix-simple-services.ts`), and refusal of a translocated copy on macOS
  (`macos-simple-services.ts`).
- **Message framing.** The daemon reads newline-delimited JSON-RPC and drops a connection whose buffered line
  exceeds `RPC_MAX_LINE_CHARS` (`packages/daemon/src/ipc-server.ts`). Dispatch goes through `RpcRouter`.
- **Spawning.** node-pty starts shells from an argument vector, not a shell string, except where `cmd` needs the
  user's own command line intact (`node-pty-host.ts`). `spawn-env.ts` strips `THRONG_*` variables from a shell's
  environment so a program in a terminal cannot find this instance's pipe, database or config by name
  (`packages/core/src/terminal/spawn-env.ts`). Helper processes such as `git` start through `execFile` with no
  shell (`packages/platform-node/src/off-loop-exec.ts`).
- **Elevation on Windows.** There is no elevation broker: a run-as-administrator terminal requires throng itself to
  be elevated (`windows-elevation.ts` reads the integrity SID with an absolute path to `whoami.exe`). An elevated
  daemon starts a **medium-integrity PTY agent** through `WindowsDeElevatedLauncher`
  (`packages/platform-windows/src/windows-de-elevated-launcher.ts`). The agent owns its pipe server, and the
  elevated daemon connects down to it. The agent pipe name carries the daemon pid and a random suffix
  (`packages/daemon/src/composition-root.ts`). An elevated daemon outlives the elevated UI that started it, so its own
  pipe is owned by the Administrators group, and its access list names Administrators and SYSTEM only
  (`ipc-server.ts`, `windows-endpoint-security.ts`). A normal-rights process of the same account holds Administrators
  as deny-only, so it cannot open the pipe at all. A normal launch that meets it cannot confirm it and shows the
  could-not-reach notice. Linux and macOS have no elevation path.
- **External programs.** Every program throng, its background component or its terminals start, shells included,
  runs from an absolute path the user confirmed in Preferences. throng starts none by bare name and none found in
  the folder it was launched from or in an opened project, whether or not a link to the folder or to the program
  itself leads there, or passes through there on its way elsewhere, and whichever of the folder's names
  a link or the search path uses, one through a second mount or a network share included (`packages/core/src/config/external-programs.ts`, `packages/platform-node/src/program-detection.ts`). The programs offered for confirmation are looked for once the
  opened projects are known, and again when they change. A path that was offered is refused when its folder has become a project by the
  time the user confirms it; one the user has already confirmed is kept when its folder is opened as a project later
  (`packages/ui/src/main/external-programs-service.ts`). An automated check fails the build when product or installer
  code can start a helper from a location that rule forbids. One program is not confirmed in Preferences: on Linux,
  showing a file can start the file manager the user made the desktop's default. It runs from an absolute path too, never one in the same folders, and the desktop
  shows the file when there is none, or while throng does not yet know the opened projects (`packages/platform-linux/src/linux-os-file-manager.ts`).
- **The desktop's opener on Linux.** Electron opens files, folders and addresses with the desktop's own opener, found on
  the search path. throng keeps only absolute folders on its own search path from the start
  (`packages/ui/src/main/session-path.ts`); terminals still get the one the user's session set.
  The launcher, and the wait before a restart, look for their own system tools in absolute folders only too, and pass
  the session's search path on as it was (`packaging/linux/launcher.sh`,
  `packages/ui/src/main/restart-installed-copy.ts`).
- **Process clean-up.** Clean-up of processes left from an earlier run ends only a process it can attribute to an
  earlier background component of the same account, and never another application's terminal host or another
  account's process.
- **Orphan cleanup.** The agent reaps its terminals and exits when its daemon disconnects or is found dead, and
  exits if no daemon connects within 30 seconds (`pty-agent-entry.ts`). `reap-orphans.ts` and the platform
  process tables (`linux-pty-host.ts`, `macos-proc-table.ts`) read the process tree and compare start times before
  signalling, to avoid killing a reused pid.

### Residual risks to review

- On Linux, a mount that shows only a folder from inside an opened project, somewhere outside it, is not recognised as part of
  that project when throng looks for programs. Making one needs an administrator or the user's own mount tool.
- A project folder reached through a second name for a network share is recognised by the volume and file numbers the server
  reports. One on a server that reports none, or different ones for each name, is recognised only under the name the
  project was opened by. A search path or a link has to lead there first, and a repository cannot make one.
- On a shared Windows host, review what another account can do with the daemon, PTY agent and instance-lock pipe
  names, including creating one first.
- A pipe carries the default access list from the moment `listen` creates it until the access list is set, inside the
  same synchronous call. A client of another account that opens the pipe in that moment keeps a read-only
  connection. It cannot send a request, and no throng server writes to a client before the client speaks.
- How the per-user endpoint token distinguishes accounts, and whether two accounts can derive the same name.
- How the PTY agent accepts, authenticates and tracks the connections it serves.
- The daemon trusts every request from a client that can connect; it does not authenticate the client beyond the
  endpoint's OS access control.
- On Linux the desktop's opener comes from the user's own search path, whose absolute folders throng trusts.
- The program search gives each folder it skips one second to have its links followed. One that does not answer, as on
  a network mount whose server has gone, or answers with an error, is compared by where it last led while throng has
  been running, or by its path as written when it has not said in that time. While two are not answering, so is every other folder.
- Availability across accounts when the owner-only folder check refuses a folder another account created.
- An elevated daemon's pipe gives full control to the Administrators group, not one account: an elevated process of
  another administrator account can connect. Such a process already holds rights over every process on the machine.
- The de-elevated PTY agent's pipe names the user's own account, because the agent runs with Administrators
  deny-only and creates each new instance of its pipe with that token. Every normal-rights process of the same
  account can therefore open it. The agent admits one connection, which its daemon takes at start, and its hello
  check wants the daemon's pid, which the pipe name carries. Such a process could act on the agent directly anyway,
  since the agent runs as the same account at the same rights.
- Elevated throng on Windows makes every shell it starts elevated by design; the de-elevation path covers only
  the non-elevated terminals of an elevated instance.

## Untrusted content in previews

Four independent layers guard every preview, so that one defect alone cannot run code or make a request: the
renderer's pipeline, the sanitiser profile, the renderer's Content Security Policy, and main's request filter.

### Controls

- **Markdown.** markdown-it, then DOMPurify with an allowlist profile: no `id` or `name` (nothing to clobber), no
  `style`, no `svg` or `math` content, no `data:` image sources; hooks rewrite links and images after the
  sanitiser's checks (`packages/ui/src/renderer/preview/providers/markdown/sanitise.ts`, `pipeline.ts`). The
  pipeline generates link titles from the real target with bidi controls stripped, so a document cannot disguise
  where a link goes. Wikilinks become ordinary links that core classifies and main resolves to files that exist
  (`wikilinks.ts`).
- **HTML.** throng shows a page as static markup in an `<iframe sandbox="allow-same-origin allow-popups">` with no
  `allow-scripts`, `allow-forms`, top navigation, modals or downloads (`providers/html/html-body.tsx`). Its own
  sanitiser (`html-sanitise.ts`) removes scripts, frames, `base`, `meta`, event handlers and form targets, rewrites
  each resource to the preview protocol or drops it, routes links through the 204 follow route, and injects a
  frame CSP that grants no script source whatever the user allows. Remote sources load only from sources the user
  allowed for that panel, and main's request filter enforces that again.
- **SVG and diagrams.** Mermaid runs at `securityLevel: 'strict'` with HTML labels off
  (`preview/diagram/mermaid-renderer.ts`), and its output passes a second, SVG-only DOMPurify profile that forbids
  `foreignObject`, `script`, `a`, `image`, `use` and the animation elements and strips remote `url()` and `@import`
  (`preview/diagram/svg-sanitise.ts`). An SVG image file loads as an image through the preview protocol, whose
  responses are sandboxed.
- **Math.** KaTeX with `trust: false`, `maxExpand` and `maxSize` caps, then sanitised
  (`providers/markdown/math-typeset.ts`).
- **PDF.** PDF.js core display API only, in a worker, from bytes main supplies: no URL, `enableXfa: false`,
  `disableAutoFetch`, no WASM, no annotation layer, text set with `textContent`, and only in-document,
  `http(s)` and `mailto:` link actions kept (`providers/pdf/pdf-renderer.ts`, `preview/pdf-library.ts`). The one
  read PDF.js makes is of the standard fonts and CMaps the app ships beside the renderer, by names from PDF.js's own
  fixed lists (`preview/pdf-resources.ts`).
- **CSV and spreadsheets.** Workers parse them (`providers/csv/csv-parse-worker.ts`,
  `providers/spreadsheet/spreadsheet-worker.ts`) and the renderer draws cells as text. Size caps apply before
  main reads the bytes (`maxFileBytesFor`, `preview-protocol.ts`).
- **Icon packs.** Main sanitises pack SVG once with a fail-closed allowlist that escapes anything it does not
  recognise, in time linear in the file's size (`packages/core/src/config/svg-sanitise.ts`). A file over 1 MB is
  refused before it is read (`packages/ui/src/main/icon-set-service.ts`), so a shared pack cannot hold up start-up.
- **Export and print.** Copied HTML uses a narrower export profile; printables carry `default-src 'none'` policies
  (`preview/print/printable.ts`, `pdf-printable.ts`, `renderer/print/text-printable.ts`).

### Residual risks to review

- **Remote images** in Markdown load by default. A document can learn that someone opened it, and from which
  address. The setting turns this off, and main's filter honours it per request.
- The HTML frame shares the renderer's origin (`allow-same-origin`). Its safety rests on the absence
  of `allow-scripts` together with the sanitiser and frame CSP; any change to the frame's sandbox flags needs a
  security review.
- Resource bounds on hostile input: parser and pattern complexity on long lines, workbook expansion, and the
  pixel size of canvases a preview or copy allocates.
- Where main resolves a reference embedded in a preview, the order of decoding and containment checks.
- Throng inherits parser bugs in DOMPurify, markdown-it, Mermaid, KaTeX, PDF.js and SheetJS; see
  [Supply chain and release](#supply-chain-and-release).

## Terminal output

### Controls

- **Titles.** OSC 0 and 2 set a terminal's title through xterm's `onTitleChange` into renderer state as text
  (`renderer/terminal/title-store.ts`), never as markup.
- **Clipboard.** throng honours OSC 52 writes so tools such as tmux and vim can copy, and ignores OSC 52 reads,
  so terminal output cannot read the clipboard back (`renderer/terminal/osc52.ts`).
- **Working directory.** OSC 9;9 reports the shell's working directory to the terminal panel (`use-terminal.ts`).
- **Hyperlinks.** OSC 8 and detected links open through `renderer/terminal/terminal-link-activation.ts`. URLs go
  to `throng:linkUri:openExternal`, where main applies the scheme policy and the link prompt
  (`main/external-url.ts`); paths go to main's file-link resolver (see [Electron shell](#electron-shell)).
- **Paste and drop.** Paste and file drop write text to the shell's input from `use-terminal.ts`;
  `packages/core/src/terminal/drop-paths.ts` quotes dropped paths.

### Residual risks to review

- An OSC 52 write replaces the clipboard without a prompt. Output from an untrusted program can place text the
  user may later paste into a shell.
- When terminal output replays into a rebuilt view, which escape-sequence handlers act again.
- How text reaches a shell from paste and drop: bracketed paste, and quoting of file names that contain shell
  syntax.
- Which OSC 9;9 values the panel accepts and persists, and what throng does with a remembered directory on the
  next start.
- xterm.js runs with `allowProposedApi: true` (`use-terminal.ts`); review any proposed API a new feature adopts.

## Files and configuration

### Controls

- **Project confinement.** File operations take paths relative to the project root and check them with
  `within`, which compares real paths for moves and opens (`packages/ui/src/main/files-service.ts`). The preview
  protocol checks spelling and realpath separately, so a symlink or junction planted in a repository cannot serve
  a file from outside it (`preview-protocol.ts`). An editor save, a Replace All and a task toggle write to the real path
  they checked: the write follows no link from it, and is refused when a link has taken the place of the file or its
  folder (`packages/ui/src/main/atomic-file-replace.ts`).
- **No configuration is read from a project.** Settings, themes, key bindings and icon packs come from the
  user's config root (`~/.throng` or the platform folder), never from a folder the user opens. The only thing
  throng asks of an opened repository is which entries git ignores.
- **Git in a hostile repository.** `GitIgnoreOracle` runs `git check-ignore` with `-c core.fsmonitor=false` so a
  repository's own config cannot name a command for git to run, and with no shell
  (`packages/platform-node/src/git-ignore-oracle.ts`). For a folder outside any repository it asks an empty
  scratch repository rather than writing into the project.
- **Atomic writes.** Settings, themes, key bindings and editor saves stage bytes in a sibling file and rename it
  over the target (`packages/ui/src/main/atomic-file-replace.ts`), serialised by `config-write-lock.ts`. The
  intent is an all-or-nothing replace that keeps the file's permissions. A file whose protection a copy cannot take, or
  whose folder takes no new files, is written where it is instead: that is not all-or-nothing. A write that stops
  part-way fails the save and the file gets back what it held; where that fails too, as on a share that has dropped, the
  file keeps part of the new text. Either way the editor keeps the text as unsaved.
- **Hand-edited configuration.** throng parses settings and validates them against the metadata registries with
  bounds and fallbacks (`packages/core/src/config/app-settings.ts`, `settings-validity.ts`), and reports an invalid
  file rather than trusting it.
- **Persisted state.** The SQLite database and window state live in the per-user data folder; main runs
  migrations on startup.
- **Logs.** `packages/core/src/diagnostics/anonymise.ts` removes paths and pipe names from log text before a user
  shares a diagnostics bundle.

### Residual risks to review

- Windows data and config folders rely on the user profile's ACLs; throng sets none of its own there.
- A theme, settings file or key binding the user chooses to configure (a shell command, a protocol allowlist
  entry) is trusted as the user's own choice.
- Confinement on every route that writes, moves, restores or hands a path to the OS, including paste merges,
  copies, OS drags and trash restore, when the project holds symlinks.
- Durability and permissions of the staged file during an atomic replace, and the same for copies and moves.
- Validation of theme values that reach markup or styles.
- Migration atomicity if the process stops partway through.
- Which log writers pass through anonymisation, and what each log keeps.

## Supply chain and release

### Controls

- **Lockfile.** `package-lock.json` pins every dependency with an integrity hash. `npm audit` reported no known
  advisories at the time of writing. SheetJS installs from its own CDN tarball
  (`xlsx-0.20.3`, `packages/ui/package.json`), which the registry's audit does not cover; the lockfile pins its
  integrity. A test fails when a locked package comes from anywhere but the exact address its folder and version have on
  the npm registry, SheetJS's tarball aside, or has no integrity hash. The packages installed under another name are
  listed in the test (`packages/ui/tests/unit/lockfile-sources.test.ts`).
- **Workflow triggers.** `pipeline.yml` accepts only `schedule`, `workflow_dispatch` and `workflow_call`, and states
  that a change adding `pull_request_target`, `issue_comment` or `repository_dispatch` must be refused. `ci.yml`
  runs pull requests with `contents: read`. Each job declares its own minimal `permissions`.
- **Release gating.** `release.yml` runs only on a pushed `v*` tag, and its steps refuse a tag whose commit is not
  on master, again before any secret is read. It runs the full pipeline in the same run, so publication uses the
  bytes the pipeline built and verified.
- **Signing key.** `REPO_SIGNING_KEY` is a `release` Environment secret that only `v*` tags can read, used by the
  `sign-index` job. That job installs nothing and runs only Node built-ins and the system signing tool; the files
  to index reach it as checked data from a job that holds no secret. `verify-repositories` proves that the package
  managers refuse a tampered or unsigned index ([releasing](releasing.md)).
- **Where the tag guard is enforced.** A repository tag ruleset limits creating, updating and deleting `v*` tags to
  the admin role, beside the workflow's own on-master check, and the release preflight refuses when that rule is
  missing or looser.
- **Workflow values.** A value taken from a tag, branch, release name or earlier step reaches a step as data, never
  as command text, and the site build accepts only a complete, well-formed version tag. A test fails on a workflow
  that breaks this.
- **Bundled runtime.** Each run resolves the newest patch of the supported Node line once, every packaging job
  installs exactly that version, and the release body names it.
- **Installers.** Both Windows installers run only their own payload and the operating system's own tools.
- **Integrity of artifacts.** Every release publishes a SHA-256 for each artifact, computed as the last step that
  reads the bytes. A published release is immutable.

### Residual risks to review

- Releases are **not code-signed** on Windows, and macOS builds are signed ad hoc and not notarised
  (`electron-builder.yml`, `packaging/macos/after-sign.cjs`). Checksums prove integrity, not identity, and the
  release publishes them beside the artifacts ([releasing](releasing.md#publishing)).
- Third-party actions are referenced by version tag, not commit SHA.
- The `publish` job holds `contents: write` and installs dependencies with lifecycle scripts enabled.
- Where the key material sits while the signing job runs.
- Installer and packaging scripts: how they quote paths and where they write logs.
- The Linux repository key has no rotation path short of every user adding a new key by hand.

## Keeping this page true

Change this page in the same pull request as any change to a control it names: a window's `webPreferences`, the
CSP, a sanitiser profile, a protocol handler, an IPC channel's policy, an endpoint or folder permission, a
workflow trigger or permission, or the signing arrangements. Report a suspected vulnerability as
[SECURITY.md](../SECURITY.md) describes, never in a public issue.

---

**See also:** [Architecture](architecture.md) · [Environment variables](environment.md) ·
[Releasing](releasing.md) · [Installation](installation.md) · [SECURITY.md](../SECURITY.md)
