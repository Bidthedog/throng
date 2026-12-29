# Data Model: Responsive Project Loading

Nothing here is stored. All of it lives for the session.

## Project load (renderer)

| Field | Meaning |
|---|---|
| `projectId` | At most one load per project |
| `startedAt` | When it began |
| `parts` | Part id → `{ kind, state }` |
| `best` | The highest finished fraction so far (FR-016) |
| `visible` | True once 250 ms have passed with a part waiting (FR-015) |

**Part kinds**: `layout`, `files`, `terminal`, `editor`, `preview`. **Part states**: `waiting`, `done` (finished, failed or gone from the
screen; the load does not tell them apart).

**Transitions**

- `begin(project)`: on every open, switch and tab change. If a load is under way, joins it.
- `wait(project, part)`: the thing that draws a part says it has started: the workspace store for `layout`, the file tree
  for `files`, each panel for its own. Ignored when no load is under way.
- `settle(project, part)`: idempotent. Said when it has drawn or failed, and always when it leaves the screen, so a part
  can never wait for something that is not there.
- `abandon(project)`: unload, removal, new folder, refused open, failed layout. Ends the load.
- The load ends when no part is waiting.

## Unsaved toggle (renderer)

| Field | Meaning |
|---|---|
| `wanted` | The state the user last asked for |
| `saving` | The state in the save now out, or none |
| `saved` | The last state known saved, with the list read it is newer than |

## Loaded roots (UI main)

The set of project folders the main window has loaded. A root in it keeps its explorer watch and its Quick Open index. A
root leaving it releases both. Each kept watch records when its root was last active and how many folders it follows.
