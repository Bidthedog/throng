# <img src="icon/icon-transparent.svg" width="23" height="32" alt="t">hrong

**The IDE for people who direct agents and review their work.**

Every project, every terminal, one window.

🌐 **[throng-ide.com](https://throng-ide.com)**

**Build**
[![CI](https://github.com/Bidthedog/throng/actions/workflows/ci.yml/badge.svg?event=pull_request)](https://github.com/Bidthedog/throng/actions/workflows/ci.yml?query=event%3Apull_request)
[![Nightly pipeline](https://github.com/Bidthedog/throng/actions/workflows/pipeline.yml/badge.svg?branch=master&event=schedule)](https://github.com/Bidthedog/throng/actions/workflows/pipeline.yml?query=event%3Aschedule)
[![Release](https://github.com/Bidthedog/throng/actions/workflows/release.yml/badge.svg)](https://github.com/Bidthedog/throng/actions/workflows/release.yml)
[![Website](https://github.com/Bidthedog/throng/actions/workflows/pages.yml/badge.svg)](https://github.com/Bidthedog/throng/actions/workflows/pages.yml)

**Release**
[![Latest release](https://img.shields.io/github/v/release/Bidthedog/throng?include_prereleases&sort=date&label=release&color=blue)](https://github.com/Bidthedog/throng/releases)
[![Release date](https://img.shields.io/github/release-date-pre/Bidthedog/throng?label=released)](https://github.com/Bidthedog/throng/releases)
[![Downloads](https://img.shields.io/github/downloads/Bidthedog/throng/total?color=blue)](https://github.com/Bidthedog/throng/releases)
[![v1.0.0 progress](https://img.shields.io/github/milestones/progress-percent/Bidthedog/throng/1?label=v1.0.0)](https://github.com/Bidthedog/throng/milestone/1)

**Platforms**
[![Windows 11 x64](https://img.shields.io/badge/Windows%2011-x64-0078D4)](docs/install-windows.md)
[![Linux x64](https://img.shields.io/badge/Linux-x64-FCC624?logo=linux&logoColor=black)](docs/install-linux.md)
[![macOS Apple silicon](https://img.shields.io/badge/macOS-Apple%20silicon-999999?logo=apple&logoColor=white)](docs/install-macos.md)
[![apt and dnf](https://img.shields.io/badge/packages-apt%20%7C%20dnf-A81D33)](docs/install-linux.md#the-package-repository)

**Built with**
[![Electron](https://img.shields.io/github/package-json/dependency-version/Bidthedog/throng/dev/electron?logo=electron&logoColor=white&color=47848F)](https://www.electronjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/github/package-json/dependency-version/Bidthedog/throng/react?filename=packages%2Fui%2Fpackage.json&logo=react&logoColor=black&color=61DAFB)](https://react.dev/)
[![xterm.js](https://img.shields.io/github/package-json/dependency-version/Bidthedog/throng/@xterm/xterm?filename=packages%2Fui%2Fpackage.json&label=xterm.js)](https://xtermjs.org/)

**License**
[![License](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
[![CLA](https://img.shields.io/badge/CLA-required-blue)](CLA.md)

**Community**
[![Open issues](https://img.shields.io/github/issues/Bidthedog/throng)](https://github.com/Bidthedog/throng/issues)
[![Last commit in master](https://img.shields.io/github/last-commit/Bidthedog/throng/master)](https://github.com/Bidthedog/throng/commits/master)
[![Contributions welcome](https://img.shields.io/badge/contributions-welcome-brightgreen)](CONTRIBUTING.md)

throng is the IDE for people who direct AI agents and review their work. You run several agent-driven
projects at once, each with its own folder, colour and layout of terminals, editors and rich previews,
and you switch between them in a keystroke without losing your place. The agents write the code in
throng's terminals. You write the specs, read the plans and review what comes back in live Markdown,
Mermaid, CSV, PDF and HTML previews. Terminals run in a background service, so closing the window never
kills an agent mid-task: reopen throng and every session is still there, scrollback and all.

<!-- VIDEO: whistle-stop tour of throng (v1.0.0), tracked in #445. Embed it here. -->

## The problem it solves

AI-driven development swaps typing for switching. One agent drafts a spec in one repository, another
works through a plan in a second, and a third has finished and waits for your review in a project you
last opened an hour ago. Spread that across an IDE, a scatter of terminal windows and a browser full of
rendered docs, and keeping track tires you faster than the reviewing does. throng gives each project one
place for its agents, its specs and their rendered output, puts it back as you left it, and marks the
project that needs you next. Your attention goes on judgement, and none of it on finding your place.

Pair throng with a spec-driven workflow such as [Spec Kit](https://github.com/github/spec-kit) and the
whole loop runs in one window: write the spec, let the agents plan and build, review the result.

## Features

- **Projects and categories** — each project owns a root folder and a colour; group them into categories and switch between them from the keyboard.
- **Dockable workspace** — unlimited tabs of drag-to-split panels, saved and restored per project.
- **Sub-workspaces** — tear tabs or panels off into their own windows that move as one group.
- **Terminal panels** — your real installed shells, owned by a background service so they survive a restart and reattach; a remembered Claude Code session resumes where it left off.
- **Attention marks** — a panel, tab or project that needs you says so, with an optional notification and taskbar count, and one chord jumps to the next.
- **Notifications panel** — toasts that get out of your way, with the errors and warnings you choose kept in a panel until you have dealt with them.
- **Editor panels** — a fast code editor with syntax highlighting for 55 languages, crash recovery, one buffer per file across every window, and every file kept in its own encoding and line endings.
- **File explorer** — a live, project-scoped file tree with undoable rename, move, copy and delete, and cut, copy and paste between projects.
- **Works with your file manager** — copy, paste and drag files to and from your OS, and open any folder as a project from its menu or with `throng <path>`.
- **Find across files and Quick Open** — search and replace the whole project, or jump to any file by name.
- **Previews** — rendered, live-updating Markdown beside its editor, with scroll kept in sync, find,
  a heading outline, section folding shared with the editor, Obsidian wikilinks and image embeds, clickable task lists and
  Mermaid diagrams, Obsidian-style callouts and typeset maths — and images, SVGs, PDFs and HTML pages shown safely,
  nothing in them run. Print a Markdown or Mermaid preview, or an editor, through a Print Preview that prints exactly what it shows.
- **CSV and spreadsheets** — edit a CSV in a grid that saves only the fields you change, and look through every sheet of an Excel, LibreOffice or Numbers workbook without either installed.
- **Focus Mode** — let any panel, or a single diagram, fill its tab while you work on it, and step back out with Esc.
- **Clickable links** — paths, URLs and hyperlinks in terminals, editors and previews open where they belong.
- **Resource Monitor** — throng's own CPU, memory, GPU and I/O in the status bar, and a visual task manager that drills from project to tab to panel to every process your terminals started.
- **Keyboard-first** — every pane, panel and project reachable from one consistent set of chords, all rebindable.
- **Make it yours** — a visual preferences window, 14 bundled themes, your own icon sets and live-reloading config files.

## Getting started

throng runs on **Windows 11**, [**Linux**](docs/install-linux.md) and, at a best-endeavours level checked by
automated tests only, [**macOS**](docs/install-macos.md) on Apple silicon. Mac bug reports are very welcome.

1. **Install it** — on [Windows](docs/install-windows.md), download the installer, an MSI, a portable build or a zip
   from the [Releases page](https://github.com/Bidthedog/throng/releases), for just you or for everyone on the machine.
   On [Linux](docs/install-linux.md), add the `apt` or `dnf` repository once, and upgrades arrive with your system
   updates. On [macOS](docs/install-macos.md), drag the app from the disk image into Applications. No prerequisites; [installation](docs/installation.md) also covers running from source.
2. **Take the tour** — the [Quick start](https://throng-ide.com/guide/quick-start/) goes from first launch to a
   working project in a few minutes, and the [user guide](https://throng-ide.com/guide/) teaches the rest, task by
   task. Press **F1** in throng to open it.
3. **Go deeper** — every reference is listed in the [docs index](docs/README.md): key bindings,
   preferences, environment variables, architecture, testing and releasing.

Running from a clone instead:

```bash
npm install
npm start
```

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how work is proposed, specced,
built and reviewed, and the bar every change is tested to; what's planned lives in the
[issue tracker](https://github.com/Bidthedog/throng/issues), grouped by
[milestone](https://github.com/Bidthedog/throng/milestones).

## Licence

Copyright © 2026 Christopher Sebok, licensed **AGPL-3.0** — see [LICENSE](LICENSE) and
[COPYRIGHT.md](COPYRIGHT.md).
