# Research: Responsive Project Loading

Measured on 2026-12-29 on the maintainer's workstation (20 cores, warm disk cache), with a build of master `0fa823b75`,
CPU profiles of UI main and the renderer, long-task entries and an event-loop timer in main.

| Action | UI main stall | Longest renderer task |
|---|---|---|
| First open, 15,000 folders, two terminals | 515 ms | 77 ms |
| Switch to it, already loaded | 462 / 429 ms | 103 / 73 ms |
| Switch away from it | 268 / 258 ms | 86 / 72 ms |
| First open, two terminals, two editors, 170 KB Markdown | 206 ms (6,000 folders) | 1,064 ms |
| Category toggle, 50 projects | 61 / 56 ms | none over 50 ms |

A switch also spent about 900 ms of main's time, in short pieces, walking the project again for Quick Open's index.

## R1. The folder watch

- **Decision**: Keep one watch per loaded project, opened when the project is first shown and closed when it leaves the
  loaded set. Walk and re-ask in slices of about 10 ms with a turn of the event loop between them. Closing is 3 ms for
  1,400 folders, so it is done at once.
- **Rationale**: The stall is `watchDirectoryTree` reading and watching every folder in one call, from
  `ExplorerWatcher.setRoot`, on every switch, plus closing the old one. Keeping it removes the cost from later switches;
  slicing removes the stall from the first.
- **Changes during the walk**: a folder's modified time is compared with the walk's start as the folder is reached. A
  folder changed since then reports itself, so its listing is read again. A reader that needs a folder now (an editor
  on a file in it) asks for that folder first (`ensure`), so writes to an open file are never missed.
- **Alternatives**: a worker thread (watch handles and every event would cross threads); an asynchronous `readdir` per
  folder (measured elsewhere in this app at several times the CPU, and it interleaves with events on the same folders);
  one incomplete "everything may have changed" report after the walk (makes the index walk the project twice).
- **Cost**: one inotify watch per folder per loaded project. The maintainer's 24 projects total about 35,000 folders and
  the machine's limit, shared with every other program, is 65,536. So inactive projects may hold at most half the limit,
  the longest unseen going first, and a refused watch frees them all and tries once more.
- **What a release frees**: the watch is shared with Quick Open's index and with every open file. The index goes with it.
  A file's own watch now says it needs only its folder, so the shared watch lets go of everything else; before, a file at
  a project's root held the whole tree, ignored folders included, once the tree's watch had left.

## R2. The Quick Open index

- **Decision**: An index whose last subscriber leaves is kept while its root is loaded, and dropped with it.
- **Rationale**: It shares the kept watch, so it stays right at no cost, and a switch back stops walking the project.

## R3. Markdown

- **Phases of the 1,000 ms draw**: render and sanitise 570 ms, of which markdown-it is 30–70 ms; copying nodes 13 ms;
  insertion 14 ms; fold gutter 44 ms; first layout 323 ms.
- **Decision**: Parse and render to HTML in one piece, cut at top-level blocks. Sanitise the pieces in slices. Insert the
  finished nodes into the hidden body in slices, each laid out before the next, then run the existing place, gutter,
  table and highlight steps once over the whole.
- **Raw HTML**: a cut may not fall inside an HTML element left open by an HTML block, since each piece is parsed alone.
  Blocks are joined until their tags balance; if they never do, the rest of the document is one piece.
- **Alternatives**: `content-visibility: auto` (estimated heights break scroll anchoring and find); a worker (DOMPurify
  needs a DOM); showing the document as it grows (every place, find and outline rule would need a partial form).

## R4. Panels

- **Decision**: A panel body mounts when its turn comes: one per task, the active panel first. The first to ask while
  nothing waits mounts at once.
- **Rationale**: One commit mounted every xterm and CodeMirror of the tab. A panel's box, header and placeholder still
  draw immediately.

## R5. The category toggle

- **Decision**: Hold the wanted state per category over the last list read; send one save at a time per category, always
  the latest wanted state; drop the held state once a save of it succeeds, or on failure. No list reload after a save.
- **Rationale**: The toggle waited for the save, then for two list reads, then for every row to draw.
- **Stale reads**: a list read that started before the save finished may carry the old state. It is corrected with the
  saved state.
- UI main re-asked every watch about every folder on each project change. It now does so only when a hidden or excluded
  list changed.

## R6. Progress

- **Decision**: A module store of loads, one per project, fed by the project store (begin, abandon), the workspace store
  (layout), the explorer (files) and the panel bodies. A pure model turns a load into a fraction and a status. The row
  subscribes to its own project only.
- **Monotonic**: panels are known only once the layout has arrived, which adds parts. The shown fraction is the highest
  reached.
- **250 ms**: matches the start-up spinner's delay in `app.tsx`.
- **Terminal "ready"**: attached, failed, exited, or reported as still starting.
