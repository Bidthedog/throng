[throng](../README.md) › [Docs](README.md) › Linux

# throng on Linux

throng runs on Linux from a [package or archive](install-linux.md), or
[from source](installation.md#running-from-source). Ubuntu 26.04 with GNOME is the reference desktop, and CI runs on
Ubuntu 24.04.

This page is the one list of what differs from Windows. Anything not listed here behaves the same.

## Display

The window runs through XWayland by default, where dragging a tab out and placing windows work as they do elsewhere.

A file dragged in from a file manager depends on the display mode: under XWayland, Shift moves it; under native Wayland it is always copied. Dragging a file out of the File Explorer into GNOME Files works only under native Wayland: under XWayland, GNOME Files takes nothing from it. Copy and Paste work in both. Drags inside the File Explorer behave the same in both.
[`window.nativeWayland`](preferences.md) runs it directly on Wayland instead. The `throng` command and `npm start` read that setting and pick the display backend.

Under native Wayland, Preferences and About can go behind the main window when you click it: the compositor is not told they belong to it. Under XWayland they stay above it.

## Key bindings

The defaults are the same as on Windows, with one difference. GNOME keeps `Ctrl+Shift+Alt` with the arrow keys to move the window to another workspace, so the panel moves ship only their letter chords on Linux: `Ctrl+Shift+Alt` with I, K, J or L for up, down, left or right. Windows and macOS have the arrows as a second chord. See [Focus & Zoom](key-bindings.md#focus--zoom).

Under XWayland, the keypad's `+` and `-` do nothing with `Ctrl+Alt`: the standard Linux keyboard layout makes those presses the X server's own video-mode switch, so XWayland keeps them and throng never sees them. Zoom a panel with `Ctrl+Alt+=` and `Ctrl+Alt+-` on the main row, or `Ctrl+wheel`. The keypad works for zoom under [native Wayland](preferences.md), or under XWayland once the layout's server keys are turned off: `gsettings set org.gnome.desktop.input-sources xkb-options "['srvrkeys:none']"` (on GNOME; add it to any options already set there).

The middle mouse button pastes nothing anywhere in throng, terminals included, unlike most Linux programs. Paste with `Ctrl+V` ([`Ctrl+Shift+V`](key-bindings.md#terminal) in a terminal) or the right-click menu. `Ctrl+MiddleClick` still resets a panel's zoom, and dragging with the middle button still moves around a preview. A program in a terminal that reads the mouse, such as tmux or vim, never receives the middle button, so it cannot paste its own buffer on a middle click either.

## Terminals

- Every shell in `/etc/shells` or on `PATH` that throng knows is offered: bash, zsh, fish, sh, dash, ksh, tcsh, pwsh and nu.
  Your login shell comes first, even one not in that list.
- A terminal's folder is read from the system, so no shell integration is needed for it.
- Terminals have no elevated mode. throng refuses to start as root, and `sudo` inside a terminal works as usual.
- bash older than 5.3 patch 20, which includes the bash in Ubuntu 26.04, can leave the cursor a few columns short of the
  end of a coloured prompt when a terminal gets wider, for example after moving it to a wider spot. Typing then
  overwrites the prompt; press Enter for a fresh one. The fix is in bash itself, and getting it into Ubuntu is
  [Launchpad bug 2173620](https://bugs.launchpad.net/bugs/2173620).

## Files

- Names are case-sensitive, so `README.md` and `readme.md` are two files. A backslash is an ordinary character in a name.
- Deleted files go to the Trash. Undo restores them from your home Trash or the Trash of the disk they were on.
- An open folder is not protected from being renamed or deleted by another program, because Linux has no way to hold one.
  throng notices and reports it instead.
- A project past the machine's limit on watched folders stops updating live, and the notice says so. Loaded projects
  you are not looking at use at most half of the limit. Folders the
  explorer and Find in Files both ignore, such as `node_modules` and `.git`, are not watched and do not count towards
  it. To raise the limit: `sudo sysctl fs.inotify.max_user_watches=524288`.
- throng uses your default file manager to show a file and to open a folder. That is the program registered for folders:
  `xdg-mime query default inode/directory` names it, and `xdg-mime default org.kde.dolphin.desktop inode/directory` sets it
  to Dolphin. Dolphin and GNOME Files select the file; some others may open only its folder. A default that runs in a
  terminal, such as ranger, cannot show a file for throng, so your desktop's own choice does.
- The dialogs for choosing a folder or a file, and for saving, match your default file manager when its own are installed.
  For Dolphin on a desktop other than Plasma, install `xdg-desktop-portal-kde`; GNOME Files uses `xdg-desktop-portal-gnome`,
  and Nemo, Caja and Thunar use `xdg-desktop-portal-gtk`. Otherwise you get your desktop's own dialog.
- Dolphin's folder dialog chooses the folder you select in the list, not the one you are in. To choose the folder you are
  in, go up a level and select it. To choose your home folder there, type its path in the project's folder box instead.
- **Open as throng project** is a folder menu item in Nemo and Dolphin. GNOME Files lists it under **Open With** instead.
- The Properties dialog has no button for the operating system's own Properties, because Linux has no standard one. It shows the owner, group and permissions instead.
- A file is treated as a program by its extension, as on Windows, so running a file with no extension is not warned about.

## Resource Monitor

- CPU, memory, disk and process details come from the system. Disk figures for another user's processes read as zero.
- Memory is what a process holds itself, without the shared libraries it has mapped, so it reads lower than the `RES` column in `top`.
- GPU use appears where the graphics driver publishes it, and otherwise says why it cannot.
- Per-process network use is unavailable, because Linux needs administrator rights to measure it.

## Not available

The taskbar and foreground hand-off features have no Linux equivalent yet, and their controls do not appear.

## The sandbox

throng keeps Electron's sandbox on. Ubuntu restricts the system feature that sandbox needs, so each checkout is allowed
once by a small AppArmor profile; see [running from source](installation.md#running-from-source). A package sets up its
own, and an archive [says what to do](install-linux.md#the-sandbox). The profile limits nothing else, so throng
can open any folder you can, including other Git repositories anywhere on the disk.
