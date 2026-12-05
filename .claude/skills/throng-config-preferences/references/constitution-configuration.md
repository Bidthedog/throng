# Themes, quoted settings, external programs, editor completeness and digit grouping — constitution detail

Binding: constitution Principle X and Development Workflow & Quality Gates (`.specify/memory/constitution.md`, *X. Externalised Configuration; Development Workflow & Quality Gates*). The
constitution keeps a one-line MUST for each rule below and points here for its detail, which was
moved verbatim from v7.4.0 at v7.4.1. This file is part of the constitution: change it only through
a constitution amendment (`throng-spec-governance`), and keep the constitution's one-line MUST in
step with it. "Above" and "below" in the text refer to this file, or to the constitution where the
rule named is not here.

## Principle X — every theme setting belongs to its theme

**Every theme setting belongs to its theme.** Switching theme is a promise that the whole
look changes with it.

- Everything a theme governs — every colour, font, size and typography role, its icon set and its
  icon colour — MUST be stored in that theme's file, and nowhere else. No theme value lives in the
  settings, in another theme, or in the session.
- Activating a theme MUST restore every one of those values from its file. Nothing from the theme
  that was active before may remain on screen, and an edit MUST be written to the theme it was made
  in.
- An optional token left unset is the theme's own choice, stored with it like any value.
- A token added to the shipped themes MUST reach every theme file already on disk, through the
  additive upgrade that `SHIPPED_DEFAULTS_VERSION` gates, so the version moves in the same change.
  `theme-leaves-version.test.ts` fails the build for a theme leaf added or removed under an
  unchanged version.
- A token missing from a theme's file — the Themes JSON tab can delete one — MUST be drawn from
  that theme's own record (a built-in's shipped value; for a custom theme, the base theme it fills
  from at upgrade), never from whichever theme was active before or from a global default.

## Principle X — settings are quoted by value (known gaps included)

**Settings are quoted by value.** Text that tells the user about a setting is only true while it
reads the setting.

- Any user-facing text that refers to a quantity a setting governs — a notice, error, tooltip,
  setting description, menu row, dialog or status text — MUST state that setting's **current
  value**, read when the text is shown, in the unit the setting's Preferences control displays,
  digit-grouped per the digit-grouping gate (Development Workflow & Quality Gates).
- It MUST NOT state the shipped default, a constant copied from the code, or an estimate.
- Documentation that lists defaults names them as defaults.
- This is an **end-state requirement** under the Incremental Delivery rule, binding on new work
  immediately. Known violations: **none open.** The five audited on 2026-11-20 (the preview and
  editor too-large notices, the drop refusal, the capture-interval and maximum-file-size
  descriptions, the media previews' "5 MB steps") are fixed. The 2026-11-21 re-check
  missed a sixth: a Markdown, CSV or Mermaid preview refused by **Max open file size** said only
  that the file was too large (`packages/ui/src/main/preview-service.ts`, the editor loader's
  refusal), and was fixed the same day. A newly found one is listed here, with its file, until
  it is fixed.

## Principle X — external programs are the user's to confirm (known gaps included)

**External programs are the user's to confirm.** A program throng runs for the user is one the
user has seen and chosen. Added at v8.5.0, extended at v8.6.0 and v8.7.0 (2026-11-30, #694) and reshaped at v9.0.0 (2026-12-01).

- **Scope.** Every external program throng, its background component, its terminal hosts or its
  in-app actions start: helper programs (version control, the OS's shell and registry tools, font
  and process listers, privilege prompts) and shells (built-in flavours and custom ones). Outside
  the rule: throng's own binaries (the background component, the terminal host, the resource
  collector, the runtime throng ships), handing a file to the OS's own open action (Open in OS
  Default Program, OS file-manager reveal), and installer actions, which run before Preferences
  exist. Installers and uninstallers, at every scope and in silent runs, run only their own payload
  and the operating system's own tools by absolute path, never a program found in the folder the
  installer runs from or in the current folder.
- **Detection.** When a program has no stored path (see Later finds), throng detects one from the operating
  system's own folders and absolute search-path entries, skipping relative entries, the folder
  throng was launched from and every opened project folder. Detection never runs the program it
  finds.
- **Confirmation.** On the first start with no confirmed paths, including the first start after
  an upgrade that introduces the rule, one dialog lists every program throng uses, in groups, with
  the path it detected (or none), what throng uses it for and what fails without it. The user can
  edit, clear or deny any program, or restore the path throng detected. Confirm stores every choice
  as shown and records the dialog as seen. "I'll do this later" (or Esc) closes it and stores
  nothing: throng starts no unconfirmed program, the features that need one say it is not set, and
  the dialog returns at every start until the user confirms. The choices are the user's
  responsibility.
- **Not set.** A program whose stored path is empty is not set, and every feature that relies on
  it is disabled while it stays so, saying so where the user would reach it, with a link to the
  setting.
- **Denied.** A denied program keeps its stored path, but throng never starts it, never offers it
  again and raises no missing-program notice; every feature that relies on it is disabled, saying
  so where the user would reach it, with a way to open the program dialog.
- **Later finds.** On every later start throng detects only programs with no stored path, or
  whose path is empty because nothing was found at confirmation, including a helper a newer
  release adds. When it finds any, the same dialog lists only those. A path the user confirmed or
  cleared is never listed again.
- **Seeded settings.** A settings file that already holds a path, or an explicit empty path, for
  every external program throng uses counts as confirmed, and the dialog does not appear. This is
  how automated tests and pre-configured machines start. The shipped app has no other way past
  the dialog: no switch, flag or environment variable.
