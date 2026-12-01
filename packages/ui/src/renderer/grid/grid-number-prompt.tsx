/**
 * The grid's number prompt: Column Width… (073 FR-006) and the counted inserts (T8, Insert Rows Above… and the rest).
 *
 * A PANEL modal (T10, the maintainer's v1 review, 2026-11-27; the shared `common/modal.tsx` since #732): drawn over
 * its own panel, which it fades and disables, the form in its middle and Tab cycling inside it. Other panels stay
 * usable. The number opens selected, so typing replaces it. Enter or the submit button applies; Esc, the ✕, a press
 * on the scrim or Cancel closes.
 *
 * `problem` names why the typed text cannot be used, as Preferences' number fields name it; while it is set the field
 * is marked invalid and the submit button is disabled.
 */
import { useEffect, useId, useRef, type FormEvent, type ReactElement } from 'react';
import { Modal } from '../common/modal.js';
import { helpFor } from '../help/modal-help-sections.js';

export interface GridNumberPromptProps {
  /** The panel the prompt is over: it fades and disables that panel alone. */
  panelId?: string;
  testId: string;
  label: string;
  value: string;
  submitLabel: string;
  onChange(value: string): void;
  onSubmit(): void;
  onCancel(): void;
  /** `number` (Column Width…) uses the browser's own spinner and bounds; `text` lets any typed text be named. */
  type?: 'number' | 'text';
  min?: number;
  max?: number;
  problem?: string | null;
}

export function GridNumberPrompt(props: GridNumberPromptProps): ReactElement {
  const { panelId, testId, label, value, submitLabel, onChange, onSubmit, onCancel, type = 'number', min, max, problem = null } = props;
  const problemId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (problem === null) onSubmit();
  };
  return (
    <Modal
      scope="panel"
      {...(panelId !== undefined ? { panelId } : {})}
      title={label}
      onDismiss={onCancel}
      testId={testId}
      overlayTestId={`${testId}-scrim`}
      help={helpFor('gridNumberPrompt', label)}
      className="preview-grid-prompt"
    >
      <form className="preview-grid-width" onSubmit={submit} data-testid={`${testId}-form`}>
        <label>
          <input
            aria-label={label}
            ref={inputRef}
            type={type}
            {...(type === 'text' ? { inputMode: 'numeric' as const } : {})}
            {...(min !== undefined && type === 'number' ? { min } : {})}
            {...(max !== undefined && type === 'number' ? { max } : {})}
            value={value}
            {...(problem !== null ? { 'aria-invalid': true, 'aria-describedby': problemId } : {})}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
        {problem !== null ? (
          <span id={problemId} className="preview-grid-width__problem" role="status">
            {problem}
          </span>
        ) : null}
        <div className="preview-grid-width__buttons">
          <button type="submit" disabled={problem !== null}>
            {submitLabel}
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
