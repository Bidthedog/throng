/**
 * The notice a JSON preferences document raises about itself (FR-017, FR-018a, FR-019).
 *
 * MIGRATED FROM `packages/ui/tests/e2e/preferences-json.e2e.ts` (034 FR-045).
 *
 * Two tests there launched Electron, opened the preferences window, switched to JSON mode and typed
 * an out-of-range number into a real CodeMirror instance — in order to read a list and check that
 * three buttons were present. What each PROBLEM says is `checkSettingsText`, already covered in
 * `packages/core/tests/unit/settings-validity.test.ts`; what this layer owns is how those problems
 * are drawn and which escapes are offered alongside them.
 *
 * #779 moved both messages onto the shared `PanelFailureBanner`: the error in the error tone, the
 * standing explanation in the warning tone. The assertions read the banner's own structure
 * (`.panel-failure`, `data-tone`, its decision buttons) rather than classes this component used to own.
 *
 * WHAT STAYS END-TO-END: that typing invalid text into the editor PRODUCES these problems, that the
 * window actually refuses to close, and that Discard-and-close leaves the last valid document in
 * effect on disk. A component test can see that a button exists and calls back; it cannot see a
 * BrowserWindow declining to close.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  JsonDocumentNotice,
  type JsonProblem,
} from '../../src/renderer/preferences/json-document-notice.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';

/** The out-of-range case the E2E used: a document that PARSES and still cannot be applied. */
const OUT_OF_RANGE: JsonProblem = {
  kind: 'setting',
  problem: {
    key: 'panes.projects.maxWidth',
    label: 'Projects pane max width',
    reason: 'must be between 120 and 640',
    foundText: '99999',
  },
} as JsonProblem;

const UNPARSEABLE: JsonProblem = { kind: 'document', text: 'This is not valid JSON.' };

function mount(problems: readonly JsonProblem[], refusals = 0) {
  const handlers = { onDiscard: vi.fn(), onDiscardAndClose: vi.fn() };
  // The banner's Copy reports a failed write through the notice model, so it needs the window's provider.
  render(
    createElement(
      NotificationProvider,
      null,
      createElement(JsonDocumentNotice, {
        problems,
        fileName: 'settings.json',
        refusals,
        ...handlers,
      }),
    ),
  );
  return { ...handlers, user: userEvent.setup({ delay: null }) };
}

afterEach(() => {
  delete (window as unknown as { throng?: unknown }).throng;
});

describe('a valid document (FR-017)', () => {
  it('shows the standing explanation and NO error notice', () => {
    // The two are alternatives in one slot. A build that showed both would push the editor down for
    // no gain, and this is the assertion that would catch it.
    mount([]);
    expect(screen.getByTestId('json-unsaved-warning')).toBeVisible();
    expect(screen.queryByTestId('json-invalid')).toBeNull();
  });

  it('draws on the shared banner in the warning tone, with nothing to decide (#779)', () => {
    // Amber, not red: nothing has gone wrong, the user is being told how the surface works.
    mount([]);
    const warning = screen.getByTestId('json-unsaved-warning');
    expect(warning).toHaveClass('panel-failure');
    expect(warning).toHaveAttribute('data-tone', 'warning');
    expect(warning.querySelectorAll('button')).toHaveLength(0);
  });

  it('names the file that will not be saved yet', () => {
    // FR-017 is the least discoverable thing about this editor, and the sentence is worthless if it
    // does not say WHICH file the user must not edit elsewhere meanwhile.
    mount([]);
    expect(screen.getByTestId('json-unsaved-warning')).toHaveTextContent('settings.json');
  });
});