- **Ownership.** Each path is the user's to change at any time; Preferences opens the same
  program dialog. throng never re-detects, repairs or replaces a stored path on its own, and never
  starts a program by bare name. Detection may run to offer a path in the dialog; it stores nothing
  the user did not choose.
- **Guard.** Before every start throng checks that the stored path names an existing program.
  When it does not, throng starts nothing in its place and raises one notice naming the program
  and what will not work, with a button that shows its setting; the feature degrades as it does
  when the program is absent.
- **Catalogue.** Every external program throng starts has an entry in the program catalogue
  (`packages/core/src/config/external-programs.ts`): its group, its purpose and the sentence that
  completes "Without it, ...", added in the same change that first starts it, so the program dialog
  lists it, and the user guide describes it in that same change. `external-program-guard.test.ts`
  proves every start goes through the confirmed-path resolver; `guide-external-programs.test.ts`
  proves every entry is in the guide.
- **No bundling, documented use.** throng bundles no helper program. The user guide names each
  external program, what throng uses it for, and what fails without it.
- This is an **end-state requirement** under the Incremental Delivery rule, binding on new work
  immediately. Known violations: **none open.** The audit of 2026-11-30 found every helper and detected shell
  started by bare name or an unconfirmed path, and #694 closed them: helpers and shells
  now start through the confirmed-path resolver (`packages/core/src/config/external-programs.ts`); the Windows
  elevation check asks the OS for the process token and starts no program, the Linux clock-tick read uses `/proc`,
  the background component's bare-`node` fallback is gone, and the Windows installer's PATH edit starts the OS's own
  PowerShell by absolute path. A program the background component or its terminal host finds not set or gone is
  reported to UI main (`externalPrograms.problem`) and raises the same one notice as one UI main finds. A newly found one is listed here, with its file, until it is fixed.

## Quality gate — configuration editors stay in sync with all configurable options

- **Configuration editors MUST stay in sync with all configurable options (NON-NEGOTIABLE).**
  Every configurable application setting, key binding, and theme token MUST be exposed and editable
  through the visual preference editors; when new configuration is added to the application, the
  corresponding editor MUST be updated to expose it, so no configuration is editable only by
  hand-editing JSON. This MUST be enforced by a **declarative editor-metadata registry** (a single
  authoritative source with one descriptor per configurable setting / key-binding action / theme
  token, living in the platform-agnostic core) **plus a completeness test** asserting every
  configurable key/action/token has exactly one descriptor — so a newly added config key without an
  editor descriptor **fails the test**. A change that adds or alters configurable options MUST NOT be
  considered complete, and a PR MUST NOT be merged, while any configurable key lacks its editor
  descriptor. (A raw-JSON escape hatch MAY be offered in addition to, never instead of, the visual
  editor.)

## Quality gate — displayed quantities are digit-grouped, grouping is never stored (known gaps included)

- **Displayed quantities MUST be digit-grouped, and grouping MUST NEVER be stored (NON-NEGOTIABLE).**
  Every **quantity** the application shows a user — in a preference editor, on a status bar, in a
  notice, a dialog, a tooltip, a panel, or any surface added later — MUST be rendered with the
  **active locale's** digit grouping, so `10485760` reads as `10,485,760` rather than as eight digits
  nobody can scan. Grouping applies at every magnitude: a column in which `5000` sits beside `10,000`
  teaches the reader that the separator means something, when it means only that one number crossed a
  threshold.
  - **The rule is about quantities, not about digits.** A quantity is a number the user reads *as an
    amount* — a count, a size, a length, a position, a duration. Three things are therefore **NOT**
    quantities and MUST NOT be grouped:
    - **An identifier or an ordinal inside a name.** `Panel 1024`, `report copy 1024.txt`,
      `Terminal 3`. These are names that happen to contain digits; grouping produces `Panel 1,024`
      and a filename with a comma in it.
    - **A number seeded into an editable field**, unless that field's parser is the **exact inverse**
      of the formatter that seeded it. The preference editors pair the two and so may group; a field
      whose parser accepts bare digits MUST be seeded ungrouped, or its own starting value is invalid
      and submitting an untouched field fails.
    - **Anything machine-read** — a log line, a diagnostic field, a serialised message, a test
      fixture. These are covered by the storage rule below, and are named here because a log is a
      surface a human also reads, which is exactly when the mistake gets made.
  - **Grouping is strictly a view concern.** A grouping character MUST NEVER reach a stored value, a
    settings file, a theme file, or anything crossing a process boundary. The parser that reads a
    displayed number back MUST be the exact inverse of the formatter **for the same locale** — the
    separator is derived from the locale, never assumed to be a comma, because a locale that groups
    with `.` otherwise turns `1.024` into either a corrupted number or a rejected one depending on
    which way the bug falls.
  - Formatting and parsing MUST live in **one** platform-agnostic place, so no surface grows its own.
  A change that adds or alters a surface displaying a quantity MUST NOT be considered complete while
  that surface displays an ungrouped quantity or lets a separator reach a stored value.
  - **The shipped app does not yet satisfy this at every surface**, so this is an end-state
    requirement under Incremental Delivery. Known gaps, all quantities:
    - `packages/ui/src/renderer/app-close-prompt.tsx` — the running-terminal count.
    - `packages/ui/src/renderer/sidebar/subworkspaces-panel.tsx` — the tab and panel counts in a
      sub-workspace row's tooltip.
    - `packages/ui/src/renderer/subworkspace-app.tsx` — its local `plural()` helper.

    Closing a gap is not required by the feature that happens to touch the file; it is required
    before that surface's next *numeric* change.
