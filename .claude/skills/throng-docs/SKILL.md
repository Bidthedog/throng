---
name: throng-docs
description: Keep throng's documentation set current and in its agreed shape — README.md as a short, enticing entry point, and one home per topic under docs/ (installation, key-bindings, preferences, environment, architecture, testing, releasing, and the docs index), all linked by breadcrumbs and inline links. USE THIS EVERY TIME documentation is written, moved or reviewed, and ALWAYS before a pull request is created or its description is rewritten, before a release is tagged (throng-release calls it), and whenever a change adds, renames or removes a key binding, a setting, an environment variable, a package, a process, a command or a user-visible feature — "update the docs", "the README is out of date", "document this setting", "where should this go in the docs", "audit the docs", "docs currency", "prepare the PR". Do NOT use it for spec artifacts under specs/ (Spec Kit owns those), CHANGELOG.md release notes (throng-release owns those), or CONTRIBUTING.md's process rules (edit that file directly).
---

# Maintaining throng's documentation

The docs are a small set of files, each with **one job**. A fact lives in exactly one of them; every
other file mentions it in a clause and links there. The rules below are the maintainer's
(2026-09-27); `CLAUDE.md` *Documentation* points here.

## The set, and what each file may hold

| File | Holds | Must NOT hold |
|---|---|---|
| `README.md` | The pitch: an exciting first paragraph on what throng is and its use-cases, the problems it solves, a one-line-per-feature list (feature name + one sentence), getting started in a few lines pointing at installation and quick-start, and a short Contributing section pointing at `CONTRIBUTING.md` | Key bindings, settings, environment variables, architecture, how anything works, command tables beyond the few lines to start it |
| `docs/README.md` | The docs index: every file under `docs/`, one line each, grouped by reader | Anything else |
| `docs/installation.md` | Which install guide to read, and running from source | Anything specific to installing on one system |
| `docs/install-windows.md` | Installing on Windows: a quick start first, then downloads, verification, install, first launch, upgrade, downgrade, uninstall | Feature or settings detail |
| `docs/install-linux.md` | Installing on Linux: a quick start first, then the package repositories, downloads, sandbox, upgrade, downgrade, removal | Feature or settings detail |
| `site/guide/` | The user guide, published at throng-ide.com/guide from the latest release tag: task pages (`guide/quick-start.md` is the tour), each `## ` task in `GUIDE_MAP`. Written with `throng-guide` | Reference detail: every setting lives in `docs/preferences.md`, every binding in `docs/key-bindings.md`, which the guide links |
| `docs/key-bindings.md` | Every default key binding, by group, one `###` section each: label, action id, its metadata description as lead, chord(s), scope, then detail; the tier convention; multi-key chords; non-US layouts; rebinding | Settings detail |
| `docs/theme-settings.md` | Every theme setting (token), by theme area, one `###` section each: label, key, its metadata description as lead, then detail | Theme choice and management (preferences.md) |
| `docs/preferences.md` | Every preference by group, with its key, default, allowed values and what it does; themes, icon packs, config file locations | Key bindings |
| `docs/environment.md` | Every environment variable, by audience (running the app, development, testing). A variable that overrides an app setting is *listed* and linked to its preferences.md entry, never described again | Setting descriptions |
| `docs/install-macos.md` | Installing on macOS: a quick start first, then the first-launch step, downloads, the `throng` command, upgrade and removal | Feature or settings detail |
| `docs/linux.md` | The one list of what differs on Linux | How to set it up (install-linux.md), or the bindings themselves beyond the ones that differ |
| `docs/macos.md` | The one list of what differs on macOS, and what the automated tests cannot check there | How to set it up (install-macos.md), or the bindings themselves beyond the ones that differ |
| `docs/architecture.md` | All architecture, per domain, with mermaid component and topology diagrams | User instructions |
| `docs/testing.md` | High level: the layers, the commands, the gate, the two E2E lanes; points at the `throng-testing` skill and its references | The detail the skill's references hold |
| `docs/releasing.md` | High level: what a release is; points at the `throng-release` skill and its references | The procedure |
| `docs/threat-model.md` | Assets, attacker model, trust boundaries, entry points, and per surface the controls and the areas to review | Open or unfixed vulnerabilities (those go privately through `SECURITY.md`) |

**New file?** Only when a topic has no home above, and it is added to `docs/README.md` and to this
table in the same change.

The constitution's documentation-currency gate, which this skill serves, has its binding text in
[references/constitution-docs-currency.md](references/constitution-docs-currency.md) (binding:
constitution, Development Workflow & Quality Gates).

## House style

- **Breadcrumb first line**, above the H1: `[throng](../README.md) › [Docs](README.md) › <Page>`
  (`docs/README.md`: `[throng](../README.md) › Docs`). `README.md` has none; it links down instead.
- **One home per fact.** Elsewhere: one clause and a relative link to the anchor
  (`[Ctrl+E,W](key-bindings.md#editor)`). Never copy a table or list of bindings or settings.
- **Relative links only**, to anchors that exist. Chords as the app shows them (`Ctrl+Shift+Alt+N`,
  `Ctrl+E,W`, `Ctrl+Alt++`).
- **The app as it is**, never its history ("previously", "was moved") — `CHANGELOG.md` holds that.
- **Read the code, not the old docs,** when they disagree: bindings in
  `packages/core/src/config/keybindings.ts` and `keybindings-metadata.ts`, settings in
  `packages/core/src/config/settings-metadata.ts`, environment variables wherever `process.env` is read.
- `README.md` stays enticing and short: if a paragraph explains *how*, it belongs in a doc.

## The audit — run it before every PR create/edit and every release tag

1. **What changed.** `git diff --stat $(git merge-base HEAD origin/master)..HEAD`, and for a release,
   since the previous tag. List every user-visible surface the diff adds, renames or removes:
   bindings, settings, environment variables, commands, features, packages, processes.
2. **Place each one** in its home file above, and fix every other file that still names the old
   spelling (`git grep -n "<old>" -- ':!specs' ':!*.lock' ':!CHANGELOG.md'` must come back empty).
3. **The mechanical guard:** `packages/ui/tests/unit/docs-currency.test.ts` — breadcrumbs, links and
   anchors resolve, the index lists every doc, and every binding, setting and `THRONG_*` variable is
   documented. Run it:
   `npx vitest run --project unit packages/ui/tests/unit/docs-currency.test.ts`. It is also in the
   gate, so a red one blocks the merge.
4. **The judgement pass** the test cannot do: README still reads as a pitch and stays within its
   job; the guide (`site/guide/`) teaches every user-visible change as a task, or the PR body carries
   `No user-facing change: <reason>`; nothing in one file restates
   another's detail.
5. **Say what you checked** in the PR description's *Documentation* checklist, per file.

A pull request with no user-visible change needs step 1 only, and says "docs unaffected".
