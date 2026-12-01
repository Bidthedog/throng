# Data Model: v1.0.0 review fixes

Only entities this spec adds or changes. Everything else keeps its current shape.

## ExternalProgram (catalogue entry, core)

| Field | Type | Rule |
|---|---|---|
| `id` | string | `git`, `powershell`, …, or `shell:<flavourId>`; unique |
| `platforms` | `('win32'\|'linux'\|'darwin')[]` | The entry appears in the dialog and the editor only on these |
| `purpose` | string | User-facing: what throng uses it for |
| `withoutIt` | string | User-facing: what does not work when it is not set or missing |
| `candidates` | string[] | Absolute system locations tried first, in order |
| `searchName` | string | File name looked up in absolute PATH entries (with PATHEXT on Windows) |

## `externalPrograms.paths` (setting)

`Record<programId, string>`, default `{}`, never written by shipped defaults.

| State | Stored as | Meaning |
|---|---|---|
| Unconfirmed | key absent | Detect; list in the dialog |
| Confirmed, set | absolute path | Start only from this path, after the guard |
| Confirmed, not set | `""` | Features that need it are disabled |

`externalPrograms.autoEmpty`: `string[]` of ids confirmed empty because detection found nothing. Only those ids, and
absent keys, are re-detected at a later start (FR-014b2). Confirm writes both settings in one config write.

**Validation**: a non-empty value must be absolute. The Preferences editor refuses a relative or bare name and shows
why.

## ProgramResolution (runtime)

`{ kind: 'ok', path } | { kind: 'notSet', id } | { kind: 'missing', id, path }`. `missing` means the stored path does
not name an existing regular file (or an executable file on POSIX).

## PasteUndoEntry (extends 024 FR-010a's persisted entry)

| Field | Type | Rule |
|---|---|---|
| `placed` | `PlacedItem[]` | Recorded as each copy lands; absent on legacy entries, which then refuse |
| `PlacedItem.to` | string | Absolute destination, as in `copied` |
| `PlacedItem.kind` | `'file' \| 'folder' \| 'link' \| 'tree'` | `tree` stands for a whole pasted folder of more than 100 entries |
| `PlacedItem.size`, `mtimeMs` | number | For files |
| `PlacedItem.hash` | string? | SHA-256 for files of 1 MB or less; none on a `tree` |
| `PlacedItem.children` | string[]? | Folder: the names the paste placed in it |
| `PlacedItem.count`, `digest` | number, string | `tree` only: the entries placed, and a SHA-256 over each entry's relative path, kind, size and modified time (no file content is read) |

A file is changed when its size, mtime or hash differs. A folder is changed when it holds a name not in `children`; the
refusal names the folder and says it gained an item. A `tree` is changed when its recomputed digest differs. A
missing placed item is not a change (spec Assumptions).

An entry larger than 250,000 characters once serialised is not recorded: the paste's result carries a
`notUndoable` marker entry (`{ kind: 'notUndoable', reason: 'tooLarge' }`) in its place and `undoSkipped: 'tooLarge'`.
The marker holds the top of the undo stack, so Undo does not reach an older operation, until a newer one is recorded.

## Delete undo entry

Unchanged shape, now written for partial success with only the items that reached the trash (FR-086).

## Document identity (editor coordinator)

`DocumentKey = realpath(absPath)`, case-folded on case-insensitive volumes. Keeps `spellings: Set<absPath>`, and the
first spelling names the tab and drives language detection. Dangling links key by spelling (no real path).

## Kitty keyboard history

A ring of at most `KITTY_KEYBOARD_STACK_MAX` (32) flags values. Snapshot and adopt are clamped.

## Theme baseline (Preferences session)

`Map<themeName, ThemeContent>`, filled on first activation in the session or at window open for the active theme.

## Workbook parse result

Each sheet holds `cells: Array<[row, col, value]>` (sparse) plus `rowCount` and `colCount`. A sheet whose cell count
exceeds `WORKBOOK_CELL_MAX` is replaced by `{ overBound: true, cellCount }`.

## CSV column widths

Widths keyed by column identity instead of index: on every structural operation the width map is re-indexed by the
same operation (insert shifts right, delete removes, undo and redo replay the inverse). The persisted form stays an
index map, rewritten after each re-index.

## Find in Files commit ledger

Unchanged (043 FR-083); now also the only source FR-141 trusts for re-resolution, and the source FR-144 uses to map a
row's open range.

## Store version record

`user_version` is stamped inside each migration's own transaction.
