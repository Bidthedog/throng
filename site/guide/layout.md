---
title: Tabs, panels and layout
order: 3
---

# Tabs, panels and layout

The centre of the window is a dock of tabs, and each tab holds panels. Arrange them however you work (an editor beside a terminal,
three terminals stacked, a preview on its own), and each project remembers
its own layout, splits, sizes and zoom included.

## Understand panes, tabs and panels

**The main window**

throng uses three words for the parts of its window, and the menus and this guide hold to them: a pane, a tab and a panel.

1. Find the three **panes**: Projects on the left, the workspace in the centre, and the File Explorer and
   Notifications on the right.
2. Look along the top of the workspace: those are its **tabs**.
3. Inside a tab are its **panels**. Each one is a terminal, an editor, a preview or a search.

![The window: Projects, a split workspace and the File Explorer](images/quick-start/find-your-way-around-the-window.png)

## Choose what a panel shows

**A blank panel › Panel Type**

A new panel is blank until you give it a job: a terminal, an editor, Find in Files, or a preview of one kind of
file. **Panel Type** starts on Terminal, or on the type the panel had before it went blank.

1. Open the **Panel Type** drop-down on a **Blank Panel**.
2. Choose what it should be. In a text box or on a checkbox, **Enter** moves to the next control. **Esc** closes an
   open list and leaves you on the field; the next **Esc** steps out of the panel.
3. Click **Confirm**, or press **Ctrl+Enter** (**Cmd+Enter** on macOS) anywhere on the form.

A preview chosen here opens empty and names the files it shows. Drag one onto it from the File Explorer, or select
the panel and open one there. Any other file makes the panel flash and opens nothing.

To start again, choose **Clear panel type** from the panel's menu; it goes back to blank.

## Use the tab strip

**The strip along the top of the workspace**

The tab strip holds the project's tabs, each its own arrangement of panels, and the buttons that manage them.

1. Click a tab to open it. Drag it along the strip to reorder it, and click its ✕ to destroy it. A title in
   *italics* is a tab you have not opened since its project loaded: its panels start when you first open it.
2. Click **New tab** at the end of the strip to add a tab. Drop a panel's header on it to move that panel into a
   new tab.
3. When there are more tabs than fit, the arrows at each end scroll to the hidden ones, and **Show all tabs** (▾)
   lists every tab.
4. From the keyboard, Tab to the strip, move along its tabs and buttons with **Left** and **Right**, and press
   **Enter** to open a tab. **Ctrl+Shift+PageDown** and **Ctrl+Shift+PageUp** go to the next and previous tab
   from anywhere.
5. However you switch tabs, by click, key or menu, focus lands on the tab itself, not in its panels. Tab on to the
   workspace and press **Enter** to go into them.

## Add, rename, reorder and close tabs

**The tab strip along the top of the workspace**

Tabs keep separate jobs apart within one project, each with its own panels and layout.

