[throng](../README.md) › [Docs](README.md) › Environment variables

# Environment variables

Every environment variable throng, its daemon, its build scripts and its test harness read, grouped
by who would set it. None is needed for ordinary use: an installed throng runs on its own defaults,
and everything a user would reasonably want to change is a [preference](preferences.md) instead.

A variable is read when the process starts, so set it before launching throng — for example
`$env:THRONG_CONFIG_ROOT = 'D:\throng-config'` in PowerShell, then start the app from that shell.

**Terminals never inherit them.** Every `THRONG_*` variable is removed from the environment of the
shells throng starts, so a terminal inside throng — and anything run from it, `npm start` included —
never picks up the identity of the throng that hosts it.

## Running the app

| Variable | What it controls | Default |
|---|---|---|
| `THRONG_WINDOW_WIDTH` / `THRONG_WINDOW_HEIGHT` | The main window's starting size, in pixels. | `1280` × `800` |
| `THRONG_PING_TIMEOUT_MS` | How long the app waits for the daemon to answer a health-check ping. | `2000` |
| `THRONG_ATTACH_TIMEOUT_MS` | How long the app waits for a terminal to attach — sized for launching an interactive shell. | `15000` |
| `THRONG_SHUTDOWN_DRAIN_TIMEOUT_MS` | On close, the longest the app waits for a window to confirm its pending writes are done, so an unresponsive window cannot hold the app open. | `5000` |
| `CLAUDE_CONFIG_DIR` | Where the daemon looks for Claude Code's per-process session records, to remember the resume command of a terminal running Claude Code. Claude Code's own variable; throng only reads it. | `~/.claude` |
| `THRONG_AGENT_CONNECT_TIMEOUT_MS` / `THRONG_AGENT_READY_TIMEOUT_MS` | How long an elevated daemon waits for its de-elevated terminal agent to connect, then to report ready. | `15000` / `15000` |

### Where an instance lives — development and testing only

