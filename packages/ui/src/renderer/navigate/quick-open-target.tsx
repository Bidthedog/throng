/**
 * Quick Open's target toggle: whether the chosen file lands in the last active panel of its type, or in a new one.
 *
 * It sits in the modal's title bar beside the exclusion toggle, and is drawn on every invocation (#827): the choice
 * applies to whatever panel type the chosen file opens in. An editor file goes to the last active editor or a new
 * editor; a file whose default open action is a preview (an image, a PDF, HTML, SVG, CSV and so on) goes to the
 * last active preview of that type, if the tab has one, or a new preview.
 *
 * A bare icon with a hover title, like every icon control: the icon shows the value now, and the title says what it
 * means and what pressing it does. It replaced a button in the body that carried the sentence as text and was drawn
 * only when Quick Open was opened from an editor.
 *
 * `data-value` carries `editor.openTarget`'s own vocabulary, `lastActive` / `new`, so the preselection is a
 * comparison against the setting rather than a translation of it.
 *
 * The control owns its value and reports it through `onChange`: the modal reads it only when a row is chosen, and
 * holding it in the modal's state would redraw the whole result list on every toggle.
 */
import { useState, type ReactElement } from 'react';
import type { EditorOpenTarget, IconKey } from '@throng/core';
import { IconButton } from '../common/icon-button.js';

/** Each value's icon, and the title that says what it means and what pressing it does. */
const OPTIONS: Record<EditorOpenTarget, { icon: IconKey; title: string }> = {
  lastActive: {
    icon: 'editorPanel',
    title: 'Opens in the last active editor or preview for the file’s type — press to open in a new panel instead',
  },
  new: {
    icon: 'add',
    title: 'Opens in a new panel — press to open in the last active editor or preview for the file’s type instead',
  },
};

export function QuickOpenTarget({
  initial,
  onChange,
}: {
  /** Preselected from `editor.openTarget`. The setting is not written back: this is a choice for this invocation. */
  initial: EditorOpenTarget;
  onChange: (next: EditorOpenTarget) => void;
}): ReactElement {
  const [value, setValue] = useState<EditorOpenTarget>(initial);
  const option = OPTIONS[value];
  return (
    <IconButton
      token={option.icon}
      className="icon-button throng-modal__action"
      testId="quickopen-target"
      title={option.title}
      dataAttrs={{ 'data-value': value }}
      // Space or Enter on it changes its value and opens nothing: `picker.tsx` leaves Enter to the control it lands on.
      onClick={() => {
        const next: EditorOpenTarget = value === 'lastActive' ? 'new' : 'lastActive';
        setValue(next);
        onChange(next);
      }}
    />
  );
}
