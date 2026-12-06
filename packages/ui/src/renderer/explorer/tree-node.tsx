/**
 * tree-node (004, T024/T052, FR-004/005/016/020) — a themed file/folder row for
 * react-arborist. One uniform-size icon, a chevron twisty for folders, and the
 * name (or an inline rename input while editing).
 *
 * #121 — clicking a folder's NAME (or its glyph) SELECTS only; expansion is
 * toggled ONLY by the chevron, which is a real, keyboard-labelled control with a
 * hover affordance (Constitution VI, Discoverable UX). The folder glyph still
 * swaps 📁/📂 with open state as a pure indicator. The root selects but never
 * collapses (FR-004); right-click opens the operations menu.
 */
import { pathCompareKey } from '@throng/core';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactElement } from 'react';
import type { NodeRendererProps } from 'react-arborist';
import { decideClick } from '@throng/core';
import { Icon } from '../common/icon.js';
import { fileIconToken, folderIconToken } from './tree-icons.js';
import { ExplorerPathPopover } from './path-popover.js';
import { fileIconCategory } from '@throng/core';
import { useExplorerRow } from './explorer-context.js';
import { hoverPopupsPaused, useHoverPopupSlot } from '../common/hover-popup.js';
import type { TreeNodeData } from './use-explorer-data.js';

/** #799 — what the badge on a file throng cannot open says, on hover and to a screen reader. */
export const OPENS_IN_OS_LABEL = 'Opens in the OS default program';