1. Click **+** on the tab strip, or press **Enter** on it, to add a tab. Where it lands is a
   [Tabs setting](../../docs/preferences.md#tabs). Type a name and press **Enter**, or press **Esc** to keep the one it
   has. Either way focus lands on the new tab in the strip, as after any tab switch.
2. Double-click a tab, or press **Ctrl+Shift+Alt+F2**, to rename it. With the keyboard on a tab in the strip,
   **F2** renames it and **Delete** destroys it.
3. Drag a tab to reorder it, or choose **Move '*name*' Left** or **Move '*name*' Right** on its menu.
4. Rest the pointer on a tab's close button, then click it to close the tab. Destroying a tab, or every other tab,
   first asks about unsaved files, once for the whole action and naming each one. Its confirmation then says what
   will end. If a panel in the tab also appears in a sub-workspace, a highlighted warning names that
   sub-workspace and says the panel leaves it.

> [!NOTE]
> A tab's close button only acts once the pointer has rested on it, so a click in passing never closes a
> tab by accident.

## Find a tab when you have many

**The tab strip › ▾, or anywhere (Ctrl+Shift+Alt+T)**

The tab list finds any tab by name, however many the strip holds.

1. Click **▾** at the end of the tab strip, or press **Ctrl+Shift+Alt+T**.
2. Type part of the tab's name.
3. Pick it with the arrow keys and **Enter**. Opened from **▾** with the keyboard, focus stays on **▾**.
4. To step to the neighbouring tab, press **Ctrl+Shift+PageDown** or **Ctrl+Shift+PageUp**, from anywhere, a
   terminal included. Or right-click a tab and choose **Next Tab** or **Previous Tab**. They wrap round at the ends.

A crowded strip also scrolls, with arrows and counts at either end, and resting on a tab shows its popover.

## Split a panel

**A panel's header › +, or anywhere (Ctrl+Shift+Alt+End, then an arrow)**

Splitting a panel gives you two in its place, side by side or one above the other.

1. Click **+** in the panel's header.
2. Choose **Split Down**, **Split Up**, **Split Right** or **Split Left**.
3. Give the new, blank panel its job.

![The split menu on a panel's header](images/layout/split-the-workspace.png)

> [!TIP]
> From the keyboard, press **Ctrl+Shift+Alt+End**, let go, then press an arrow: the split goes that way.

## Resize panels and side panes

**The divider between two panels or panes**

Dragging a divider gives one panel or pane more room at its neighbour's expense.

1. Point at the divider until the pointer changes.
2. Drag it.

Each side pane's widest size is a [Window setting](../../docs/preferences.md#window).

## Scroll with the scrollbars

**Any scrollbar**

A scrollbar drags from any point on its thumb, the bar that shows where you are, and can take you straight to a place in a long file.

1. Point at a scrollbar. The pointer turns into a left-right arrow on a horizontal bar and an up-down arrow on a vertical one.
2. Drag the thumb to scroll.
3. Hold **Ctrl** (macOS: **Cmd**) and click anywhere on the bar to jump there. Keep the button held to carry on dragging from that place.

## Rearrange panels by dragging

**A panel's header › drag**

You can drag any panel to a new place in its tab, or into another tab, by its header.

1. Drag a panel by its header.
2. Drop it on another panel's edge to dock it there, or on its centre to stack the two.
3. Drop at the very edge of the panel area to run the whole length of that side.
4. To move it to another tab, hold it over that tab until it switches, then drop.

Press **Esc** to cancel a drag.

## Move a panel to another tab

**A panel's menu › Send to Tab**

Send to Tab moves a panel, still running, into another tab.

1. Right-click the panel.
2. Choose **Send to Tab** › and the tab.

Or drag the panel onto a tab, or onto the tab strip's **+** to give it a new tab of its own.

## Concentrate on one panel

**A panel's header › ⤢, or anywhere (Shift+Alt+Enter)**

Focus Mode gives one panel the whole tab, with the side panes folded away, until you leave it.

1. Click **⤢** in its header, choose **Enter Focus Mode**, or press **Shift+Alt+Enter**.
2. The tab's other panels hide and both side panes fold away.
3. Do the same again, or press **Esc**, to put everything back.

While a panel is in Focus Mode its status bar is highlighted and names the mode, with the key that leaves it. Terminals
do this too when their status bar is shown.

## Zoom text in panels or the whole window

**Anywhere**

Panel zoom changes the text size of every panel of one type. Window zoom scales the whole window.

1. Press **Ctrl+Alt++** or **Ctrl+Alt+-** (or **Ctrl+wheel**) to zoom panels of the focused panel's type.
2. Press **Ctrl+Shift+Alt++** or **Ctrl+Shift+Alt+-** to zoom the whole window, and **Ctrl+Shift+Alt+0** to reset it.
3. Press **F11** for full screen (macOS: **Ctrl+Cmd+F**).

Every zoom chord is in the [Zoom reference](../../docs/key-bindings.md#zoom).

## Show and hide the side panes

**Each pane's arrow button, or anywhere (Ctrl+Shift+Alt+U / O)**

Each side pane folds to a slim rail, leaving its width to the workspace.

1. Click the arrow on a side pane to collapse it, or press **Ctrl+Shift+Alt+U** (Projects) or
   **Ctrl+Shift+Alt+O** (File Explorer).
2. A collapsed pane becomes a slim rail with a summary; click it to open the pane again.

On a narrow window the panes fold away by themselves. Each project remembers which are open.

## Read the status bar

**The strip along the bottom of the window**

The status bar shows the state of throng at a glance: where you are working, which keyboard mode you are in, and
what throng is using.

1. On the left, read the active project's folder.
2. In the middle, read the keyboard mode: outlined in App Mode, filled in the others. Beside it, **(Keyboard)** or
   **(Mouse)** names the input you used last. The modes are explained in
   [Move around with the keyboard](#move-around-with-the-keyboard).
3. On the right, read throng's own CPU, memory, GPU and disk use. Click the figures to open the Resource Monitor
   ([See what throng is using](resources.md#see-what-throng-is-using)).
4. If throng's terminal service stops, a warning appears at the right-hand end. Click it to restart the service.

## Use the title bar's buttons

**The right-hand end of the title bar**

The buttons at the right of the title bar reach throng's settings and help, and size the window.

1. Click the cog for throng's menu: **Settings**, **Key Bindings**, **Themes**, the logs folder, the Resource
   Monitor, help and **About throng**.
2. Click **?** to open this guide at the page for whatever has focus. **F1** does the same from anywhere.
3. Minimise, maximise or close the window with the last three buttons.
4. From the keyboard, Tab to the buttons and move along them with **Left** and **Right**.

## Move around with the keyboard

**Anywhere**

The keyboard works in five modes, one inside the next: **App Mode** walks the window, **Workspace Mode** moves
between the panels of a tab, **Panel Mode** moves round one panel, **Panel Body Mode** works inside it, and **Caret
Selection Mode** moves a caret through a preview's or a terminal's text. **Enter** goes one mode in and **Esc** one
mode out. The middle of the status bar, in the main window and in a sub-workspace window, names the mode you are in, outlined in App
Mode and filled in the others. This section is App Mode; the three after it cover the others.

In App Mode the window is a ring of sections, and **Tab** walks it. Each section draws a highlight round itself while the
keyboard is in it, and nothing takes focus away from it until you press **Enter** or an arrow key. The ring runs:
the Projects header, the project list, the Sub-workspaces header, the sub-workspace list, the tab strip, the
workspace body, the File Explorer header, its toolbar, the file tree, the Notifications header, the notification
list, the status bar and the window controls (settings, help, minimise, maximise, close), then back to the
Projects header. A pane you have hidden, or a panel you have minimised, drops out of the ring.

1. Press **Tab** to go to the next section, **Shift+Tab** for the one before.
2. Inside a section, use the arrow keys. **Left** and **Right** move between a header's buttons, and between the
   tabs and then the strip's own buttons, going round from the last to the first and back. **Up** and **Down** move
   through a list. On a project category's header,
   **Left** folds the category and **Right** unfolds it.
3. In the tab strip, press **Enter** to open the highlighted tab.
4. On the workspace, the whole of it is highlighted. Press **Enter** to move between its panels in
   [Workspace Mode](#move-between-panels-workspace-mode).
5. Press **Ctrl+Shift+Alt+S** to go on to the next section, or **Ctrl+Shift+Alt+A** to go back to the one before.
   Both work from anywhere in the window, inside a panel too.
6. Press **Ctrl+Shift+Alt+B**, **N** or **M** to jump straight to Projects, the workspace or the File Explorer, and
   **Shift+F10** to open the menu for whatever has focus.
7. Press **Enter** on a side pane's Hide or Show button and focus lands on the button that undoes it, so **Enter**
   toggles it straight back. **Ctrl+Shift+Alt+U** and **Ctrl+Shift+Alt+O** hide or show Projects and the File Explorer
   and leave focus where it is, unless it was inside the pane they hid. A panel's Focus Mode button
   works the same way: focus stays on it in Focus Mode and out.
8. On a project, sub-workspace or notification, **Right** and **Left** move between its buttons, and the row stays
   highlighted, so you can see which one they act on. On a project or sub-workspace, **F2** renames it and **Delete**
   removes the project or destroys the sub-workspace, after the same confirmations as its menu.
9. Cancel a new project or sub-workspace with **Esc**, or finish with the File Explorer toolbar's **New folder**,
   **Delete**, **Quick Open** or **Find in Files** (Esc in its search box), and focus goes back to the button you started from. Tab back into a header or toolbar
   and focus lands on the button you last left it on.
10. In any dialog, **Left** and **Right** move between its buttons, and the focused one is ringed clear of its fill.
11. Open a file with **Enter** in the File Explorer or Quick Open and its panel is highlighted in Workspace Mode.
    Press **Enter** twice to work in it.
12. Close a dialog with **Esc** and focus returns to where you were before it opened, even when you opened it from a
    menu.

See [Focus & Zoom](../../docs/key-bindings.md#focus--zoom) for the rest.

## Move between panels: Workspace Mode

**The workspace › Enter**

Workspace Mode highlights one panel of the tab at a time, its whole border drawn in the highlight colour. Moving the
highlight makes that panel the active one, and leaves what is inside it alone.

1. In App Mode, press **Enter** on the workspace. The active panel is highlighted.
2. Press an arrow key to move the highlight to the panel in that direction. **Ctrl+Shift+Alt** with **I**, **J**, **K**
   or **L** (up, left, down, right) does the same from anywhere, and on Windows and macOS so do the
   **Ctrl+Shift+Alt+Arrows**.
3. Press **Tab** to go to the tab's next panel, **Shift+Tab** to the one before, going round at the ends.
4. Press **Enter** to go into the highlighted panel in [Panel Mode](#work-with-one-panel-panel-mode), or **Esc** to go
   back to App Mode with the workspace highlighted.

## Work with one panel: Panel Mode

**A highlighted panel › Enter**

Panel Mode moves round one panel's title bar, body and status bar, each highlighted on its own. **Tab** never leaves
the panel here.

1. In Workspace Mode, press **Enter**. The panel's body is highlighted.
2. Press **Tab** or **Shift+Tab** to move between the title bar, the body and the status bar.
3. On the title bar or the status bar, **Left** and **Right** move along its buttons. **Shift+F10** does what a
   right-click on the highlighted button does: it opens that button's own menu, or nothing if it has none.
4. On the body, press **Enter** to work inside the panel in
   [Panel Body Mode](#work-inside-a-panel-panel-body-mode).
5. Press **Esc** to go back to Workspace Mode with the panel highlighted. The panel moves
   (**Ctrl+Shift+Alt** with **I**, **J**, **K** or **L**) also go there, highlighting the next panel.

## Work inside a panel: Panel Body Mode

**A panel's highlighted body › Enter**

In Panel Body Mode every key is the panel's own: a terminal completes with **Tab** and an editor indents with it, and
**Tab** never takes you out of the body. In a table, a PDF, a page or a picture, the arrow keys work at once. A
picture's, SVG's, diagram's or PDF's view buttons are one stop: **Tab** moves between them and the picture or pages,
**Left** and **Right** move along them, and the arrows move the picture or pages while they are focused.

1. In Panel Mode, press **Enter** on the body. The body stays highlighted while you work, the same in every kind of
   panel, its box a pixel thicker than in Panel Mode. A click into a panel highlights only its border, until you
   press a key there: the body is highlighted from that key on.
2. Work as usual. The panel moves take you into the next panel's content, so you can keep typing.
3. Press **Esc** to go back to Panel Mode with the body highlighted, where the panel leaves **Esc** unused: a preview,
   Find in Files, or an editor with no find bar open and one cursor. A terminal always keeps **Esc** for the program
   running in it.
4. Press **Ctrl+Shift+Alt+Z** to go back one mode from anywhere, a terminal included. Each press goes one mode
   further out, as far as App Mode.
5. To select text without the mouse in a preview or a terminal, press **Ctrl+Shift+M**, or choose **Enter Caret
   Selection Mode** on its menu: that is Caret Selection Mode. Chosen from a preview's menu, the caret starts where
   you opened it. The caret is a bar in the highlight colour, in every panel type. The arrows move it, Shift with them
   selects, **Ctrl+C** or **Ctrl+Shift+C** copies (**Copied to clipboard** shows where the selection ends), and
   **Esc** goes back to Panel Body Mode, in a terminal too. A right-click keeps the caret and the selection, and on its
   menu the row reads **Leave Caret Selection Mode** and does what **Esc** does. A left or middle click anywhere in
   the panel goes back to Panel Body Mode, and clears the selection.

## Close a panel

**A panel's menu › Destroy Panel, its header ✕, or Ctrl+Shift+Alt+F4**

Destroying a panel removes it from its tab, and ends a terminal's program with it. A click on **✕** leaves focus
where it was: closing a panel while you work in the File Explorer keeps the File Explorer focused and its selection
where it is.

1. Choose **Destroy Panel** from the panel's menu, click **✕** in its header, or press
   **Ctrl+Shift+Alt+F4**.
2. Confirm if asked. Which actions ask first is a [Confirmations setting](../../docs/preferences.md#confirmations).

> [!WARNING]
> Destroying a terminal panel ends whatever is running in it. Previews and panels shown in another window
> offer **Close** instead, which leaves the original alone.

## Read a panel's header

**The strip along the top of every panel**

A panel's header names what it is and shows whether it needs you.

1. Read the type icon and the title.
2. Look for the file it shows, an unsaved dot, an attention mark and, for an elevated terminal, **ADMIN**.
3. On an editor or a preview, the first two buttons open the file in your system's default program and find it in
   the File Explorer. They are greyed out, with the reason on hover, while the document has no file.
4. Right-click the header for the panel's menu: its file, its layout and its links to other panels, such as Split,
   Copy Path, Encoding and Print. Right-click inside the panel for what acts on the content you point at, such as
   Copy, Find and Wrap.

When a panel is too narrow for all its buttons, a single menu button takes the place of the buttons and the **✕**.
Click it, or press Enter on it, for a menu of every button the wide panel shows, in the same order, with Close last.
Widen the panel and the buttons come back. Every one also stays on the panel's menu.

## When a panel fails

**The failed panel's banner**

A panel that fails shows a banner with the reason and a way to try again.

1. Read the banner.
2. Click **Try again**.
3. If it fails again, click **Copy details** for a bug report, or **Clear panel type** to start afresh.
