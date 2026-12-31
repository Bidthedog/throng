import { act, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { expect, it } from 'vitest';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ResetNoticeProvider, useResetNotice, type ResetOutcome } from '../../src/renderer/preferences/reset-notice.js';

/** Layer: component — the sentence a failed reset puts on screen; which file was damaged is the config store's to say. */

function reportFailure(result: ResetOutcome): string {
  let report: ReturnType<typeof useResetNotice>['report'] | undefined;
  const Reporter = (): null => {
    report = useResetNotice().report;
    return null;
  };
  render(createElement(NotificationProvider, null, createElement(ResetNoticeProvider, null, createElement(Reporter))));
  act(() => report?.('Resetting Tab size', result));
  return screen.getByTestId('prefs-notice').textContent ?? '';
}

it('says that nothing was changed by a reset that failed', () => {
  expect(reportFailure({ ok: false })).toContain('Resetting Tab size failed. Nothing was changed.');
});

it('names a file the reset left holding only part of its text', () => {
  const said = reportFailure({ ok: false, partWritten: 'D:\\config\\settings.json' });
  expect(said).toContain('"settings.json" now holds only part of its text.');
  expect(said).not.toContain('Nothing was changed');
});
