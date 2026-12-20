---
title: Previews
order: 11
---

# Previews

A preview shows a file rendered, the way it is meant to be read: Markdown, Mermaid diagrams, CSV grids,
spreadsheets, images, PDFs, SVG and HTML. Put one next to the editor and it follows your typing, which
beats flicking to a browser every thirty seconds. Preview settings are in the
[Previews reference](../../docs/preferences.md#previews).

## Open a preview of a file

**An editor's status bar › Open Preview, a file's menu › Open Preview, or drop a file on a preview**

A preview opens in a panel of its own, titled with the file's name and the preview type. You can open one
from the editor, from the File Explorer, or by dropping a file on a preview you already have.

1. Click **Open Preview** on the editor's status bar.
2. Or right-click the file in the File Explorer and choose **Open Preview**.
3. Or drag a file onto a preview panel.
4. Or choose a preview from a blank panel's **Panel Type**, then drag a file onto it.

If the file already has a preview, **Open Preview** takes you to it rather than opening a second.

![The SVG preview of a project's logo](images/previews/open-a-preview.png)

## Choose what opens when you open a file

**Cog menu › Settings › Editor › Previews**

Each file type has a default open action: the editor, a throng preview or your system's own program. A
click in the File Explorer or a followed link uses it.

1. Open [Previews](../../docs/preferences.md#previews) in Settings.
2. For each file type, choose the editor, a throng preview or your system's own program.
3. Choose whether opening another file reuses the preview you already have.

## Keep a file and its preview in step

**A preview beside its editor**

A preview beside its editor redraws as you type and scrolls with the editor, so the part you are writing
stays in view in both. While the caret is on screen in the editor, the preview shows the caret's line at
the same height, and keeps it there as you type and save.

1. Open the file in an editor, and its preview in a panel beside it.
2. Click a line: the preview brings its content into view, and a highlight shows on both for a moment. Moving to a line with the arrow keys brings its content into view too, without the highlight.
3. Type and save: the content you are editing stays where it is in the preview.
4. Scroll the editor until the caret is off screen, and the preview follows the editor's top line instead.
5. In a CSV preview, click a cell or a row number: its line in the editor comes into view, and the highlight shows on both.
6. Click **Open in Editor** in the preview to jump back to the source.

A Markdown or HTML preview also redraws an image it shows when that image file changes on disk, and shows
its missing-image state when the file is deleted. You keep your place in the page.

To read the file and its images again yourself, choose **Refresh** from the preview's title menu, or press
`Ctrl+F5` (`Shift+Cmd+F5` on macOS) in the preview.

## Move around a preview

**A preview**

A preview keeps a Back and Forward history like a browser, and offers a Go to list for its content:
headings in Markdown, pages in a PDF, rows in a CSV.

1. Press **Ctrl+G** for Go to Heading (Go to Page in a PDF, Go to Row in a CSV). The box dims this preview
   until you choose, or close it with **Esc**, its **✕** or a click on the dimmed preview.
2. Press **Alt+Left** and **Alt+Right** to step back and forward.
3. Drag with the middle mouse button to scroll. Zoom as you would any panel.
4. Point at a link. Its popup says how to follow it, and whether it stays in throng (internal) or leaves it
   (external). Hold **Ctrl** (macOS: **Cmd**) and the popup reads **Visit** followed by the whole address.
5. Read where a link goes in the small box at the bottom-left of the panel, just above the status bar, or near
   the bottom edge when the bar is hidden. It fades in while you point at the link. Tab to a link and the box
   stays until you move focus off it.

## Copy from a preview

**A preview › right-click**

You can paste rendered content into another program, keeping its formatting, or as plain text. Pictures
and diagrams copy as images.

1. Select what you want, then right-click. To select from the keyboard in a Markdown, PDF or HTML preview, press
   [Ctrl+Shift+M](../../docs/key-bindings.md#preview.caretBrowsing) for a text caret, as in a terminal, or right-click
   and choose **Enter Caret Selection Mode** to start it where you clicked. The arrows move it, Shift with them
   selects, **Ctrl+C** or **Ctrl+Shift+C** copies, and **Esc** or a left click puts it away. A right-click keeps the
   caret and the selection, so the menu's **Copy as** copies it.
2. Choose **Copy as** › **Rich Text** or **Plain Text**. The one marked **Ctrl+C** is the format the copy format
   setting picks, and the one **Ctrl+C** copies in.
3. For pictures and diagrams, choose **Copy Image**.
4. To copy the file's path, open the panel header's menu and choose **Copy Path**.

## Print a preview or save it as a PDF

**A preview › Ctrl+P**

Print Preview shows each page as it will print, with the printer, paper and layout controls beside it. The
same window saves a PDF when you want to send the document to someone.

1. Press **Ctrl+P**. Print Preview opens.
2. Choose the printer, paper, orientation, margins, fit, header and footer.
3. Check each page in the preview.
4. Click **Print**, or **Save as PDF…**.

> [!NOTE]
> The printout matches the pages shown, on white paper, whatever theme you use.

## When a preview cannot show a file

**The banner across the preview**

A preview that cannot show a file puts a banner across itself naming the reason, such as a file over the
size limit or one it cannot read.

A preview whose file is deleted keeps showing what it last read, under a banner saying the file could not be read or does not exist,
until you open something else in it.

1. Read the banner: it gives the reason.
2. Fix the cause, then click **Refresh**.

Size limits, and turning a preview type off altogether, are [Previews settings](../../docs/preferences.md#previews).
