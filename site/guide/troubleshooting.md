---
title: Troubleshooting
order: 19
---

# Troubleshooting

Something not working? Start here. Each section names what you'll see and how to get going again. If none
of them fits, the last one explains how to report it.

## The background service has stopped

**The status bar › daemon status**

Your terminals, projects and layouts live in a background service, the daemon, separate from the window. The daemon status at the right end of the main window's status bar shows how well throng can reach it: green while it answers, yellow while it is slow or coming back, red while throng cannot reach it at all. Point at it to read which.

While it is red, throng refuses anything that needs the daemon, such as closing a panel, tearing out a tab or renaming a project. Nothing on screen changes, the daemon status flashes, and one notice says why. The pointer turns to a not-allowed cursor over the buttons and rows that would be refused, menu items that need the daemon are greyed out, and panels, tabs and the rows in the side lists cannot be dragged. They all work again once the status turns green. You can still switch tabs, zoom and resize panels, which throng saves once the daemon answers, and you can still quit throng.

1. Look at the daemon status at the right of the status bar. Red means throng cannot reach the daemon.
2. Click it to restart the daemon. If its process is still running but not answering, throng asks first, because restarting ends it and the terminals it runs.
3. Wait for the status to turn green. A daemon that had stopped comes back with your terminals reattached, and throng reads your projects, categories and sub-workspaces again, so a window started while the daemon was down fills in. A terminal that could not start while it was down starts too.

A sub-workspace window shows a banner across its body while the daemon cannot be reached, with a **Restart Daemon** button that does the same. Once the daemon answers, the window loads on its own.

## The background service is slow to answer

**The row you clicked, then a notice**

Your projects, categories and sub-workspaces are saved by the background service, the daemon. While it is busy, for example when the disk is working hard just after you sign in, the row you clicked shows a turning busy mark, or the whole list does when you reorder it or add to it, and the daemon status in the status bar turns yellow. For most changes throng asks a second time on its own, and the mark stays until the change lands. If the second try also gets no answer, the daemon status turns red and a notice says throng can't reach the daemon.

1. Wait for the busy mark on the row to go, and the daemon status to turn green again.
2. If the status stays red, [restart the daemon](#the-background-service-has-stopped).
3. If it keeps happening, [find the logs](#find-the-logs): `main.log` and `daemon.log` record each time a process was held up, and for how long.

## A terminal will not start

**The terminal panel's banner**

A terminal that cannot start shows a banner across its panel with the reason, such as a shell that is no longer installed.

1. Read the banner on the panel.
2. Follow [When a terminal will not start](terminals.md#when-a-terminal-will-not-start).

## A file will not move, rename or delete

**The notice throng shows**

When a file will not move, rename or delete, another program or a terminal has it open. throng's notice names what holds it when the OS can tell.

1. Read the notice: it names what holds the file.
2. Follow [When a file will not move, rename or delete](files.md#when-a-file-will-not-move-rename-or-delete).

## Live updates stopped (Linux)

**The notice about the watch limit**

Linux limits how many folders one program can watch. When throng reaches that limit, the File Explorer stops following changes on disk and a notice explains how to raise it.

1. Read the notice.
2. Raise the limit as the notice and [Linux](../../docs/linux.md) explain.
3. Restart throng.

## throng says another copy is running

**Starting throng**

One throng runs at a time. Starting it again brings the open window forward.

1. Look for the window that is already open: opening throng again brings it forward.
2. If a notice says a different copy holds the background service, close that copy and try again.

Only one throng runs at a time. For more windows, use [sub-workspaces](sub-workspaces.md).

## throng says a newer version is installed

**The notice about the newer version**

When you install a new version while throng runs, the old copy keeps going and shows a notice. A restart moves you to the new version.

1. Read what the notice says will happen to your running terminals.
2. Restart throng to use the new version.

## throng will not start as root

**Starting throng on Linux or macOS**

throng will not run as root, because every file it touched would then belong to root.

1. Close the root shell you started it from.
2. Start throng as your own user.


## Find the logs

**Cog menu › Open Logs Folder**

throng writes logs of what it does to a folder on your machine. They stay there, with paths and names replaced by tokens.

1. Click the cog and choose **Open Logs Folder**.
2. Open the newest log.

How much gets logged is a [Logging setting](../../docs/preferences.md#logging).

## Report a problem

**Cog menu › About throng, then GitHub**

A report with the version, the steps and the logs is the one that gets fixed fastest.

1. Click the cog and choose **About throng**; note the version. **Esc** closes it.
2. Grab the logs (see the previous task).
3. [Open an issue](https://github.com/Bidthedog/throng/issues) with the version, what you did, what you
   expected and what happened, and attach the logs.

![The About throng window, with the version](images/troubleshooting/find-your-version.png)

> [!TIP]
> A failed panel's **Copy details** button copies everything a bug report needs about that failure.
