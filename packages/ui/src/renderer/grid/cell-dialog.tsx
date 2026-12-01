/**
 * The cell dialog (073 FR-036a): a modal editor for one grid cell, opened for a long value or on request.
 *
 * It holds throng's own buffer-only CodeMirror editor (`StandaloneEditor`, the one the preferences JSON tabs
 * use), so line breaks are typed as in any editor and a JSON value is highlighted as JSON. It owns only the
 * text being edited: what it opened with and what saving writes (`flattenCellText`) are decided by the caller.
 *
 * Keyboard: Esc cancels and Ctrl/Cmd+Enter saves, both caught before CodeMirror sees them (its own keymap binds
 * Mod-Enter to insert a blank line); Tab stays inside the dialog. It is a PANEL modal (`common/modal.tsx`, #732):
 * drawn over the grid's panel, which it fades and disables, and closed like every modal by Esc, the ✕ or a press on
 * the scrim (maintainer's v1 review, 2026-11-28, superseding "a click outside does nothing"). Its buttons keep text
 * labels: they are the decision being made.
 */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from 'react';
import { Modal } from '../common/modal.js';
import { helpFor } from '../help/modal-help-sections.js';
import { StandaloneEditor } from '../editor/standalone-editor.js';
import './cell-dialog.css';

export interface CellDialogProps {
  /** The panel the dialog is over: it fades and disables that panel alone. */
  panelId?: string;
  /** Names the cell, e.g. `B3`. */
  cellLabel: string;
  /** What the dialog opens with (a JSON value already pretty-printed). */
  initial: string;
  /** Highlight as JSON (the value parsed as a JSON object or array) or as plain text. */
  json: boolean;
  /** Save, with the text as it stands; the caller flattens it and decides whether anything changed. */
  onSave(text: string): void;
  onCancel(): void;
  /** Where the keyboard goes once the dialog has gone, saved or cancelled alike (the grid). */
  returnFocus?(): void;
}

export function CellDialog({ panelId, cellLabel, initial, json, onSave, onCancel, returnFocus }: CellDialogProps): ReactElement {
  const [text, setText] = useState(initial);
  const textRef = useRef(text);
  textRef.current = text;
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Focus goes to the editor, caret in the text, so typing starts at once.
  useEffect(() => {
    const frame = requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>('.cm-content')?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  const onKeyDownCapture = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    // Esc is claimed here, in the capture phase, before CodeMirror's own keymap can use it.
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      onSave(textRef.current);
    }
  };

  return (
    <Modal
      scope="panel"
      {...(panelId !== undefined ? { panelId } : {})}
      title={`Edit cell ${cellLabel}`}
      onDismiss={onCancel}
      {...(returnFocus ? { returnFocus } : {})}
      testId="cell-dialog"
      help={helpFor('cellDialog', 'Edit cell')}
      overlayTestId="cell-dialog-overlay"
      className="modal cell-dialog"
      onKeyDownCapture={onKeyDownCapture}
      boxRef={(el) => {
        rootRef.current = el;
      }}
    >
      <div className="cell-dialog__editor">
        {/* FR-036f — inside `.editor-panel`, so `editor.css` themes it exactly as an editor panel: background, text,
            gutter, caret, active line and both selection colours, from the theme's editor tokens. */}
        <div className="editor-panel">
          <StandaloneEditor value={text} onChange={setText} languageId={json ? 'json' : 'plaintext'} testId="cell-dialog-editor" />
        </div>
      </div>
      <p className="cell-dialog__hint">Line breaks are saved as single spaces. Ctrl+Enter saves, Esc cancels.</p>
      <div className="modal__buttons">
        <button type="button" onClick={onCancel} data-testid="cell-dialog-cancel">
          Cancel
        </button>
        <button type="button" className="modal__confirm" onClick={() => onSave(text)} data-testid="cell-dialog-save">
          Save
        </button>
      </div>
    </Modal>
  );
}
