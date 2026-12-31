# Changelog

What changed in each release of throng, written for someone deciding whether to take an update.

<!--
  HOW THIS FILE IS USED — it is not decoration.

  The release pipeline reads the section for the version being published and puts it at the top of
  the GitHub Release body, above the fixed footer (the unrecognised-app warning, the checksum table
  and the source commit). Publication is REFUSED, with no override, when the section for that
  version is missing, empty, or headed with a different version.

  So: add to `## Unreleased` as work merges, and rename that heading to the version at release
  preparation time, BEFORE the tag is pushed. The review that matters happens on this file's diff.

  FORMAT — the parser is deliberately narrow so that it can refuse:
    - A release is an `## <exact version>` heading, optionally followed by an em-dash and a date.
    - Group entries under `### Added`, `### Fixed`, `### Changed`, `### Removed` or
      `### Known issues`. An unrecognised heading is passed through rather than dropped.
    - Entries are `-` list items, one line each, written in user terms rather than commit terms.
    - A release with genuinely nothing user-visible carries exactly one entry, the literal line
      `- No user-visible changes in this release.` Anything else that is empty is a refusal.
    - HTML comments (including this one) never reach a release body.

  The 1.0.0-alpha1, alpha2 and alpha3 sections below were RECONSTRUCTED after those releases
  shipped, from the work between their tags. They were not reviewed at the time, because this file
  did not exist yet.
-->

## Unreleased

### Fixed

- A save, a Replace All and a ticked task write only to the file throng checked is in your project. When a link takes the place of the file or its folder meanwhile, the save fails and your text is kept.
- When a CSV Preview Editor cannot save, it says so and why. **Save All** also says when a save stopped part-way and left a file holding only part of its text.
- When saving or resetting your settings, key bindings or a theme leaves a file holding only part of its text, throng says so, where before it said that nothing was changed.
- After a save that left a file holding only part of your text, throng keeps the text's own encoding, tells you each time another program then changes the file, and no longer takes its own unfinished save for such a change.
- **Revert** loads what the file holds now when another program has changed it, as the "File changed on disk" notice says. After a save that left the file holding only part of your text, it brings back the last saved text, where before it did nothing.

## 1.0.0-rc3 — 2026-12-31

### Fixed

