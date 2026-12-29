---
name: throng-renderer-ui
description: Load before working on the React renderer — panes, tabs, panels and the docking model, the sidebar, title bar, status bars, explorer tree, context menus, notifications, dialogs, theming and icon controls, focus and keyboard scope, and renderer state clients. Triggers include adding or changing any visible UI, "where does this component go", a context menu or menu item, "which menu does this row go on", moving rows between a panel's body and title menus, a theme token or icon, drag/tear-off/sub-workspace behaviour, focus or z-order problems, and any change that must satisfy the themeable-icon-control or every-panel-action-is-reachable rules.
---

# throng — React renderer and the docking workspace

React 19.3 + Vite 8 (Rolldown), no CSS framework, `packages/ui/src/renderer/`. The renderer talks to Electron
main over preload-exposed IPC and to the daemon only through main.

## The docking model (Principle XI) — get the vocabulary right

- **Pane** — top level. Two by default: the stacked **Sidebar Pane** (Projects + Sub-workspaces
  panels, Sub-workspaces pinned to the bottom) and the **Workspace Pane** (the active project's tab
  group). Plus the File Explorer Pane.
- **Tab** — lives only in the Workspace Pane; each Tab is a split tree of Panels.
- **Panel** — tiled within a Tab, typed (terminal / editor / …) via `core/src/panel-type`. A Panel
  reattaches only to its original project; the main workspace never mixes projects.
- **Sub-workspace** — a torn-off Tab or Panel in its own window; these *may* mix projects. Windows
  form a focus/raise group with independent minimise; closing the main window closes them all.

Layout code: `renderer/workspace/`, `renderer/panes/`, `renderer/sidebar/`, `renderer/title-bar/`,
`renderer/statusbar/`, `renderer/panel-type/`, `renderer/subworkspace-app.tsx`. State clients and
stores: `renderer/state/` (`workspace-store.tsx`, `projects-store.tsx`, `subworkspaces-store.tsx`,
`bridge.ts`, the `*-client.ts` wrappers).

## Rules a UI change must satisfy

The binding text is in two references: [references/constitution-ux.md](references/constitution-ux.md)
(binding: constitution Principle VI and the action-controls gate — reachability, menu sections, which
menu a row goes on (body or title) and how to sort a menu by it, menu keys, modal dialogs and their scope,
disabled vs absent, links, variants, OS and setting naming, popups, icon controls, dialog defaults,
toast controls, setting toggles, and their known gaps) and
[references/constitution-workspace.md](references/constitution-workspace.md) (binding: constitution
Principle XI — layout, sub-workspaces, focus, Panel state). The bullets below are the working summary.

- **Themeable icon controls.** Every interactive control that performs an action is an icon from the
  active theme's icon set with a hover title naming the action — not a text label. Icon colours come
  from theme tokens; hardcoded CSS colours and inline SVG are forbidden. The narrow exceptions are
  dialog decision buttons (confirm / cancel / save-as), whose label *is* the consequence being
  consented to, and disclosure headings, which need no hover title (both in
  `references/constitution-ux.md`). Use `common/icon.tsx` and `common/icon-button.tsx`; the unit tests
  `icon-tokens-exist`, `icon-call-sites`, `css-variables-defined` and `button-token-exclusion`
  enforce this.
- **Every panel action is reachable.** Every discrete command or state toggle on a Panel has a
  mouse-click or keyboard route, and never only one the user can hide; which routes a command gets is
  the feature's choice.
- **A row goes on the menu of what it acts on** (constitution **8.2.0**). A panel's body menu holds what
  acts on the content under the pointer and how the body shows it; its title menu holds the panel, its
  file and its link to other panels. Sort a new or changed row by the lists and the test in the
  reference, and add it to `menu-placement.test.ts`.
- **One modal frame, scoped to what it blocks** (constitution **8.4.0**). Every blocking dialog is
  `common/modal.tsx`: a panel modal dims and disables only its panel (its commands included), an app
  modal the whole window; nothing beneath takes click, hover, Tab or a shortcut key; Esc, ✕ or the
  scrim dismisses.
  The reference has the placement and the exceptions.
- **Every link acts the same** (constitution **5.5.0**, **8.5.0**). A link rendered inside content — terminal
  output, document text, a preview, a dialog or notice body, in any window — follows on **Ctrl+click**, and
  on the key bound to `preview.followLink` where it holds a keyboard position; a plain click never navigates
  and shows the plain-click hint. The gesture, the hint and the external route come from
  `links/link-gesture.ts`; a link the UI draws itself is a `links/content-link.tsx`. Never test
  `ctrlKey || metaKey` or open a URL on your own. Tree rows, result rows, tabs, buttons and menu items are
  not links. The reference lists the known gaps.
