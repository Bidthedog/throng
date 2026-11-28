/**
 * The shared Go to dialog (073 FR-043b): the one modal behind the editor's Go to Line, the grids' Go to Row and
 * the PDF preview's Go to Page.
 *
 * It names where the reader is and how far it goes ("Row 3 of 1,200", digit-grouped — constitution 4.5.0), and
 * its field takes only a whole number from 1 to the count: `isGotoInput` (core) refuses any edit that would leave
 * anything else, so there is nothing to clamp and nothing to report. Enter goes and closes; with nothing typed it
 * stays. Escape, the ✕ or a press on the scrim closes.
 *
 * It is a PANEL modal (`common/modal.tsx`, #732): drawn over the panel that opened it, which it fades and disables,
 * centred in that panel; the other panels stay usable. The caller says where focus goes once it has gone
 * (`returnFocus`) — an editor view, the grid — and the shared modal runs it after its focus trap is gone.
 * With no `returnFocus` focus goes back to the element that held it when the dialog opened.
 *
 * The seed (Go to Line's remembered number, 033 FR-057 – FR-061) arrives selected, so typing replaces it; a seed
 * that is not a position of this document is dropped rather than clamped here — the caller clamps what it wants.
 */
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from 'react';
import { formatGrouped, isGotoInput, resolveGotoNumber } from '@throng/core';
import { Modal } from '../common/modal.js';
import './go-to-dialog.css';

export interface GoToDialogProps {
  /** The panel the dialog is over: it fades and disables that panel alone. */
  panelId?: string;
  /** What is counted: `Row`, `Line`, `Page`. Names the status and the default accessible name. */
  unit: string;
  /** The position the reader is on now (1-based). */
  current: number;
  /** How many positions there are; the field accepts 1 to this. */
  count: number;
  /** Selected on first focus, so typing replaces it. Ignored unless it is a position of this document. */
  seed?: number;
  /** Go to `n` (1-based, within 1..count). The dialog closes after, through `onDismiss`. */
  onGo(n: number): void;
  onDismiss(): void;
  /** Where focus goes once the dialog has gone. Absent: back to what held it when it opened. */
  returnFocus?(): void;
  /** The accessible name. Default `Go to <unit>`. */
  label?: string;
  /** Prefix of every test id: `<prefix>`, `<prefix>-overlay`, `<prefix>-input`, `<prefix>-status`. */
  testIdPrefix: string;
}

export function GoToDialog({
  panelId,
  unit,
  current,
  count,
  seed,
  onGo,
  onDismiss,
  returnFocus,
  label,
  testIdPrefix,
}: GoToDialogProps): ReactElement {
  // The seed is the field's starting text only: read once, never pushed back over what the user has typed. A
  // plain `String`, not `formatGrouped` — this is an editable value the field's own rule must accept.
  const [value, setValue] = useState(() => (seed !== undefined && isGotoInput(String(seed), count) ? String(seed) : ''));
  const selected = useRef(false);

  const valueRef = useRef(value);
  valueRef.current = value;

  // Escape and Tab are the shared modal's; Enter is this dialog's.
  const onKeyDown = (event: ReactKeyboardEvent): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const n = resolveGotoNumber(valueRef.current, count);
      if (n === null) return; // nothing typed: nothing to go to, and the dialog stays
      onGo(n);
      onDismiss();
    }
  };

  const name = label ?? `Go to ${unit}`;
  const statusId = `${testIdPrefix}-status`;
  const ids = { dialog: testIdPrefix, overlay: `${testIdPrefix}-overlay`, input: `${testIdPrefix}-input`, status: statusId };

  return (
    <Modal
      scope="panel"
      {...(panelId !== undefined ? { panelId } : {})}
      title={name}
      ariaLabel={name}
      onDismiss={onDismiss}
      {...(returnFocus ? { returnFocus } : {})}
      testId={ids.dialog}
      overlayTestId={ids.overlay}
      className="picker go-to-dialog"
      onKeyDown={onKeyDown}
    >
      <input
        className="picker__input"
        data-testid={ids.input}
        // `text` with a numeric keypad, not `number`: the field's own rule decides what it holds, and a number
        // input would swallow what it dislikes in a way no test could tell from the rule working.
        type="text"
        inputMode="numeric"
        autoFocus
        value={value}
        placeholder={`${unit} number, 1 – ${formatGrouped(count)}…`}
        aria-label={name}
        aria-describedby={statusId}
        onFocus={(event) => {
          if (value === '' || selected.current) return;
          selected.current = true;
          event.target.select();
        }}
        onChange={(event) => {
          if (isGotoInput(event.target.value, count)) setValue(event.target.value);
        }}
      />
      <div className="go-to-dialog__status" id={statusId} data-testid={ids.status}>
        {`${unit} ${formatGrouped(current)} of ${formatGrouped(count)}`}
      </div>
    </Modal>
  );
}