export function TreeRow({
  node,
  style,
  dragHandle,
}: NodeRendererProps<TreeNodeData>): ReactElement {
  const row = useExplorerRow();
  const data = node.data;
  const isRoot = data.relPath === '';
  const isFolder = data.kind === 'folder';
  const isCut = row?.cutPaths.has(data.relPath) ?? false;
  // Case-insensitively, because the set is built from paths the platform treats as one file however
  // they are spelled, and a tree row's own relPath keeps the spelling the filesystem reported.
  const isDirty = data.kind === 'file' && (row?.dirtyPaths.has(pathCompareKey(data.relPath)) ?? false);
  // #188, #794 — the file the active editor or preview is showing. Marked separately from the selection, which is
  // hidden whenever another pane holds the keyboard; see explorer-context.ts.
  const isActiveFile =
    data.kind === 'file' && row?.activeFilePath != null && row.activeFilePath === pathCompareKey(data.relPath);
  // #794 — the row a reveal just landed on flashes once (explorer.css).
  const isFlashing = row?.flashPath != null && row.flashPath === pathCompareKey(data.relPath);
  // Escape cancels a rename and suppresses the follow-on blur-commit (FR-090).
  const escapedRef = useRef(false);
  // Highlight the folder that would receive a drop while dragging (FR-091).
  const willDrop = node.willReceiveDrop || (row?.inboundDropFolder != null && row.inboundDropFolder === data.relPath);
  // The root is always open and is the project itself, never a Git or dependency folder (069 FR-056).
  const iconToken = isRoot ? 'folderOpen' : isFolder ? folderIconToken(data.name, node.isOpen) : fileIconToken(data.name);
  // #799 — a file throng cannot open itself: a double-click hands it to the OS default program (067 FR-116).
  const opensInOs = data.kind === 'file' && (row?.opensInDefaultProgram(data.name, data.relPath) ?? false);
  const requestOsCheck = row?.requestOsCheck;
  useEffect(() => {
    if (data.kind === 'file') requestOsCheck?.(data.name, data.relPath);
  }, [requestOsCheck, data.kind, data.name, data.relPath]);

  /*
   * 069 FR-059 — the hover popover: the row's icon, large, beside its path, once the pointer has rested
   * for `explorer.popoverDelayMs`. Any press, wheel or menu on the row puts it away until the pointer
   * leaves, so it never sits over a click, a drag, a scroll or a menu; so does the window losing focus.
   *
   * It arms from the pointer ENTERING or MOVING, and never while `body[data-window-blurred]` is set (021
   * FR-035, use-hover-suppression.ts): a menu closing over a row, or the window coming back from another
   * one, leaves the pointer stranded over a row nobody is pointing at, and a popover must not bloom there.
   * The next real move re-arms it, exactly as the hover backgrounds come back.
   */
  const rowEl = useRef<HTMLDivElement | null>(null);
  const popoverId = useId();
  const restTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rested, setRested] = useState(false);
  const [popoverSuppressed, setPopoverSuppressed] = useState(false);
  const popoverDelayMs = row?.popoverDelayMs ?? 500;
  const stopResting = (): void => {
    if (restTimer.current !== null) clearTimeout(restTimer.current);
    restTimer.current = null;
    setRested(false);
  };
  const startResting = (): void => {
    if (rested || restTimer.current !== null) return;
    if (document.body.hasAttribute('data-window-blurred') || hoverPopupsPaused()) return;
    restTimer.current = setTimeout(() => {
      restTimer.current = null;
      if (!document.body.hasAttribute('data-window-blurred') && !hoverPopupsPaused()) setRested(true);
    }, popoverDelayMs);
  };
  useEffect(() => {
    if (!rested) return;
    const onBlur = (): void => stopResting();
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [rested]);
  useEffect(() => () => {
    if (restTimer.current !== null) clearTimeout(restTimer.current);
  }, []);
  const showPopover = rested && !popoverSuppressed && !node.isEditing;
  const suppressPopover = (): void => setPopoverSuppressed(true);
  // One hover popup across throng: another one showing hides this row's.
  useHoverPopupSlot(showPopover, suppressPopover);

  // Selection — including Ctrl/Shift multi-select (FR-015) — is handled by
  // react-arborist's DefaultRow (node.handleClick). Here we decide what a click
  // does beyond selecting: raise an open-file intent for a file per the
  // open-on-click mode (FR-026/027/028). A folder click SELECTS only — the
  // chevron (below) is the sole expand/collapse control (#121).
  const act = (clickCount: 1 | 2): void => {
    const openOnClick = row?.openOnClick ?? 'single';
    const action = decideClick(openOnClick, data.kind, clickCount);
    // US2 (#140): a folder toggles its expansion on a DOUBLE-click (single-click still selects
    // only, #121); the root never collapses (FR-004). Independent of the file open-on-click mode.
    if (action === 'toggle') {
      if (!isRoot) node.toggle();
      return;
    }
    if (openOnClick === 'none') {
      // 067 FR-116 — a double click hands a file the editor refuses to the OS whatever the open-on-click mode;
      // otherwise a click never opens here (use Enter or Open In).
      if (clickCount === 2 && data.kind === 'file') row?.onOpenFile(data.relPath, 'dblclickUnsupportedOnly');
      return;
    }
    if (action === 'open') row?.onOpenFile(data.relPath, clickCount === 2 ? 'dblclick' : 'click');
  };
  /*
   * 047 FR-084 — in single-click mode one double click arrives as click (detail 1), click (detail 2) and
   * dblclick, and each used to open the file. Only the FIRST click of a run opens: the browser's click count
   * tells the second click of a double click from a new click on the same file, which a time window cannot
   * (a click after cancelling the unsaved-changes prompt is a new one, however soon, editor-open.e2e.ts:161).
   */
  const singleOpensFile = (row?.openOnClick ?? 'single') === 'single' && data.kind === 'file';
  const onClick = (e: MouseEvent): void => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return; // multi-select gesture
    if (singleOpensFile && e.detail > 1) return;
    act(1);
  };
  const onDoubleClick = (e: MouseEvent): void => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (singleOpensFile) {
      // The first click of this double click already opened the file; this one only matters to a file the editor refuses (067 FR-116).
      row?.onOpenFile(data.relPath, 'dblclickUnsupportedOnly');
      return;
    }
    act(2);
  };

  return (
    <div
      ref={(el) => {
        rowEl.current = el;
        dragHandle?.(el);
      }}
      style={style}
      // 024 US6 (#157 follow-up): mark the keyboard-focused (highlighted) row so a Shift+F10 /
      // ContextMenu keypress can open THIS row's menu. react-arborist keeps DOM focus on the tree
      // container (roving focus), so `document.activeElement` is never the row — the menu.open handler
      // in app.tsx finds the highlighted row by this attribute instead.
      data-tree-focused={node.isFocused ? 'true' : undefined}
      // 024 US2/US4 (#155/#114): identify the row being dragged so a terminal/empty-panel drop records
      // the DRAGGED item's path, not the current selection. react-arborist's row emits no node id, so
      // the drag-start listener reads these off the grabbed `.tree-row`.
      data-rel-path={data.relPath}
      data-kind={data.kind}
      className={`tree-row${node.isSelected ? ' tree-row--selected' : ''}${
        isRoot ? ' tree-row--root' : ''
      }${isCut ? ' tree-row--cut' : ''}${willDrop ? ' tree-row--drop-target' : ''}${
        isActiveFile ? ' tree-row--active-file' : ''
      }${isFlashing ? ' tree-row--flash' : ''}${data.ignored ? ' tree-row--ignored' : ''}`}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={(e) => {
        e.preventDefault();
        suppressPopover();
        row?.onContextMenu(node, e);
      }}
      onPointerEnter={startResting}
      onPointerMove={startResting}
      onPointerLeave={() => {
        stopResting();
        setPopoverSuppressed(false);
      }}
      onPointerDown={suppressPopover}
      onWheel={suppressPopover}
      aria-describedby={showPopover ? popoverId : undefined}
    >
      {isFolder && !isRoot ? (
        // #121 — the chevron is now the ONLY expand/collapse control, so it is a
        // real button: it carries the action (accessible label + aria-expanded),
        // stops the click from also selecting, and gets a hover affordance in CSS
        // so its purpose is discoverable. Enter still toggles at the row level
        // (file-tree onTreeKeyCapture); tabIndex=-1 keeps react-arborist's roving
        // row focus intact rather than adding a tab stop per folder.
        <button
          type="button"
          className={`tree-twisty${node.isOpen ? ' tree-twisty--open' : ''}`}
          data-testid={`tree-twisty-${data.relPath}`}
          // Disclosure control: the accessible NAME names the target folder and the
          // STATE is carried by aria-expanded (a screen reader announces
          // "Toggle src, collapsed, button"). The verb is deliberately not
          // "Expand"/"Collapse" so it doesn't collide with the toolbar's Expand /
          // Collapse-all buttons under accessible-name matching. `title` gives a
          // plain hover tooltip (aria-label wins for the a11y name, so it stays clear).
          aria-label={`Toggle ${data.name}`}
          aria-expanded={node.isOpen}
          title={node.isOpen ? 'Collapse' : 'Expand'}
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation(); // toggle only — do not also select the row
            node.toggle();
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Icon token="chevron" />
        </button>
      ) : (
        <span className="tree-twisty" aria-hidden />
      )}
      <span className="tree-icon" aria-hidden data-icon-category={fileIconCategory(iconToken) ?? undefined}>
        <Icon token={iconToken} />
      </span>
      {/*
        #799 — the OS badge sits over the icon's corner. Like the symlink marker (FR-006d), the marker carries the
        meaning in its label and hover title, and the icon inside it stays decorative.
      */}
      {opensInOs ? (
        <span
          className="tree-os-badge"
          role="img"
          aria-label={OPENS_IN_OS_LABEL}
          title={OPENS_IN_OS_LABEL}
          data-testid="tree-os-badge"
        >
          <Icon token="opensInDefaultProgram" />
        </span>
      ) : null}
      {node.isEditing ? (
        <input
          className="tree-rename"
          autoFocus
          defaultValue={data.name}
          onFocus={(e) => {
            /*
             * Select only the name, not the extension, so a rename edits the stem.
             *
             * TWO things have no extension, and both select the whole name:
             *
             *   - a DOTFILE (`.gitignore`) — the leading dot is the name, not a separator, which is
             *     what `dot > 0` has always said; and
             *   - a FOLDER (#283). `my.config`, `v1.0`, `github.io` are names that happen to
             *     contain a dot, and treating the tail as an extension meant renaming the folder to
             *     "settings" produced `settings.config`. That was the same reasoning as the dotfile
             *     case, one step short.
             */
            const v = e.currentTarget.value;
            const dot = data.kind === 'folder' ? -1 : v.lastIndexOf('.');
            if (dot > 0) e.currentTarget.setSelectionRange(0, dot);
            else e.currentTarget.select();
          }}
          onClick={(e) => e.stopPropagation()}
          // Clicking away commits the rename immediately (FR-090) — same as Enter.
          // Escape cancels first and suppresses the resulting blur-commit.
          onBlur={(e) => {
            if (escapedRef.current) {
              escapedRef.current = false;
              return;
            }
            node.submit(e.currentTarget.value);
          }}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') node.submit(e.currentTarget.value);
            else if (e.key === 'Escape') {
              e.stopPropagation(); // cancel the rename, not the clipboard
              escapedRef.current = true;
              node.reset();
            }
          }}
        />
      ) : (
        <span className="tree-label">
          {data.name}
        </span>
      )}
      {/* The SHARED unsaved dot (006, US8) — the same mark the panel header, the tab and the project
          list carry, now on the file itself. A user who edited a file and looked away should see
          that from the place they think about files, and not have to find the panel holding it.
          Suppressed while renaming, where the row is an input and the dot would crowd it. */}
      {isDirty && !node.isEditing ? (
        <span
          className="throng-unsaved-dot tree-row__unsaved"
          data-testid={`tree-unsaved-${data.relPath}`}
          title="Unsaved changes"
          aria-label="Unsaved changes"
        />
      ) : null}
      {/*
        FR-006d — an icon may not be the SOLE carrier of meaning.

        This marker's entire job is to say "this is a symbolic link". Making icons decorative
        (aria-hidden, FR-006c) is right for an icon that merely decorates an already-labelled
        control — but it would erase this one's meaning outright, with nothing left in its place.
        So the MARKER carries the name while the icon inside it stays decorative: a screen reader
        hears "Symbolic link" once, and never the glyph.
      */}
      {data.isSymlink && !node.isEditing && (
        <span className="tree-symlink" role="img" aria-label="Symbolic link" title="Symbolic link">
          {/* 069 FR-056 — a linked folder's badge is a folder, so the two kinds of link read apart. */}
          <Icon token={isFolder ? 'folderSymlink' : 'symlink'} />
        </span>
      )}
      {showPopover ? (
        <ExplorerPathPopover
          id={popoverId}
          token={iconToken}
          path={isRoot ? data.name : data.relPath}
          anchor={rowEl.current}
          opensInOs={opensInOs}
          linkTarget={data.isSymlink ? data.linkTarget : undefined}
        />
      ) : null}
    </div>
  );
}
