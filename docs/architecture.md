[throng](../README.md) › [Docs](README.md) › Architecture

# Architecture

How throng is put together: which processes run, what each package owns, and how the parts talk to
each other. Each section below covers one domain: what it is for, where its code lives, its key
abstractions, how it reaches the other domains, and the
[constitution](../.specify/memory/constitution.md) principles that bind it. The principles are
linked, not restated. The constitution is the authority, and this page describes the code that
follows it.

## Contents

- [Process topology](#process-topology)
- [Package graph](#package-graph)
- [Core domain and dependency injection](#core-domain-and-dependency-injection)
- [Daemon, RPC and persistence](#daemon-rpc-and-persistence)
- [Terminals and the PTY agent](#terminals-and-the-pty-agent)
- [Renderer, workspace and focus](#renderer-workspace-and-focus)
- [Editor and documents](#editor-and-documents)
- [Explorer and file operations](#explorer-and-file-operations)
- [Search, Quick Open and links](#search-quick-open-and-links)
- [Preview](#preview)
- [Configuration and shipped defaults](#configuration-and-shipped-defaults)
- [Failure notices and diagnostics](#failure-notices-and-diagnostics)
- [Build and packaging](#build-and-packaging)

## Process topology

throng runs as several cooperating OS processes. The Electron app, meaning the main process and its
renderer windows, is the part the user sees and closes. The **daemon** is a separate, detached
host-Node process that owns every terminal and the database, so closing the app never ends a shell
([III. Detached, Tagged & Persistent Terminals](../.specify/memory/constitution.md#iii-detached-tagged--persistent-terminals)).

```mermaid
flowchart LR
  subgraph electron["Electron app (closes with the UI)"]
    direction TB
    R1["Main window renderer<br/>(React, sandboxed)"]
    R2["Sub-workspace window renderers"]
    R3["Preferences / About windows"]
    PL["preload bridge<br/>(contextBridge: window.throng)"]
    M["Electron main<br/>(UI main process)"]
    RC["resource collector<br/>(host Node, forked by main)"]
    M <-->|"Node IPC channel"| RC
    R1 --- PL
    R2 --- PL
    R3 --- PL
    PL <-->|"ipcRenderer.invoke / webContents.send"| M
  end

  subgraph background["Detached, outlives the UI"]
    direction TB
    D["daemon<br/>(host Node)"]
    DB[("SQLite<br/>throng.db")]
    A["PTY agent<br/>(host Node, medium integrity)"]
    S1["shells via ConPTY<br/>(daemon-hosted)"]
    S2["shells via ConPTY<br/>(agent-hosted)"]
    D --- DB
    D -->|"node-pty"| S1
    A -->|"node-pty"| S2
  end

  M <-->|"named pipe: JSON-RPC 2.0 requests<br/>(one connection per call)"| D
  D -.->|"same pipe: long-lived events socket<br/>terminal.output / exit / grid / cwd / command"| M
  D <-->|"private named pipe<br/>line-JSON agent protocol"| A
  M ---|"settings.json, keybindings.json,<br/>themes, icon sets"| CFG[("config root<br/>~/.throng")]
```

| Process | Runs | Owns |
|---|---|---|
| **Electron main** (`packages/ui/src/main`) | Electron | Windows and their placement, the app menu, the preload IPC surface, the config store and its hot-reload, the editor document authority, file operations and watching, Quick Open's index, Find in Files, previews, clipboard, diagnostics, and the daemon's lifecycle. |
| **Renderers** (`packages/ui/src/renderer`) | Electron renderer, sandboxed | The React UI: one main window, any number of sub-workspace windows, the preferences and About windows. No filesystem, no SQLite, no OS calls: everything privileged goes through the preload bridge. |
| **Preload** (`packages/ui/src/preload/preload.cts`) | Isolated world of each renderer | The only bridge, exposed as `window.throng`. It also applies the saved theme before first paint. |
| **Daemon** (`packages/daemon`) | Bundled host `node.exe`, detached | Every terminal PTY, the SQLite store (the only writer), per-project layouts, sub-workspaces, per-document state, the file-operation undo stack and panel names. |
| **PTY agent** (`packages/daemon/src/pty-agent-entry.ts`) | Host Node, medium integrity | Terminals that must run at the user's own integrity when the daemon itself is elevated. |
| **Resource Monitor window** (`packages/ui/src/main/resource-monitor-window.ts`) | A `BrowserWindow` parented to the main window, created on demand and destroyed on close | Shows the collector's detail frames. Built like Preferences and sharing its layering (above throng's windows only while throng has focus); main keeps its place and view between openings, and routes its Unload and Destroy actions to the window that owns the project, tab or panel. |
| **Resource collector** (`packages/ui/src/collector`) | Bundled host `node.exe`, forked by main; exits when main disconnects | The Resource Monitor's measurements, so measuring throng costs none of throng's own event loops. Each tick it asks main for a **roster** — the daemon's `resources.roster` (which shells, console hosts, lock helpers and agent are throng's, read from memory with no OS query) merged with main's window and GPU processes — takes one native process-table reading through `IProcessMetrics` (`WindowsProcessMetrics`, plus PDH GPU counters), attributes it into the component → project → tab → panel → process hierarchy (`core/src/resources`), and sends main a summary for the status bar and, while a monitor is open, the whole hierarchy. Kills run here, authorised against that hierarchy and checked by process identity. Network figures need elevation: on the monitor's first tick an elevated collector starts a real-time ETW session (`throng-net-<pid>`) on Microsoft-Windows-Kernel-Network, consumed on a worker thread because `ProcessTrace` blocks; the session stops when the collector exits, and one left by a collector that crashed is stopped by the next to start. Unelevated, every network figure is "-". |
| **Shells** | PowerShell, Git Bash, CMD, custom flavours | The user's processes, each on its own ConPTY. |
| **Help window** (`help-window.ts`) | A `BrowserWindow` created on demand, never parented or kept on top, holding throng's title bar and toolbar above a sandboxed `WebContentsView` | Shows the user guide built with this copy (`npm run build` → `packages/ui/dist/help`). The view has no preload and its own in-memory session, which alone handles the read-only `throng-help:` scheme (the bundle only, a CSP allowing nothing remote) and cancels every other request. Its navigation stays inside the guide (`decideHelpNavigation` in core); any other link opens in the OS browser, on the website (`https://throng-ide.com/` when packaged, the `npm run site:preview` server at `http://localhost:8080/` otherwise). The sitemap page and `sitemap.xml` are the website's and are not shipped. |
| **Link prompt** (`link-prompt.ts`, `external-link-prompt.ts`, renderer `link-prompt-host.tsx`) | No window of its own: main asks the window a link was followed in, whose renderer draws the common confirm dialog inline | Asks before any external link reaches the OS. `main.ts` wraps the shell seam's `openExternal` once, so every route (About, terminals, editors, previews, the window-open guard, the Help window) asks while `confirmations.openExternalLink` is on. It blocks only the asking window; in the Help window the guide view is swapped for a still of itself while it is up. One prompt at a time; the window closing is Cancel. |
| **Drag ghost** (`ghost-window.ts`) | A frameless, click-through `BrowserWindow` | The cursor-following ghost of a dragged tab or panel, which must paint outside the app's own window. |

**The request path.** A renderer never touches SQLite or the OS. It calls `window.throng.*`, the
preload forwards it over Electron IPC to main, and main either answers it itself or makes a JSON-RPC
call to the daemon through `DaemonClient`. Terminal output travels the other way: the daemon writes
notifications to every subscribed events socket, and main's `DaemonEvents` holds one such socket.
Output costs only what is on screen: the daemon publishes a terminal's output only while a view is
attached, batched per terminal to at most one delivery per display frame; main's `TerminalOutputRoutes`
sends it only to the windows showing that terminal, so one session can still be mirrored in several
panels and windows; and each window hands it to that terminal's views through one listener. Every
delivery carries its position in the terminal's output, so a view joins the replay to live output with
nothing missing or repeated. The daemon keeps each terminal's latest 10,000 lines for that replay, and
a returning view applies them in slices so the window never blocks. Exit, grid, working-directory and
command notifications still go to every window.

**Startup.** Main's `ensureDaemon` (`daemon-lifecycle.ts`) pings the pipe with `health.ping`. If a
daemon answers and is current, main adopts it and its terminals reattach. Otherwise main spawns the
daemon detached and unref'd, under host Node (never Electron, whose Node ABI does not match the
daemon's native modules), and waits for it to answer. If two UIs spawn at once, only one daemon
binds the pipe, and both connect to that one.

**One running throng per namespace.** Before any window, main's instance guard
(`instance-guard.ts`) listens on `<daemon pipe>.instance`. The pipe name is the instance's
**namespace**: every installed or extracted copy a user runs resolves the same one, a dev run and
each test run another. A launch that cannot listen connects instead, sends its executable path and
version, and quits; the running instance brings its window forward and, when the launch came from a
different install folder, raises one inline notice naming the copy that is running. The guard also
holds Electron's userData-keyed `requestSingleInstanceLock()`, the only lock older releases hold,
so an older copy and a newer one never run together either.

**Retiring a daemon.** The daemon build is stamped with a content hash (`dist/BUILD_ID`, see
[Build and packaging](#build-and-packaging)). A running daemon is **retired and respawned**, which
ends its terminals, when:

- its build id differs from the one on disk, or it reports none;
- the app is elevated and the daemon is not (integrity cannot be raised in place); or
- its own entry file no longer exists on disk (a portable build whose temp folder has gone).

A daemon from **another installed copy** (a different entry path, reporting `packaged: true` in
`health.ping`) is retired like any stale build when its build differs, because every copy shares the
user's one daemon. A daemon started from a **development tree**, or any daemon when this app is itself
a dev build, is **foreign**, and is never retired on its own: main carries on without a daemon rather
than end another instance's terminals. When the foreign daemon is another development checkout's, the
window raises one notice naming that checkout, and the status bar's daemon indicator replaces it with
this build's daemon on a click — the user's call, because it ends that daemon's terminals. An
installed copy's daemon is never replaced from a dev build. Instance separation is the first line of defence: a dev run
(`npm start`) takes its own pipe, config root and data folder, so a rebuild never retires the
installed app's daemon (`instance-paths.ts`). The locations and their overrides are listed in
[environment.md](environment.md).

**Losing the daemon.** `DaemonSupervisor` watches the events socket. A close enters `reconnecting`
and only becomes `stopped` when a grace period expires, so an ordinary rebuild-and-retire raises no
false alarm. The transition rules are pure (`core/src/failure/daemon-state.ts`), and a stopped
daemon is reported once, as described in [Failure notices and diagnostics](#failure-notices-and-diagnostics).

**A daemon that does not answer.** A stalled daemon keeps its socket, so the supervisor cannot see it.
`DaemonLinkMonitor` (UI main) hears every call `DaemonClient` sends, and asks the daemon itself when nothing
has been sent for a while. From those calls it derives the link: connected, degraded while a call waits
past the slow mark, unreachable after a call times out or cannot connect (`core/src/failure/daemon-link.ts`).
Every window is told, and the status bar's daemon status draws it green, yellow or red. While the link is
unreachable, `DaemonClient` refuses every call at once, and each renderer action that needs the daemon is
refused before it changes anything (`renderer/common/daemon-link.ts`). That module also holds one gate over every
control marked as needing the daemon, there only while the link is unreachable; menu rows carry the same mark, and
drags the daemon would have to keep start through one sensor (`daemon-drag.ts`). Quitting never asks. A restart
while the daemon's process is still there ends that process first. The daemon writes its process id to `daemon.pid`
beside its store once it listens, and removes it on a clean stop, so a throng that never heard an earlier, frozen daemon
answer can still find and end it (`ui/src/main/frozen-daemon.ts`). Before ending it, throng checks that the process
still runs the daemon's script and that the endpoint does not answer.

**A folder named at launch.** `throng <path>` is resolved against the launching shell by that process, and travels
on the instance guard's pipe to a running throng, which holds it until the main window's renderer is ready. Closing is a
reported run (`ShutdownRun` in core, driven from main) that can be cancelled until the point of no return, where main also
releases the pipe so a late launch becomes the next primary.


## Package graph

An npm-workspaces monorepo. The packages map to the constitution's boundaries, and the arrows only
point one way.

```mermaid
flowchart BT
  core["@throng/core"]
  ipc["@throng/ipc-contract"]
  pers["@throng/persistence<br/>(better-sqlite3)"]
  pn["@throng/platform-node"]
  pw["@throng/platform-windows<br/>(node-pty, koffi)"]
  pl["@throng/platform-linux<br/>(node-pty, koffi GIO, /proc)"]
  pm["@throng/platform-macos<br/>(node-pty, koffi libproc)"]
  ps["@throng/platform"]
  daemon["@throng/daemon"]
  ui["@throng/ui<br/>(Electron, React)"]
  ipc --> core
  pers --> core
  pn --> core
  pw --> core
  pw --> pn
  pl --> core
  pl --> pn
  pm --> core
  pm --> pn
  ps --> pw
  ps --> pl
  ps --> pm
  ps --> pn
  daemon --> core
  daemon --> ipc
  daemon --> pers
  daemon --> ps
  ui --> core
  ui --> ipc
  ui --> ps
```

| Package | Role |
|---|---|
| `@throng/core` | Platform- and process-agnostic core: the OS-abstraction interfaces, the storage ports, the typed configuration models, and the pure domain logic and state machines. It imports no Electron, no Node built-in and no native module. Its only runtime dependencies are pure libraries (`@codemirror/state`, `@codemirror/search`, `picomatch`). |
| `@throng/ipc-contract` | The JSON-RPC 2.0 message shapes shared by the daemon and UI main: method names, params, results, notifications and error codes. |
| `@throng/persistence` | The embedded SQLite store: connection, `user_version` migration runner, schema-drift guard, and the repositories that implement core's ports. `better-sqlite3` lives here and nowhere else. |
| `@throng/platform-windows` | The Windows implementations of core's abstractions. `node-pty`, `koffi` and every Win32 call live here and nowhere else. |
| `@throng/platform-linux` | The Linux implementations of the same abstractions, reading `/proc` and using Unix sockets. The default file manager and its dialogs are reached over D-Bus through GIO, called in process through `koffi`. |
| `@throng/platform-macos` | The macOS implementations of the same abstractions. Process facts come from `libproc` and `sysctl`, and the Trash and a multi-file paste from `NSFileManager` and `NSPasteboard` through the Objective-C runtime, all through `koffi`; the font list through JXA (`osascript -l JavaScript`). |
| `@throng/platform-node` | What every platform shares because Node already abstracts it: the user context, the file log, off-loop exec. `posix/` holds what Linux and macOS share: path forms, the PTY host, shell detection and the simple services. |
| `@throng/platform` | Chooses one platform's set at startup. It is the only package a process entry imports for this, and it refuses a platform with no set by name. |
| `@throng/daemon` | The detached background process: IPC server, RPC router, per-domain RPC services, terminal service and the PTY agent. |
| `@throng/ui` | The Electron client: main process, preload and the React renderer. |

A dependency the other way, such as `core` importing `electron`, `node:*`, `better-sqlite3`,
`node-pty` or `koffi`, is a defect. `packages/core/tests/unit/no-os-imports.test.ts` fails the build
on one.

## Core domain and dependency injection

`@throng/core` holds the rules. Other packages supply the answers only an OS or a process can give,
and each process wires the two together in one place.

**Folders.**

- `abstractions/`: the OS seams, including `pty-host`, `shell-detection`, `elevation`,
  `de-elevator`, `file-system`, `file-watcher`, `clipboard`, `display-info`, `font-enumeration`,
  `platform-info`, `process-cwd`, `directory-lock`, `shell-integration`, `user-context`,
  `config-store`, `foreground-handoff`, `path-forms`, `executable-probe` and
  `refused-uri-schemes`.
- `ports/`: the storage contracts `project-store`, `workspace-store` and `subworkspace-store`,
  implemented by `@throng/persistence`.
- Domain: `projects/`, `workspace/`, `panel-type/`, `terminal/`, `editor/`, `explorer/`, `fs/`,
  `fileop-undo/`, `preview/`, `find-in-files/`, `search/`, `links/`, `navigation/`, `picker/`,
  `text/`, `display/`, `failure/`, `notice/` and `diagnostics/`.
- `config/`: the settings, key bindings, themes and icon sets, with their editor-metadata
  registries. See [Configuration and shipped defaults](#configuration-and-shipped-defaults).
- `testing/`: one **contract suite** per abstraction (`*-contract.ts`), exported as
  `@throng/core/testing`.

**Composition roots.** Each process has exactly one:

| Process | Composition root | Tokens |
|---|---|---|
| Daemon | `packages/daemon/src/composition-root.ts` (`createDaemonContainer`) | `packages/daemon/src/tokens.ts` (`DAEMON_TYPES`) |
| Electron main | `packages/ui/src/main/composition-root.ts` (`createUiContainer`) | `packages/ui/src/main/tokens.ts` (`UI_TYPES`) |
| Renderer | `packages/ui/src/renderer/composition-root.tsx` | React context (`ServicesProvider` / `useServices`) |

The daemon and main use InversifyJS 8 containers with legacy decorators. `reflect-metadata` is
imported first at each entry point. The renderer runs in a separate realm that cannot share main's
container, so it constructs its clients once (bridge, projects, workspace, sub-workspaces,
documents, file-operation undo, panel names) and hands them down through context. Tests replace
them through the same provider. Environment variables are read in the composition roots and nowhere
else, and are passed in as typed settings objects.

**Adding an OS-dependent capability.** Each step builds on the one before:

1. An interface in `core/src/abstractions/`, written in domain terms.
2. A DI token in each process that needs it.
3. An implementation for each platform in `platform-windows/src`, `platform-linux/src` and `platform-macos/src` (shared POSIX code in
   `platform-node/src/posix`), selected in `platform/src/index.ts`.
4. A binding in each of those processes' composition roots.
5. A contract suite in `core/src/testing`.
6. A contract test that runs the suite against the real implementation
   (`packages/platform-windows/tests/contract/`, or `packages/ui/tests/contract/` for an Electron
   seam).

Binds: [II. Platform-Abstracted Core](../.specify/memory/constitution.md#ii-platform-abstracted-core-os-agnostic),
[VIII. SOLID, DRY & YAGNI](../.specify/memory/constitution.md#viii-solid-dry--yagni-engineering-discipline),
[IX. Dependency Injection & Composition Root](../.specify/memory/constitution.md#ix-dependency-injection--composition-root),
[X. Externalised Configuration](../.specify/memory/constitution.md#x-externalised-configuration).

### Adding a platform port

`packages/core` states the rules, a `packages/platform-*` package answers the OS questions, and a
**contract suite** in `packages/core/src/testing/` decides whether an implementation counts as one.
Clickable file links use two ports, and they are the current worked example. A new platform gets
links working by implementing these two and nothing else.

- **`IPathForms`** (`packages/core/src/abstractions/path-forms.ts`) covers the four path
  *spellings* only an OS can map: `homeDirectory()`, `fromDriveForm()` (`/d/x` and `/mnt/d/x`),
  `fromFileUrl()` (a `file:` URI, percent-decoded, host to UNC) and `fromHomeForm()` (`~`). Every
  method is **total**. It returns `null` rather than throwing when the input is not its form.
- **`IExecutableProbe`** (`packages/core/src/abstractions/executable-probe.ts`) reports the facts the
  executable classification needs about one item: whether it is a folder, its mode bits and its first four bytes.
  It reads and never runs. The classification itself is one pure function in
  `packages/core/src/links/executable.ts`, with fixed tables shipped with throng: the answer is the same on
  every machine and never consults the file associations installed on this one. It covers every file the
  operating system runs, or hands to a program that runs its content, and an application bundle.

`packages/platform-windows/src/windows-path-forms.ts` implements `IPathForms`, and
`packages/platform-node/src/node-executable-probe.ts` implements `IExecutableProbe` for all three
platforms. Both are bound in the UI composition root.

The contract suites are `runPathFormsContract(makeSubject)` and the shared cases in
`packages/platform/tests/unit/executable-probe-contract.ts`. They use the repo's **pure-throw** style: the file
imports nothing, not even a test runner, and reports a failure by throwing
`IPathForms contract violation: …`. That keeps `@throng/core` free of a test dependency and lets any
layer run the suite. A platform package calls it from one `it(...)`
(`packages/platform-windows/tests/contract/windows-path-forms.contract.test.ts`).

The suites check two rules:

- **Assert shape and relationship, never a literal path.** The suite says that
  `fromDriveForm('/d/git/x')` names drive `d` and ends in `git` + separator + `x`. It does not say
  `D:\git\x`. A macOS or Linux implementation therefore passes without the suite being rewritten.
- **Totality.** No method throws for any string: an empty one, one containing a NUL, a very long
  one, one with mixed separators. Anything the port does not recognise returns `null` or `false`.

Nothing under `packages/core/src/links/` may name an operating system, an extension or a drive
mapping. `packages/core/tests/unit/links-no-os-names.test.ts` fails the build on one, alongside
`no-os-imports.test.ts`.

## Daemon, RPC and persistence

The daemon is the long-lived half of throng. It is the single SQLite writer, the owner of every
terminal, and the component that can see every panel in every project.

**Code.**

- `packages/daemon/src/main.ts`: the entry point, small on purpose: it installs the output guard (`early-output-guard.ts`) and then loads `daemon-main.ts` with a dynamic import, so a module that fails to load writes through the guard. `daemon-main.ts` composes the container, reaps orphaned helper
  processes left by a previous daemon, opens and migrates the store, and starts the IPC server. On
  SIGINT or SIGTERM it ends every terminal first, then releases the pipe and closes the database.
- `ipc-server.ts` handles the transport only. `rpc-router.ts` is the method registry and maps domain
  errors to JSON-RPC codes.
- The per-domain RPC services each register their own methods: `health-service`,
  `project-service`, `workspace-service`, `subworkspace-service`, `document-service`,
  `fileop-undo-service`, `panel-name-service` and `terminal-service`.
- `packages/ipc-contract/src` holds one module per namespace: `health.*`, `projects.*` (including
  `projects.categories.*`), `workspace.*`, `subworkspace.*`, `terminal.*`, `document.*`,
  `fileopUndo.*` and `panelName.*`.
- `packages/persistence/src` holds `database.ts`, `migration-runner.ts`, `schema-guard.ts` and one
  repository per store (projects, project categories, workspace layouts, sub-workspaces, document
  state, file-operation undo), with migrations in `migrations/v2…v14`.
- UI main's side of the wire is `daemon-client.ts` (requests), `daemon-events.ts` (the events
  socket), `daemon-lifecycle.ts` (spawn, adopt, retire) and `daemon-supervisor.ts` (reachability).

**The wire.** A Windows named pipe carrying newline-delimited JSON-RPC 2.0. The default pipe name is
per user, derived from the user token (`core/src/config/pipe-endpoint.ts`), so two accounts on one
machine never collide. `DaemonClient` opens one connection per request. A connection whose first
request is `terminal.subscribe` becomes a long-lived **events socket**, and the daemon pushes
`terminal.output`, `terminal.exit`, `terminal.grid`, `terminal.cwd`, `terminal.command` and
`terminal.attention` notifications down it. A failure can carry a structured `error.data` payload, so the cause of a
failure crosses the wire as data rather than as a message string that has to be parsed
([Failure notices and diagnostics](#failure-notices-and-diagnostics)). Changing a method means
changing `ipc-contract`, both ends and the contract tests together. The shared package is what stops
a daemon build and a UI build drifting apart silently.

```mermaid
sequenceDiagram
  participant R as Renderer
  participant P as Preload
  participant M as UI main
  participant D as Daemon
  participant DB as SQLite
  R->>P: window.throng.workspace.save(layout)
  P->>M: ipcRenderer.invoke
  M->>D: {"method":"workspace.save"} + newline
  D->>DB: WorkspaceRepository.save
  D-->>M: {"result":...}
  M-->>R: resolved promise
  Note over D,M: separately, one subscribed events socket
  D-)M: terminal.output notification
  M-)R: webContents.send to the windows showing that terminal
```

**Persistence.** The store is `throng.db` under the instance's data folder (see
[environment.md](environment.md) for overrides). The migration runner applies every migration above
SQLite's `user_version`. Every migration is idempotent. Every additive column is also registered in
`schema-guard.ts`, which repairs a database left half-migrated by an intermediate build, so a store
never reports "up to date" and then fails every write with `no such column`. The daemon logs any
repair it makes. Statements run on the daemon's only thread, so the store uses SQLite's write-ahead log
with `synchronous = NORMAL`: a commit appends to the log and returns without waiting for the disk, and
only a checkpoint flushes. In the default rollback journal every commit flushed several files, and while
the disk was busy every other daemon call waited behind it.

**A slow answer.** A daemon call that runs past its budget is sent once more by main when it is safe to
repeat (`RETRY_SAFE_METHODS` in `@throng/ipc-contract`: reads, and writes that set a value, but no reorder), and
the renderer shows a spinner while it waits (`common/pending-action.tsx`), over the action's row, or over the list
for a reorder or a create. Both
processes log an `event loop was blocked for N s` line whenever their own loop was held up for a second
or more.

**Layout persistence.** The renderer's `workspace-store.tsx` writes the window and panel layout back
through `workspace.save` as the user works, on a **400 ms debounce**. It flushes the pending write on
every ordinary exit: closing a window, quitting, signing out or restarting. **This is a known and
accepted limit:** a termination the application cannot intercept (`SIGKILL`, *End task* in Task
Manager, a power loss) can lose **up to the last 400 ms** of layout changes. That is a deliberate
trade, not a defect. Dragging a panel emits a continuous stream of layout changes, and writing each
one straight through would turn a single drag into hundreds of disk writes. The debounce coalesces
them. Removing it to close a 400 ms window that only an uncatchable kill can open would cost every
user constant write churn for as long as they arrange panels, so the debounce must not be lowered or
removed. Every exit path the OS lets the app observe already drains the pending write before the
process goes.

Binds: [III. Detached, Tagged & Persistent Terminals](../.specify/memory/constitution.md#iii-detached-tagged--persistent-terminals),
[I. Project-First Context Isolation](../.specify/memory/constitution.md#i-project-first-context-isolation),
[IX. Dependency Injection & Composition Root](../.specify/memory/constitution.md#ix-dependency-injection--composition-root),
and the migration rules in
[Technology & Architecture Constraints](../.specify/memory/constitution.md#technology--architecture-constraints).

## Terminals and the PTY agent

Real installed shells, running inline as Terminal panels on PTYs owned by the daemon, so they
survive a UI restart and reattach with their scrollback.

**Code.**

- Daemon: `terminal-service.ts` (lifecycle, attach and detach, write, resize, kill, cwd and command
  observation), `terminal-events.ts` (the notification fan-out), `terminal-lock-manager.ts` (a
  reference-counted lock on the project root while a terminal runs in it), `reap-orphans.ts`, and
  the agent: `pty-agent-host.ts`, `pty-agent-entry.ts`, `pty-agent-protocol.ts`,
  `pty-agent-liveness.ts`, `pty-agent-childpids.ts` and `pty-agent-log.ts`.
- Platform: `platform-windows/src/node-pty-host.ts` (node-pty over ConPTY),
  `windows-shell-detection.ts`, `windows-elevation.ts`, `windows-de-elevated-launcher.ts`,
  `windows-process-cwd.ts`, `windows-directory-lock.ts`, `process-tree.ts` and
  `spawn-env-windows.ts`.
- Main: `terminal-ipc.ts`, `terminal-reconnect.ts`, `attach-serializer.ts`,
  `shell-detection-service.ts`.
- Renderer: `renderer/terminal/`, xterm.js 6 with the fit and search add-ons.

**Resuming Claude Code.** When command observation sees Claude Code in the foreground, the daemon's
`claude-session-resolver.ts` (behind core's `IClaudeSessionResolver` port) reads Claude Code's own
per-process record, `sessions/<pid>.json` under `CLAUDE_CONFIG_DIR` (default `~/.claude`), for its
session id. It checks the record against the process — the pid, then its start time from
`/proc/<pid>/stat` on Linux or the record's own start time against the process table's on Windows — and
recovers the original arguments (a NUL-split `/proc/<pid>/cmdline`, or the Windows command line split
by core's `splitWindowsCommandLine`). With Claude Code's background sessions, a resumed session forks
into a new one that a background process outside the panel's tree runs: the panel's record then names
that job in `parkedJobId`, and the resolver takes the session id from the `kind: "bg"` record whose
`jobId` matches, so the panel resumes the conversation's current session rather than forking the old
one again. A parked job with no record keeps the panel's own id. Resuming a session that a background
job is already running turns the panel's process into `claude attach <job>`, which writes no record.
That agent view moves between the session list and any session without a reliable change to its
command line (`attach <job>` or `agents`), so the resolver reads the terminal title first: Claude Code
sets it to the open session's name (and blanks it now and then, so the daemon hands over the last
non-empty title), matched against the background records' `name`, `jobId` (a new
session's name until Claude Code names it) and `formerNames`. On the list itself (title `claude agents`)
it reports `agent-list`, and the panel remembers the plain command, so a restart returns the user to
wherever they last were. With no usable title, an attached view falls back to its job's record. The
resume command keeps only the executable. A session nothing has been said in yet (a fresh `claude`, or
`claude --resume` left on its picker) has no transcript under `projects/`, so resuming it would fail:
the resolver checks the transcript file exists, without opening it, and otherwise reports
`no-conversation`, which keeps the plain command. Core's `claudeResumeCommand` then builds `claude --resume <id>`
with the user's other flags kept, and the command notification carries it as `memoryCommand` beside the
plain command. The renderer stores it only for a panel that remembers its last running command. The read
is time-bounded and never touches the terminal; a miss is a debug line in `daemon.log`, never a notice.
- Core: `core/src/terminal/`, the flavour-agnostic terminal state and the terminal panel type.

**Two PTY hosts.** node-pty loads in the daemon (and the agent), never in Electron. The daemon holds
two `IPtyHost`s and chooses one per terminal:

- the **local host**, a `NodePtyHost` at the daemon's own integrity (elevated when the app was
  launched elevated), used for run-as-administrator terminals; and
- the **agent host**, a `PtyAgentHost` proxy for terminals that must run at the user's own, medium,
  integrity while the daemon is elevated. A medium-integrity child cannot attach to a ConPTY the
  elevated daemon owns, so those terminals are hosted by a separate agent process that creates its
  own ConPTY.

The daemon launches the agent at startup, de-elevated through `WindowsDeElevatedLauncher` when the
daemon is elevated and as a plain child otherwise. The agent owns a private named pipe
(`throng.ptyagent.<pid>.<id>`), and the daemon connects down to it. They speak a line-JSON protocol
(`start`, `write`, `resize`, `end`, `forceEnd`, `childpids`, `childprocs` one way; `ready`, `started`,
`data`, `exit`, `error`, `ended`, `forceEnded` the other), and each terminal is keyed by an integer the daemon assigns. The agent's
first frame names the daemon's pid, so the agent can end its terminals and exit if the daemon dies
without closing the pipe.

```mermaid
flowchart LR
  TS["TerminalService"] -->|"run as admin,<br/>or daemon not elevated"| LH["NodePtyHost<br/>(in daemon)"]
  TS -->|"daemon elevated,<br/>terminal not admin"| AH["PtyAgentHost<br/>(proxy)"]
  AH <-->|"throng.ptyagent pipe"| AG["PTY agent process<br/>NodePtyHost"]
  LH --> C1["ConPTY + shell"]
  AG --> C2["ConPTY + shell"]
  TS -->|"TerminalEvents"| EV["events sockets → UI main → windows showing it"]
```

**Process hygiene.** Every way a terminal can end must release everything it created, including the
per-terminal `conhost.exe`: the user closes it, it is killed, its panel is destroyed, its project is
deleted, the app closes with "end all", the shell exits by itself, or the daemon shuts down. Ending a
terminal deliberately leaves its panel in place, empty and ready to reuse. An unexpected exit shows
the shell's output and exit code. A new daemon reaps de-elevation agents, headless conhosts and
directory-lock holders whose parent has already died.

**Closing always ends.** Every step of closing throng has a time limit. The app asks the daemon to end each project's
terminals and waits long enough for a forced end; once one request goes unanswered, it still sends the rest but waits
2 s for each. A step still running after 20 s is abandoned, and the steps after it run. Once everything is saved, the
app ends its own process if its windows have not closed within 10 s. The log names each step and any that was
abandoned (`app-close: …`).

**Ending without stopping the daemon.** One event loop serves every terminal, so nothing on it waits
for the OS. `IPtyHost.end(handle, timeoutMs)` resolves once the exit has been observed and rejects
with the reason when the end is refused or takes longer than `TERMINAL_END_TIMEOUT_MS` (5 s). While
an end is in flight the session is *ending*: never reattached, never probed for busy. A failed end
leaves an ordinary running terminal that reattaches on the next load. Daemon shutdown, app-close
Terminate all, project deletion and a superseded end do not leave it running: they escalate with
`forceEnd`, which ends the shell's whole tree and its console host by individual pid and logs
anything that survives. `terminal.killAll` resolves with `{killed, failed}` once every end has
settled. The host kills shells **one at a time**, each once node-pty has seen the previous one exit:
node-pty 1.1.0 keeps its terminals in one unlocked native list, and two shells dying together crash
the process hosting it (#465). The root lock, the cwd read and every process-table read are asynchronous too, and every
process the host starts (`taskkill`, the attached-process helper, PowerShell) is started on a worker
thread (`off-loop-exec.ts`): starting a process is synchronous on Windows, and on the daemon's loop
each start held every terminal's input and output. An ESLint rule fails the build on
`execSync`, `execFileSync`, `spawnSync` or `Atomics.wait` in the daemon or platform sources. The two
startup-only exceptions, the orphan reaper and the elevation probe, are marked at the call.

**A terminal's name comes from a template.** `core/terminal/title-template.ts` parses and validates the
[terminal title template](preferences.md#terminal-title-templates), and `core/workspace/panel-title.ts`
renders it, shortening long commands and paths (`path-shorten.ts`). The values come from two channels
that the renderer joins in `title-context.ts`: the daemon's once-a-second command observation
(`terminal.command`, with the program's architecture and when its reading began) and the window title
the program sets through its own output. A title that is the shell's own, or the one its prompt
showed, is never presented as the program's.

**Attention marks.** A panel that needs the user carries a mark, and the work is split along the process
boundary so no layer knows more than it has to.

- *Recognising a signal* is the daemon's, because only it sees a terminal's output while no window is
  attached. `daemon/src/terminal-attention.ts` runs the scanner in `core/terminal/attention-scan.ts`
  (bell, desktop-notification and progress sequences, split-chunk safe) beside the exit and
  command-finished observations, gates each signal on the producer configuration main pushes down
  (`terminal.attentionConfig`, built from the [Terminal › Attention settings](preferences.md#terminal)),
  rate-limits it per panel and signal, and publishes `terminal.attention`.
- *Remembering one* is the daemon's too. A bounded in-memory ledger keeps what arrived while no events
  socket was attached; main reads it (`terminal.attentionLedger`) when it reconnects and replaces it with
  its own state (`terminal.attentionSync`), so a mark raised while throng was closed is still there when
  it opens. The ledger holds terminal marks only. A panel the user flags by hand from its menu is a
  second producer; its flag is stored in SQLite (`attention_flag`, through `attention.flagSet` /
  `flagClear`), so it outlives the daemon and works for every panel type. Main reads it back with
  `attention.flagList` on every connect.
- *Deciding what a mark is* is main's. `main/attention-service.ts` owns the mark model from
  `core/attention/`: at most one mark per panel, merged and sticky when Failed, cleared once the panel
  has held keyboard focus, in a focused window, for the
  [clear delay](preferences.md#notifications). Main also sends the daemon the set of attended panels
  (`terminal.attentionFocus`), and the daemon writes `CSI I` / `CSI O` to every program that turned on
  focus reporting (DEC 1004) as its panel enters or leaves that set — the view cannot, because a tab or
  project switch unmounts it. Windows report which panels they host and which has focus; main
  broadcasts the full set to every window, so each draws its own holders (panel header, tab chip, project
  row, minimised category) from the same marks.
- *Announcing one* goes through two core ports, `ISystemNotifier` and `ITaskbarBadge`, each with a no-op
  and an Electron adapter in `main/`, chosen by the [notification settings](preferences.md#notifications). An
  ordinary notice whose type is also sent to the OS reaches the same notifier through main's
  `NoticeOs`, which shows it only while no throng window is focused. An
  in-app toast is raised in a renderer, where notices live; the taskbar badge image is drawn in a
  renderer too, because the colour must come from the theme.

```mermaid
flowchart LR
  PTY["Shell output,<br/>exit, command end"] --> SC["Daemon<br/>attention scanner + ledger"]
  SC -->|"terminal.attention"| AS["UI main<br/>AttentionService + mark model"]
  AS -->|"attention:changed"| R["Every window<br/>marks on holders"]
  AS --> T["Toast in one window"]
  AS --> N["ISystemNotifier"]
  AS --> B["ITaskbarBadge"]
  R -->|"focus report"| AS
  AS -->|"attentionConfig"| SC
```

**The keyboard belongs to the terminal.** A chord throng consumes never reaches the shell, so which
keys may be bound in a terminal scope is decided by the constitution's reserved and shadowable tiers.
[key-bindings.md](key-bindings.md) documents them from the user's side.

Binds: [III. Detached, Tagged & Persistent Terminals](../.specify/memory/constitution.md#iii-detached-tagged--persistent-terminals),
[IV. Native Terminal Support & Auto-Detection](../.specify/memory/constitution.md#iv-native-terminal-support--auto-detection),
[II. Platform-Abstracted Core](../.specify/memory/constitution.md#ii-platform-abstracted-core-os-agnostic).

## Renderer, workspace and focus

The React 19 renderer, built by Vite with no CSS framework, draws the docking workspace. It holds
no privileged capability of its own.

**Code.** `packages/ui/src/renderer/`: `app.tsx` and `subworkspace-app.tsx` (the main and
sub-workspace window roots), `workspace/` (tab groups, the split tree, panel bodies, drag, menus,
focus), `panes/` (the side panes and their collapse rails), `sidebar/`, `title-bar/`, `statusbar/`,
`panel-type/`, `keybindings/scope.ts`, `theme/`, `common/` (icons, notifications, focus trap,
viewport clamping) and `state/` (the stores and the `*-client.ts` wrappers over the bridge). The
layout model and its operations are pure, in `core/src/workspace/` (`model.ts`, `operations.ts`,
`invariants.ts`, `focus-move.ts`, `unload.ts`, `sub-workspace.ts`) and `core/src/panel-type/`.

**The docking model.**

```mermaid
flowchart TB
  W["Main window"] --> SP["Projects pane<br/>(Projects + Sub-workspaces)"]
  W --> WP["Workspace pane<br/>(active project)"]
  W --> FP["File Explorer pane"]
  WP --> T1["Tab"] --> ST["Split tree"] --> P1["Panel: terminal"]
  ST --> P2["Panel: editor"]
  ST --> P3["Panel: preview / Find in Files"]
  WP -. "tear off a tab or panel" .-> SW["Sub-workspace window<br/>(may mix projects)"]
```

- **Loading never holds the window.** A tab's terminals, editors and previews mount one per frame, the panel in
  use first (`workspace/mount-turns.ts`); a long Markdown preview is prepared and laid out in pieces, unseen until
  it is whole. Each part reports to `state/project-load-store.ts` as it starts and finishes, which draws the
  progress bar on the project's row once a load passes 250 ms.
- **Panes** sit at the top level: the Projects pane, the Workspace pane and the File Explorer pane.
  The two side panes collapse and expand.
- **Tabs** live only in the Workspace pane. Each tab is a split tree of panels.
- **Panels** are typed through the panel-type registry (`core/src/panel-type/default-registry.ts`):
  terminal, editor, Find in Files and preview. The last two are created only by their own commands
  and never appear in the type picker. A panel reattaches only to its original project.
- **Sub-workspaces** are torn-off tabs or panels in their own OS windows. They form one focus and
  raise group with the main window, and closing the main window closes them all. Their contents and
  bounds persist through the daemon (`subworkspace.*`, `workspace.persistSubWorkspaces`).

**State.** Each window's stores (`workspace-store.tsx`, `projects-store.tsx`,
`subworkspaces-store.tsx`) talk to the daemon through the bridge, and the daemon is the source of
truth for layouts and projects. **Unload** closes a project's tabs and panels but keeps its saved
layout, either keeping its terminals to reattach later or ending them (`core/src/workspace/unload.ts`).

**Focus.** The active panel is a model value, and DOM focus follows it. Every panel type registers a
focus callback in `workspace/panel-focus.ts`. A focus requested before the panel has mounted is
parked and honoured when it registers, so switching project lands the caret in the right panel.
Moving focus between panels, side panes and notices is a command, not a click
([key-bindings.md](key-bindings.md)). throng closes menus on blur, so anything that steals window
focus affects every other surface.

Binds: [XI. Dockable Workspace: Panes, Tabs & Panels](../.specify/memory/constitution.md#xi-dockable-workspace-panes-tabs--panels),
[VI. Simple, Modern, Discoverable UX](../.specify/memory/constitution.md#vi-simple-modern-discoverable-ux)
(themeable icon controls, a menu item for every panel action),
[I. Project-First Context Isolation](../.specify/memory/constitution.md#i-project-first-context-isolation).

## Editor and documents

CodeMirror 6 editor panels over a document model with a single authority. One file open in several
panels, in any number of windows, is one document.

**Code.**

- Renderer: `renderer/editor/`, including `document-replica.ts`, `editor-views.ts`,
  `editor-state.ts`, the language loaders and picker, save and dirty-close handling, and the
  external-change notices.
- Main: `document-authority.ts`, `editor-coordinator.ts`, `editor-service.ts` (disk reads and
  writes, encoding and line endings), `editor-recovery.ts` and `editor-ipc.ts`.
- Core: `core/src/editor/` (`document.ts`, `document-sync.ts`, `effective-indent.ts`,
  `language-detect.ts`, `languages.ts`, `undo-persistence.ts`).
- Daemon: `document-service.ts` stores per-document state, such as a manual language override,
  keyed by file, through `DocumentStateRepository`.

**One authority.** UI main owns each open document's text, version and undo history in a
`DocumentAuthority`. Every `EditorView` in every window is a derived replica. A replica shows the
user's keystroke at once and sends the change to main. Main orders every change and **rebases** one
made against a superseded version rather than rejecting it, then broadcasts the canonical stream,
which every replica applies. The content, dirty state, undo and redo history, effective language and
effective indentation are shared. Only the cursor, selection, scroll and per-panel zoom differ
between views. Save All, crash recovery and the cross-window mirror all read from the authority, with
no round trip to a renderer.

```mermaid
flowchart LR
  V1["EditorView replica<br/>(window A)"] -->|"change @ version n"| AU["DocumentAuthority<br/>(UI main)"]
  V2["EditorView replica<br/>(window B)"] -->|"change @ version n"| AU
  AU -->|"ordered canonical stream<br/>(stale changes rebased)"| V1
  AU -->|"ordered canonical stream"| V2
  AU --> DISK["editor-service<br/>disk read/write"]
  AU --> REC["editor-recovery<br/>(400 ms debounced snapshot)"]
```

**Encodings and line endings.** One function, `detectTextFormat` in `core/src/editor/text-fidelity.ts`,
decides how every file throng reads is decoded: by BOM (UTF-8, UTF-16 LE/BE; UTF-32 refused), then
BOM-less UTF-16 by its zero pattern, then binary by a NUL scan, then UTF-8, and the fallback code page
(`editor.fallbackEncoding`, Windows-1252 unless set; Windows-1252 again for a byte it leaves undefined) for
anything else. The nine single-byte Windows code pages are codecs derived from the platform decoder, and
bytes alone never choose between them. The editor, Find in Files, its replace commit, the preview and the task toggle all read
through it, and every write goes back in the file's own encoding and BOM state. `encode` refuses a
character the encoding cannot hold rather than substituting one, so nothing is written. The document's
**line format** — its dominant line ending and any mixed per-line endings — is authority state beside
the text: a conversion is one undo entry that changes only the format, every edit maps the per-line
record so each line keeps its own ending (`core/src/editor/line-ending-map.ts`), and a save writes the
authority's format, never a renderer's. The **encoding** is authority state too: Change Encoding is an
undo entry that changes only the encoding and writes nothing until a save. A chosen encoding lives on
the open document only, so the coordinator tells the user so: a Reopen with Encoding, or a UTF-8 read that
`misreadSuspect` (`core/src/editor/misread-hint.ts`) says looks like the fallback read as UTF-8, or a
code-page read that `looksMisreadAs` or jschardet (`ui/src/main/code-page-guess.ts`, main only, so the
renderer never ships it) says may be another code page, sets the document's **read notice**, relayed to every
view and cleared by a save in another encoding or a dismiss. A byte a code page leaves undefined decodes to the
private-use placeholder U+F700 + byte and encodes back to that byte, so a code page reads every file and still
round-trips it exactly; the guess blanks such bytes before jschardet sees them.

**Recovery.** In-progress edits and their undo history are snapshotted on a 400 ms debounce and
restored after an abnormal exit. A file that moves, is deleted or changes on disk under an open
editor raises a notice rather than silently diverging.

Binds: [XI. Dockable Workspace: Panes, Tabs & Panels](../.specify/memory/constitution.md#xi-dockable-workspace-panes-tabs--panels)
(one document, one state),
[V. Test-First Quality Discipline](../.specify/memory/constitution.md#v-test-first-quality-discipline-non-negotiable).

## Explorer and file operations

The live, project-scoped file tree, and every filesystem operation the app performs: rename, move,
copy, delete to the Recycle Bin, and undo.

**Code.**

- Core: `core/src/explorer/` (tree nodes, expansion, drag payloads, naming, exclusion, path rules),
  `core/src/fs/path-id.ts` and `core/src/fileop-undo/undo-stack.ts`.
- Main: `files-service.ts`, `files-ipc.ts`, `node-file-system.ts` (the `IFileSystem` binding,
  with the Recycle Bin), `node-file-watcher.ts`, `shared-file-watcher.ts` (one watch per folder,
  shared by the tree, the file index, editors and previews, leaving out only folders every reader ignores;
  `project-watch-exclusion.ts` says which those are for the tree and Find in Files), `explorer-watcher.ts`,
  which keeps the watch of every loaded project, so switching back reads nothing again. Projects not on screen
  share half of the system's limit on watched folders, where it has one; past that they are read again on return.
  `directory-tree-watch.ts` watches a tree folder by folder in slices of 10 ms (`core/src/work/run-in-slices.ts`),
  `undo-service.ts` (the Windows Recycle Bin restore is `packages/platform-windows/src/recycle-bin-restore.ts`, behind `ITrashRestore`) and `in-app-moves.ts`; `file-clipboard.ts`, `transfer-service.ts` and
  `transfer-ipc.ts` for the clipboard and pastes.
- Renderer: `renderer/explorer/`, with the tree on react-arborist, its drags driven by mouse events through a react-dnd backend of throng's own (`tree-pointer-backend.ts`).
- Daemon and persistence: the per-project undo and redo stack is stored through `fileopUndo.*` and
  `FileOpUndoRepository`, so an undo survives a restart.

All filesystem work happens in UI main, not in the renderer (sandboxed) and not in the daemon
(which walks no files). A project's root is **exclusive**: no two projects share a root or nest
inside each other, so every file belongs to exactly one project. Paths arrive with mixed separators
and are normalised before any comparison or map key (`path-id.ts`).

The File Explorer clipboard is the application's, not a tree's: main holds one, by absolute path,
pushes it to every window, and follows in-app moves and deletes. Every paste and drag runs as a job
in main's transfer engine, one at a time inside the same queue and move bracket as every other file
operation: sources may come from any project's root, the target is always inside the active one, a
name clash is a question to the window that started the job, and the job's journal is what Cancel
rolls back and what the undo entry is built from. A move between projects is one undo entry held in
both projects' stacks.

Every in-app move, whatever its route, ends in `in-app-moves.ts`. Open windows follow it for every
panel they hold, shown or not. Then the daemon's `workspace.followMoves` rewrites every layout no
window holds: unloaded and inactive projects, and closed sub-workspaces. It does this in one
transaction, so no window's save can interleave with it. Sub-workspace records are written one at a
time (`workspace.saveSubWorkspace`), never as a whole set, so no writer can put back a stale copy of
another's record.

Binds: [I. Project-First Context Isolation](../.specify/memory/constitution.md#i-project-first-context-isolation),
[II. Platform-Abstracted Core](../.specify/memory/constitution.md#ii-platform-abstracted-core-os-agnostic).

**Files crossing the OS boundary.** `IClipboard` carries file lists through one codec per OS, and the OS clipboard is the
authority on what Paste acts on. Inbound paste and drop run through the transfer engine as undoable entries. A tree drag leaving the window hands over to
Electron's file drag (`os-drag.ts`), which offers copy only.


## Search, Quick Open and links

The features that find and follow things across a project.

- **Quick Open** is seeded from a per-project file index owned by UI main
  (`project-file-index.ts`, `file-index-ipc.ts`). The walk, the diff and the exclusion matcher are
  pure, in core. Main keeps the index current in two ways. A watch report names every path its
  burst touched, so the index rescans those directories, walks a folder that appeared and forgets
  one that went, which costs work in proportion to the change. A report that cannot name everything
  (a re-armed watch, an overflowing burst) earns a trailing full reconcile, forced after a maximum
  wait so sustained churn cannot starve it.
- **Find in Files** is a panel type whose scan runs in UI main (`file-search-service.ts`,
  `file-search-ipc.ts`, `replace-commit-service.ts`). It reuses the index's walk and exclusions,
  the editor's binary detection and size limit, and the find bar's match semantics
  (`core/src/search/`), so a file search and an in-buffer search cannot disagree about what a
  match is.
- **Navigation history** is kept by `navigation-history-service.ts`, with its model in
  `core/src/navigation/`.
- **Links.** Detection, resolution, sanitising and the refused-scheme rules are pure, in
  `core/src/links/`. The platform answers only path spellings, executable extensions and refused
  URI schemes (see [Adding a platform port](#adding-a-platform-port)). Main resolves and opens a
  target (`file-link-resolver.ts`, `link-ipc.ts`, `external-url.ts`).

Binds: [II. Platform-Abstracted Core](../.specify/memory/constitution.md#ii-platform-abstracted-core-os-agnostic),
[VIII. SOLID, DRY & YAGNI](../.specify/memory/constitution.md#viii-solid-dry--yagni-engineering-discipline).

## Preview

Rendered, read-only views of a file, such as Markdown. Each is either parented to an editor and
following its unsaved text, or standalone and reading from disk.

**Code.** Core: `core/src/preview/` (the provider contract and registry, the settle scheduler, path
resolution, the request policy, the panel type). Main: `preview-service.ts` (the one authority for
open previews: at most one per file, parenting derived from the editor coordinator),
`preview-ipc.ts`, `preview-protocol.ts` and `preview-purge.ts`. Renderer: `renderer/preview/`.

A preview holds no buffer, dirty state or undo of its own. A parented preview reads from the
editor's authority. A standalone preview reads through `EditorService` and never counts the file as
open. Images and binary sources load over the privileged `throng-preview:` protocol. Its URLs name
only a preview panel id, never a folder, and containment is checked twice: once on the path's
spelling, and again on the realpath'd file and root, so a symlink or junction cannot reach outside
the project.

Each image a page loads over that protocol is also recorded against its preview
(`preview-asset-watch.ts`): main watches the image's folder, and when the file's modified time or size
changes, or the file appears or goes, sends the preview a new `assetRevision`. The Markdown and HTML
bodies put that revision, plus the panel's Refresh count, on their image URLs, so the image is fetched
again while the document's text and the reader's place stay as they were.

**Wikilinks and embeds** are resolved by main in one batch per render (`resolveWikiTargets`): each
target's candidates, from the document's folder then the project root, come from core's
`wikiCandidates`, and the first that exists wins. That one answer governs the link's click, hover text,
context menu and link target popup, and an `![[image.png]]` embed's source. A candidate that leaves the project is
never probed.

**Printing.** A provider whose descriptor declares `print` (`document` or `pages`) supplies `printable`
on its view; Markdown and Mermaid share `renderer/preview/print/printable.ts`, which clones the body,
opens every fold, strips throng's controls and writes a self-contained document in the fixed print
palette (`core/src/preview/print-palette.ts`). A panel that holds text prints through
`renderer/print/text-printable.ts` instead: the whole text, escaped, highlighted with the editor's own style in
the same palette; an editor reaches it through `renderer/editor/editor-print.ts`, and a future text panel joins
by supplying its text, title and syntax tree the same way. Main's `print-controller.ts` owns the one job: it loads
that document into a hidden host with JavaScript off (`electron-print-engine.ts`, behind core's
`IPrintEngine`), hands the modal Print Preview window (`print-preview-window.ts`) the `printToPDF` of it, which
the window draws one page at a time with PDF.js (`renderer/print-preview/print-pages.ts`), so stepping between
pages lays nothing out again. **Print** sends what the window shows: it draws every page at 300 dpi
(`print-pages.ts` `sheet()`), and the controller prints those images from a second host
(`printSheetHtml`) silently, with no margin, scale or page range of its own, so the paper is the preview.
**Save as PDF…** writes the very `printToPDF` the window drew its pages from, through the OS's Save dialog, then
tells the window that asked (`throng:print:saved`), whose `renderer/print/print-saved-notice.tsx` offers Open or a
reveal in the tree; Open goes back through main, which opens only a PDF it saved.
Settings persist in `print-settings.json`; the window re-reads the OS's printers every few seconds.

```mermaid
flowchart LR
  P["Preview body"] -->|printable| R["throng.print.open"]
  R --> C["print-controller"]
  C --> E["IPrintEngine: hidden host"]
  E -->|printToPDF| W["Print Preview window"]
  W -->|Print: the pages, drawn| C
  C -->|print the sheet, silent| E
```

### Adding a preview provider

A preview provider is two files and two registration lines. Nothing else in the codebase names a
provider, and a test holds it to that.

- **The descriptor**, `packages/core/src/preview/providers/<id>.ts`. Pure data, with no OS and no
  DOM: the provider's id and display name, the file extensions it claims, whether it is `text` (its
  previews can be parented to an editor) or `binary` (always standalone), and any settings of its
  own.
- **The view**, `packages/ui/src/renderer/preview/providers/<id>/`. The renderer half: how the
  provider turns its content into what the preview panel shows, including its own styles.
  - Its body loads lazily, on first use, so registering a provider pulls in none of its libraries
    **or its stylesheet**. A provider's document CSS lives in its own folder (for example
    `providers/markdown/markdown.css`) and is imported by its body module, not by the shared panel
    chrome (`preview/preview.css`), so it ships in the provider's own lazily loaded chunk.
  - A body may honour optional props the panel passes it:
    - `syncLine`: the source line to scroll to, for editor-to-preview scroll sync.
    - `onLinkTarget`: report the target of a hovered or keyboard-focused link, for the panel's link
      target popup (`common/link-target-popover.tsx`, the one editors and terminals use too).
    - `onTopLineChange`: report the top block's source line as the reader scrolls, for the editor
      half of two-way scroll sync.
    - `placePolicy`: where a followed link or a history step should land.
  - A body that honours two-way sync may also read `syncEcho` (the line is where the editor went,
    so record it and do not scroll), return `false` from `onTopLineChange` (the panel could not act
    yet, so report again on the next `syncLine`), and call `onTopLineRead` (give the panel a reader
    for its top block's line, used when an editor is adopted).
  - Every one of these props is optional, and a body that ignores them all still conforms. A
    provider with no source-line concept, no links, or no opinion on where to land simply never
    calls them, and its preview does not drive the editor.
- **Registration**, one line in each of two files:
  - `packages/core/src/preview/providers/index.ts`: add the descriptor to
    `SHIPPED_PREVIEW_PROVIDER_DESCRIPTORS`.
  - `packages/ui/src/renderer/preview/providers/index.ts`: add the view to `PREVIEW_PROVIDER_VIEWS`,
    keyed by the descriptor's id.

That is the whole surface. The preview panel and its menus, the editor's status bar and menus, File
Explorer's **Open In → Preview**, the preferences editor and layout persistence all pick up a new
provider without being edited.

Two tests enforce this:

- `packages/ui/tests/component/preview-provider-seam.test.ts` injects a throwaway text provider and
  a throwaway binary provider (`packages/ui/tests/fixtures/preview/test-providers.ts`, test-only;
  neither ships). It asserts, through the real components and builders, that every surface above
  handles them by kind. That includes drawing their controls disabled, not hidden, while a provider
  is turned off.
- `packages/ui/tests/unit/preview-surfaces-name-no-provider.test.ts` parses every source file and
  stylesheet under `packages/ui/src` and `packages/core/src` outside the provider folders. It works
  from the file tree, not a list of known surfaces, so a new file is covered without editing the
  guard. It fails the build on:
  - an import from `preview/providers/` other than the two registration indexes; or
  - any Markdown-specific token outside comments: a `'markdown'` or `'.md'` literal, a **regular
    expression** (matched on its pattern body, with delimiters and flags stripped, so `/\.md$/` is
    caught the same as the string `'.md'`), an identifier such as `markdownView`, or a CSS class.

  The few legitimate mentions (Markdown as an editor language, the `.md` file icon) are allowlisted
  in the test with a reason each, and an allowance that stops matching fails too. A surface
  special-cased to Markdown instead of reading the registry is caught before it merges.

Binds: [XI. Dockable Workspace: Panes, Tabs & Panels](../.specify/memory/constitution.md#xi-dockable-workspace-panes-tabs--panels),
[VIII. SOLID, DRY & YAGNI](../.specify/memory/constitution.md#viii-solid-dry--yagni-engineering-discipline).

## Configuration and shipped defaults

Settings, key bindings, themes and icon sets: typed models in core, human-editable JSON files on
disk, and visual editors for every key.

**Code.**

- Core: `core/src/config/`. The models (`settings.ts`, `keybindings.ts`, `theme.ts`,
  `icon-pack.ts`), their editor-metadata registries (`settings-metadata.ts`,
  `keybindings-metadata.ts`, `theme-metadata.ts`), the built-in themes (`default-themes/`), and
  `shipped-defaults.ts`.
- Main: `config-store.ts` (`FileConfigStore`), `config-watcher.ts` (hot reload),
  `config-write-ipc.ts`, `config-write-lock.ts`, `shipped-defaults-service.ts`, `settings-subscribers.ts`
  and `icon-pack-service.ts`.
- Renderer: `renderer/preferences/` (the Settings, Key Bindings, Themes and JSON tabs) and
  `renderer/config/config-store.tsx`.

**Flow.** The config root (`~/.throng`, or `~/.throng-dev` for a dev run) is read and written only
by UI main. Writes are atomic: a temp file, then a rename retried briefly while another process such
as a virus scanner holds the target. A write that touches several files is transactional and rolls
back as a whole. The watcher hot-reloads a file edited by hand and pushes the new values to every
window. A malformed file resolves to defaults and is left untouched, so the user can fix their edit.
The daemon reads the one value it needs (the command-observation interval) from `settings.json` at
startup. It corrects that value in memory but never writes the file, because two processes writing
one config file is how a config file gets truncated. Every key has a descriptor in its metadata
registry, so the preferences editors can show every setting, binding and theme token, and
completeness tests fail the build on a key without one. The reverse holds too:
`packages/core/tests/unit/no-inert-settings.test.ts` fails the build on a Settings descriptor that
nothing outside the configuration layer reads, resolving reads through the TypeScript type checker
so a setting read through an aliased section object still counts.

```mermaid
flowchart LR
  CORE["core/config<br/>models + metadata"] -->|"buildShippedDefaults()"| SD["ShippedDefaults record<br/>(immutable, versioned)"]
  SD --> SDS["ShippedDefaultsService<br/>(seed, upgrade, restore)"]
  SDS --> FCS["FileConfigStore<br/>(atomic writes)"]
  FCS <--> ROOT[("config root<br/>settings.json, keybindings.json,<br/>themes/, icon sets,<br/>defaults-state.json")]
  ROOT -->|"config-watcher"| M["UI main"] -->|"broadcast"| WIN["every window"]
```

**Shipped defaults.** The application ships an immutable, versioned record of its defaults (built-in
themes, settings, key bindings), generated from the application's own definitions
(`buildShippedDefaults()` in core) and distributed with the build. Every restore-to-default reads
from it:

- A first run seeds the config from it, without overwriting any file already present.
- An upgrade only *adds*: it adds newly shipped themes and fills in newly added theme properties. It
  never overwrites a value the user already has.
- A version marker, `defaults-state.json` in the config root, records which defaults have been
  applied.
- Adopting new shipped *values* on an existing theme is a deliberate choice, made with the theme
  editor's restore controls (**Restore All Themes to Default**, or restoring or recreating a single
  built-in theme).
- Every restore is atomic as a whole: if a theme file cannot be written, nothing changes.

`npm run generate:defaults` also writes the record to `packages/ui/dist/main/shipped-defaults.json`
for inspection. The running app uses the in-process record, and a contract test keeps the two
equal. What each preference means is documented in [preferences.md](preferences.md), and each
binding in [key-bindings.md](key-bindings.md).

Binds: [X. Externalised Configuration](../.specify/memory/constitution.md#x-externalised-configuration),
[VI. Simple, Modern, Discoverable UX](../.specify/memory/constitution.md#vi-simple-modern-discoverable-ux),
[IV. Native Terminal Support & Auto-Detection](../.specify/memory/constitution.md#iv-native-terminal-support--auto-detection)
(the keyboard tiers).

## Failure notices and diagnostics

How a failure deep in the stack reaches the user: as a reason with its own wording, not as whatever
string was thrown.

**Code.** Core: `core/src/failure/cause.ts` (the cause model) and `daemon-state.ts` (daemon
reachability); `core/src/notice/` (display modes, subjects, grouping, affected panels, severity, log
records); `core/src/diagnostics/` (log format, levels, rotation and retention, the caught-error helpers). Main: `diagnostics.ts`,
`notice-log.ts`, `open-logs.ts`, `renderer-debug-log.ts`. Renderer: `common/notification.tsx`,
`notice-suppression.ts`, `notice-text.ts`, `panel-failure-banner.tsx`, and
`workspace/panel-failure-notice.ts`. Platform: `node-file-log.ts` (the rotating file log and crash
reports) and `watch-child.ts`.

A **cause** is derived from an error. Its set of kinds is closed. It owns the wording and the
de-duplication key, and it lives in core because every process takes part: the daemon classifies,
main classifies and reports, and the renderer renders. Across the pipe, a cause travels in the
JSON-RPC error's `data` payload. An error that matches no kind keeps its original message exactly.
One condition raises one notice, owned by whatever owns the state. For example, a stopped daemon is
reported once, from the supervisor's state, not once for every call that failed. Panels that one
action defeated share a notice when their error is the same: the same cause, or with no cause, the
same message. A different error raises a notice of its own (`core/src/notice/grouping.ts`).

**Toasts and the Notifications panel.** Every notice is a toast in the window that raised it, timed by
one duration that pauses under the pointer or focus. A notice whose type is set to *Toast and keep in
panel* is also sent to main's `notification-store.ts`, which holds the panel's entries, their order, the
limit warning's state in `notifications.json` under the user data folder, written atomically. The
count the badges show is every entry not yet dismissed, derived from the entries rather than stored. A
notice that relates to a panel carries that panel as its origin: the toast and the entry name its project,
tab and panel, and activating either goes to it. `notifications-ipc.ts` serves it to every window and broadcasts each change, so a notice
kept in Preferences or a sub-workspace reaches the main window's panel. The ordering and limit rules
are core's `notice/notification-entries.ts`. A corrupt file is set aside and the store starts empty.

**The log.** Every process writes its own durable log into the one logs folder main opens from the
cog menu: `main.log`, `daemon.log`, and one session-named file per PTY agent and resource collector.
Main passes the folder down as `THRONG_LOG_DIR`; the de-elevated PTY agent, whose launch drops the
environment, gets it as an argument instead. The daemon's output from before its logger starts goes to
`daemon-startup.log`. A log rolls over at a size and the folder keeps the last few days throng ran,
under a total cap; a live file is never deleted (`core/src/diagnostics/rotation.ts`).

**Anonymised.** Every line passes core's anonymiser (`core/src/diagnostics/anonymise.ts`) inside the
file log's `emit`, and crash reports and the startup log pass it too. Known values — project roots and
names, the home, user data and install folders, the user and host names — become tokens, a project as
`<project:ID>` by its internal id; a pattern pass catches any other path or account. Tokens are keyed
hashes (`platform-node/src/machine-identity.ts`, HMAC with a per-install salt kept in the user data folder, never in the logs folder a user shares),
so the same value gives the same token in every process and every run. Main hands the salt to the
daemon and the collector as `THRONG_LOG_SALT`, and to the PTY agent as an argument.

**Nothing fails silently.** `console` is the logging seam in every process: main, the daemon, the agent
and the collector route it into their file, and main forwards the renderer's. A caught error goes
through `logCaught` (warn), `logExpected` (debug, with the reason it is expected) or `logFatal`
(`core/src/diagnostics/caught.ts`). Fatal sits above error and is written at every threshold: a
process, window or panel crash. Each panel body sits in an error boundary that renders the failure
banner and logs the crash. Every child process is passed to `watchChild`
(`platform-node/src/watch-child.ts`), so its parent records a failed start, an exit nobody asked for,
and the tail of its stderr. `packages/ui/tests/unit/failure-logging-guard.test.ts` fails the build on
a new silent catch or an unwatched process start.

Binds: [II. Platform-Abstracted Core](../.specify/memory/constitution.md#ii-platform-abstracted-core-os-agnostic),
[III. Detached, Tagged & Persistent Terminals](../.specify/memory/constitution.md#iii-detached-tagged--persistent-terminals)
(no silent exits),
[VI. Simple, Modern, Discoverable UX](../.specify/memory/constitution.md#vi-simple-modern-discoverable-ux),
[XIII. Every Failure Leaves a Trace](../.specify/memory/constitution.md#xiii-every-failure-leaves-a-trace).

## Build and packaging

**Build order** (`npm run build`): `tsc -b` over the project references in `packages/*`, then
`generate:defaults`, the Vite renderer build (`build:renderer` in `@throng/ui`), `stamp:build`,
`generate:version` and `generate:licenses`. `npm run typecheck` is `tsc -b` **plus** a separate pass
over `packages/ui/tsconfig.renderer.json`, because the project references do not cover the
renderer. The generators live in `scripts/`. Their output is regenerated, never edited by hand.

**`BUILD_ID`.** `scripts/stamp-build.mjs` writes `packages/daemon/dist/BUILD_ID` as a **content
hash** of every package the daemon loads. It is not a timestamp: an unchanged rebuild keeps the same
id and reuses the running daemon, so terminals survive, while a real code change retires it (see
[Process topology](#process-topology)).

**Packaging** (`npm run package`: build, `stage:runtime`, then electron-builder with
`electron-builder.yml`) produces an NSIS setup and an MSI — each installing per-user or for every
user of the machine — a portable build and an archive. The setup shadows two of electron-builder's
NSIS templates from `packaging/nsis/`, and the MSI's WiX project is rewritten by a
`msiProjectCreated` hook; both, and the one in-use helper they share, are described under
[releasing.md](releasing.md). Three decisions make the layout unusual:

- **`npmRebuild: false`.** The daemon's native modules (`better-sqlite3`, `node-pty`, `koffi`) are
  built for the **host-Node** ABI and loaded by a bundled `node.exe` that
  `scripts/stage-runtime.mjs` stages. They are never rebuilt for Electron.
- **`asar: false`.** A plain-Node child cannot `require` from inside an asar archive, and `.node`
  add-ons must be real files. The `packages/*` layout is kept under `resources/app`, so main still
  resolves the daemon's entry by relative path.
- **`publish: null`.** electron-builder never publishes. Publishing is a separate, gated job. How a
  release is cut is covered in [releasing.md](releasing.md).

CI (`.github/workflows/ci.yml`, `pipeline.yml`, `release.yml`) and the test layers are described in
[testing.md](testing.md#the-three-pipelines).

Binds: [Technology & Architecture Constraints](../.specify/memory/constitution.md#technology--architecture-constraints),
[Development Workflow & Quality Gates](../.specify/memory/constitution.md#development-workflow--quality-gates).