- On Linux, showing a file and choosing a folder or where to save use your default file manager, not whichever one the desktop prefers. ([#932](https://github.com/Bidthedog/throng/issues/932))
- throng always quits once you choose to close it. A closing step that gets stuck is given up after a time limit, where before it could keep the window open for good. ([#933](https://github.com/Bidthedog/throng/issues/933))
- **Terminate all** ends every terminal even when throng's background service is slow to answer as you close.
- On Linux, throng looks for the program that opens a file, folder or web address only in the absolute folders on your `PATH`. Terminals keep the `PATH` you set.
- throng never picks a program from a project's folder, or from the folder it was started in, when a symbolic link leads there or passes through it.
- When throng starts, it waits until it knows your projects before it looks for the programs it offers, so none comes from a project's folder.
- The program dialog at start shows the programs that are found while it is open, and asks again about any found after you confirm. The path it found is filled in, also for a program you installed since the last start.
- On Linux, restarting throng from the notice about a newly installed version always keeps your `PATH` in its terminals.
- throng quits and restarts when a file or folder it was reading is on a network drive that has stopped answering, where before it could stay running with no window.
- A program you clear in Preferences stays cleared, and throng does not ask about it again when it is installed later.
- When a program has moved by the time you confirm the program dialog, the dialog says so beside it, offers where it is now, and keeps everything else you entered.
- The program dialog closes once your choices are saved, also when throng cannot record that you have seen it, as on a full disk.
- A program you pick with **Browse** in the program dialog is kept when throng finds other programs while you choose.
- Zooming a PDF far out and straight back in keeps its text selectable.
- Closing throng while a large file is still being saved waits up to 20 seconds for the save to finish, and **Cancel** keeps throng open during that wait.
- A save that runs out of disk space always says so, leaves the file as it was and keeps your text unsaved in the editor, for a file throng has to write in place too. The same goes for your settings. When a file cannot be left as it was, the editor says so and keeps your text.

## 1.0.0-rc2 — 2026-12-30

### Added

- A project that takes a moment to load shows a progress bar on its row, naming what is loading. ([guide](https://throng-ide.com/guide/projects/#read-a-projects-row-at-a-glance), [#923](https://github.com/Bidthedog/throng/issues/923))

### Fixed

- throng no longer freezes while a project or a tab opens, or when you switch between projects. ([#922](https://github.com/Bidthedog/throng/issues/922))
- Collapsing or expanding a project category takes effect at once. ([#924](https://github.com/Bidthedog/throng/issues/924))
- A zoomed-in PDF page scrolls to its left edge in the Side by Side layout. ([#926](https://github.com/Bidthedog/throng/issues/926))

## 1.0.0-rc1 — 2026-12-28

### Added

- Right-click **Back** or **Forward** in a panel's title bar, or press `Shift+F10` on it, to list the files in that direction and go straight to one. ([guide](https://throng-ide.com/guide/editing/#go-back-to-where-you-were), [#847](https://github.com/Bidthedog/throng/issues/847))
- `Ctrl+F5` (`Shift+Cmd+F5` on macOS) refreshes the focused preview, as the Refresh row on its title menu does, and
  the row shows the key. ([guide](https://throng-ide.com/guide/previews/#keep-a-file-and-its-preview-in-step), [#849](https://github.com/Bidthedog/throng/issues/849))
- **Caret Selection Mode** (`Ctrl+Shift+M`, `Shift+Cmd+M` in a preview on macOS) puts a text caret in a terminal or a Markdown, PDF or HTML preview, so you can select and copy its text from the keyboard. ([guide](https://throng-ide.com/guide/previews/#copy-from-a-preview), [#442](https://github.com/Bidthedog/throng/issues/442))
- A terminal has a **Copy** key, `Ctrl+Shift+C` (`Cmd+C` on macOS), and a **Links** submenu that opens any link on screen. ([guide](https://throng-ide.com/guide/terminals/#follow-links-in-terminal-output), [#442](https://github.com/Bidthedog/throng/issues/442))
- The Help window, sub-workspace windows, workbook sheets, grid rows and columns, and the panning of diagrams and pictures all work from the keyboard. ([guide](https://throng-ide.com/guide/layout/#move-around-with-the-keyboard), [#442](https://github.com/Bidthedog/throng/issues/442))
- **Move Left** and **Move Right** on a tab's menu, and **Move Up** and **Move Down** on a project's or sub-workspace's, reorder them without dragging. ([guide](https://throng-ide.com/guide/layout/#add-rename-reorder-and-close-tabs), [#442](https://github.com/Bidthedog/throng/issues/442))
- The status bar always shows the state of throng's background service: green, yellow while it is slow, red when it cannot be reached. Red is a button that restarts it. ([guide](https://throng-ide.com/guide/troubleshooting/#the-background-service-has-stopped), [#860](https://github.com/Bidthedog/throng/issues/860))
- **Open In** can send a file to a new tab or any other tab, as an editor or as a preview. ([guide](https://throng-ide.com/guide/files/#open-a-file))
- With Synchronise Scrolling on, clicking a line in an editor flashes it and its content in the preview, and clicking a row in a CSV preview flashes its line in the editor. ([guide](https://throng-ide.com/guide/previews/#keep-a-file-and-its-preview-in-step))
- `Ctrl+click` (`Cmd+click` on macOS) on a scrollbar jumps to that place. ([guide](https://throng-ide.com/guide/layout/#scroll-with-the-scrollbars), [#862](https://github.com/Bidthedog/throng/issues/862))

### Changed

- Right-clicking a button in a panel's title bar, such as Focus Mode, Split or ✕, no longer opens the panel's title menu. Right-click anywhere else on the title bar for it. ([guide](https://throng-ide.com/guide/editing/#go-back-to-where-you-were), [#847](https://github.com/Bidthedog/throng/issues/847))
- A tab you have not opened since its project loaded has its title in italics, in the tab strip and in **Show all tabs**. ([guide](https://throng-ide.com/guide/layout/#use-the-tab-strip), [#905](https://github.com/Bidthedog/throng/issues/905))
- Clicking a panel's ✕ leaves focus where it was, so the File Explorer keeps its selection when you close a panel from it. ([guide](https://throng-ide.com/guide/layout/#close-a-panel), [#852](https://github.com/Bidthedog/throng/issues/852))
- A Markdown or HTML preview redraws an image it shows when the image file changes, appears or is deleted on disk,
  and you keep your place. Refresh reloads a Markdown preview's images too. ([guide](https://throng-ide.com/guide/previews/#keep-a-file-and-its-preview-in-step), [#848](https://github.com/Bidthedog/throng/issues/848))
- While the background service cannot be reached, throng disables every control that needs it instead of letting the action fail. They come back, and your projects and sub-workspaces reload, once it answers. ([guide](https://throng-ide.com/guide/troubleshooting/#the-background-service-has-stopped), [#860](https://github.com/Bidthedog/throng/issues/860))
- Find in a CSV or spreadsheet preview starts in the selected cell, row, column or block, brings each match to the middle of the view, and shows it inside a column too narrow for the whole text. ([guide](https://throng-ide.com/guide/finding/#find-in-a-preview-or-a-terminal))
- Dragging the edge of one selected column in a CSV or spreadsheet sizes them all. ([guide](https://throng-ide.com/guide/csv-and-spreadsheets/#set-column-widths-and-edit-long-cells))

### Fixed

- On Windows, a background component left running by throng started as administrator takes requests only from
  programs running as administrator, whatever the system's default owner policy. A program running with normal rights
  can no longer use it to start an administrator terminal without a UAC prompt. throng started normally shows a notice saying to start throng as administrator to get back to
  those terminals. ([guide](https://throng-ide.com/guide/terminals/#run-a-terminal-as-administrator-windows), [#880](https://github.com/Bidthedog/throng/issues/880))
- An editor with no unsaved changes no longer comes back after a restart showing older text marked unsaved. An edit
  you undid, or a file another program changed while it was open, left a recovery copy behind that replaced the newer
  file's text on the next start.
  ([guide](https://throng-ide.com/guide/editing/#get-your-work-back-after-a-crash), [#881](https://github.com/Bidthedog/throng/issues/881))
- On Windows, other accounts on the machine can no longer open throng's pipes. Each pipe had the system's default
  access list, which lets every account open it for reading; it now admits only your account, or only programs
  running as administrator where that is the rule. ([#893](https://github.com/Bidthedog/throng/issues/893))
- Find in a CSV or spreadsheet preview searches every cell of the file or sheet, not only the cells on screen and
  near it, and Next and Previous scroll the grid to each match.
  ([guide](https://throng-ide.com/guide/finding/#find-in-a-preview-or-a-terminal), [#875](https://github.com/Bidthedog/throng/issues/875))
- With Synchronise Scrolling on, the line you are editing anchors the preview beside it: the preview shows that line's
  content at the height the line has in the editor, and keeps it there as you type and save, rather than jumping.
  ([guide](https://throng-ide.com/guide/previews/#keep-a-file-and-its-preview-in-step), [#854](https://github.com/Bidthedog/throng/issues/854))
- Expanding a category, or another change in the Projects or Sub-workspaces list, no longer fails when the background service is briefly busy. throng asks a second time and shows a busy mark while it waits, and saving no longer makes the service wait for the disk. A change that still gets no answer says so in plain words. ([guide](https://throng-ide.com/guide/troubleshooting/#the-background-service-is-slow-to-answer), [#860](https://github.com/Bidthedog/throng/issues/860))
- Find in a PDF preview tints each match instead of covering it with a solid box, so the matched word stays readable.
  The two tints are theme settings of their own, PDF Find Match Highlight and PDF Find Current Match Highlight. ([#850](https://github.com/Bidthedog/throng/issues/850))
- A CSV Preview Editor's unsaved edits come back after a crash, marked unsaved, as an editor's do. They were lost
  when no text editor had the file open.
  ([guide](https://throng-ide.com/guide/csv-and-spreadsheets/#edit-a-csv-file-as-a-grid), [#882](https://github.com/Bidthedog/throng/issues/882))
- Find in a PDF preview no longer leaves match outlines behind when you scroll the PDF or step between pages. ([#851](https://github.com/Bidthedog/throng/issues/851))
- A PDF preview that reloads while you scroll it draws every page from the new file. A page could stay blank before. ([#853](https://github.com/Bidthedog/throng/issues/853))
- With Auto Save on, closing a window no longer brings back a file you deleted while an editor had it open. Only
  Save or Save As writes it back. ([#883](https://github.com/Bidthedog/throng/issues/883))
- Find in a PDF preview counts every match at once and wraps to the true first and last match, however long the PDF. ([guide](https://throng-ide.com/guide/finding/#find-in-a-preview-or-a-terminal))
- Following a link to a path that does not exist shows a notice. It could open the parent folder, or your home folder on Linux and macOS. ([guide](https://throng-ide.com/guide/terminals/#follow-links-in-terminal-output), [#845](https://github.com/Bidthedog/throng/issues/845))
- Restarting the background service works when an earlier throng left it frozen. ([guide](https://throng-ide.com/guide/troubleshooting/#the-background-service-has-stopped), [#860](https://github.com/Bidthedog/throng/issues/860))
- Refresh, a file changing on disk and resizing a panel no longer move your place in a PDF or Markdown preview. ([guide](https://throng-ide.com/guide/previews/#keep-a-file-and-its-preview-in-step), [#849](https://github.com/Bidthedog/throng/issues/849))
- Dragging a CSV or spreadsheet scrollbar no longer shows an empty grid, and dragging a selection past the edge keeps scrolling.
- Notifications no longer cover the status bar, and one you expand in the Notifications panel grows downwards.
- A symbolic link or junction that points outside the project, or at nothing, can be deleted, renamed, moved and copied. Its target is never touched. ([#889](https://github.com/Bidthedog/throng/issues/889))
- Copying or moving a folder keeps its relative symbolic links relative. They pointed back into the original folder, and broke after a move to another drive. ([#886](https://github.com/Bidthedog/throng/issues/886))
- On Windows, undoing a delete no longer restores a file with the same name and a different extension. ([#887](https://github.com/Bidthedog/throng/issues/887))
- A link to a file that ends in `/` or `\` opens as a file, so a program or script it names no longer runs. ([#879](https://github.com/Bidthedog/throng/issues/879))
- A path in brackets or quotes ends its link at a known file extension, so the words after it are no longer part of the link. ([#845](https://github.com/Bidthedog/throng/issues/845))
- A project whose layout cannot be loaded says so and offers **Try again**. It showed the previous project's layout, and saved your changes into that project. ([#884](https://github.com/Bidthedog/throng/issues/884))
- Renaming, recolouring, deleting or reordering a sub-workspace shows a notice when it fails, and puts back the old colour or order. ([#888](https://github.com/Bidthedog/throng/issues/888))
- A malformed SVG in an icon pack no longer holds up start-up. An icon file over 1 MB is not read, and the default icon is drawn. ([guide](https://throng-ide.com/guide/themes-and-icons/), [#885](https://github.com/Bidthedog/throng/issues/885))
- Find in a CSV or spreadsheet preview outlines each match, so the text stays readable, and scrolls sideways to it. ([#855](https://github.com/Bidthedog/throng/issues/855), [#856](https://github.com/Bidthedog/throng/issues/856))
- The first key you press in a panel you clicked into draws the keyboard box round the panel's body. ([#846](https://github.com/Bidthedog/throng/issues/846))
- Follow active file scrolls to the file in a tall File Explorer, and a file dropped on a preview that shows a banner opens.

## 1.0.0-beta5 — 2026-12-09

### Added

- The File Explorer has icons for PDFs (in red), word-processor documents and Mermaid diagrams, and draws more image
  and spreadsheet formats as images and spreadsheets. A badge on a file's icon marks one throng cannot open, which a
  double-click opens in your operating system's program, and the row's popover says so under the path. ([guide](https://throng-ide.com/guide/files/#recognise-files-at-a-glance), [#799](https://github.com/Bidthedog/throng/issues/799))
- In a CSV or a spreadsheet, double-click the edge of any selected column to fit every selected column, or the whole
  table after Select All. Every grid menu offers Auto Fit Columns, Column Width and Reset Column Widths for the selected columns. ([guide](https://throng-ide.com/guide/csv-and-spreadsheets/#set-column-widths-and-edit-long-cells), [#769](https://github.com/Bidthedog/throng/issues/769))
- A spreadsheet preview can wrap its cells and lock its first row and column, from buttons on its status bar and rows
  in its menus, as a CSV can. ([guide](https://throng-ide.com/guide/csv-and-spreadsheets/#keep-headers-in-view-and-wrap-text))
- A Markdown preview's status bar and menu carry a Show front matter toggle, which shows or hides the front matter
  in every Markdown preview. ([guide](https://throng-ide.com/guide/markdown/#show-front-matter), [#772](https://github.com/Bidthedog/throng/issues/772))

### Changed

- Every panel that shows a file, an editor or a preview, follows under one setting, **Follow the active file**, and
  the File Explorer toolbar gains a toggle for it. The tree opens the file's folders, centres its row and flashes it
  once. ([guide](https://throng-ide.com/guide/files/#use-the-file-explorer-toolbar), [#794](https://github.com/Bidthedog/throng/issues/794))
- Quick Open leaves out whatever Find in Files skips, as well as what the File Explorer hides; the toggle in its
  title bar shows them all. ([guide](https://throng-ide.com/guide/finding/#open-any-file-by-name), [#827](https://github.com/Bidthedog/throng/issues/827))
- Quick Open's choice between the last active panel and a new one is an icon in its title bar, there every time it
  opens, and applies to previews too: an image, PDF, HTML, SVG or CSV lands in the last active preview of its type or a
  new one. ([guide](https://throng-ide.com/guide/finding/#open-any-file-by-name), [#827](https://github.com/Bidthedog/throng/issues/827))
- A project's **Hidden in File Explorer** list takes glob patterns, like its **Hidden to Find & Replace** list, and
  the project settings dialog is wider, each list drawn in a box: **+** opens a new row to type in, and each entry edits in place. ([guide](https://throng-ide.com/guide/projects/#hide-files-in-one-project-or-keep-them-out-of-its-searches), [#827](https://github.com/Bidthedog/throng/issues/827))
- The find bar's, Find in Files', File Explorer's and a preview's view toolbar buttons look and act like a panel's title
  buttons: pointed at, a darker background behind a brighter icon. A toggle among them (Match case, Whole word, Follow
  the active file, Fit) shows off as a greyed icon struck through, with no pressed background, so hovering one no
  longer looks like turning it on. Find in Files' buttons keep a border.
  ([guide](https://throng-ide.com/guide/finding/#find-and-replace-in-a-file), [#442](https://github.com/Bidthedog/throng/issues/442))
- In Preferences, **Left** and **Right** move along the title bar's buttons, and **Tab** stays inside Preferences
  until it closes, wrapping at both ends. ([guide](https://throng-ide.com/guide/preferences/#open-preferences), [#442](https://github.com/Bidthedog/throng/issues/442))
- In Panel Body Mode a panel's body box is a pixel thicker than in Panel Mode, so the two read apart. The status bar's
  mode pill names the input in use beside the mode, **(Keyboard)** or **(Mouse)**.
  ([guide](https://throng-ide.com/guide/layout/#read-the-status-bar), [#442](https://github.com/Bidthedog/throng/issues/442))
- A project category's menu drops "Category" from its items: **Rename**, **Delete**, **Move Up**, **Move Down** and
  **Minimise**. ([guide](https://throng-ide.com/guide/projects/#fold-rename-reorder-and-delete-categories), [#442](https://github.com/Bidthedog/throng/issues/442))
- With the keyboard on a tab in the tab strip, **F2** renames it and **Delete** destroys it, as the tab's menu does; the
  keyboard stays on the strip afterwards.
  ([guide](https://throng-ide.com/guide/layout/#add-rename-reorder-and-close-tabs), [#442](https://github.com/Bidthedog/throng/issues/442))
- Insert Line Break (LF), (CR) and (CRLF) move from the editor's title menu to an **Insert** submenu on its body
  menu, as **Line Break (LF)**, **(CR)** and **(CRLF)**. ([guide](https://throng-ide.com/guide/editing/#change-encoding-or-line-endings), [#442](https://github.com/Bidthedog/throng/issues/442))
- On a Blank Panel, **Ctrl+Enter** (**Cmd+Enter** on macOS) anywhere on the form confirms it, and **Confirm** comes
  before **Clear**. **Esc** on an open drop-down or history list closes the list and leaves you on the field; the next
  **Esc** steps out of the panel, or out of Focus Mode. ([guide](https://throng-ide.com/guide/layout/#choose-what-a-panel-shows), [#442](https://github.com/Bidthedog/throng/issues/442))
- A link that opens Preferences at a setting, key binding or theme setting flashes it briefly. ([guide](https://throng-ide.com/guide/preferences/#change-a-setting), [#827](https://github.com/Bidthedog/throng/issues/827))
- Copying a notification or a panel banner writes one layout everywhere: Timestamp, Component, Message and
  Exception, one per line, then any panels it lists. ([guide](https://throng-ide.com/guide/notifications/#keep-order-and-clear-the-notifications-panel), [#776](https://github.com/Bidthedog/throng/issues/776), [#782](https://github.com/Bidthedog/throng/issues/782))
- A panel banner whose retry finds nothing changed flashes instead of adding "That did not work", and an editor or
  preview that cannot show its file says "The file could not be read or does not exist:" with the path.
  ([guide](https://throng-ide.com/guide/previews/#when-a-preview-cannot-show-a-file), [#783](https://github.com/Bidthedog/throng/issues/783))
- A copied notice quotes every part of where it came from, no part of a panel banner's text can be selected, and
  an editor whose file is missing has no X on its banner: Try again and Copy only. ([guide](https://throng-ide.com/guide/previews/#when-a-preview-cannot-show-a-file), [#784](https://github.com/Bidthedog/throng/issues/784))
- The editor's notice about how a file was read has no buttons and no Dismiss: it says where to change the
  encoding (the status bar, or Encoding on the panel title menu). Every banner draws its buttons one way: flat, in
  the banner's colours. ([guide](https://throng-ide.com/guide/editing/#change-encoding-or-line-endings), [#787](https://github.com/Bidthedog/throng/issues/787))
- Holding the middle mouse button and dragging in the File Explorer scrolls the tree with the pointer, across and
  up or down, wherever it has a scrollbar. ([guide](https://throng-ide.com/guide/files/#browse-your-projects-files), [#788](https://github.com/Bidthedog/throng/issues/788))
- Every notice a panel shows about itself uses the same banner at the top of the panel, which moves the panel's
  content down rather than covering it: a terminal still starting or started in another folder, a preview that
  cannot draw its file, and the Preferences JSON tab's notices. The six Preferences theme settings that coloured the JSON tab's notices are
  gone: those notices now take the banner's colours. ([guide](https://throng-ide.com/guide/previews/#when-a-preview-cannot-show-a-file), [#779](https://github.com/Bidthedog/throng/issues/779))
- A panel too narrow for all its title-bar buttons shows one menu button in place of them and the ✕. The menu lists
  every button the wide panel shows, in the same order, with Close last. ([guide](https://throng-ide.com/guide/layout/#read-a-panels-header), [#785](https://github.com/Bidthedog/throng/issues/785))
- A CSV grid has an empty column after its last one, as it has an empty row after its last row. Clicking or tabbing
  into it adds nothing; typing or pasting into it adds the column to every row, as one undo step. ([guide](https://throng-ide.com/guide/csv-and-spreadsheets/#insert-rows-and-columns), [#791](https://github.com/Bidthedog/throng/issues/791))
- Open in OS Default Program asks before it hands a file to the OS, in the same prompt as a double-click, and a
  failure shows the notice a double-click shows. **Ask before opening a file in the OS** turns the prompt off for
  both. ([guide](https://throng-ide.com/guide/preferences/#choose-whether-throng-asks-before-opening-a-file),
  [#792](https://github.com/Bidthedog/throng/issues/792))

### Fixed

- A terminal running Claude Code comes back after a restart wherever the user last was in it: the background
  session that took the conversation over, the session attached from the agent list, or the agent list itself. It
  kept resuming the first session id, so each restart forked the conversation and lost what was sent since.
  ([#826](https://github.com/Bidthedog/throng/issues/826))
- Reordering project categories, by dragging a header or with **Move Up** / **Move Down**, now sticks: the list
  drew them back in the order they were made. A dragged header is now highlighted, with a line where it will land,
  and the pointer shows a grab hand over a header and while dragging.
- On a Blank Panel, a click on the Panel Type label opens the drop-down; it opened the help, which only the **?**
  beside it does now.
- A folder that holds a symlink to another folder fades its git-ignored entries again; the link had stopped git
  answering for the whole folder. ([guide](https://throng-ide.com/guide/files/#browse-your-projects-files), [#827](https://github.com/Bidthedog/throng/issues/827))
- The Debian theme draws its borders, rules and scrollbars in a lighter red-grey, so lists, field outlines and section
  rules show against its panels. A Debian theme file you have not edited picks it up on the next start. ([guide](https://throng-ide.com/guide/themes-and-icons/#choose-a-theme), [#827](https://github.com/Bidthedog/throng/issues/827))
- On Linux, the Resource Monitor names a Node process "Node" with Ubuntu's own Node.js too, where it read
  "node-MainThread".
- A click inside an HTML preview's page now clears the keyboard's ring, as a click anywhere else does, and closes an
  open menu.
- A file you open from the File Explorer no longer scrolls the tree to the middle and flashes, so the rows stay under
  the pointer and a quick second click opens the file you aimed at. While you work in the File Explorer, only the files
  and folders you select are highlighted; the mark on the file a panel shows returns when that panel has focus. ([guide](https://throng-ide.com/guide/files/#browse-your-projects-files), [#800](https://github.com/Bidthedog/throng/issues/800))
- Double-clicking a file whose path has a full stop followed by a space (such as `A. B. Person - CV.docx`) opens it
  in its default program, rather than saying it is no longer there. ([#789](https://github.com/Bidthedog/throng/issues/789))
- The attention count on the collapsed Projects rail sits centred under the rail's label. ([#786](https://github.com/Bidthedog/throng/issues/786))
- A Markdown or other preview whose file is deleted says so in a banner straight away and keeps its document in
  place, and clicking it no longer raises a notice each time. ([#778](https://github.com/Bidthedog/throng/issues/778))
- A spreadsheet, PDF or image preview whose file is deleted shows only the file's banner after you switch projects and
  back, not a second banner from the preview saying it could not read or draw the file. An image that cannot be shown
  says so in the same banner as every other preview. ([#790](https://github.com/Bidthedog/throng/issues/790))
- An editor whose file is gone no longer raises a notification each time you return to its project: its banner
  says so. The **Warn on missing file** setting is removed with it. ([#781](https://github.com/Bidthedog/throng/issues/781))
- A Notifications panel entry shows its repeat count in a round pill. ([#780](https://github.com/Bidthedog/throng/issues/780))
- A File Explorer notice names its project and the File Explorer, so you can tell where it came from. ([#775](https://github.com/Bidthedog/throng/issues/775))
- Removing an expanded folder outside throng, such as a git worktree, raises one notice for the folder rather than
  one for each expanded folder inside it. ([#774](https://github.com/Bidthedog/throng/issues/774))
- A CSV column's resize handle sits centred on the column divider, not inside the column to its left. ([#768](https://github.com/Bidthedog/throng/issues/768))
- Fitting a CSV column to its content no longer leaves values cut short with an ellipsis, at any zoom and for values
  holding tabs. ([#770](https://github.com/Bidthedog/throng/issues/770))
- Front matter in a Markdown preview wraps long values instead of scrolling sideways, including front matter YAML
  cannot read, which shows as its source. ([#771](https://github.com/Bidthedog/throng/issues/771))

## 1.0.0-beta4 — 2026-12-02

### Added

- At first start, throng lists every program it may run in the background, grouped and colour-coded by whether it was
  found, and asks you to confirm, change or deny each one. throng now starts only programs you have confirmed, by exact
  path, so a program planted in a project folder never runs in its place. Reopen the list from Preferences. ([guide](https://throng-ide.com/guide/preferences/#confirm-the-programs-at-first-start), [#694](https://github.com/Bidthedog/throng/issues/694))
- New previews open at the zoom and view you last used for that kind of file. PDF, CSV, SVG, image and HTML previews
  each remember their own, and each can be turned off in Settings. ([guide](https://throng-ide.com/guide/images-pdfs-svg-html/#open-new-previews-at-your-last-zoom), [#694](https://github.com/Bidthedog/throng/issues/694))
- An Image or SVG preview's **Picture Background** button, after Zoom Out, sets the hatch colour, the colour behind the
  picture and the hatch opacity while you watch. All three are theme settings, so every picture preview follows them. ([guide](https://throng-ide.com/guide/images-pdfs-svg-html/#change-the-background-behind-a-picture), [#748](https://github.com/Bidthedog/throng/issues/748))

### Changed

- Every colour in throng is now chosen with one picker: theme colours, a project's accent colour and a sub-workspace's
  swatch. It shows the colour's hex, RGB and CMYK values, picks a colour from the screen, and clears a colour that may be
  left unset. A project or sub-workspace colour no longer opens your system's colour dialog. ([guide](https://throng-ide.com/guide/preferences/#pick-a-colour), [#748](https://github.com/Bidthedog/throng/issues/748))
- Every tint, highlight and dialog shade throng draws is now a theme setting of its own, so the colour you set is the
  colour you see: Notifications panel rows, callout backgrounds, selections, drop targets, the current line, the
  link underline and more. Each is a translucent colour whose opacity you set in its picker, and each theme ships
  them looking as they did. ([guide](https://throng-ide.com/guide/preferences/#pick-a-colour), [#750](https://github.com/Bidthedog/throng/issues/750))
- Pointing at a link works the same in editors, terminals and the Markdown, HTML and PDF previews. Its popup says how
  to follow it, such as "Ctrl+Click/Ctrl+Enter to follow (external)", and whether it opens in throng or outside it.
  Hold Ctrl (Cmd on macOS) and the popup reads "Visit" followed by the whole address. The address now shows in a small box at
  the bottom-left of the panel, just above the status bar, and no longer on the bar itself. It fades in while you
  point at a link, stays while a preview link has keyboard focus, and still appears when the status bar is off,
  nearer the bottom edge. ([guide](https://throng-ide.com/guide/editing/#follow-links-in-your-files), [#755](https://github.com/Bidthedog/throng/issues/755))
- Every link in throng now acts the same, in every window. Click one without Ctrl and you get the same hint naming
  Ctrl+Click (Cmd+Click on macOS) and where it goes, in HTML and PDF previews and the About window too. The About
  window's links now open on Ctrl+Click, not a plain click. The hint is the same popup as the hover one, so holding
  Ctrl after a plain click shows "Visit" and the address there too. Your follow-link key works on HTML and PDF preview links,
  and a preview's email or app link obeys **Allowed protocols**, as an editor's does. Only one hover popup shows at a
  time, and it goes when you click anywhere, open a context menu or a file, switch tab or project, or leave throng;
  opening a file or switching also closes an open context menu. ([guide](https://throng-ide.com/guide/editing/#follow-links-in-your-files), [#755](https://github.com/Bidthedog/throng/issues/755))
- F1 opens the guide at whatever has focus: a panel, a side panel, a preview, a terminal, a preference row or the
  Preferences search box. ([guide](https://throng-ide.com/guide/#get-help-from-inside-throng), [#694](https://github.com/Bidthedog/throng/issues/694))
- A notice names the place it is about once. A notice about a program setting carries a cog that opens that setting,
  in the toast and in the Notifications panel. ([guide](https://throng-ide.com/guide/notifications/#read-and-act-on-notifications), [#694](https://github.com/Bidthedog/throng/issues/694))
- Pasting or dropping into a terminal never runs a command by itself. ([guide](https://throng-ide.com/guide/terminals/#copy-paste-and-drop-paths), [#694](https://github.com/Bidthedog/throng/issues/694))
- Under native Wayland, Preferences and About open inside the main window, because Wayland cannot keep a separate window above it. ([guide](https://throng-ide.com/guide/preferences/#open-preferences), [#694](https://github.com/Bidthedog/throng/issues/694))

### Fixed

- An HTML preview no longer shows a tooltip naming the file while you hover over the page. The only tooltips are the ones the page gives its own elements. ([#754](https://github.com/Bidthedog/throng/issues/754))
- A link to a program reveals it in your file manager instead of running it, and a link to another machine asks before
  throng opens it. ([#694](https://github.com/Bidthedog/throng/issues/694))
- The background component and its terminals answer only to the account that started them. ([#694](https://github.com/Bidthedog/throng/issues/694))
- A hostile file can no longer freeze or escape a preview, and very long lines or heavy terminal output keep the window
  responsive. ([#694](https://github.com/Bidthedog/throng/issues/694))
- Undo, saves, copies, upgrades, shutdown and closing a tab no longer lose work in the cases the security review found,
  and logs stay within their size limit. ([#694](https://github.com/Bidthedog/throng/issues/694))
- Saving settings on Windows is faster, and Reset keeps the programs you confirmed. ([#694](https://github.com/Bidthedog/throng/issues/694))
- On macOS, a project under a linked folder such as `/var` keeps its file watching and its terminal's starting folder. ([#694](https://github.com/Bidthedog/throng/issues/694))
- Right-clicking a file that is open in a background tab no longer switches to that tab and closes the menu. ([#694](https://github.com/Bidthedog/throng/issues/694))
- Hover popovers near a window edge open where they fit instead of squashing. ([#757](https://github.com/Bidthedog/throng/issues/757))

## 1.0.0-beta3 — 2026-11-28

### Added

- A marked panel's menu offers **Unflag**, which clears its mark at once. ([guide](https://throng-ide.com/guide/attention/#flag-a-panel-as-a-reminder))
- **Ctrl+Alt+G** flags the focused panel, or unflags it when it is marked. It is **Flag or unflag** under Key
  Bindings › Focus & Zoom, and the panel menu's Flag and Unflag rows show it. ([guide](https://throng-ide.com/guide/attention/#flag-a-panel-as-a-reminder), [#732](https://github.com/Bidthedog/throng/issues/732))
- **Ctrl+Shift+N** (Cmd+Shift+N on macOS) makes a new folder in the File Explorer, where the toolbar's New folder
  would. It is the **New folder** binding under Key Bindings › File Explorer, and the right-click menu shows it beside
  New Folder. ([guide](https://throng-ide.com/guide/files/#create-rename-and-delete-files-and-folders))
- Editor and preview title bars have **Open in OS Default Program** and **Find in File Explorer** buttons; the panel
  menu's Reveal File in File Explorer is now called Find in File Explorer. ([guide](https://throng-ide.com/guide/layout/#read-a-panels-header), [#725](https://github.com/Bidthedog/throng/issues/725))
- **Follow the active preview** (Preferences › Settings › File Explorer, on by default) reveals a preview's file in
  the File Explorer when the preview becomes active. ([guide](https://throng-ide.com/guide/files/#browse-your-projects-files), [#724](https://github.com/Bidthedog/throng/issues/724))
- The File Explorer fades files and folders a `.gitignore` matches, in a git repository or not. ([guide](https://throng-ide.com/guide/files/#recognise-files-at-a-glance), [#729](https://github.com/Bidthedog/throng/issues/729))
- The CSV Preview Editor shows an empty row after the last row, ready to type into. ([guide](https://throng-ide.com/guide/csv-and-spreadsheets/#insert-rows-and-columns), [#732](https://github.com/Bidthedog/throng/issues/732))
- The CSV Preview Editor deletes whole rows or columns you select, from the row and column header menus, which also
  offer **Clear Cells**. **Insert Rows Above…** and the other counted inserts ask how many to add, and a new, empty
  CSV takes inserted rows and columns before it holds any data. **Tab** and **Shift+Tab** wrap from row to row. ([guide](https://throng-ide.com/guide/csv-and-spreadsheets/#insert-rows-and-columns))
- A user guide on [throng-ide.com](https://throng-ide.com/guide/), built from each release and searchable, teaching
  throng task by task from a new [Quick start](https://throng-ide.com/guide/quick-start/#add-your-first-project).
  **F1**, or **Help** in the cog menu, opens it in throng's own Help window, from the guide shipped with your copy, so it works offline; a terminal keeps F1 for its program.
  ([guide](https://throng-ide.com/guide/#get-help-from-inside-throng), [#477](https://github.com/Bidthedog/throng/issues/477), [#693](https://github.com/Bidthedog/throng/issues/693))
- Every setting, key binding and theme setting in Preferences has a one-line description and a **?** beside its
  name that opens its own section of the reference, now split into a page per section. Panel types, the terminal
  form, the Projects pane and Find in Files carry a **?** to the guide task that teaches them.
  ([guide](https://throng-ide.com/guide/preferences/#find-a-setting), [#477](https://github.com/Bidthedog/throng/issues/477))
- Every bundled everyday theme meets WCAG AA contrast, and the Themes picker marks each theme that does. The
  notification count is readable on every theme. ([guide](https://throng-ide.com/guide/themes-and-icons/#check-a-theme-is-readable), [#61](https://github.com/Bidthedog/throng/issues/61), [#716](https://github.com/Bidthedog/throng/issues/716))
- A project row's menu offers **Open in OS Explorer** and **Copy Path**. ([guide](https://throng-ide.com/guide/projects/#open-a-projects-folder-or-copy-its-path), [#681](https://github.com/Bidthedog/throng/issues/681))
- Every clickable link's menu offers **Find in File Explorer**. ([guide](https://throng-ide.com/guide/editing/#follow-links-in-your-files), [#714](https://github.com/Bidthedog/throng/issues/714))
- The Projects and Sub-workspaces headers carry count pills, and a collapsed Projects pane shows its attention
  total. ([guide](https://throng-ide.com/guide/projects/#read-a-projects-row-at-a-glance), [#715](https://github.com/Bidthedog/throng/issues/715))

### Changed

- Every dialog now looks and behaves the same. Go to Line, Go to Heading, Go to Page, Go to Row, the CSV grid's
  counted inserts and Column Width…, and the cell dialog open over their own panel: they dim it and hold it, close
  and Focus Mode included, until you answer or close them, while your other panels carry on working. Go to Heading
  opens at the top of its panel. Quick Open, the tab picker and every confirmation dim the whole window instead. Any
  dialog closes with **Esc**, its **✕** or a click on the dimmed area around it. ([guide](https://throng-ide.com/guide/editing/#jump-to-a-line), [#732](https://github.com/Bidthedog/throng/issues/732))
- A panel's find bar draws above its zoom percentage and view controls rather than under them. ([guide](https://throng-ide.com/guide/finding/#find-and-replace-in-a-file), [#732](https://github.com/Bidthedog/throng/issues/732))
- An editor's right-click menu no longer offers **Replace All**, which from there had nothing to replace; the find bar's Replace All and its key stay. ([guide](https://throng-ide.com/guide/finding/#find-and-replace-in-a-file))
- On preview and grid menus, **Copy as** replaces the separate **Copy** row. The format the copy format setting picks shows **Ctrl+C**. ([guide](https://throng-ide.com/guide/previews/#copy-from-a-preview))
- The File Explorer menu puts **Rename** above **New File**. ([guide](https://throng-ide.com/guide/files/#create-rename-and-delete-files-and-folders))
- A preview's **Outlining** rows no longer show keys, because the outlining keys work in the editor only. ([guide](https://throng-ide.com/guide/editing/#fold-markdown-sections))
- Every row of a Markdown editor's **Outlining** menu has a key: **Ctrl+M,E** expands the section, **Ctrl+M,X**
  expands all, and **Ctrl+M,Shift+S** / **Ctrl+M,Shift+E** collapse or expand everything inside the section. An install
  that left them unbound takes the new keys. ([guide](https://throng-ide.com/guide/editing/#fold-markdown-sections), [#732](https://github.com/Bidthedog/throng/issues/732))
- Right-clicking a link to a local file or folder offers the File Explorer's **Open In** submenu, with the same
  rows in the same order. ([guide](https://throng-ide.com/guide/editing/#follow-links-in-your-files), [#731](https://github.com/Bidthedog/throng/issues/731))
- A terminal in Focus Mode shows the Focus Mode status-bar highlight that editors and previews already show. ([guide](https://throng-ide.com/guide/layout/#concentrate-on-one-panel), [#727](https://github.com/Bidthedog/throng/issues/727))
- Every menu ends with its closing and deleting items. A panel's title menu groups its rows: the document, its file,
  that panel type, then the panel itself (split, refresh, Focus Mode, zoom, flag), with Close and Destroy Panel last. ([guide](https://throng-ide.com/guide/layout/#read-a-panels-header))
- The CSV grid's menus gather the inserts in an **Insert** submenu and the copy formats in **Copy as**, put Undo and
  Redo below the clipboard rows, show **Del** beside Clear Cells, and give the select-all corner a menu for the whole
  table. Column Width… and the counted inserts ask in a box over the grid, with the number selected, that you answer
  or close with Esc before working in that panel again. ([guide](https://throng-ide.com/guide/csv-and-spreadsheets/#insert-rows-and-columns))
- Every setting's description in Preferences says in one short line what it does, and its Help section explains
  the rest. ([guide](https://throng-ide.com/guide/preferences/#change-a-setting))
- Every menu row whose command has a key shows it, including Undo and Redo in the CSV grid, and on macOS the
  clipboard and undo keys read Cmd rather than Ctrl. ([guide](https://throng-ide.com/guide/layout/#move-around-with-the-keyboard))
- **Tab** and **Shift+Tab** no longer move focus out of a panel; at a CSV grid's last cell, Tab stays put. ([guide](https://throng-ide.com/guide/layout/#move-around-with-the-keyboard))
- Every menu that copies in a chosen format groups the formats under **Copy as**, and Undo and Redo sit in their own
  group directly below Cut, Copy and Paste in the editor, File Explorer and grid menus. ([guide](https://throng-ide.com/guide/previews/#copy-from-a-preview))
- **Open Preview** stays available while the file's preview is open, and goes to it. A preview's way back is always
  called **Open in Editor**, and goes to the editor that is already open. ([guide](https://throng-ide.com/guide/previews/#open-a-preview-of-a-file))
- A panel's title menu holds what acts on the panel and its file: Split, Copy Path, Print…, Synchronise Scrolling,
  an editor's language, encoding and line endings, a CSV file's Save, and a terminal's Remember and Notifications
  toggles. Right-clicking inside the panel offers what acts on the content there: Find and Replace, Go to Row…, and a
  grid's Wrap and Lock rows. ([guide](https://throng-ide.com/guide/layout/#read-a-panels-header), [#732](https://github.com/Bidthedog/throng/issues/732))
- A spreadsheet preview draws its values in a muted colour and its menus offer only what a read-only workbook can
  do: copy, select and go to a row. ([guide](https://throng-ide.com/guide/csv-and-spreadsheets/#read-a-spreadsheet))
- Preferences search needs every word you type and lists the best matches first. ([guide](https://throng-ide.com/guide/preferences/#find-a-setting), [#270](https://github.com/Bidthedog/throng/issues/270))
- The Themes editor nests its blocks under the same headings throughout. ([guide](https://throng-ide.com/guide/themes-and-icons/#make-your-own-theme), [#319](https://github.com/Bidthedog/throng/issues/319))
- Copy Path lists your OS's path forms first, with a line between the groups. ([guide](https://throng-ide.com/guide/projects/#open-a-projects-folder-or-copy-its-path), [#713](https://github.com/Bidthedog/throng/issues/713))
- Preferences fold headings no longer show a Fold/Unfold popup on hover. ([guide](https://throng-ide.com/guide/preferences/#change-a-setting), [#717](https://github.com/Bidthedog/throng/issues/717))
- A shell throng has no flavour for starts as a login shell, as PowerShell now does on macOS. ([guide](https://throng-ide.com/guide/terminals/#choose-your-shell))

### Fixed

- A link followed in the Help window asks over a covered guide even on a busy machine, where the cover could vanish as the question appeared.
- The CSV cell dialog fits the panel it opens over: in a narrow panel its right side and Save button are no longer cut off.
- No shortcut key runs while Quick Open or another window-wide dialog is open, or from inside a panel's dialog: Find in Files and the rest wait until the dialog is closed or answered.
- An editor's gutter keeps one width as you move between files: a plain text file keeps the space Markdown's outline arrows use, and the line numbers keep room for four digits.
- A Markdown table column dragged narrower than a word in it wraps the word inside the cell instead of drawing it over the next column; text that fits keeps one line.
- On Windows, dragging a folder you have just expanded in the File Explorer no longer fails with "could not be pasted" (EBUSY): a move or rename waits out a hold of up to a second.
- Clicking the **…** on a folded Markdown section unfolds it the way its gutter arrow does: the arrow updates and the
  linked preview unfolds it too. ([#732](https://github.com/Bidthedog/throng/issues/732))
- **Select All** in a preview, from the menu or **Ctrl+A**, selects the whole document on the first try when
  something is already selected.
- "Couldn't open" notices no longer name panels you cannot see, no longer call an existing folder missing, and no
  longer appear when another program deletes and rewrites a file within half a second. ([#728](https://github.com/Bidthedog/throng/issues/728))
- Markdown tables in a preview that was out of view while its file changed now lay out correctly when shown, and
  their column handles work. ([#730](https://github.com/Bidthedog/throng/issues/730))
- The Synchronise Scrolling highlight no longer shifts a table row's layout, marks the right row from the editor
  side, and marks the next line when a scroll stops on a blank line. ([#733](https://github.com/Bidthedog/throng/issues/733))
- Dragging a Markdown table's column border keeps it under the pointer instead of jumping on the first move.
- A save that fails part-way leaves the file as it was, and keys typed during a save stay unsaved rather than lost. ([#706](https://github.com/Bidthedog/throng/issues/706))
- The Themes JSON editor keeps an unsaved edit when the active theme changes elsewhere. ([#707](https://github.com/Bidthedog/throng/issues/707))
- Undoing a delete on Windows restores the latest Recycle Bin copy. ([#708](https://github.com/Bidthedog/throng/issues/708))
- Image hover text in a Markdown preview shows in throng's popup, not the OS tooltip. ([#718](https://github.com/Bidthedog/throng/issues/718))
- Binary files such as PDFs are no longer offered the editor; they open in their preview or your OS program. ([#719](https://github.com/Bidthedog/throng/issues/719))
- Open in OS Default Program from the File Explorer or Quick Open opens the file. ([#720](https://github.com/Bidthedog/throng/issues/720))
- A rename Windows cannot hold is refused with the reason, and a case-only rename undoes on a case-insensitive volume.
- A Replace whose folder holds the item being moved in is refused.
- A paste larger than the daemon's request line reaches the terminal whole.
- A terminal at a Windows drive root reports `C:\`, not `C:`.
- An emoji-named folder keeps its files' state through a rename.
- Escape cancels a sub-workspace drag cleanly.

## 1.0.0-beta2 — 2026-11-23

### Added

- A CSV opens in the CSV Preview Editor, a grid you edit and save like a document; a save changes only the fields you
  edited. Choose Throng Editor, Throng Preview Editor or your OS program in **Open CSVs in**. ([#323](https://github.com/Bidthedog/throng/issues/323), [#605](https://github.com/Bidthedog/throng/issues/605))
- Excel, LibreOffice and Numbers workbooks preview read-only, every sheet, with no office suite installed. ([#604](https://github.com/Bidthedog/throng/issues/604))
- Images, SVG files, PDFs and HTML pages open in previews of their own. Pictures fit, zoom and pan; an SVG preview
  follows its editor as you type; a PDF pages, finds text and goes to a page; an HTML page renders with its scripts
  off and reloads in place when the file changes. Choose Throng Editor, Throng Preview or your OS program for each type
  in **Open … in**. ([#441](https://github.com/Bidthedog/throng/issues/441), [#631](https://github.com/Bidthedog/throng/issues/631), [#388](https://github.com/Bidthedog/throng/issues/388), [#508](https://github.com/Bidthedog/throng/issues/508))
- HTML previews load images, styles and fonts only from sources you allow: **HTML: Safe preview sources** in
  Preferences, plus a list of the project's own in Project Settings. A page that asks for anything else says what was
  left out, with **Allow this source** beside it. ([#508](https://github.com/Bidthedog/throng/issues/508))
- Each type of preview has its own icon, and its title names the type: `notes.md - Markdown Preview`.
- Markdown previews draw Obsidian-style callouts (`> [!note]`, `> [!warning]-` and the rest), each with its icon and
  theme colour, and fold the ones marked to fold. ([#672](https://github.com/Bidthedog/throng/issues/672))
- Maths in a Markdown preview is typeset: `$…$` inline, `$$…$$` and `math` blocks on their own lines. ([#393](https://github.com/Bidthedog/throng/issues/393))
- **Print…** (**Ctrl+P**) prints a preview or an editor through a Print Preview that shows each page as it will print
  and sends the printer exactly those pages, or saves them as a PDF. **Fit** sets how a picture or PDF meets the page,
  and a header or footer can print the file's path, page numbers and `{timeStamp}`. ([#484](https://github.com/Bidthedog/throng/issues/484))
- The terminal's right-click menu draws its three toggles with their status-bar icons, struck through while off.

### Changed

- Every number in Preferences reads in its own unit beside its slider (sizes in MB, times in ms, seconds or minutes),
  with the exact value in the box. A value typed past a limit is named as you type and stored as that limit; a value
  off the slider's steps greys the slider.
- Sizes are now stored in bytes and times in milliseconds. A settings file from 1.0.0-beta1 is converted when this
  version first starts: Quiet time, Capture interval, History window, Log file size and Log folder limit keep
  their values under new keys.
- "Too large" notices quote the limit as Preferences shows it, in MB with its bytes.
- The Resource Monitor's interval menu offers every interval its Preferences slider does.
- Print Preview's margin, scale and copies boxes say what is wrong with a value, and store the nearest limit when you
  leave the box.
- A project click is acknowledged at once, with a spinner while the project opens. ([#702](https://github.com/Bidthedog/throng/issues/702))
- Project rows use their full width until hovered, with one popover per row. ([#695](https://github.com/Bidthedog/throng/issues/695))
- Each project root is watched once, and ignored folders are not watched at all. ([#274](https://github.com/Bidthedog/throng/issues/274))

### Fixed

- Preferences edits terminal flavours, their shell arguments and the hidden built-in flavours. ([#67](https://github.com/Bidthedog/throng/issues/67))
- Selected code stays readable on the editor's selection colour in every theme. ([#105](https://github.com/Bidthedog/throng/issues/105))
- View Whitespace keeps every line at its height in every theme. ([#683](https://github.com/Bidthedog/throng/issues/683))
- The notice about another throng's daemon clears itself once the daemon is replaced. ([#685](https://github.com/Bidthedog/throng/issues/685))
- Attention marks survive a restart, matching their notifications. ([#692](https://github.com/Bidthedog/throng/issues/692))
- A preview of a file that no longer exists unloads and says so. ([#696](https://github.com/Bidthedog/throng/issues/696))
- A preview made standalone says so before it reads its file again. ([#698](https://github.com/Bidthedog/throng/issues/698))
- A quit from the system (logout, power-off) closes throng without waiting on the running-terminals warning. ([#699](https://github.com/Bidthedog/throng/issues/699))
- A terminal ended at any cost no longer keeps its folder locked when its host never reports the exit. ([#701](https://github.com/Bidthedog/throng/issues/701))
- A restored image preview is reused for the next image you open, instead of a new panel opening beside it.

### Known issues

- Shift+Enter at a PowerShell prompt needs Windows 11; on Windows 10 it submits the line. ([#100](https://github.com/Bidthedog/throng/issues/100))

## 1.0.0-beta1 — 2026-11-19

### Added

- **The throng website** at [throng-ide.com](https://throng-ide.com): what throng does, with screenshots, and install steps for Windows, Linux and macOS. ([#554](https://github.com/Bidthedog/throng/issues/554))
- **Terminal status-bar toggles**: each terminal's status bar can switch remembering its last command, reopening in its last directory, and its attention notifications on or off, and each has a panel menu item. The new `terminals.defaultNotifications` preference sets notifications for a new terminal. ([#669](https://github.com/Bidthedog/throng/issues/669), [#673](https://github.com/Bidthedog/throng/issues/673))

### Changed

- **A new app icon**: a lowercase *t* built from project-coloured tiles, drawn sharp at every size. The title-bar mark keeps its own plate in every theme. ([#554](https://github.com/Bidthedog/throng/issues/554))

### Fixed

- **A terminal link's hover popup** now shows every time the pointer rests on the link, and leaves with the pointer. ([#656](https://github.com/Bidthedog/throng/issues/656))
- **Upgrading keeps Panel ticked** for Information, Success and Attention notifications, so those notices stay in the Notifications panel. ([#657](https://github.com/Bidthedog/throng/issues/657))
- **An exclusion glob made of repeated extglobs** no longer hangs the File Explorer or search. Extglob forms such as `+(…)` and `@(…)` now match as plain text in exclusion globs; braces and `**` work as before. ([#661](https://github.com/Bidthedog/throng/issues/661))
- **A terminal whose folder has gone no longer freezes throng on Linux** while it waits for the folder to come back, and it now starts by itself when the folder returns. throng used to scan everything under the nearest folder that still existed, which could hang it for over a minute and use up the system's file-watch limit.
- **A terminal that remembers its command no longer remembers a shell's startup helper**: on macOS, typing `exit` soon after a terminal opened could save `path_helper` as its Startup Command and run it next time. A terminal you exit at its prompt now starts at a prompt.
- **On macOS, right-clicking a link in a terminal opens the Link menu**, as it does elsewhere. A right-click in a terminal no longer selects the word under the pointer, which counted as a selection and opened the ordinary menu instead.
- **A file link inside the project offers Open In** even when the terminal names the folder by another path to it, such as macOS's `/private/var` for `/var`.
- **A terminal killed on Linux or macOS** now says it ended, as it does on Windows, instead of disappearing with no notice — whether it was ended from throng or killed from outside.
- **On macOS, Cmd+click follows a link in a preview** and its hint names Cmd; **Cmd+middle-click resets a diagram**; and a menu's shortcuts read Cmd and Option rather than Meta and Alt. **A menu's advertised shortcut now runs from the keyboard on macOS** — Cmd+C on an open File Explorer menu copies and closes it, as Ctrl+C does elsewhere.
- **The Resource Monitor's first reading names every project**, with its tabs under it. It could show a project by its internal id with no tabs until the pointer left the list.
- **Unload Project and End Terminals no longer reports "Terminal exited" for the terminals it ends**, and they no longer revert to Blank Panels. Opening the project again gives each of them a fresh shell, as it should (seen on macOS).
- **On macOS, quitting with Preferences open now quits.** It saved your edits and then left throng running.
- **A shell loop that runs one short command after another**, such as `while …; do sleep 1; done`, no longer raises a "Command finished" mark while it is still running: throng now waits for a second check that still finds nothing running.
- **On macOS, Cmd+Home, Cmd+End, Shift+Cmd+Up and Shift+Cmd+Down scroll the terminal** even while a program such as Claude Code has asked for enhanced key reporting. Cmd+Home and Cmd+End left `HF` on the shell's command line, and Shift+Cmd+Up and Shift+Cmd+Down did nothing. A scroll command you bind to a Cmd chord behaves the same.
- **The first command you run in a new terminal is named by its command**, not by the shell prompt's own title (such as `ping: user@host: ~`), however soon the prompt appeared.
- **Opening a tab whose files went missing raises its "Couldn't open" notice** on a slow machine too. An editor that took a moment to start was left out, so after you dismissed the notice for one tab, opening the next could show nothing at all.
- **Undo straight after a paste in File Explorer undoes it.** Pressed while the paste was still being recorded, Undo did nothing and left the files where they had been pasted.
- **On Linux, the Resource Monitor and Preferences stay above throng** when you move between throng's windows, such as going to a panel from the Resource Monitor. Either could drop behind throng's main window and stay there until throng next lost and regained focus.
- **The Resource Monitor window opens faster**: each window now loads only its own code, and the bundled themes are worked out when first used rather than as every window starts.

## 1.0.0-alpha17 — 2026-11-17

### Added

- **throng runs on macOS** (Apple silicon), as an ad-hoc-signed `.dmg` and `.zip`. Terminals start as login shells, Cmd takes Ctrl's place in application shortcuts while terminals keep Ctrl, closing the window keeps throng in the Dock, and the Resource Monitor shows CPU, memory and disk. `terminals.macOptionIsMeta` makes Option act as Meta in terminals. See [throng on macOS](https://github.com/Bidthedog/throng/blob/master/docs/macos.md). ([#22](https://github.com/Bidthedog/throng/issues/22), [#551](https://github.com/Bidthedog/throng/issues/551))
- **A Notifications panel** at the bottom of the right pane keeps notices after their toast has gone. Its entries survive restarts, can be sorted, name the project, tab and panel they are about, and go there on a click; a count of the ones not yet dismissed shows beside its title. Each notification type chooses **Toast**, **Panel** and **OS Notify** separately. New settings: `notifications.toastDurationMs`, `notifications.toastWidthPx`, `notifications.panelLimit`, `notifications.confirmDismissAll` and `notifications.hoverDelayMs`. ([#618](https://github.com/Bidthedog/throng/issues/618))
- **Claude Code sessions resume.** A terminal panel set to remember its last running command resumes the Claude Code session that was running in it. ([#189](https://github.com/Bidthedog/throng/issues/189))
- **Obsidian-style image embeds** in Markdown previews: `![[image.png]]`, with `|200` or `|200x100` to size it. ([#615](https://github.com/Bidthedog/throng/issues/615))
- **One default icon set.** Every icon in throng is now simple line art from [Lucide](https://lucide.dev), built into the app and the same in every theme unless a theme picks an icon set of your own. ([#127](https://github.com/Bidthedog/throng/issues/127))
- **Your own icon sets.** In Preferences › Themes › Icons, make a new icon set from any set, press **Override this icon** on the icons you want to change, open the set's folder and replace each `<key>.svg` with your own file, then press **Reload this set**. Icons you have not overridden keep the default art, including icons added in later versions. ([#127](https://github.com/Bidthedog/throng/issues/127))
- **File icons by kind.** The File Explorer draws an icon for each kind of file and for each language, and eight new theme colours (Themes › File Explorer › File Icons) colour them by kind: code, markup, data, documents, media, archives, scripts and a neutral grey for anything else. ([#127](https://github.com/Bidthedog/throng/issues/127))
- **A row popover in the File Explorer**: rest the pointer on a row to see its icon at twice the size beside its full path (`explorer.popoverDelayMs`). ([#127](https://github.com/Bidthedog/throng/issues/127))
- **New theme colours**: **Title Bar Background**, so a window's title bar stands apart from it; **Icon Button Background**; and **Popup Background**, **Popup Text** and **Popup Border** for every tooltip and popup. ([#127](https://github.com/Bidthedog/throng/issues/127), [#639](https://github.com/Bidthedog/throng/issues/639))
- **The Markdown preview's status bar** shows the document's lines, characters and words, and the selection's count and lines while text is selected. ([#637](https://github.com/Bidthedog/throng/issues/637))

### Changed

- **throng now runs on Electron 45** (Chromium 156). ([#519](https://github.com/Bidthedog/throng/issues/519))
- **throng's database library moves to better-sqlite3 13**, which carries its own prebuilt binaries, so building throng from source on Windows no longer risks needing a C++ toolchain for it. ([#520](https://github.com/Bidthedog/throng/issues/520))
- **Toasts are short-lived**: each leaves after the toast duration (3 s by default), pauses while you point at it, and has a close button. A notice's own buttons sit beside Copy and Dismiss at its top right. ([#618](https://github.com/Bidthedog/throng/issues/618))
- **Focus Mode collapses both side panes** and restores them when you leave it, without saving the collapse as the project's layout. A Markdown diagram's **Maximise** is now **Focus Mode** too. ([#635](https://github.com/Bidthedog/throng/issues/635), [#127](https://github.com/Bidthedog/throng/issues/127))
- **Every tooltip, hint and popup shares one look**, and the OS's own tooltip no longer appears. ([#637](https://github.com/Bidthedog/throng/issues/637))
- **About, Preferences, the project settings dialog and the Resource Monitor share one look**: the same icon buttons, headings, fields and buttons, from the theme. ([#639](https://github.com/Bidthedog/throng/issues/639))
- **The project settings dialog is tidier**, and its links open Preferences at the setting they name. ([#638](https://github.com/Bidthedog/throng/issues/638))
- **Preferences › Settings is regrouped**: **General** holds Appearance, Window, Projects, Behaviour, Attention and File Manager; every editor setting is under **Editor** and every search setting under **Search**, each with a sub-heading per section. No setting's key or default changed.
- **"Show editor status bar" is now "Show panel status bar"**, and also shows or hides the Markdown preview's bar. ([#637](https://github.com/Bidthedog/throng/issues/637))
- **Every theme setting belongs to its theme**: switching theme restores all of it, including the file icon colours. ([#643](https://github.com/Bidthedog/throng/issues/643))
- **The panel type icon comes first** in every panel header, before Back and Forward.
- **The File Explorer's Delete** is a rubbish bin, apart from the ✕ that closes things.
- **Themes calls it the status bar**, as Settings does. ([#320](https://github.com/Bidthedog/throng/issues/320))
- **Diagnostic logs are anonymised**: paths, names and other identifying text are replaced with stable tokens, and a project is named by its id. ([#623](https://github.com/Bidthedog/throng/issues/623))

### Removed

- **The old icon packs, glyph maps and per-theme icon overrides.** throng converted none of them. On the first start after the upgrade, each folder in your `icon-packs` folder that holds anything you made or changed is renamed with a `.bak` suffix and hidden from throng, the two packs throng shipped are deleted if you never changed them, and a notice appears at every start until the backups are gone. To keep a custom icon, make a new icon set, press **Override this icon** on that key, and copy your file over the one it creates; then delete the `.bak` folders or move them out of `icon-packs`. `README.txt` in the `icon-packs` folder has the steps. ([#127](https://github.com/Bidthedog/throng/issues/127))
- `search.inFiles.summaryNoticeTimeoutMs`: the Find in Files summary now leaves after the toast duration like every other toast. ([#618](https://github.com/Bidthedog/throng/issues/618))

### Fixed

- **Wikilinks to vault-root paths** resolve, from the note's folder first and then the project root, and their hover shows a readable path. ([#616](https://github.com/Bidthedog/throng/issues/616))
- **Closing Preferences right after a JSON edit** no longer loses the edit.
- **A theme colour deleted in the Themes JSON tab** takes that theme's own colour again, not the default theme's. ([#643](https://github.com/Bidthedog/throng/issues/643))
- **On Linux, Preferences maximises** under XWayland and restores to its size.

### Known issues

- On macOS, throng is ad-hoc signed, so the first launch needs **Open Anyway** in System Settings › Privacy & Security. See [throng on macOS](https://github.com/Bidthedog/throng/blob/master/docs/macos.md).
- On Linux under XWayland (the default), dragging a file out of the File Explorer into GNOME Files does nothing; Copy and Paste work. Turn on `window.nativeWayland` to drag out.
- On Linux under native Wayland, Preferences and About can go behind the main window when you click it.

## 1.0.0-alpha16 — 2026-11-13

### Added

- Open a folder as a throng project from your file manager (**Open as throng project**) or with `throng <path>` in a terminal. The installers add the menu item and a `PATH` entry; the MSI takes `THRONG_OPEN_AS_PROJECT=0` and `THRONG_ADD_TO_PATH=0` to leave either out; the menu item can be turned off per account in Preferences; and `projects.openFromOutside` chooses whether an arriving folder is switched to or only loaded. ([#607](https://github.com/Bidthedog/throng/issues/607))
- Copy, cut, paste and drag files and folders between the File Explorer and your OS file manager, in both directions. ([#8](https://github.com/Bidthedog/throng/issues/8))
- **Open in OS Default Program** on the File Explorer and panel title menus, and a double-click on a file throng cannot open opens it there (`explorer.showOpenInOsDefaultProgram`, `explorer.openUnsupportedInOs`). ([#606](https://github.com/Bidthedog/throng/issues/606))
- **Properties** for any File Explorer item, totalling a folder's contents as you watch. ([#485](https://github.com/Bidthedog/throng/issues/485))
- The terminal form remembers Startup Command and Shell Arguments values per terminal type: click a field to see them, type to narrow them, Delete to forget one (`terminals.formHistory.enabled`, `terminals.formHistory.maxEntries`). ([#516](https://github.com/Bidthedog/throng/issues/516))
- Start an empty sub-workspace with the **+** in the Sub-workspaces panel header. ([#93](https://github.com/Bidthedog/throng/issues/93))
- Rename the active tab from any panel, a terminal included, with `Ctrl+Shift+Alt+F2`. ([#609](https://github.com/Bidthedog/throng/issues/609))
- Save and Save As buttons in editor panel title bars. ([#534](https://github.com/Bidthedog/throng/issues/534))
- Links in a Markdown preview's front matter table are clickable. ([#500](https://github.com/Bidthedog/throng/issues/500))
- The closing dialog has a Cancel button and a progress bar in sections. ([#521](https://github.com/Bidthedog/throng/issues/521))
- On Linux, `window.nativeWayland` runs the window directly on Wayland, which dragging files out to GNOME Files needs.
- `resourceMonitor.popoverDelayMs` sets how long the pointer rests on the status bar usage figures before their popup opens.

### Changed

- Terminal output is sent only to windows that show the terminal, so background terminals no longer cost CPU in every window and typing in the visible one keeps up. ([#481](https://github.com/Bidthedog/throng/issues/481))
- Each project remembers which side panes are expanded. ([#330](https://github.com/Bidthedog/throng/issues/330))
- The editor status bar shows the document's total line count beside its characters and words. ([#545](https://github.com/Bidthedog/throng/issues/545))
- On Linux, the version an update replaced stays in `/opt/throng-versions` until the next install, and is safe to delete once throng has restarted. ([#578](https://github.com/Bidthedog/throng/issues/578))
- The resource monitor's terminal memory figure is about 0.2 MB lower per terminal, closer to what a terminal holds. ([#617](https://github.com/Bidthedog/throng/issues/617))

### Fixed

- On Linux, links opened nothing after a restart from the "newer version installed" notice when the default browser is a snap. The restart no longer passes on the restriction that caused it. Coming from 1.0.0-alpha15, quit throng fully and start it again from the desktop once, because alpha15's own restart still applies it. ([#610](https://github.com/Bidthedog/throng/issues/610))

### Known issues

- On Linux under XWayland (the default), dragging a file out of the File Explorer into GNOME Files does nothing; Copy and Paste work. Turn on `window.nativeWayland` to drag out.
- On Linux under native Wayland, Preferences and About can go behind the main window when you click it.

## 1.0.0-alpha15 — 2026-11-08

### Added

- Every failure in every part of throng now leaves a record in the diagnostic logs: crashes of the app, a window or a single panel are logged at a new `fatal` level whatever **Log detail** is set to, a background process that fails to start or exits unexpectedly is logged with the tail of its output, and the terminal agent and resource collector keep their own logs ([#543](https://github.com/Bidthedog/throng/issues/543)).
- **Days of logs kept** (`diagnostics.keepDays`, default 3) and **Log folder limit (MB)** (`diagnostics.maxTotalMb`, default 100), with `THRONG_LOG_KEEP_DAYS` and `THRONG_LOG_MAX_TOTAL_MB` to override them ([#543](https://github.com/Bidthedog/throng/issues/543)).

### Changed

- Logs are now kept by days of use and a total size cap instead of a file count. **Log files kept** (`diagnostics.keepFiles`) and `THRONG_LOG_KEEP` are retired; a settings file that still carries the key loads without complaint ([#543](https://github.com/Bidthedog/throng/issues/543)).
- Releases publish without a human sign-off once every automated check passes ([#579](https://github.com/Bidthedog/throng/issues/579)).

### Fixed

- Terminal links in Claude Code output cover exactly the path: no longer cut short at a space, run on past the path, or split in two when the line wrapped or the terminal was resized, and an opened file centres the linked line ([#526](https://github.com/Bidthedog/throng/issues/526)).
- Slash commands such as `/skill-name` in a Claude Code terminal are no longer shown as file links ([#418](https://github.com/Bidthedog/throng/issues/418)).
- A terminal whose background agent misses its connection now retries and, if it still fails, says why instead of only "Terminal exited (code 1)", and a missed connection no longer stops later de-elevated terminals until the daemon restarts ([#555](https://github.com/Bidthedog/throng/issues/555), [#556](https://github.com/Bidthedog/throng/issues/556)).
- On Linux, deleting a large folder inside an open project (`rm -rf node_modules`, `npm ci`) no longer freezes throng for minutes ([#585](https://github.com/Bidthedog/throng/issues/585)).
- Destroying a tab, the other tabs, or a sub-workspace's own panel now clears the attention marks and flags on its panels, and marks already stranded this way are cleared on the next launch ([#541](https://github.com/Bidthedog/throng/issues/541)).
- A blank panel, one with no type chosen yet, no longer offers Flag.
- Replacing a match in Find in Files no longer marks that file's results out of date in the same panel when the save is slow ([#591](https://github.com/Bidthedog/throng/issues/591)).
- Moving the mouse over Claude Code, or any program that tracks the mouse, while the machine is under heavy load no longer leaves stray text such as `5;71;61M` in its input ([#544](https://github.com/Bidthedog/throng/issues/544)).

### Known issues

- On Linux, bash older than 5.3 patch 20 (including Ubuntu 26.04's) can leave the cursor short of the end of a coloured prompt when a terminal gets wider, such as after moving it, so typing overwrites the prompt; press Enter for a fresh one. The fix is in bash itself ([#584](https://github.com/Bidthedog/throng/issues/584)).

## 1.0.0-alpha14 — 2026-11-05

### Fixed

- The apt and dnf repositories at `throng-ide.com` now take each release. 1.0.0-alpha13 never reached them, so this is the first version they serve ([#571](https://github.com/Bidthedog/throng/issues/571)).

## 1.0.0-alpha13 — 2026-11-05

### Added

- Linux packages: a `.deb`, an `.rpm` and a `.tar.gz` for 64-bit x86, with no source checkout or compiler needed ([#550](https://github.com/Bidthedog/throng/issues/550)).
- On Linux, a throng left open across an upgrade keeps working, and tells you a newer version is installed.
- Signed apt and dnf repositories at `throng-ide.com`, so a Linux install can take upgrades with your system updates ([#554](https://github.com/Bidthedog/throng/issues/554)).

### Changed

- An idle throng on Linux asks far less of the GPU and CPU: attention marks and the terminal cursor blink from timers, and a quiet terminal's running command is checked one interval in ten ([#565](https://github.com/Bidthedog/throng/issues/565)).
- The tab hover popover is a little wider, and its panel rows are easier to tell apart: a line between rows, and each icon at its row's top left.

### Fixed

- The resource monitor and status bar figures now work in installed builds. If the collector cannot start, they say the figures are unavailable and the log says why ([#542](https://github.com/Bidthedog/throng/issues/542)).
- Switching tabs or mirroring a panel no longer leaves text like `11;rgb:…;1R` at the prompt ([#566](https://github.com/Bidthedog/throng/issues/566)).
- `top` no longer comes up with part of its display missing, and output arriving together with a `clear` is no longer lost ([#569](https://github.com/Bidthedog/throng/issues/569)).
- Splitting from the keypad works with NumLock on.
- After the window process crashes, its terminals are no longer held to the size of a window that is gone.
- Selecting all in a preview no longer raises an error after its text has re-rendered.

### Known issues

- On Linux, a full-screen throng running through XWayland can show scanlines across the whole monitor on some systems. Turning on *Use native Wayland* avoids them ([#567](https://github.com/Bidthedog/throng/issues/567)).

## 1.0.0-alpha12 — 2026-10-30

### Added

- **Files keep their own encoding and line endings** ([#517](https://github.com/Bidthedog/throng/issues/517), [#71](https://github.com/Bidthedog/throng/issues/71)): UTF-16 and Windows code-page files such as Windows-1252 open, edit and save in their own encoding, so an edit changes only what it touches, in the editor, Find in Files and the preview. The editor's status bar and right-click menu change a file's encoding or convert its line endings (LF / CRLF) as an undoable edit, a file that may have been misread says so and suggests the likely code page, and a save the encoding cannot hold offers to save as UTF-8. The new *Fallback encoding* setting picks the code page used when detection cannot tell.
- **View Whitespace** ([#517](https://github.com/Bidthedog/throng/issues/517)): a per-panel toggle in the editor's status bar and right-click menu marks every space, tab, line break, byte-order mark and invisible character, and hovering one names it.
- **Find in Files has exclusions of its own** ([#532](https://github.com/Bidthedog/throng/issues/532)): a search exclusion list in Preferences, a per-panel toggle with a box for extra exclusions, and a per-project *Hidden to Find & Replace* list, reachable from the File Explorer and the results' right-click menus.
- **Flag a panel to come back to** ([#522](https://github.com/Bidthedog/throng/issues/522)): *Flag* in any panel's right-click menu marks it as needing you, on its tab, project and category too, without a notification. The flag stays while you work in that panel and clears once you have left it and come back; it survives closing throng.

- **Resource Monitor** ([#5](https://github.com/Bidthedog/throng/issues/5), [#133](https://github.com/Bidthedog/throng/issues/133)): the status bar shows the CPU, memory, GPU and I/O that throng and everything it started are using. Clicking it, or `Ctrl+Shift+Alt+R`, opens a monitor window — movable, above throng's windows, with throng usable behind it, in two columns split by a movable divider — the lists on the left, the selected item's bars, details and graphs on the right — with a **?** guide to using it, that breaks usage down by part of throng and by project, tab, panel, process and subprocess, with totals, graphs, a filter, idle and ended-process hiding and the folders throng holds. Network use per process is shown when throng runs as administrator. From it you can go to a project, tab or panel, unload a project, destroy a tab or panel, or force-end a process or everything below a node, confirmed by the new **Kill processes** setting.

### Changed

- **Marks say how many are waiting** ([#523](https://github.com/Bidthedog/throng/issues/523)): an attention mark is now one blinking circle in the theme's attention colour, the same for a failure as for a bell, and on a project, a tab and a minimised category it carries the number of panels that need you. A project's colour dot is a little larger, the size of the circle that takes its place. Every category header shows its number of projects, a tab shows its panel count once it holds two or more, and a minimised category's header is paler than an expanded one. Nothing moves as marks come and go. Themes and icon packs lose the two attention-mark icons and the Failed Attention Marker colour.
- **Click a notification to reach its panel** ([#525](https://github.com/Bidthedog/throng/issues/525)): clicking anywhere on an attention toast, or on its Windows notification, takes you to the panel; the arrow button is gone.
- **Find in Files is easier to read and drive** ([#513](https://github.com/Bidthedog/throng/issues/513)): results stay usable while a search runs and after it is cancelled, read more cleanly, can be grouped by folder structure, select with one click and open from a file heading, and a *Show results* setting starts them collapsed or expanded. *Open In* offers the current editor or preview for a file that is already open.

### Fixed

- **A marked panel no longer notifies twice** ([#524](https://github.com/Bidthedog/throng/issues/524)): a panel whose mark came back when throng reopened, or was raised by a startup command, raised a new notification on its next signal while the mark was still showing.
- **A terminal's link underlines no longer draw over its find bar** ([#537](https://github.com/Bidthedog/throng/issues/537)).

## 1.0.0-alpha11 — 2026-10-22

### Added

- **See which terminal needs you** ([#4](https://github.com/Bidthedog/throng/issues/4)): when a terminal you are not looking at rings the bell, sends a notification, finishes a command or ends, its panel, tab, project row and minimised category show a mark, a toast or Windows notification names it, and throng's taskbar button counts what is waiting. *Go to Next Marked Panel* (Ctrl+Shift+Alt+G, and in a marked project's right-click menu) jumps there, as does clicking a project's or category's mark; hovering one lists what is waiting, by tab and panel. Preferences → Terminal chooses which events count; Attention, how a mark clears.
- **Every notification in one place** ([#4](https://github.com/Bidthedog/throng/issues/4)): Preferences → Notifications now has one row per kind of notification — Error, Warning, Information, Success and Attention — each with its display mode, its duration and whether it also reaches Windows while throng is in the background, plus one switch for all Windows notifications. A terminal that needs you is announced once, however many times it signals.
- **Languages recognised by filename** ([#70](https://github.com/Bidthedog/throng/issues/70)): a file is matched by its whole name as well as its extension, and `tsconfig.json`, `.vscode` settings files, `devcontainer.json` and their kin open as JSON with Comments, so their comments are no longer marked as errors.
- **`.env` highlighting** ([#404](https://github.com/Bidthedog/throng/issues/404)): `.env` and `.env.local`-style files show keys, values and comments in their own colours.
- **Dockerfile highlighting** ([#490](https://github.com/Bidthedog/throng/issues/490)): `Dockerfile`, `Containerfile`, `Dockerfile.dev`, `api.Dockerfile` and `.dockerfile` files.
- **More file types highlighted** ([#491](https://github.com/Bidthedog/throng/issues/491)): .NET project files, `.webmanifest`, `.mdx`, Razor, Svelte and Astro open in the language they are written in, and Diff, Protocol Buffers, CMake, Groovy, F#, Visual Basic, VBScript, Scala, Perl, R, Haskell, Elm, Erlang, Clojure, Julia, HTTP requests, Gherkin, Jinja, NSIS, nginx and ignore files are new languages.
- **Windows batch highlighting** ([#492](https://github.com/Bidthedog/throng/issues/492)): `.bat` and `.cmd` files.
- **Reset a language you picked** ([#70](https://github.com/Bidthedog/throng/issues/70)): a ✕ beside the status-bar language, and *Reset Language* in the editor's right-click menu, return the file to its detected language; a choice made in one panel now reaches every panel showing the file.
- **Install throng for everyone on a machine** ([#361](https://github.com/Bidthedog/throng/issues/361)): the setup asks whether to install for you only — still the default, still with no administrator prompt — or for everyone who uses the computer, which asks for administrator approval once. Both can be scripted; see the installation guide for the switches.
- **An MSI for managed deployment** ([#351](https://github.com/Bidthedog/throng/issues/351)): each release now includes `throng-<version>.msi`, for Intune, SCCM or Group Policy. Run unattended as an administrator it installs for every user; run by a standard user it installs for that user alone.
- **Several copies side by side** ([#361](https://github.com/Bidthedog/throng/issues/361)): any number of copies can be installed, of any kind and version, and every one opens the same projects and settings. Only one runs at a time: starting another brings the running throng to the front, and says which copy it is when it is a different one.
- **Numbers in file names sort by value** ([#470](https://github.com/Bidthedog/throng/issues/470)): File Explorer lists `test 2` before `test 10`. Preferences → File Explorer → *Sort names* switches back to character-by-character order.
- **Fold Preferences sections** ([#479](https://github.com/Bidthedog/throng/issues/479)): every section and subsection on Settings, Key Bindings and Themes folds from its heading and shows how many rows it holds, with Expand All and Collapse All beside each search box. A search unfolds whatever matches and puts the folds back when cleared, a folded heading warns when it hides an invalid entry, and your folds are remembered across restarts.

### Changed

- **Minimised categories keep your loaded projects in view** ([#489](https://github.com/Bidthedog/throng/issues/489)): every loaded project in a minimised category stays listed under its header, and Next/Previous Project step through them. The selected project's row is now filled with its colour, so it no longer looks like a category header.

### Fixed

- **The language picker no longer dims the window**: opening it from the status bar left everything, the picker included, behind a dark overlay.
- **A busy project no longer slows throng down** ([#482](https://github.com/Bidthedog/throng/issues/482)): steady file activity under a project's root, such as an agent appending to a log or a build writing output, kept the main process at up to a full core and made typing and project switching lag. A changed file now costs work proportional to the change, and each folder is watched once however many panels need it ([#272](https://github.com/Bidthedog/throng/issues/272)).
- **Closing several terminals at once no longer risks losing every terminal** ([#465](https://github.com/Bidthedog/throng/issues/465)): closing throng, unloading a project or ending a group of terminals could crash the process that hosts them, taking every running terminal down with it. Terminals are now ended one after another, which costs a fraction of a second each.
- **The title bar names the panel you are in** ([#504](https://github.com/Bidthedog/throng/issues/504)): it, and the taskbar entry, showed an internal name such as "Blank Panel 2" instead of the file or terminal name on the panel's header.
- **A reset in Preferences always sticks** ([#514](https://github.com/Bidthedog/throng/issues/514), [#515](https://github.com/Bidthedog/throng/issues/515)): a reset made just after an edit could fail and roll back, or be quietly undone by a correction worked out before it, and a Reset All that failed while `settings.json` was briefly held by another program could delete the file.

## 1.0.0-alpha10 — 2026-10-14

### Added
- **Mermaid diagrams in previews** ([#392](https://github.com/Bidthedog/throng/issues/392)): a `mermaid` block in a Markdown preview draws as its diagram, a `.mmd` / `.mermaid` file has its own **Mermaid Preview** and opens as it by default, and each diagram has Fit, Zoom, Zoom 100% and Maximise controls; copying one gives its source as text and a picture as rich content. A Markdown document can embed a Mermaid file with `![[flow.mmd]]` or `![Flow](flow.mmd)`, and right-clicking a diagram offers **Copy Diagram as Image** and Focus Mode.
- **Diagram zoom and height**: Ctrl+wheel zooms a diagram about the pointer, Ctrl+middle-click returns it to Fit, and an inline diagram keeps one height as you zoom — set it yourself with ```` ```mermaid height=300 ```` or `![[flow.mmd|300]]`. A `.mmd` preview fills its panel, and its diagram zooms whenever the panel is active.
- **Zoom percentage** ([#486](https://github.com/Bidthedog/throng/issues/486)): each zoom step on an editor, a preview or a diagram briefly shows the new zoom in its top-right corner.
- **Task lists you can tick** ([#462](https://github.com/Bidthedog/throng/issues/462)): clicking a checkbox in a preview changes the file, through the open editor when there is one, as one undoable edit.
- **Focus Mode** ([#467](https://github.com/Bidthedog/throng/issues/467)): maximise a panel to fill its tab, from its header, its menu or **Shift+Alt+Enter**, or an inline diagram from its own control. The panel's status bar shows when Focus Mode is on, and it lasts across tab and project switches.
- **Outlining submenu** ([#469](https://github.com/Bidthedog/throng/issues/469)) in Markdown editors and previews, with **Collapse / Expand All Inside This Section**.
- **Preview types**: each previewable format is its own panel type (**Markdown Preview**, **Mermaid Preview**), and Last Active only reuses a preview of the same type.
- **Terminals named after what they are running** ([#476](https://github.com/Bidthedog/throng/issues/476)): a terminal panel's name shows its running command, its shell and its folder — `ping localhost -t | Git Bash (D:\git\throng)` — and a program that titles itself shows as `node: <its title>`; the name returns to the shell and folder when the command stops.
- **Terminal title template** setting: reshape every terminal's name from placeholders for the command, program, its title and architecture, the shell, the path or folder, the project and an administrator marker, with **Terminal command length** and **Terminal path length** limits for long commands and deep folders.
- **Renames and moves reach every layout** ([#397](https://github.com/Bidthedog/throng/issues/397)): renaming or moving a file updates the panels that show it in closed sub-workspaces, unloaded projects and tabs not on screen, so they open the file at its new path next time.

### Fixed
- **Restored previews are reused** ([#474](https://github.com/Bidthedog/throng/issues/474)): after a restart, opening a file with **Open previews in** set to Last Active reuses the preview you last used in that tab.
- **Find in Files follows the default open action** ([#478](https://github.com/Bidthedog/throng/issues/478)): a Markdown result opens its preview, scrolled to the match, when Preview is the default. A match on a diagram line reveals that diagram.
- **Switching project straight after Unload with End Terminals** no longer fails with a timeout or snaps back ([#468](https://github.com/Bidthedog/throng/issues/468)).
- **Other terminals keep responding while terminals end or start** ([#190](https://github.com/Bidthedog/throng/issues/190)): ending several terminals at once no longer stalls typing, output or other requests.
- **Terminate all on close leaves nothing running**: a terminal that will not end is forced to, with its running command and console host, and the next launch starts it fresh with its remembered command.
- **Command memory remembers a command started through a launcher** ([#193](https://github.com/Bidthedog/throng/issues/193)), such as `docker run` in Git Bash or `npm run` in cmd, and ending the terminal ends that command too; a remembered command with a quoted program path now runs again in cmd.
- **Replace onto a file that is open** ([#111](https://github.com/Bidthedog/throng/issues/111)): the open panels show the file that replaced it; one with unsaved changes says so once and offers **Save As…** or **Discard**, and unloading or removing its project with **Save** asks where to keep them.
- **A terminal that cannot be ended on Unload stays running**, says so once, and reattaches the next time the project loads.

### Changed
- **Preview titles** show the full file name (`notes.md - Preview`), and hovering the title shows its path.
- **File Explorer Open In submenu** ([#483](https://github.com/Bidthedog/throng/issues/483)) is divided into sections: the OS file explorer, the editor targets, the previews, Terminal and Search.
- **Preview settings** are grouped under **Editor › Previews › Markdown** and **Mermaid**; **Open previews in** is set per preview type, and an existing choice carries over to each.
- A terminal's working directory is part of its name rather than separate text after it.

## 1.0.0-alpha9 — 2026-10-04

### Added
- **Cut, copy and paste files between projects** ([#7](https://github.com/Bidthedog/throng/issues/7)): cut or copy in one project's File Explorer, switch, and paste in another; the Paste item names what will land and where it came from, a name already taken asks **Replace**, **Skip** or **Keep both**, a large paste shows progress with a cancel that can roll it back, and **Ctrl+Z** undoes a move between projects from either one. An editor left open on a file moved away stays read-only and says where it went.
- **When Paste replaces an item** setting: send an item a paste or drag replaces to the Recycle Bin (the default, so undo can bring it back) or delete it for good.
- **Drop a file from the File Explorer on a tab strip's +** to open it in a new tab.
- **Split a panel in any direction** ([#433](https://github.com/Bidthedog/throng/issues/433)): a panel's **+** button now opens **Split Down / Up / Right / Left**, putting a new empty panel on that side of the panel you clicked; the same four are under **Split** in every panel's right-click menus, and **Ctrl+Shift+Alt+End** then an arrow splits the active panel from the keyboard.
- **Drop a panel along a whole edge** ([#433](https://github.com/Bidthedog/throng/issues/433)): drag a panel to the very edge of the panel area to make a full-height column or a full-width row beside everything else.
- **Destroy a panel from the keyboard** ([#461](https://github.com/Bidthedog/throng/issues/461)): **Ctrl+Shift+Alt+F4** destroys the focused panel of any type, a terminal included, with the same confirmations as its menu's Destroy.
- **See other instances of the selected text** ([#324](https://github.com/Bidthedog/throng/issues/324)): selecting text in an editor or a Markdown preview softly tints every other place it appears, in the same tint search matches use ([#325](https://github.com/Bidthedog/throng/issues/325)); a whole word tints whole words only. Turn it off with **Highlight other occurrences of the selection**; the tint is the **Selection Occurrence Highlight** and **Inactive Selection Occurrence Highlight** theme colours.
- **A selection stays visible after you click away** ([#457](https://github.com/Bidthedog/throng/issues/457)): an editor or preview keeps its selection in a quieter colour while another panel has focus; click back and it is active again, ready to copy.
- **Replace All asks about folded sections**: when some matches are inside folded sections, choose to replace and unfold, replace and keep them folded, or cancel.

### Changed
- **Panels are always named by what they hold** ([#453](https://github.com/Bidthedog/throng/issues/453)); a layout saved with custom panel names opens with each panel's own name. A new, empty panel is called **Blank Panel** until it holds something. Tabs, projects and sub-workspaces can still be renamed.
- **Keyboard shortcuts in a sub-workspace window work as in the main window** ([#275](https://github.com/Bidthedog/throng/issues/275)); one that has nothing to act on there says so.
- **The current find match stands out on every theme** ([#325](https://github.com/Bidthedog/throng/issues/325)): its outline is now 2 px, and on Snake, VI-VIM, English Garden and throng the other matches take a quieter fill so the one you are on is easy to pick out. A kept selection in an unfocused panel is easier to see on several themes. Theme colours you have changed are left as they are.
- **A panel you drag and drop takes focus**, and the tab it lands in is shown.

### Removed
- Renaming a panel: the Rename and Reset Name menu items, the header double-click and the F2 panel shortcut. F2 now reaches a terminal program.

### Fixed
- Pressing **Esc** during a panel or tab drag no longer leaves the drag image on screen ([#458](https://github.com/Bidthedog/throng/issues/458)).
- A Markdown preview keeps its scroll position when its tab is hidden and shown again, including during a drag across other tabs ([#459](https://github.com/Bidthedog/throng/issues/459)).
- Find keeps its highlights and count after a tab switch, in editors and previews, instead of reporting "No results" ([#456](https://github.com/Bidthedog/throng/issues/456)).
- Find opens a collapsed section, or unfolds a folded editor range, so the current match is visible ([#455](https://github.com/Bidthedog/throng/issues/455)).
- A panel sent to a sub-workspace window keeps its place there: an editor's caret, selection and scroll, a terminal's scroll-back position and selection, and an open find bar.
- Collapsing or expanding a preview section while find is open no longer leaves the match outlines where the text used to be.
- **Collapse All** in a Markdown editor shows a document's single H1 as collapsed, like every other section.
- **Left arrow** on the File Explorer's root row no longer collapses the whole project tree ([#448](https://github.com/Bidthedog/throng/issues/448)).
- Renaming or moving a folder keeps the language overrides of the files inside it ([#471](https://github.com/Bidthedog/throng/issues/471)).
- Pressing on a menu item and dragging onto another highlights only the item under the pointer, not both.
- A terminal's running command is tracked again while any program on the machine was started with an unusual control character in its command line; until now one such program made every terminal look idle.

## 1.0.0-alpha8 — 2026-09-30

### Added
- **Find in Markdown previews** ([#420](https://github.com/Bidthedog/throng/issues/420)): Ctrl+F opens the editor's find bar in a preview and searches the rendered text; replace stays off. Every match, in an editor or a preview, now carries an outline in the new **Search Match Border** theme colour.
- **Open previews in place** ([#405](https://github.com/Bidthedog/throng/issues/405)): a new **Open previews in** setting reuses the last preview in the tab you are looking at, and File Explorer's Open In offers **Last Preview Panel (*name*)** and **New Preview Panel** in place of the plain Preview item.
- **Drop Markdown files onto a preview** ([#428](https://github.com/Bidthedog/throng/issues/428)) to show them there; several files open one in place and the rest in new previews. A file dropped onto an empty panel opens the way **Default open action** says.
- **Section folding and Go to Heading** ([#413](https://github.com/Bidthedog/throng/issues/413)): fold a Markdown document's sections from a gutter, the right-click menu or Ctrl+M chords, linked between an editor and its preview, with a **Markdown sections open** setting; Ctrl+G in a preview opens a searchable heading list.
- **Wikilinks in previews** ([#424](https://github.com/Bidthedog/throng/issues/424)): `[[Note]]`, `[[Note|alias]]` and `[[Note#Heading]]` follow like ordinary links, resolved from the current folder (or the project root with a leading `/`).
- **Tables that fit** ([#432](https://github.com/Bidthedog/throng/issues/432)): preview tables share the width fairly, keep short columns on one line and wrap long cells between words, and a column border can be dragged to resize it.

### Changed
- **Opening a file from File Explorer leaves the keyboard in File Explorer**, so you can keep moving through the tree or press F2 to rename the file you just opened. The panel it opened in flashes its border briefly to show where it went.
- With files set to open on a **single click**, double-clicking a file opens it once rather than once per click.

### Fixed
- **Markdown file links in a terminal** ([#451](https://github.com/Bidthedog/throng/issues/451)), as Claude Code prints them, open the file on Ctrl+click and show their target on hover, as a bare path does.

## 1.0.0-alpha7 — 2026-09-28

### Added
- **Project cycling and side-pane focus chords**
  ([#332](https://github.com/Bidthedog/throng/issues/332)): **Next Project** / **Previous Project**
  (Ctrl+Shift+Alt+PageDown / Ctrl+Shift+Alt+PageUp) step through the projects you can reach from
  anywhere in the window, skipping a minimised category and stopping at either end; **Focus
  Projects** / **Focus Workspace** / **Focus File Explorer** (Ctrl+Shift+Alt+B / Ctrl+Shift+Alt+N /
  Ctrl+Shift+Alt+M, left to right) jump keyboard focus straight to the project list, back to the
  active panel in the centre workspace, or to the file tree. Focus Workspace is keyboard-only and
  changes no tab, panel or project. All five are listed, with their chords, in the Key Bindings
  editor.
- **A project right-click menu, with Unload**
  ([#411](https://github.com/Bidthedog/throng/issues/411)): right-click a project (or Shift+F10 / the
  context-menu key on a focused row) for Edit, Rename, Remove and two Unload rows — **Unload
  Project**, and one naming the other terminal action — which close a project's tabs and panels
  without forgetting its layout, category or settings. Neither row asks anything: keeping terminals
  running keeps every terminal, idle shells included, to reattach when you next load the project,
  and ending them ends every one. **Unload project: default terminal action** chooses what **Unload
  Project** does (keeps terminals running by default). Unsaved editors are still offered for saving
  first.
- **Project categories** ([#292](https://github.com/Bidthedog/throng/issues/292)): group projects in
  the Projects pane, with a default **In Progress** category that always exists, is always first,
  and cannot be deleted or minimised. **Move to Category ▸ New Category…** on a project's menu creates
  a category and moves that project into it; rename, delete, minimise or reorder one (**Move Category
  Up** / **Move Category Down**, or drag its header) from its header. A duplicate category name is
  refused, as a duplicate project name is. Drag a project between categories from anywhere on its
  row; deleting a category returns its projects to the default one.

### Changed
- "Files & Folders" is now called File Explorer
  ([#331](https://github.com/Bidthedog/throng/issues/331)).
- **The documentation is reorganised.** The README is a short introduction; each topic has one home
  under `docs/` — installation, a shorter quick start, and new pages for key bindings, preferences,
  environment variables and architecture — listed in the [docs index](https://github.com/Bidthedog/throng/blob/master/docs/README.md).
- **Default shortcuts follow one pattern now**: Ctrl+Shift+Alt for getting around and the whole
  window, Ctrl+Alt or Ctrl+Shift for the focused panel, one modifier for content. These moved from
  Ctrl+Alt to Ctrl+Shift+Alt: move focus (the Arrow keys) and the tab picker (T), on the same keys;
  focus the latest notice, from Ctrl+Alt+M to Ctrl+Shift+Alt+V; and show/hide the Projects and File
  Explorer panes, from Ctrl+Alt+B / N to Ctrl+Shift+Alt+J / K. An existing install is moved to
  the new defaults only where you still had the old default; a binding you changed is left alone.
- **The window zoom is Ctrl+Shift+Alt++ / Ctrl+Shift+Alt+- to step it, and Ctrl+Shift+Alt+Numpad0 —
  the numeric keypad's zero, not the main-row key — to reset it.** Plain Ctrl++, Ctrl+-, Ctrl+= and
  Ctrl+0 are no longer bound, and neither is the main-row zero on any modifier combination; there is
  no mouse route to the window reset. This is how
  [#390](https://github.com/Bidthedog/throng/issues/390)'s missing global zoom reset is answered: the
  Ctrl+Shift+0 it asked for is not shipped.
- **Ctrl+Wheel zooms the panel under the pointer**, not the whole window; **Ctrl+MiddleClick** over a
  panel resets that panel's zoom. Over the title bar or a side pane neither does anything.
- **The panel zoom resets with Ctrl+Alt+Numpad0** — the keypad zero — **Ctrl+Alt+0** on the main
  row, or Ctrl+MiddleClick. The window zoom resets only from the keypad zero.
- **Word wrap is Ctrl+E,W** — hold Ctrl, press E, then W — in place of Ctrl+Alt+W. The editor shows
  that it is waiting for the second key. A chord of up to three keys under its modifiers is written
  `Ctrl+E,W` or `Ctrl+E,W,Q` and recorded in the Key Bindings editor by pressing it the same way;
  the recording finishes when every key is up.
- **Moving into a panel moves the caret too.** Ctrl+Shift+Alt+Arrows onto an empty panel or Find in
  Files puts the caret in that panel (its type picker, its search box, or whichever control last had
  focus) instead of leaving it in the editor or terminal you left.
- **Choosing a project from the Projects list keeps focus on the list**, even when its editor or
  terminal was open earlier.
- **The focused-panel outline shows only while the centre workspace has focus.** While the Projects
  pane or the File Explorer has focus, only that pane is outlined; going back to the workspace
  outlines the same panel again.
- **Move focus (Ctrl+Shift+Alt+Arrows) works from the focused panel only**; while a side pane has
  focus it does nothing.
- **The keypad + and - are the same binding as the main-row keys**, and the Key Bindings editor
  records either as the same chord.
- **throng now runs on Electron 44** ([#417](https://github.com/Bidthedog/throng/issues/417)).

### Fixed
- **Running the portable build no longer breaks terminals in an installed throng**
  ([#429](https://github.com/Bidthedog/throng/issues/429)). The portable build deletes its
  temporary folder when it closes, but its background terminal service kept running from it, and
  the next throng to start adopted that service: every terminal then failed with "Failed to load
  native module: conpty.node". The portable build now keeps to its own service, and throng
  replaces any service whose files have been deleted instead of adopting it. This fix was first
  published as 1.0.0-beta7, which was withdrawn because throng is still in alpha.
- **A background-service crash report now names the throng version** instead of `unknown`.

### Removed
- **`THRONG_STARTUP_TIMEOUT_MS`**, which was read but never used.

### Known issues
- The Ctrl+Shift+Alt chords follow the key's position, so on a few layouts they take a character
  typed with AltGr+Shift: Ń on Polish (programmer's), Ñ and Þ on US-International, Ț on Romanian
  (Programmers). Rebind the chord if you type one; the quick start's keyboard reference lists them.

## 1.0.0-alpha6 — 2026-09-21

### Added
- **Terminal debug logging** ([#290](https://github.com/Bidthedog/throng/issues/290),
  [#162](https://github.com/Bidthedog/throng/issues/162)): with **Log level** set to `debug`
  (Settings → Logging), terminals write `[renderer-terminal]` lines to `main.log` — what each view
  was handed when it reattached, screen and mouse mode changes, where each wheel notch went,
  selections, menu copies and redraws. For diagnosing a terminal that misbehaves on one machine only;
  at the default level nothing is written and nothing is sent.

### Fixed
- **The mouse wheel works again in a full-screen terminal program after a tab or project switch**
  ([#290](https://github.com/Bidthedog/throng/issues/290)). Coming back to a terminal running a
  program that uses the mouse — Claude Code, `vim`, `less` — used to turn each wheel notch into
  arrow-key presses until the panel was resized. throng now remembers that the program owns the
  mouse while its panel is hidden.
- **Find in Files** ([#389](https://github.com/Bidthedog/throng/issues/389),
  [#391](https://github.com/Bidthedog/throng/issues/391),
  [#421](https://github.com/Bidthedog/throng/issues/421),
  [#422](https://github.com/Bidthedog/throng/issues/422)): pressing Enter straight after typing no
  longer runs the search twice; results are capped at 20,000 and locked while a search runs, with one
  notice bar for a missing scope, a scope outside the project and the cap; ✕ cancels at once, and a
  search that reaches the cap no longer freezes the window; the ✕ inside an input no longer draws a
  hover box over its border.
- **Editor gutter line numbers can no longer be selected as text**
  ([#384](https://github.com/Bidthedog/throng/issues/384)).
- **Icon controls follow the icon size setting** — the find bar buttons, the terminal retry button,
  pane collapse and the rail no longer clip or overlap their icons when `sizes.iconPx` is raised
  ([#381](https://github.com/Bidthedog/throng/issues/381)).
- **A press on a panel or tab title starts a drag**; only the interactive controls in a header or tab
  chip block one ([#406](https://github.com/Bidthedog/throng/issues/406)).
- **Clicking a fully visible row no longer scrolls the file explorer**, which also stops the first
  double-click near the bottom of a tree with two scrollbars being lost
  ([#419](https://github.com/Bidthedog/throng/issues/419)).

## 1.0.0-alpha5 — 2026-09-20

### Added
- **Clickable file links** ([#394](https://github.com/Bidthedog/throng/issues/394),
  [#198](https://github.com/Bidthedog/throng/issues/198)): a file path printed in a terminal — by a
  compiler, a test runner, `git status` — is now a link, with no cooperation from the program.
  Relative, Windows, UNC (either slash), `~`, `file://` and the Git Bash and WSL drive forms are all
  recognised, and so are paths with spaces in them (`C:\Program Files\…`), Git Bash's own `/usr`,
  `/etc` and `/tmp`, a `file:` URL however its path is spelled (`file:///c/…` included), PowerShell's
  `FileSystem::` form and relative names printed in a folder on a network share. A trailing
  `foo.ts:42`, `foo.ts:42:7` or `foo.ts(42,7)` opens the file at that line and column — from a
  terminal as from an editor, and in a tab that already holds the file — and a relative path is
  measured from the directory the shell is actually in, or the project root where the shell cannot
  report it. The same detection runs in editor documents, where a relative path is measured from the
  open file's own folder first. **A link is recognised by its text alone**: throng never checks that
  a path exists before underlining it, so drawing never waits on the disk or a network share, and a
  broken link is underlined like any other. Prose stays clear by shape — `e.g.`, `1/2`, `1.2.3` and
  host names are not paths — while any rooted path, `/help` included, is one.
- **Paths with spaces** are links when they are enclosed in backticks, quotes, `()`, `<>`, `[]` or
  `{}`, or when an unquoted path reaches a word ending in a slash or in a **known file extension**
  (`\\share\path to file.xlsx`); otherwise a path ends at its first space. The known extensions are a
  list you can edit — **File extensions that end a spaced path** under Settings → Editor → Links,
  which arrives holding the ones throng ships with — applying to terminals and editors with no
  restart. A shell **prompt** is the exception that needs no rule: `D:\git\my folder>` keeps its
  space, because throng recognises the directory the terminal is actually in.
- Hyperlinks a program emits are followable when they point at a **file or a folder**, not only at
  a web page — the report this work started from. One with an empty target or a scheme throng does
  not follow looks like plain text, and a Ctrl+click on it reaches the program.
- **A Ctrl+click does what the link names, and never runs anything or opens a file in its default
  program.** A web or `localhost` address opens in your browser. A file in the project, in any
  spelling (`file:///…` included), opens in throng — a preview or an editor by its type's default
  open action, and always an editor when the link names a line and column; if nothing is there, one
  notice says it was not found. A folder, a network path, a `file:` URL or anything else on disk
  opens in OS Explorer — a folder as itself, a file's folder with the file selected. A protocol on
  the new **Allowed link protocols** list (Settings → Editor → Links; `mailto`, `tel` and `slack` as
  shipped) goes to its OS handler, and schemes that can run code — `javascript`, `data`, `vbscript`,
  `ms-msdt`, `search-ms` and their kind — are always refused. An **email address written on its own**,
  with no `mailto:` in front of it, is a mail link too; with `mailto` off the list it is ordinary
  text, and either way it is never mistaken for a file. Handing a file to its own program is
  the Link menu's *Open in OS Default Program*, or *Open Program* for an executable, chosen on
  purpose; when throng runs as administrator, that program and OS Explorer start without
  administrator rights.
- **Ctrl+click** follows a link; **Ctrl+Enter** follows the one the caret is inside, in an editor as
  well as a preview (same command, same rebindable chord). In a terminal Ctrl+Enter still reaches the
  shell, so nothing was taken from a running program. A Ctrl+click on a link in a full-screen program
  that handles the mouse itself now opens the link **once** instead of twice.
- **Web addresses are links in editors too**, followed and offered on the menu exactly as in a
  terminal.
- **One link look everywhere**: a dashed underline at rest, so what is clickable shows without
  hovering, solid under the pointer, the text's own colour left alone, and the **hand pointer on
  every link hover**, Ctrl held or not. The underline is faint at rest and solid under the pointer.
  **Resting on a link shows its full address, and nothing else** — where a Ctrl+click would go is
  explained by the hint below instead. The same address shows at the left of the panel's status bar
  while the pointer is on it. Both name a location only when the link's text settles it: a rooted
  path such as `/tmp` or `/etc/hosts` is shown as written, because the project's own folder is tried
  before Git Bash's mount table and nothing is looked up until you follow it — so rather than name
  the wrong place, throng names none. A link the terminal wrapped across rows is marked on
  every row and followable from any of them. The two underline colours are theme tokens, **Link
  Underline** and **Link Hover Underline**, following the accent colour until set.
- **A plain click on a link** keeps its ordinary meaning and also shows a brief hint at the link's
  bottom-right saying that Ctrl+click follows it and where it will go — the same hint in terminals,
  editors and the Markdown preview, themed by **Link Hint Background**, **Link Hint Text** and **Link
  Hint Border**.
- **Terminal links are marked as the screen draws**, while output is still streaming and in
  full-screen programs such as Claude Code, and none from one screen survive a switch to the other.
- **One Link menu** on a right-click over a link, the same in terminals, editors and the Markdown
  preview: Open Link, Open In ▸ New Editor / Active Editor / each open editor by name, Open Preview,
  Open in OS Explorer, Open in OS Default Program (or Open Program for an executable) and Copy Link
  to Clipboard, with items that could never apply to that link simply absent. It opens at once;
  items that need the file light up when it is found, and stay greyed if it is not. Copy Link to
  Clipboard copies the resolved path with the position exactly as it was printed. Over a web,
  `localhost` or protocol address the menu offers Open Link and Copy Link to Clipboard.
- **Link resolution timeout** (Settings → Editor → Links; 2,000 ms as shipped, 250 – 25,000): how
  long, in total, a Ctrl+click on a network path — or opening its Link menu — waits for the location
  to answer. Nothing is looked up before a link is drawn, and a share that has failed to answer is
  left alone for a while rather than asked again on every click.
- **Detect links in editors** and **Detect links in terminals** (both on as shipped) turn links off
  entirely in that panel type — paths, web addresses, allowed protocols and the hyperlinks a program
  declares for itself alike.
- **Tell programs that links are supported** (Settings → Terminal, on as shipped) starts terminals
  with `FORCE_HYPERLINK=1`, so tools that can print clickable links do. A `FORCE_HYPERLINK` you set
  yourself is never overridden in either direction, and the setting applies to terminals started
  afterwards rather than to one already running.

### Fixed
- A folder a closed terminal started in — a git worktree, typically — can be deleted again while the
  project's other terminals stay open ([#385](https://github.com/Bidthedog/throng/issues/385)).
- A PowerShell, pwsh or Git Bash terminal that has `cd`-ed out of a folder no longer stops that folder
  being deleted ([#387](https://github.com/Bidthedog/throng/issues/387)).
- Deleting a folder you had collapsed in Files & Folders no longer raises "Couldn't list the contents
  of …" ([#386](https://github.com/Bidthedog/throng/issues/386)).
- A terminal hyperlink that wraps onto more than one row is underlined along its whole length, on
  every row, rather than only on the row under the pointer
  ([#326](https://github.com/Bidthedog/throng/issues/326)).

### Changed
- Updated the libraries throng is built on — among them Electron 43.7 and React 19 — clearing every
  known security advisory in them.
- A program's own **dashed** underline (the `4:5` underline style) is no longer drawn inside a throng
  terminal; the text shows without it. The terminal renderer gives that style and a link's underline
  the same look and offers no way to tell them apart, and throng turns it off so every link has the
  one look above.

## 1.0.0-alpha4 — 2026-09-17

### Added
- **Find in Files** ([#153](https://github.com/Bidthedog/throng/issues/153)): a search panel of its
  own, opened with `Ctrl+Shift+F` (or `Ctrl+Shift+H` with replace showing), from the explorer
  toolbar, or from any file or folder's **Open In → Search**. It searches the whole project, one
  folder or one file as you type, groups results by file or by folder, and opens a result at its
  match. Replace previews every match in place and commits one match, one file or everything; an
  open document changes as a single undoable edit, and a file with no open editor is written only
  after you confirm how many files will change.
- The find bar in an editor now belongs to that panel
  ([#220](https://github.com/Bidthedog/throng/issues/220)), so a term typed in one editor no longer
  appears in another's, and replace can be folded away without losing its text.
- Two new ways to get throng: a **portable** build that runs without installing, and a **zip
  archive** you extract to a folder of your choosing. The per-user installer is unchanged.
- **File previews** ([#10](https://github.com/Bidthedog/throng/issues/10)): an editor for a
  supported file type can open a read-only, rendered preview beside it — from its status bar, its
  right-click menu, or Files & Folders' **Open In → Preview**. It follows the editor's buffer live
  as you type, or the file on disk when opened on its own, and shares the editor's unsaved dot; a
  parented preview and its editor now scroll each other **both ways** — whichever side you scroll
  drives the other to keep pace with whatever block (heading, paragraph, list item, table row) sits
  at the top of its view, not headings alone — governed by **Synchronise preview and editor
  scrolling** (on by default), which can now also be switched from either panel's body or header
  right-click menu, a status-bar button beside each panel's Preview/Editor button, or the new
  bindable `preview.toggleSyncScroll` command (ships with no chord). Markdown ships as the first
  provider — headings, tables, task lists, fenced and syntax-highlighted code, YAML front matter
  as a table (hideable with the provider's own **Show front matter** setting), and Ctrl+click-able
  links, sanitised and themed throughout — with its own preferences under **Editor → Previews**,
  including a **default open action** that can make Preview open on a click. Preview body text is
  selectable and copyable, hovering or focusing a link shows its full target at the left of the
  preview's status bar, and hovering an image shows its source and title as written in the
  Markdown. **Copy Link Address** on a preview copies a heading or file link's full path rather
  than a bare fragment. Built as a provider seam, so the next file type
  ([#388](https://github.com/Bidthedog/throng/issues/388), PDF) is one provider to add, not a new
  feature.
- **Back and Forward for editor and preview panels**
  ([#136](https://github.com/Bidthedog/throng/issues/136)): every editor and preview panel now
  keeps its own history of the files it has shown, with Back/Forward buttons at the top left of
  its title bar, `Alt+Left` / `Alt+Right`, and mouse back/forward buttons. History persists across
  restarts, and how many entries each panel keeps is configurable under **Editor · Navigation**.
  In a preview, following a link to a heading in the same document is a step of that same history
  too — Back returns to where the reader was, then to the previous document, if there was one.

### Fixed
- Terminals could freeze, and on an elevated install all close, when Windows reused a process id
  inside a terminal's process tree ([#398](https://github.com/Bidthedog/throng/issues/398)).
- An edit typed into the Preferences JSON view while it was still opening was silently lost
  ([#399](https://github.com/Bidthedog/throng/issues/399)).
- Undoing a delete now restores the file when Windows hides known file extensions — the default —
  and restores the file you asked for rather than a same-named one with a different extension
  ([#373](https://github.com/Bidthedog/throng/issues/373)).
- A key pressed while a terminal was being rebuilt after a tab switch, and the typing after it, no
  longer vanishes ([#374](https://github.com/Bidthedog/throng/issues/374)).
- Windows PowerShell terminals keep PSReadLine's colouring, history search and completion when
  throng was started from PowerShell 7 ([#367](https://github.com/Bidthedog/throng/issues/367)).
- **Open in OS Explorer** on a panel now reveals that panel's own file, including in a
  sub-workspace window and for a file outside any project.
- Restoring a project whose folder had been renamed away now always raises its consolidated notice,
  however slowly the panels answer.
- The setting that confirms destroying a tab is now labelled as destroying, not closing, a tab.
- A preview's body text can now be selected with the mouse and copied, the same as an editor's;
  holding Ctrl to drag from a link selects text without following it.
- The **+** buttons that add a tab and add a panel are announced by a screen reader as "New tab" and
  "Add panel" rather than as "plus".
- A command that opens a window — `az login`'s sign-in prompt, a browser-based login, a GUI editor —
  now brings that window to the front, instead of leaving it behind throng where the terminal looks
  like it has stopped responding. The same handoff now applies to a web link Ctrl+clicked in a
  terminal or opened from the About window: the browser it opens is left in front rather than
  reclaimed by throng.
- When the tab strip overflows, the ‹ and › arrows now work whenever there is more strip in that
  direction, including when the first or last tab is only partly cut off. A tab you go to is shown
  whole rather than partly hidden under the edge fade, and the arrows no longer react to a
  right-click.

### Changed
- Release notes now say what actually changed in each release, above the download checksums and the
  installation guidance that were previously the whole of the release body.
- Every published download is listed with its own SHA-256, against its own filename.
- The **+** at the end of the tab strip is drawn as a tab: it meets the line beneath the tabs
  instead of floating above it as a rounded square, and its glyph sits centred within it.

## 1.0.0-alpha3 — 2026-08-30

### Added
- The editor status bar now reports cursor position, selection size and document length, and the
  gutter can be turned on or off from Settings.
- Terminals reconnect on their own when a working directory that had gone away comes back, and a
  terminal can be reloaded from its panel menu or automatically, controlled by four new settings.
- New Panel now takes its defaults from your preferences rather than from a fixed built-in.

### Fixed
- A single problem now raises a single notice, carrying one row per affected panel, instead of the
  same condition being reported in up to three different places with three different wordings.
- Clicking a notice no longer activated the control underneath it.
- A dormant terminal placeholder now shows the panel's own name and is styled like the rest of the
  panel, and its Reload item is where it can actually be used.
- A terminal preference could out-rank the elevation gate; it is a seed, and it no longer overrides
  the gate.
- Panel names in the popover now match what the panels call themselves, and the popover marks each
  panel's type.
- A cleared rename box now restores the automatic name rather than leaving the panel unnamed.
- Editing a file whose path disappeared is reported rather than failing silently, and a failed
  recovery snapshot now surfaces instead of being discarded.
- Preferences no longer accept an edit before the configuration has finished loading, and a
  configuration read can no longer be broadcast after a write has overtaken it.

## 1.0.0-alpha2 — 2026-08-20

### Added
- **Quick Open** and **Go To Line**, with a project-wide file index behind them and a toggle for
  whether hidden and excluded files are listed.
- A rebuilt notice system: notices say what they are about, group by cause rather than by the panel
  that hit them, carry the whole of an error rather than a summary, and you decide whether and for
  how long each appears.
- A reworked tab strip — per-tab actions, a shared picker, bounded names, and a strip that no longer
  takes its height out of its own tabs.

### Fixed
- Keystrokes now reach the terminal in the order they were typed.
- throng uses the ConPTY it ships with rather than whichever one the machine happens to have, which
  fixes terminal behaviour that differed between machines.
- A settings write could race the file watcher and lose the change.
- An upgrade could rewrite every user's settings file.
- Tabs were clipped even when inactive, and several dialog and overlay defects that could show two
  overlays at once or blank a list mid-interaction.

## 1.0.0-alpha1 — 2026-08-06

The first published build of throng: a project-first terminal and editor workspace for Windows.

### Added
- A per-user installer that needs no administrator rights and installs nothing machine-wide.
- Dockable panes, tabs and panels, with drag, tear-off and sub-workspace windows.
- Terminals with automatic shell detection, detached sessions that survive the window closing, and
  reattachment when it reopens.
- A code editor with syntax highlighting, find and replace, and recovery of unsaved work.
- A project file explorer with full file operations and an undo history.
- A visual preferences editor covering every setting, key binding and theme token, plus fourteen
  shipped themes.

### Known issues
- Downloads are not code-signed, so Windows shows an "unrecognised app" warning on every download.
  The release notes explain how to get past it and how to verify the download against its checksum.
