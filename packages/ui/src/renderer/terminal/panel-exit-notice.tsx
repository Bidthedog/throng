import type { NoticeSubject } from '@throng/core';
import type { NoticeInput } from '../common/notification.js';
import { programNoticeInput } from '../external-programs/program-notices.js';
import { noticeSeverityForExit, type PanelExitInfo } from './exit-store.js';

/**
 * The one notice a panel's ended or refused terminal raises (018 FR-051; 082 FR-014z, FR-163).
 *
 * A start refused for a program that cannot run is a WARNING with that program's cog, headed by what went wrong; the
 * place and the shell are the subject's and are shown once, by the card. The caller supplies the dismiss handler.
 */
export function panelExitNoticeInput(
  panelId: string,
  exit: PanelExitInfo,
  subject: NoticeSubject,
  onDismiss: () => void,
): NoticeInput {
  return {
    severity: noticeSeverityForExit(exit),
    ...(exit.program
      ? (() => {
          const { controls, panelActions } = programNoticeInput(exit.program, exit.message);
          return { title: 'Terminal not started', controls, panelActions };
        })()
      : {}),
    subject,
    message: exit.message,
    ...(exit.detail ? { copyDetail: exit.detail } : {}),
    testId: `panel-exit-${panelId}`,
    testIds: { dismiss: `exit-dismiss-${panelId}` },
    onDismiss,
  };
}
