/**
 * The running-copy notice (063 FR-010), mounted once in the main window by `app.tsx`.
 *
 * A package upgrade leaves this window running from its own files. Main compares versions and pushes the facts here
 * once per installed version, so a repeat cannot stack. It is `sticky` (068 FR-021e) and stays until dismissed: FR-010
 * says the user must be told, and a timer could take it before they look. Its Restart is on the notice because it resolves the condition.
 */
import { useEffect, type ReactElement } from 'react';
import { hostTraits, installedVersionNoticeText } from '@throng/core';
import { programDisabledReason } from '../external-programs/program-notice.js';
import { ProgramReason } from '../external-programs/use-program-availability.js';
import { IconButton } from './icon-button.js';
import { useNotify } from './notification.js';

const TEST_ID = 'installed-version-notice';
const ALWAYS_SHOWN = { toast: true, panel: false } as const;

export function InstalledVersionNotice(): null {
  const { notify } = useNotify();

  useEffect(() => {
    const instance = window.throng?.instance;
    if (!instance?.onInstalledVersion) return undefined;
    const raise = (payload: Parameters<Parameters<typeof instance.onInstalledVersion>[0]>[0], reason: string | null): void => {
      const restart: ReactElement = (
        <IconButton
          token="retry"
          className="notice__control"
          testId="installed-version-restart"
          title={reason ?? 'Restart throng'}
          disabled={reason !== null}
          onClick={() => instance.restartInstalled()}
        />
      );
      notify({
        severity: 'info',
        subject: { kind: 'none' },
        message: installedVersionNoticeText(payload),
        // The card's own control, beside Copy and Dismiss (constitution, toast controls).
        controls: restart,
        // 082 FR-014b1: a restart that cannot start says why, with the way to the setting.
        ...(reason !== null ? { body: <ProgramReason reason={reason} programId="osascript" testId="installed-version-program-reason" inline /> } : {}),
        testId: TEST_ID,
        instanceKey: payload.installedVersion,
        display: ALWAYS_SHOWN,
        sticky: true,
      });
    };
    const off = instance.onInstalledVersion((payload) => {
      // Linux restarts through `sh`: without a confirmed one the button is disabled (082 FR-014b1).
      const programs = window.throng?.externalPrograms;
      if (hostTraits().os !== 'linux' || !programs) return raise(payload, null);
      void programs.state().then(
        (state) => raise(payload, programDisabledReason(state.unavailable, 'sh')),
        () => raise(payload, null),
      );
    });
    instance.installedVersionReady();
    return off;
  }, [notify]);

  return null;
}
