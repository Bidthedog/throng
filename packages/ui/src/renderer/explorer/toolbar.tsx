/**
 * Explorer toolbar (004, T026, FR-031/032) — themed icon buttons above the tree.
 * Expand opens the next collapsed level relative to the selection; Collapse all
 * resets to the root.
 *
 * ══ 033 (#219) — WHY THIS COMPONENT RENDERS WITH NO PROJECT OPEN ══
 *
 * FR-018c requires the Quick Open control to be **drawn and disabled** when no project is open —
 * temporarily unavailable, not meaningless, the same judgement the project-settings cog already
 * makes. It could not be, where this toolbar used to live: it rendered inside `FileTree`, and
 * `panes/file-explorer-pane.tsx` renders `FileTree` only when a project is active, so with no
 * project there was no toolbar at all to draw a disabled button on.
 *
 * So the pane now renders this toolbar in **both** of its states, and every tree action is optional:
 * a handler that is absent is an action with nothing to act on, and its control is disabled. That is
 * why the props are `?` — not because a caller may forget them.
 *
 * #794 — Follow the active file is a setting toggle, not a tree action. It reads and writes the window's config store
 * itself. 083 FR-038: with no project open it is drawn and disabled like every other button here, so the toolbar never
 * offers one live control among five dead ones.
 */
import { type ReactElement } from 'react';
import { DESTRUCTIVE_ATTR } from '../common/destructive.js';
import { firstBinding, type Keybindings } from '@throng/core';
import { Icon } from '../common/icon.js';
import { returnFocusWhenDone } from '../common/return-focus-when-done.js';
import { openFindInFilesFromControl } from '../find-in-files/find-in-files-origin.js';
import { requestQuickOpen } from '../navigate/navigation-store.js';
import { requestFindInFiles } from '../find-in-files/open-find-in-files.js';
import { SettingToggleButton } from '../common/setting-toggle-button.js';
import { useAppSettings } from '../config/config-store.js';
import { FOLLOW_ACTIVE_FILE_LABEL, toggleFollowActiveFile } from './follow-active-file-toggle.js';

/** The tree the toolbar's actions work on: focus settling there means an action's box or dialog has ended. */
const TREE = '[data-testid="file-explorer-tree"]';

