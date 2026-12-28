---
title: Finding things
order: 10
---

# Finding things

throng gives you three ways to find what you're after: Quick Open for a file by name, find and replace
inside one file, and a search across the whole project. Settings are under
[Search](../../docs/preferences.md#search), and shortcuts under [Search bindings](../../docs/key-bindings.md#search).

## Open any file by name

**Anywhere (Ctrl+Shift+T)**

Quick Open jumps to a file without a trip through the tree. It matches any part of a file's name or path,
so `src/app` finds `src/renderer/app.tsx`, and it ranks the closest matches first.

1. Press **Ctrl+Shift+T** to open **Quick Open**.
2. Type any part of the file's name or path.
3. Press **Enter** to open it. **Esc**, the **✕** or a click on the dimmed window closes Quick Open.
4. From the keyboard, **Up** and **Down** move through the results while you type. **Tab** moves between the title
   bar's buttons and the search box, and **Left** and **Right** move along the title bar.

The first button in the title bar picks where the file lands: the last active panel of its type, or a new panel. It
works for every type: an editor for a source file, and the matching preview for an image, a PDF, HTML, SVG, a CSV and
the rest. Rest the pointer on it to see which it is set to. It starts on
[Open files in](../../docs/preferences.md#editor.openTarget) each time.

Quick Open leaves out whatever the File Explorer hides and whatever Find in Files skips, in this project and in
every project. When the file you want sits in one of those folders, press **Show this project's hidden and search-excluded files** beside the
**?** in the title bar. It holds for that one search. To list them every time, turn off
[Quick Open hides excluded files](../../docs/preferences.md#editor.navigation.quickOpenExcludeHidden).

## Find and replace in a file

**An editor › Ctrl+F / Ctrl+H**

The find bar searches the file in the focused editor. It outlines every match as you type and fills the
current one, and a replace of every match is a single undo. While you work in the file with the bar still open, it
fades so you can read the text under it; click it or rest the pointer on it and it comes back.

1. Press **Ctrl+F** to find, or **Ctrl+H** (macOS: **Option+Cmd+F**) to find and replace.
2. Type what you are looking for. Turn on **match case** or **whole word** if you need them, or press **Alt+C** or **Alt+W** (Option+Cmd+C or Option+Cmd+W on a Mac) while you type.
3. Step through the matches with **F3** and **Shift+F3**.
4. Replace the current match with **Alt+Enter**, or all of them with **Ctrl+Alt+Enter**.

## Find in a preview or a terminal

**A preview or terminal › Ctrl+F**

The same find bar works in a terminal's scrollback and in Markdown, HTML and PDF previews. There it finds
text and leaves the content as it is. In a CSV or spreadsheet preview it searches every cell of the file or
sheet, and Next and Previous scroll the grid to each match. The bar sits below the column letters, so you can still
drag a column's edge while it is open. In a column too narrow for the match, the cell shows the text around it. A search
starts at the first match in the cell, row, column or block of cells you have selected. **F3** then goes on through the
rest of the sheet, row by row, and round to the start.

1. Click into the preview or terminal.
2. Press **Ctrl+F** and type.

## Search the whole project

**Anywhere (Ctrl+Shift+F)**

Find in Files searches every file in the project and lists each match in a panel of its own. Results arrive
as you type, grouped by file or by folder, and each one opens its file at the match.

The options row above the results sets how it matches: plain text, whole word, case or a regular
expression; which files it leaves out; and how it groups the results.

1. Press **Ctrl+Shift+F**. A search panel opens.
2. Type your search. Results appear as you type, grouped by file or folder.
3. Double-click a result, or arrow to it and press **Enter**, to open the file at the match.
4. Press **Escape** in the search box to go back to the panel you were in.

![Find in Files, grouped by file](images/finding/search-the-whole-project.png)

> [!TIP]
> A Markdown result opens its preview at the match when **Open Markdown files in** is set to Throng
> Preview.

## Replace across files

**Anywhere (Ctrl+Shift+H)**

Replace in Files renames something everywhere at once. You see every match before anything changes, and
you can replace one match, one file or the lot.

1. Press **Ctrl+Shift+H**. The search panel opens with its replace row showing.
2. Type what to find and what to replace it with.
3. Replace one match, one file, or everything.

> [!WARNING]
> throng warns you before a replace it cannot undo. Read that warning before you go on.

## Narrow a search

**The search panel's options, or File Explorer › right-click a folder › Search**

A search confined to one folder, or with build output left out, runs faster and gives you fewer results
to read.

1. To search one folder, right-click it in the File Explorer and choose **Search** ›.
2. Use the match options on the search panel.
3. Type patterns in **Also exclude** to leave things out of this search.

The global exclusions in [Search](../../docs/preferences.md#search) and each project's own exclusions apply
as well.