- **A preference picks the default; the menu offers every variant** (constitution **5.5.0**, **8.3.0**).
  Where a preference chooses an action's variant, the menu names each variant, and a plain item, where
  there is one, runs the preference's choice labelled for the action. A copy in named formats is one
  **Copy as ▸** submenu with no plain Copy beside it; its preferred leaf shows the copy key.
- **Displayed quantities are digit-grouped** (constitution 4.5.0, scope widened by **5.4.0**). Any
  **quantity** the UI renders — on any surface, not just a preference editor — goes through
  `formatGrouped` from `@throng/core`, and anything read back goes through `parseGrouped` — never
  `toLocaleString` at a call site, never a hand-rolled comma, and never a separator in a value that
  gets stored or crosses IPC. The two are exact inverses *for the active locale*, which is the point:
  a locale that groups with `.` turns `1.024` into a corrupted or rejected number otherwise.
  - **A quantity is an amount the user reads** — a count, a size, a length, a position, a duration.
    Three things are not, and grouping them is a defect, not compliance: an **ordinal inside a name**
    (`Panel 1024`, `report copy 1024.txt` — see `unique-name.ts`, `naming.ts`); a number **seeded into
    an editable field** whose parser takes bare digits (see the comment in `navigate/goto-line.tsx`);
    and anything **machine-read**, such as a log field.
  - The known gaps are listed in `throng-config-preferences`'
    `references/constitution-configuration.md`. Do not add to them, and close the one you are
    touching before its next numeric change. `navigate/quick-open.tsx` is the worked example of
    compliance.
- **Every UI change ships with passing coverage at the lowest layer that can prove it** (Principle
  V). For most renderer work that is a **component test** (`vitest --project component`, jsdom):
  what the component renders, its computed style, focus movement inside it, its keyboard handling,
  its aria attributes. Reach for E2E only when the assertion needs a real window — focus across
  windows, a native menu, OS drag-and-drop, z-order, a sub-workspace. Build or type-check evidence
  alone still does not make a UI change complete.
- Configuration added here must be exposed in the preferences editors — see
  `throng-config-preferences`.

## Things that bite in this renderer

- **`:has()` on an ancestor costs on every DOM change.** `.row:has(…) .child` restyles that child in every row whatever
  changed: one such rule with 48 projects doubled the cost of each character a terminal measured. Ask the
  nearest element (`.child:has(…)`), or set an attribute on the row.
- **Work that grows with the document or the project goes in slices** (`runInSlices` with `common/next-turn.ts`), and a
  panel body that builds a view mounts in its turn (`workspace/mount-turns.ts`). Do not cut layout too finely: each forced
  layout walks every block already in. `project-load-responsiveness.e2e.ts` measures both sides.
- **A new panel type with something to load** says so in `loadPartOf` (`panel-body.tsx`) and calls `panelLoaded` when it has
  drawn or failed, or its project's row never counts it.

- **Focus and blur.** throng closes menus on blur, so anything that steals focus breaks unrelated
  tests. A spec that opens the preferences window or drives a context menu must be listed in
  `packages/ui/tests/e2e/parallel-plan.json`.
- **react-arborist** drives the explorer tree; its rows re-render and shift under async updates.
  Selecting a row then clicking it again is a known miss-click hazard — assert on the selection
  state, not on coordinates.
- Auto-reveal of the active file can yank the explorer selection mid-test; seed and settle first.
- `common/clamp-to-viewport.ts`, `focus-trap.ts` and `use-hover-suppression.ts` exist because
  floating surfaces, modality and hover previews each had a real defect. Reuse them rather than
  re-deriving.
- Theme is applied through `renderer/theme/theme-provider.tsx` + `tokens.css`; a test picks a theme by
  seeding `appearance.theme` in `settings.json` under its `THRONG_CONFIG_ROOT` (no environment
  variable forces one; `THRONG_THEME` is the built-in theme object in `@throng/core`).

## Verifying

`npm run typecheck` covers the renderer through the separate `tsconfig.renderer.json` pass — the
project-references build alone does not. Then the test at the layer that owes the assertion — a
component test for what the component renders and does, an E2E only where a real window is what is
under test. Never claim a UI change works on a type-check alone, and never reach past a component
test to an E2E for something the component test can see.

## Not yours

CodeMirror internals and document state → `throng-editor-documents`. xterm/terminal input →
`throng-terminal-pty`. Settings/keybindings/theme model and the preferences completeness gate →
`throng-config-preferences`. Harness and shard plans → `throng-testing` (its `references/e2e-harness.md`).
