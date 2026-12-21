import type { ConfirmOptions } from '../confirm-dialog.js';
import type { NoticeInput } from '../common/notification.js';
import { daemonLinkNow } from '../common/daemon-link.js';

/**
 * #860 hand test — restart the daemon, from the status bar's daemon status or a sub-workspace's daemon banner: one
 * function for both, so they ask and report the same way.
 *
 * A daemon whose process is there and does not answer is ended first, and its terminals with it, so the user is asked
 * before that happens. A stopped daemon has already lost them, and restarts without a question.
 */
export async function restartDaemon(deps: {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  notify: (notice: NoticeInput) => unknown;
}): Promise<void> {
  if (daemonLinkNow().hung) {
    const ok = await deps.confirm({
      title: 'Restart the Daemon',
      message:
        'throng’s daemon is running but not answering. Restarting it ends the daemon first, and every terminal it runs ends with it.',
      confirmLabel: 'Restart Daemon',
      cancelLabel: 'Cancel',
      danger: true,
    });
    if (!ok) return;
  }
  const res = await window.throng?.daemon?.restart();
  // The user is told whether it worked: a restart that silently failed would leave them clicking a control that
  // appears to do nothing.
  if (res && !res.ok) {
    deps.notify({
      severity: 'error',
      // No subject: the daemon is not a member of the subject union, and this notice's own title names it.
      subject: { kind: 'none' },
      title: 'Could not restart the daemon',
      message: res.error ?? 'throng could not restart its daemon.',
      testId: 'daemon-error',
    });
  }
}