export function ExplorerToolbar({
  onExpand,
  onCollapseAll,
  onNewFolder,
  onDelete,
  keybindings,
  quickOpenEnabled,
  findInFilesEnabled,
  followEnabled = true,
}: {
  onExpand?: () => void;
  onCollapseAll?: () => void;
  onNewFolder?: () => void;
  onDelete?: () => void;
  /** Read LIVE, so a rebound chord shows in the hover title with no restart (V3, AS-17). */
  keybindings: Keybindings;
  /** V4 — false with no project open: the control is drawn, and disabled. */
  quickOpenEnabled: boolean;
  /** 043 FR-029a/FR-029e — the same, for Find in Files. Drawn and disabled, never hidden. */
  findInFilesEnabled: boolean;
  /** 083 FR-038 — false with no project open: the Follow the active file toggle is drawn, and disabled. */
  followEnabled?: boolean;
}): ReactElement {
  const chord = firstBinding(keybindings, 'navigate.quickOpen');
  const findInFilesChord = firstBinding(keybindings, 'search.findInFiles');
  const newFolderChord = firstBinding(keybindings, 'file.newFolder');
  const follow = useAppSettings().explorer.autoRevealActiveFile;
  return (
    // 083 FR-030 — one Tab stop of its own, after File Explorer's header (`common/tab-groups.ts`).
    <div className="explorer-toolbar" data-testid="explorer-toolbar" data-tab-group="explorer-toolbar">
      <button
        type="button"
        className="explorer-toolbar__btn"
        title="Expand (next level of the selection)"
        aria-label="Expand"
        disabled={onExpand === undefined}
        onClick={onExpand}
      >
        <Icon token="expandAll" />
      </button>
      <button
        type="button"
        className="explorer-toolbar__btn"
        title="Collapse all"
        aria-label="Collapse all"
        disabled={onCollapseAll === undefined}
        onClick={onCollapseAll}
      >
        <Icon token="collapseAll" />
      </button>
      {/*
       * V1–V3 — the VISIBLE route to Quick Open, beside Expand and Collapse all.
       *
       * It opens the same modal the chord opens, through the same registration (`requestQuickOpen`),
       * so there is one opener rather than two that must be kept in step. The hover title names the
       * action AND the command's current chord, read live from the bindings.
       */}
      <button
        type="button"
        className="explorer-toolbar__btn"
        title={
          quickOpenEnabled
            ? `Quick Open${chord === undefined ? '' : ` (${chord})`}`
            : 'Quick Open — no project is open'
        }
        /*
         * The accessible NAME is the bare action, and the chord lives in the title alone.
         *
         * They are deliberately not the same string here, where every other control lets
         * `IconButton` make them one: V3 puts a LIVE chord in the title, so it changes the moment
         * the user rebinds the command — and a locator built on the accessible name would then
         * break on the very rebind AS-17 exists to test. `helpers/navigation.ts` addresses this
         * button by name for exactly that reason.
         */
        aria-label="Quick Open"
        disabled={!quickOpenEnabled}
        onClick={(e) => {
          requestQuickOpen();
          if (e.detail === 0) returnFocusWhenDone(e.currentTarget, TREE);
        }}
      >
        <Icon token="quickOpen" />
      </button>
      {/*
       * 043 FR-029a — Find in Files, BESIDE Quick Open.
       *
       * A deliberate copy of the button above, `IconButton` and all: that component builds `title`
       * and `aria-label` from one string, and this control needs them apart for the same reason
       * Quick Open does — the title carries a LIVE chord, so a locator built on the accessible name
       * would break on the very rebind the title exists to follow (R21).
       *
       * The Find in Files PANEL type is absent from the New Panel dialog (FR-017), so this control
       * and the tree's Open In → Search submenu (FR-090, which replaced FR-029b's folder row) are the
       * only routes a user can discover (FR-029c). That is
       * why it is drawn and disabled with no project rather than hidden: a control that vanishes
       * teaches nothing, and this one has nothing else to teach it.
       */}
      <button
        type="button"
        className="explorer-toolbar__btn"
        title={
          findInFilesEnabled
            ? `Find in Files${findInFilesChord === undefined ? '' : ` (${findInFilesChord})`}`
            : 'Find in Files — no project is open'
        }
        aria-label="Find in Files"
        disabled={!findInFilesEnabled}
        onClick={(e) => {
          // FR-031b — the toolbar route SEEDS NOTHING. It is not invoked from a text selection, and
          // seeding from a stale one would overwrite the live term of a panel being reused.
          //
          // FR-029a — and it searches the WHOLE PROJECT, which is what `''` says. It used to send no
          // scope at all, which the opener reads as "leave it alone": a panel last scoped to a folder
          // from the tree went on searching that folder with nothing on screen saying so.
          const open = (): boolean => requestFindInFiles({ route: 'toolbar', replace: false, scopeSubPath: '' });
          // From the keyboard, Escape in the search box gives focus straight back to this button.
          if (e.detail === 0) openFindInFilesFromControl(e.currentTarget, open);
          else open();
        }}
      >
        <Icon token="findInFiles" />
      </button>
      <button
        type="button"
        className="explorer-toolbar__btn"
        title={`New folder${newFolderChord === undefined ? '' : ` (${newFolderChord})`}`}
        aria-label="New folder"
        disabled={onNewFolder === undefined}
        onClick={(e) => {
          onNewFolder?.();
          // From the keyboard, focus comes back here once the new folder's name box ends with Enter or Escape.
          if (e.detail === 0) returnFocusWhenDone(e.currentTarget, TREE);
        }}
      >
        <Icon token="newFolder" />
      </button>
      <button
        type="button"
        className="explorer-toolbar__btn"
        {...DESTRUCTIVE_ATTR}
        title="Delete"
        aria-label="Delete"
        disabled={onDelete === undefined}
        onClick={(e) => {
          onDelete?.();
          // From the keyboard, focus comes back here once the confirmation is answered and the tree has settled.
          if (e.detail === 0) returnFocusWhenDone(e.currentTarget, TREE);
        }}
      >
        {/* 069 FR-055 — a rubbish bin of its own, not `destroy`'s ✕, which closes and discards elsewhere. */}
        <Icon token="deleteFile" />
      </button>
      {/* #794 — last, apart from the tree actions: a setting, not something done to the tree. */}
      <SettingToggleButton
        token="followActiveFile"
        label={FOLLOW_ACTIVE_FILE_LABEL}
        on={follow}
        onToggle={() => void toggleFollowActiveFile(follow)}
        testId="explorer-follow-active-file"
        className="explorer-toolbar__btn"
        disabled={!followEnabled}
        disabledTitle={`${FOLLOW_ACTIVE_FILE_LABEL} — no project is open`}
      />
    </div>
  );
}
