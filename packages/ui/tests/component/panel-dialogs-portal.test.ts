/**
 * A panel modal with no panel box to draw into is drawn at the document's top level, over the window.
 *
 * Since #732 (maintainer's v1 review, 2026-11-28) the Go to dialog and the cell dialog are PANEL modals: a mounted
 * panel box hands them its modal host and they are drawn inside it, over that panel alone (`panel-modal.test.ts`).
 * A body mounted outside any panel box (a stray container, as here) has no host; the dialog must still be drawn,
 * and not inside the container's stacking context, where the MT-102 / MT-104 walk-through (2026-11-21) saw the
 * panels after it paint over the dialog.
 *
 * Layer: component — where the dialog lands in the DOM; the stacking itself needs a real layout.
 */
import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoToDialog } from '../../src/renderer/navigate/go-to-dialog.js';
import { CellDialog } from '../../src/renderer/grid/cell-dialog.js';

/** A stand-in for a panel's box: the stacking context a dialog must not be drawn inside. */
function panelBox(): HTMLElement {
  const box = document.createElement('div');
  box.className = 'panel-box';
  document.body.appendChild(box);
  return box;
}

beforeEach(() => {
  // jsdom has no text geometry; the cell dialog's CodeMirror asks for it on every measure.
  const range = Range.prototype as unknown as Record<string, unknown>;
  range.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
  range.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('a panel modal with no panel box is drawn at the top level (#732)', () => {
  it('the Go to dialog', () => {
    const box = panelBox();
    render(
      createElement(GoToDialog, {
        unit: 'Row',
        current: 3,
        count: 1200,
        testIdPrefix: 'goto',
        onGo: vi.fn(),
        onDismiss: vi.fn(),
        returnFocus: vi.fn(),
      }),
      { container: box },
    );
    const overlay = screen.getByTestId('goto-overlay');
    expect(overlay).toHaveClass('throng-modal-overlay--unhosted');
    expect(box.contains(overlay), 'drawn inside the panel').toBe(false);
    expect(overlay.closest('.panel-box')).toBeNull();
    expect(overlay.isConnected).toBe(true);
  });

  it('the cell dialog', () => {
    const box = panelBox();
    render(createElement(CellDialog, { cellLabel: 'B3', initial: 'text', json: false, onSave: vi.fn(), onCancel: vi.fn() }), {
      container: box,
    });
    const overlay = screen.getByTestId('cell-dialog-overlay');
    expect(box.contains(overlay), 'drawn inside the panel').toBe(false);
    expect(overlay.closest('.panel-box')).toBeNull();
    expect(overlay.isConnected).toBe(true);
  });
});
