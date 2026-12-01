# Contract: IPC changes for spec 082

Message shapes live in `packages/ipc-contract`. A contract test pins each change.

## Renderer ↔ main

| Channel | Change |
|---|---|
| `throng:links:follow` | Result gains `{ kind: 'revealed-not-run', path }` (FR-002); a remote target is asked about in main before resolution (FR-005). Shapes live in `packages/core/src/links/types.ts`. |
| `throng:links:menu` | Existence checks skipped for remote targets; rows that need them come back `disabled` (FR-006). |
| `throng:links:open` | Implicit hand-offs (FR-001b) ask in main through `askConsent(openInOs)` before the OS sees the file; a request without `route: 'explicit'` is implicit. The explorer's `throng:files:openInDefaultProgram` and Open in OS Default Program pass `explicit` and never ask (FR-001a). |
| `throng:externalPrograms:state` | New. Returns `{ problems: ProgramProblem[], unavailable: ProgramProblem[], unconfirmed: ProgramView[], all: ProgramView[] }`. `ProgramProblem = { id, kind: 'notSet' \| 'missing', path?, purpose, withoutIt }`. `ProgramView = { id, purpose, withoutIt, detected: string \| null, stored: string \| null }`. |
| `throng:externalPrograms:confirm` | New. Takes `Record<id, string>`, writes `externalPrograms.paths` and `autoEmpty` in one config write, releases the start gate. |
| `throng:externalPrograms:browse` | New. Takes the row's current path (or nothing) and opens the OS file picker above throng's windows, starting in that path's folder. Returns the chosen absolute path, or `null` when cancelled. Used by the Preferences editor's Browse button. |
| `throng:externalPrograms:changed` | New broadcast to every window, no payload. Sent after a confirm and whenever a program is found unusable, so an open Preferences window and the notices re-read `throng:externalPrograms:state`. |
| `throng:files:startOsDrag` | Main resolves every item's real path and refuses the whole drag, naming the first outside item (FR-013). |
| `throng:transfer:*` undo | Refusal results carry `{ reason: 'changed' \| 'unrecoverable' \| 'trashUnavailable', item, dropped: boolean }` (FR-081 to FR-083a). |
| `throng:files:delete` | Partial failure returns `{ removed: TrashedItem[], failed: FailedItem[] }` so the renderer records one undo entry (FR-086). |
| `throng:config:setBinding` | New: per-action key-binding patch applied to the on-disk document (FR-136). |
| `throng:editor:undo` / `redo` | Renderer awaits its replica flush before sending; no shape change. |

## UI ↔ background component

| Message | Change |
|---|---|
| `externalPrograms.configure` | New. `{ paths: Record<id, string> }`. The component starts no helper or shell before receiving it. |
| `subworkspace.delete` | Ends sessions the sub-workspace owns and returns their ids (FR-122). |
| `document.pruneMissing` | Takes `{ rootReachable: true }` only after the UI listed the root; the component checks again itself and removes nothing when the root is unreachable (FR-032). |
| `terminal.attach` | Concurrent attaches for one panel coalesce onto one pending start (FR-037). |
