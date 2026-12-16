---
title: 'More windows: sub-workspaces'
order: 4
---

# More windows: sub-workspaces

A sub-workspace is another window onto the same project. Put your terminals on the second screen and your
editor on the first, or keep a build log in view while you work in another tab. Sub-workspaces are listed
under the project in the Projects pane, and come back with it.

## Tear a tab or panel off into its own window

**Drag a tab or a panel's header past the edge of the window**

You can move part of your work to another screen in one drag. The tab or panel keeps running while it
moves, so a terminal carries on with its scrollback intact.

1. Drag a tab, or a panel by its header, beyond the edge of the window.
2. A ghost window follows the pointer.
3. Let go where you want the new window. It becomes a sub-workspace of the project.

## Show a tab or panel in another window as well

**Right-click a tab or panel › Sync to**

A synced copy shows the same terminal or file in a second window. Type in either and both update, because
they are two views of one panel.

1. Right-click the tab or the panel's header.
2. Choose **Sync to** › and a sub-workspace, or **New Sub-workspace**.
3. The copy opens there, and names the project it belongs to.

![A panel's menu, with Sync to and Send to Tab](images/sub-workspaces/move-panels-to-another-window.png)

> [!WARNING]
> **Close** on the copy removes the copy alone. **Destroy** removes the panel everywhere, terminal and all.

## Create and name a sub-workspace

**Projects pane › Sub-workspaces › +**

You can also start with an empty window and fill it as you go. Name it after the job it does, such as
"Logs", and the name shows in its title bar and in the Projects pane.

1. Click **+** in the **Sub-workspaces** panel under Projects.
2. Name it and press **Enter**. Focus goes back to **+**, so you can make another straight away.
3. Open it from its row when you need it: its **Open** button, or **Enter** on the row. The window opens empty and
   ready for tabs.

## Reopen, rename, recolour, reorder or destroy a sub-workspace

**Projects pane › Sub-workspaces › its row**

Each sub-workspace has a row under its project. A closed one keeps its tabs and panels, ready for the next
time you open it.

1. Use the buttons on its row to reopen or destroy it, or right-click it for **Open**, **Rename**,
   **Change Colour** and **Destroy**.
2. Double-click its name to rename it, or click its swatch to recolour it.
3. Drag its grip to reorder the list, or choose **Move '*name*' Up** or **Move '*name*' Down** on its menu.
4. From the keyboard, **Tab** past the panel's buttons into the list, move with the arrow keys, **Home** and
   **End**, and press **Enter** to open the highlighted sub-workspace. **Right** and **Left** move between its
   swatch and buttons, and **Escape** goes back to the row.
5. After a rename, focus goes back to the row. After you destroy one, focus moves to the row that takes its place.

Destroying a sub-workspace asks twice, because its panels go with it. If an editor in it holds unsaved changes,
throng asks to save, discard or cancel first, once for the whole action.

## Know how windows behave

**Any throng window**

throng's windows act as one app. Each comes forward by itself when you click it, and they open and close
together with the main window.

1. Click a window: it comes to the front on its own, without dragging the others with it.
2. Close the main window and the sub-workspaces close with it.
3. Reopen throng: each window comes back at its size and position.
4. A sub-workspace window takes the keyboard as the main window does: **Tab** walks its tab strip and workspace,
   and the [keyboard modes](layout.md#move-around-with-the-keyboard) work the same inside it.

> [!NOTE]
> On macOS, closing a window hides it, as Mac apps do.