describe('an invalid document (FR-019)', () => {
  it('names the offending value, what it accepts, and what was found', () => {
    // The case the old "Invalid JSON" banner could not describe at all, because the document was
    // perfectly valid JSON.
    mount([OUT_OF_RANGE]);
    const notice = screen.getByTestId('json-invalid');
    expect(notice).toHaveTextContent('panes.projects.maxWidth');
    expect(notice).toHaveTextContent('between');
    expect(notice).toHaveTextContent('99999');
    // The setting's own LABEL, quoted, so the line reads as the row does in the form.
    expect(notice).toHaveTextContent('"Projects pane max width"');
  });

  it('draws on the shared banner in the error tone (#779)', () => {
    mount([OUT_OF_RANGE]);
    const notice = screen.getByTestId('json-invalid');
    expect(notice).toHaveClass('panel-failure');
    expect(notice).toHaveAttribute('data-tone', 'error');
    expect(notice.querySelector('.panel-failure__headline')).toHaveTextContent('This document is not valid:');
  });

  it('replaces the standing explanation rather than joining it', () => {
    mount([OUT_OF_RANGE]);
    expect(screen.queryByTestId('json-unsaved-warning')).toBeNull();
  });

  it('lists a document-level problem with no setting behind it', () => {
    // The union's other arm: a file that will not parse has only the parser's sentence, and
    // inventing a key for it would name a setting that is not the problem.
    mount([UNPARSEABLE]);
    expect(screen.getByTestId('json-invalid')).toHaveTextContent('This is not valid JSON.');
  });

  it('lists EVERY problem, one line each, not just the first', () => {
    mount([OUT_OF_RANGE, UNPARSEABLE]);
    const note = screen.getByTestId('json-invalid').querySelector('.panel-failure__note');
    expect(note?.textContent?.split('\n')).toEqual([
      '"Projects pane max width" (panes.projects.maxWidth) must be between 120 and 640. Found 99999.',
      'This is not valid JSON.',
    ]);
  });

  it('is announced, so it is not silent to a screen reader', () => {
    // The shared banner is a live region; it announces as `status`.
    mount([OUT_OF_RANGE]);
    expect(screen.getByTestId('json-invalid')).toHaveAttribute('role', 'status');
  });
});

describe('the escapes (FR-018a)', () => {
  it('offers BOTH from the moment the notice appears, before any refusal', () => {
    /*
     * The first version showed them only after the user had pressed the X and been rejected — which
     * meant the notice spent most of its life saying "you cannot leave" while the thing that made
     * that untrue was hidden. `refusals` is 0 here on purpose: nothing has been refused yet.
     */
    mount([OUT_OF_RANGE], 0);
    const buttons = [...screen.getByTestId('json-invalid').querySelectorAll('button')];
    // The decisions lead, in their old order; the banner's Copy details follows them.
    expect(buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
      'Discard',
      'Discard and close',
      'Copy details',
    ]);
    // Both give up the edit, so both are the destroy button type.
    expect(buttons[0]).toHaveClass('panel-failure__action--destroy');
    expect(buttons[1]).toHaveClass('panel-failure__action--destroy');
  });

  it('routes each action to its own callback', async () => {
    const h = mount([OUT_OF_RANGE]);
    await h.user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(h.onDiscard).toHaveBeenCalledTimes(1);
    expect(h.onDiscardAndClose).not.toHaveBeenCalled();

    await h.user.click(screen.getByRole('button', { name: 'Discard and close' }));
    expect(h.onDiscardAndClose).toHaveBeenCalledTimes(1);
  });

  it('copies the headline, every problem and the file it is about', async () => {
    const write = vi.fn(async () => undefined);
    (window as unknown as { throng?: unknown }).throng = { clipboard: { write } };
    const h = mount([OUT_OF_RANGE, UNPARSEABLE]);
    await h.user.click(screen.getByRole('button', { name: 'Copy details' }));
    expect(write).toHaveBeenCalledTimes(1);
    const copied = ((write.mock.calls[0] as unknown[])[0] as { text: string }).text;
    expect(copied).toContain('This document is not valid:');
    expect(copied).toContain('"Projects pane max width" (panes.projects.maxWidth) must be between 120 and 640. Found 99999.');
    expect(copied).toContain('This is not valid JSON.');
    expect(copied).toContain('settings.json');
  });
});

describe('a refused exit', () => {
  it('flashes the one notice rather than raising a second surface (032)', () => {
    // One condition, one notice. The refusal makes the existing notice louder; it does not add a
    // toast, and it does not add a strip at the top of the window — both of which it once did.
    mount([OUT_OF_RANGE], 1);
    expect(screen.getByTestId('json-invalid')).toHaveClass('panel-failure--flash');
    expect(screen.queryByTestId('json-close-blocked')).toBeNull();
  });

  it('does not flash before anything has been refused', () => {
    mount([OUT_OF_RANGE], 0);
    expect(screen.getByTestId('json-invalid')).not.toHaveClass('panel-failure--flash');
  });
});
