/**
 * Save and Save As in an editor panel's title bar (067 FR-069 to FR-074).
 *
 * Two themeable icon controls at the head of the panel's action group, then a separator, then the common
 * panel icons the caller draws. They are accelerators over the panel menu's Save and Save As: each runs
 * the same editor action the chord and the menu item run (`getEditorActions`), so there is no second
 * save path (FR-071), and each is disabled exactly when its menu item is, with the reason in the tooltip
 * (FR-073).
 *
 * On a header too narrow for every title action the caller draws none of them, and its menu button lists both
 * (FR-069c, `panel-header-fit.ts`). Both stay on the panel menu and on their chords whatever the width.
 */
import type { PointerEvent as ReactPointerEvent, ReactElement } from 'react';
import { firstBinding, type Keybindings } from '@throng/core';
import { IconButton } from '../common/icon-button.js';
import { chordTitled } from '../navigation/back-forward-buttons.js';
import { getEditorActions } from '../editor/editor-actions.js';

const stopDrag = (e: ReactPointerEvent): void => {
  // The header is the panel's drag handle (4 px activation): pressing a button must not start a move.
  e.stopPropagation();
};

/** Save's hover title: its live chord, or why it is unavailable for a file that moved to another project. */
export function saveTitle(keybindings: Keybindings, movedOut: boolean): string {
  const title = chordTitled('Save', firstBinding(keybindings, 'editor.save'));
  return movedOut ? `${title} is unavailable: this file moved to another project. Use Save As.` : title;
}

export function PanelHeaderSaveIcons({
  panelId,
  keybindings,
  movedOut,
}: {
  panelId: string;
  keybindings: Keybindings;
  /** 050 FR-036 — the file moved to another project: Save is refused, Save As stays. */
  movedOut: boolean;
}): ReactElement {
  const saveAsTitle = chordTitled('Save As', firstBinding(keybindings, 'editor.saveAs'));

  return (
    <>
      <IconButton
        token="save"
        title={saveTitle(keybindings, movedOut)}
        disabled={movedOut}
        className=""
        testId={`panel-save-${panelId}`}
        onPointerDown={stopDrag}
        onClick={() => void getEditorActions(panelId)?.save()}
      />
      <IconButton
        token="saveAs"
        title={saveAsTitle}
        className=""
        testId={`panel-save-as-${panelId}`}
        onPointerDown={stopDrag}
        onClick={() => void getEditorActions(panelId)?.saveAs()}
      />
      <span
        className="panel-box__actions-separator"
        role="separator"
        aria-orientation="vertical"
        data-testid={`panel-save-separator-${panelId}`}
      />
    </>
  );
}