Every copy of throng a user installs or extracts uses that user's one data folder; there is no
supported way to point an installed throng somewhere else. These overrides exist for development
and the test harnesses, which run isolated throngs beside an installed one — see
[running a dev build beside an installed throng](#running-a-dev-build-beside-an-installed-throng).

| Variable | What it controls | Default |
|---|---|---|
| `THRONG_CONFIG_ROOT` | The folder holding `settings.json`, `keybindings.json`, `themes\` and `icon-packs\` — see [where the files live](preferences.md#where-the-files-live). | `%USERPROFILE%\.throng` (dev run: `%USERPROFILE%\.throng-dev`) |
| `THRONG_DATABASE_PATH` | The SQLite database holding projects, layouts and sub-workspaces. | `%APPDATA%\throng\throng.db` (dev run: `%APPDATA%\throng-dev\throng.db`); on Linux, `~/.local/share/throng/throng.db` (dev run: `~/.local/share/throng-dev/throng.db`) |
| `THRONG_PIPE_NAME` | The instance's **namespace**: the named pipe the app and its daemon talk over, and the one-running-throng lock (`<pipe>.instance`). Two throngs on different pipes are fully independent. | `\\.\pipe\throng.<user>.<hash>.daemon` for every installed or extracted copy; `….daemon.dev` for a dev run |

`--user-data-dir=<folder>` (a command-line switch, not a variable) moves Electron's user-data folder —
window state, editor recovery, font cache and logs — and, with it, the default database. On its own it
does **not** start a second throng beside a running one: only a different `THRONG_PIPE_NAME` does.

### Settings passed to throng's own processes

The app hands these to the daemon and its terminal agent so that both follow the app's settings.
They are set by throng; each only mirrors a preference, so change the preference instead.

| Variable | Mirrors |
|---|---|
| `THRONG_LOG_LEVEL` | [`diagnostics.logLevel`](preferences.md#logging) |
| `THRONG_LOG_MAX_BYTES` | [`diagnostics.maxFileBytes`](preferences.md#logging) |
| `THRONG_LOG_KEEP_DAYS` | [`diagnostics.keepDays`](preferences.md#logging) |
| `THRONG_LOG_MAX_TOTAL_BYTES` | [`diagnostics.maxTotalBytes`](preferences.md#logging) |
| `THRONG_LOG_MAX_KB`, `THRONG_LOG_MAX_TOTAL_MB` | The same two limits in KB and MB, as v1.0.0-beta1 passed them. Still read, converted, where the byte variables are unset, so a daemon left running across an upgrade still hands a newer terminal agent its limits. Nothing sets them now. |
| `THRONG_LOG_DIR` | The [log folder](preferences.md#logging). A daemon started by hand without it logs nothing; the terminal agent falls back to `%TEMP%`. |
| `FORCE_HYPERLINK` | Set to `1` in each new terminal by [`terminals.advertiseHyperlinks`](preferences.md#terminal), unless the environment already carries it. |

### Set internally, never by you

| Variable | What it is |
|---|---|
| `THRONG_LOCK_DIR` | Tells the helper process that holds a project's root folder open which folder to hold. |
| `THRONG_RESTORE_TARGET` | The original path of a file being restored from the Recycle Bin by an undo. |
| `THRONG_START_DIR` | The start folder handed to a shell whose launcher cannot start in it directly (Git Bash); the shell moves there and unsets it. |
| `THRONG_LOG_SALT` | The per-install key the app hands the daemon and the collector, so every process gives the same value the same token in the anonymised [diagnostic log](preferences.md#logging). Kept in `anon-salt` in the user data folder, outside the log folder, and created on first run. |
| `THRONG_VERSION` | The product version the app hands the daemon it starts, recorded in the daemon's crash report; `unknown` for a daemon started by hand. |
| `PORTABLE_EXECUTABLE_DIR` / `PORTABLE_EXECUTABLE_FILE` | Set by the portable build's launcher. throng reads them only to name the portable copy by where the user put it, rather than its temporary unpack folder; the portable build shares the user's pipe like every other copy. |

## Running a dev build beside an installed throng

An **unpackaged** run (`npm start`, `npm run start:ui`) is a *dev instance*: it keeps its own data and
never touches the installed app's. Nothing to configure — the app decides from whether it is
packaged.

| | Installed (packaged) | Dev (`npm start`) |
|---|---|---|
| User data — window state, editor recovery, font cache, logs | `%APPDATA%\throng` | `%APPDATA%\throng-dev` |
| Config — settings, key bindings, themes, icon sets | `%USERPROFILE%\.throng` | `%USERPROFILE%\.throng-dev` |
| Database | `%APPDATA%\throng\throng.db` | `%APPDATA%\throng-dev\throng.db` |
| Daemon pipe | `\\.\pipe\throng.<user>.<hash>.daemon` | …`.daemon.dev` |

The separate pipe is the load-bearing one: an instance that finds a daemon running a *different*
build **retires it**, ending every terminal that daemon owns — so a shared pipe would mean a rebuild
destroys the terminals in the throng you are working in. Distinct pipes also give each instance its
own one-running-throng lock, so both can run at once — a dev instance is never counted against the
installed one. The overrides above (`THRONG_CONFIG_ROOT`,
`THRONG_DATABASE_PATH`, `THRONG_PIPE_NAME`, `--user-data-dir`) still win in both modes, and a dev
launch prints the three locations it resolved.

## Development

| Variable | What it controls | Default |
|---|---|---|
| `THRONG_HOTRELOAD_DEBOUNCE_MS` | How long the config watcher waits after a file changes before reloading it. Tests tighten it. | `150` |
| `THRONG_AUTOSAVE_DEBOUNCE_MS` | The layout autosave debounce. For one test only; real runs use 400 ms. | unset (400 ms) |
| `THRONG_ATTACH_DELAY_MS` | Delays a terminal's cold-start attach, to exercise the "still starting" retry. | `0` |
| `THRONG_FORCE_PTY_AGENT` | `1` routes every terminal through the de-elevated agent, so its plumbing can be checked without elevation. | unset |
| `THRONG_FAKE_ELEVATED` | `1` makes the app report its daemon as elevated, enabling the **Run as administrator** checkbox and the ADMIN pill without a real elevated run. | unset |
| `THRONG_NO_ORPHAN_REAP` | `1` stops a starting daemon sweeping up orphaned agent, ConPTY and folder-lock processes. The E2E harness sets it. | unset (sweep on) |
| `THRONG_DEELEVATE_FORCE` | `1` makes `scripts/run-deelevated.ps1` take its de-elevation path from a shell that is not elevated. See [elevation](../.claude/skills/throng-testing/references/elevation.md). | unset |
| `INKSCAPE` | The Inkscape executable `scripts/build-app-icons.mjs` renders the app icons with. | `inkscape` |

## Testing

One line each. The detail — what each does, why it exists and how to use it — is in the
`throng-testing` skill's [test environment variables](../.claude/skills/throng-testing/references/environment-variables.md)
reference; the [testing guide](testing.md) is the overview. The harness also sets several of the
[app variables](#running-the-app) and [development variables](#development) above for every app it
launches.

| Variable | What it controls | Default |
|---|---|---|
| `THRONG_E2E_TIER` | `parallel` or `serial`: run one local tier alone. See [tiers and workers](../.claude/skills/throng-testing/references/tiers-and-workers.md). | both tiers |
| `THRONG_E2E_WORKERS` | Playwright worker count. See [tiers and workers](../.claude/skills/throng-testing/references/tiers-and-workers.md). | `6` (2 on an elevated runner, 1 on CI); `npm run test:e2e` picks cores − 2, between 2 and 6 |
| `THRONG_E2E_WARM` | `1` skips the Electron warm-up on CI. `npm run test:e2e` sets it for its second tier. | unset |
| `THRONG_E2E_RETRIES` | Retries per failing test; `0` shows raw first-attempt results. | `2` |
| `THRONG_GATE_E2E_GREP` | Narrows the E2E stage of `npm run gate` to a tag expression. | unset (the whole suite) |
| `THRONG_E2E_FAIL_FAST` | `1` stops each E2E tier at its first failing test and skips the next tier. `npm run gate` and every agent-started `pipeline.yml` run set it; the nightly does not. | unset |
| `THRONG_E2E_SHARD` | `i/N`: this runner takes its share of each tier's spec files, one of N. `pipeline.yml`'s E2E jobs set it. | unset (every file) |
| `THRONG_E2E_JSON_OUT` | Writes a JSON report to this path beside the list output; `npm run test:e2e` writes one per tier, as `<name>.parallel.json` and `<name>.serial.json`. See [measuring durations](../.claude/skills/throng-testing/references/measuring-durations.md). | unset |
| `THRONG_E2E_TRACE` | Records a Playwright trace, kept only for a failing test. A `pipeline.yml` dispatch with `trace` sets it. | unset |
| `THRONG_E2E_INCLUDE_ADMIN` | Opts the `@admin` specs back in; `npm run test:e2e:admin` sets it. See [elevation](../.claude/skills/throng-testing/references/elevation.md). | unset |
| `THRONG_E2E_INCLUDE_QUARANTINE` | Opts the `@quarantine` specs back in. See [quarantine](../.claude/skills/throng-testing/references/quarantine.md). | unset |
| `THRONG_E2E_IGNORE_ELEVATION_GUARD` | `1` runs the specs that normally skip on an elevated host. See [elevation](../.claude/skills/throng-testing/references/elevation.md). | unset |
| `THRONG_MEASURE_BUSY` | How many busy background terminals the [terminal load measurement](testing.md#where-a-performance-sla-is-measured) starts. | `1` |
| `THRONG_MEASURE_SAMPLE_MS` | How long it samples messages and CPU. | `30000` |
| `THRONG_MEASURE_ECHOES` | How many typed characters it times. | `200` |
| `THRONG_MEASURE_VISIBLE_BUSY` | `1` runs a fast printer in the visible terminal instead of timing typing. | unset |
| `THRONG_MEASURE_REPLAY` | `1` also times returning to a terminal that kept 10,000 lines. | unset |
| `THRONG_MEASURE_ASSERT_P95_MS` | Fails the measurement when the 95th-percentile typing echo is slower than this many milliseconds. `pipeline.yml`'s macOS typing-latency job sets `100`; the figures print either way. | unset |
| `THRONG_TEST_EXEC_PATH` | macOS: the path throng treats as its own when checking whether macOS moved it to a temporary read-only copy. The macOS package check sets a translocated path to prove throng then starts nothing; the refusal is logged instead of shown. | unset |
| `THRONG_E2E_STEP_MS` | Pauses between the steps of a spec that opts in, so a run can be watched. | `0` |
| `THRONG_E2E_LINK_PROMPT` | `off` skips the prompts before a link or file leaves throng: the external-link prompt (080 FR-063), whatever [Ask before opening external links](preferences.md#ask-before-opening-external-links) says, the Open in the OS prompt ([Ask before opening a file in the OS](preferences.md#ask-before-opening-a-file-in-the-os)) and the prompt for a location on another machine. It never skips the external-programs dialog, which has no bypass: a test gets past it by seeding settings. The E2E harness sets it for every app unless a spec asks for the prompts, so the link specs can count their opens. | unset |
| `THRONG_E2E_CLIPBOARD` | `memory` gives each app an in-memory clipboard; the harness sets it, and it also marks a run as a test run. See [global OS resources](../.claude/skills/throng-testing/references/global-os-resources.md). | unset |
| `THRONG_E2E_ATTENTION_OS` | `record` swaps the operating system notification and taskbar badge for recorders that append each effective call to a JSON-lines log, which Playwright cannot otherwise observe. Without it a test run uses no-ops, so no real notification is raised. | unset |
| `THRONG_E2E_ATTENTION_OS_LOG` | Where the recorders write; read only when `THRONG_E2E_ATTENTION_OS` is `record`. | `attention-os.jsonl` in the app's user data folder |
| `THRONG_E2E_FOREGROUND_HANDOFF` | `1` re-enables the terminal foreground hand-off, which a test run otherwise turns off; set by the one spec that covers it. | unset |
| `THRONG_TEST_SHELL_HISTORY` | `off` makes every shell a test run opens keep no history; the harness sets it. See [global OS resources](../.claude/skills/throng-testing/references/global-os-resources.md). | unset |
| `THRONG_E2E_TOAST_MS` | How long a toast stays, in milliseconds, overriding [`notifications.toastDurationMs`](preferences.md#notifications) in every window; the harness sets `10000`. | unset |
| `THRONG_E2E_TOAST_HOLD` | `off` stops the pointer holding a toast on screen (keyboard focus still does), so a click whose target a toast covers can land; the harness sets it. | unset |
| `THRONG_PREFS_SECTIONS_OPEN` | `1` makes Preferences sections start unfolded, as before 056 FR-016; the harness sets it. | unset |
| `THRONG_TEST_RUN_DIR` | The one scratch folder a test run and all its workers write into. See [temp files](../.claude/skills/throng-testing/references/temp-files.md). | created per run |
| `THRONG_TEST_RUN_OWNED_DIR` | Set by Playwright's global setup when it created the run folder, so teardown removes it. | set internally |
| `THRONG_TEST_PANEL_THROW` | Any value but `0` or `false` makes every typed panel body throw (an untyped panel never does), so each shows the failure banner and writes one `FATAL [panel]` record — the hand check for crash logging. Ignored by an installed build. | unset |
| `THRONG_NON_REFERENCE_HARDWARE` | Marks a machine whose timings are not representative, so wall-clock SLA ceilings are recorded rather than asserted. See [performance SLAs](../.claude/skills/throng-testing/references/performance-sla.md). | unset |
| `THRONG_NO_REENCODED_KEY_DELIVERY` | Declares the host cannot deliver CSI-u key sequences into a program, so those specs skip. | unset |
| `THRONG_CALIBRATE` | Which parts of the Resource Monitor's memory-estimate calibration spec run. Unset, it runs the gate: editors and previews at 1 and 10 MB and terminals filled to their scrollback limit, each within 10% of live heap, then the three benchmark runs, each ranking its panels at a Spearman ρ of at least 0.85 with each panel kind's share of the total within 5 points; shapes the estimates are known to miss are logged, not asserted. `full` runs the whole sweep, 50 MB included, and the benchmarks. A comma list of `editor`, `preview` and `terminal` runs those sections' full case lists alone; `bench-a`, `bench-b` or `bench-c` runs that benchmark alone. `none` runs nothing; the gate sets it on a dispatched run, so SC-009 is asserted by the nightly gate. | unset (the nightly gate) |
| `THRONG_CALIBRATE_LOG_ONLY` | `1` makes that calibration spec measure and log every case without asserting any. No workflow sets it: every full pipeline run asserts. | unset |
| `THRONG_CLAUDE_E2E` | `1` runs the specs that drive the real `claude` binary. Never on CI. | unset |
| `THRONG_CLAUDE_E2E_ROOT` | An existing project, with real Claude sessions, for those specs to use. | a temp folder |
| `THRONG_CLAUDE_PROJECT` | The project whose Claude session history the resume spec reads. | this repository |
| `THRONG_COLLECTOR_FAKE` | `1` makes the resource collector read a fake process table its integration test drives, instead of Windows'. | unset |
| `THRONG_INPUT_SOAK` | `1` runs the keystroke soak. | unset |
| `THRONG_INPUT_SOAK_REPS` | Repetitions per shell in the soak. | `50` |
| `CI` / `GITHUB_ACTIONS` | Mark a CI run: skips the Claude and SLA specs, warms Electron once in global setup. | set by GitHub Actions |

## Release and CI

Inputs to `scripts/publish-gates.mjs` and the release scripts, set by `release.yml` and the pipeline it calls. The detail is in
the `throng-release` skill's [publishing reference](../.claude/skills/throng-release/references/publishing.md).

| Variable | What it controls | Default |
|---|---|---|
| `THRONG_VERDICT_FILES` | Comma-separated verification verdicts, one per artifact-and-scope combination plus the coexistence run. Absent or partial means verification failed. | unset |
| `THRONG_GAPS_OUT` | Where `publish-gates.mjs` writes the runner-limited checks that passed as `unproven`, so the release body and job summary can name them. | unset (not written) |
| `THRONG_ARTIFACT_DIR` | Where the built artifacts are. | `dist/installer` |
| `THRONG_ALREADY_PUBLISHED` | `1` when a release for this version already exists. | unset |
| `THRONG_RELEASE_TAG` | The tag the artifacts are matched against. | `GITHUB_REF_NAME`, then `v<version>` |
| `THRONG_RUNTIME_VERSION` | The Node.js version the pipeline resolved for the run (the newest patch of the bundled line). `npm run stage:runtime` refuses to bundle any other, and on CI refuses to run without it. | unset locally, which skips the check |
| `GITHUB_REF_NAME` / `GITHUB_SHA` | Fallbacks for the release tag and the commit the release notes name. | set by GitHub Actions |

`scripts/verify-installer.mjs` also sets `THRONG_PIPE_NAME` for the app it probes, and `pipeline.yml`
sets `THRONG_E2E_SHARD`, `THRONG_E2E_FAIL_FAST`, `THRONG_E2E_WORKERS`, `THRONG_E2E_RETRIES`,
`THRONG_E2E_JSON_OUT` and `THRONG_E2E_TRACE` for its E2E jobs.
