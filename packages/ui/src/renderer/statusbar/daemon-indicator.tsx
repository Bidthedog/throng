import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type { DaemonState, DaemonStatus } from '@throng/core';
import { Icon } from '../common/icon.js';
import { useNotify } from '../common/notification.js';
import type { DaemonUnreachable } from '../global.js';

/**
 * 029 / #182 — the daemon's state in the status bar, and the way to fix it.
 *
 * ══ WHY THE INDICATOR IS ALSO THE CONTROL ══
 *
 * The notice that announces a stopped daemon is transient. Putting the restart on it would mean the
 * action vanishes the moment the user dismisses it, leaving them no way back except to provoke
 * another failure. So the notice REPORTS and the status bar ACTS — one control, always present,
 * where the user is already looking once they suspect something is wrong.
 *
 * This is the only route to a restart, which is safe because the status bar renders unconditionally:
 * `editor.showStatusBar` / `terminals.showStatusBar` are per-panel settings and do not hide it. If a
 * global hide is ever added, this becomes a last-route problem and needs a second home.
 */

/** Nothing is drawn while the daemon is healthy — a status bar that always shouts says nothing. */
const SILENT: DaemonStatus = 'running';

const LABEL: Record<Exclude<DaemonStatus, 'running'>, string> = {
  reconnecting: 'Daemon reconnecting…',
  stopped: 'Daemon stopped — click to restart',
  restarting: 'Restarting daemon…',
};

/** What the could-not-reach notice tells the user to do. */
const NOT_OURS = 'Nothing was sent to it. Close throng and start it again; if this keeps happening, it is not your own throng that is answering.';
/** #880: a normal launch on Windows may be meeting the background component an elevated throng left running. */
const ELEVATED_MAY_HOLD_IT =
  'Nothing was sent to it. If throng last ran as administrator, its background component is still running with administrator rights, and throng started normally may not use it. Start throng as administrator to carry on, or sign out of Windows to end it. If throng did not run as administrator, it is not your own throng that is answering.';

/** #533 — the folder name a checkout is known by, for the notice; the hover title carries the full path. */
const checkoutName = (checkout: string): string => checkout.split(/[\\/]/).filter(Boolean).pop() ?? checkout;

export function DaemonIndicator(): ReactElement | null {
  const [state, setState] = useState<DaemonState | null>(null);
  /*
   * #533 — another development checkout's daemon is serving this build. Not a DaemonStatus: that
   * daemon is perfectly alive, it is just not this build's, so the two facts are held apart.
   */
  const [foreign, setForeign] = useState<{ checkout: string } | null>(null);
  const { notify, withdraw } = useNotify();

  useEffect(() => {
    const api = window.throng?.daemon;
    if (!api) return;
    void api.state().then((s) => setState(s as DaemonState));
    return api.onState((s) => setState(s as DaemonState));
  }, []);

  useEffect(() => {
    const api = window.throng?.daemon;
    if (!api?.foreign) return;
    void api.foreign().then(setForeign);
    return api.onForeign?.(setForeign);
  }, []);

  /*
   * 082 FR-029 — throng could not confirm that the background component serving its channel is its own. Said at once, once
   * (the same cause key supersedes a repeat), and never as "running as administrator": that is not what is known. A normal
   * launch on Windows names that case as an "if" (#880): an elevated throng's background component outlives it and admits
   * only elevated clients, and only the user knows whether throng last ran as administrator.
   */
  useEffect(() => {
    const raise = (detail?: DaemonUnreachable | null): void => {
      notify({
        severity: 'error',
        subject: { kind: 'none' },
        title: 'throng could not reach its own background component',
        message: detail?.elevatedMayHoldIt === true ? ELEVATED_MAY_HOLD_IT : NOT_OURS,
        testId: 'daemon-unreachable',
        causeKey: 'daemon-unreachable:throng',
      });
    };
    const off = window.throng?.daemon?.onUnreachable?.(raise);
    // A window opened after the refusal never heard the broadcast: main holds the state and says it on subscribe.
    let live = true;
    void window.throng?.daemon?.unreachableNow?.().then((now) => {
      if (live && now) raise(now);
    });
    return () => {
      live = false;
      off?.();
    };
  }, [notify]);

  /*
   * #533 — said ONCE per checkout, like the stopped notice. It reports; the indicator acts, for the
   * reason in this file's header.
   */
  const foreignCheckout = foreign?.checkout;
  const raisedForeign = useRef(false);
  useEffect(() => {
    if (foreignCheckout === undefined) {
      // #685 — the daemon serving this window is this build's again (main pushed `null` after a replacement): the
      // notice's condition is over, so its toast and its Notifications-panel entry go with it.
      if (raisedForeign.current) withdraw('daemon-foreign');
      raisedForeign.current = false;
      return;
    }
    raisedForeign.current = true;
    notify({
      severity: 'warning',
      // No subject, for the reason the stopped notice gives: the title names the daemon.
      subject: { kind: 'none' },
      title: 'This build is running on another checkout’s daemon',
      message: `The daemon from “${checkoutName(foreignCheckout)}” is serving this window, so anything this build added to the daemon will fail. Use the daemon indicator in the status bar to replace it with this build’s — that ends its terminals.`,
      testId: 'daemon-foreign',
      causeKey: `daemon-foreign:${foreignCheckout}`,
    });
  }, [foreignCheckout, notify, withdraw]);

  /*
   * FR-007 — say it ONCE, when it becomes true.
   *
   * Keyed on entering `stopped`, not on rendering while stopped, so a re-render for any other reason
   * cannot re-announce it. `reconnecting` is deliberately silent: a blip the user never noticed is
   * not news, and announcing every daemon restart during development is how a notice gets ignored.
   */
  const status = state?.status;
  useEffect(() => {
    if (status !== 'stopped') return;
    notify({
      severity: 'error',
      /*
       * NO SUBJECT (030 FR-019/FR-027). The subject is throng's DAEMON, which the closed union does
       * not name — and does not need to: this notice carries an explicit `title` that names it,
       * and a title wins the heading outright. There is exactly one daemon, so "which one?" — the
       * question a subject answers — cannot be asked about it.
       */
      subject: { kind: 'none' },
      title: 'throng’s daemon has stopped',
      message:
        'Terminals will not respond and changes will not be saved until it restarts. Use the daemon indicator in the status bar to restart it.',
      testId: 'daemon-error',
      causeKey: 'daemon-stopped:throng',
    });
  }, [status, notify]);

  const onRestart = useCallback(async () => {
    const res = await window.throng?.daemon?.restart();
    // FR-009 — the user is told whether it worked. A restart that silently failed would leave them
    // clicking a control that appears to do nothing.
    if (res && !res.ok) {
      notify({
        severity: 'error',
        // No subject, for the reason above: the daemon is not a member of the union, and this
        // notice's own title names it.
        subject: { kind: 'none' },
        title: 'Could not restart the daemon',
        message: res.error ?? 'throng could not restart its daemon.',
        testId: 'daemon-error',
      });
    }
  }, [notify]);

  // #533 — replacing another checkout's daemon is a restart that may retire it; the result is told
  // the same way.
  const onReplace = useCallback(async () => {
    const res = await window.throng?.daemon?.replaceForeign?.();
    if (res && !res.ok) {
      notify({
        severity: 'error',
        subject: { kind: 'none' },
        title: 'Could not replace the other checkout’s daemon',
        message: res.error ?? 'throng could not start this build’s daemon.',
        testId: 'daemon-error',
      });
    }
  }, [notify]);

  // A daemon that is down outranks whose it is: restarting is what the user needs first.
  const showForeign = foreign !== null && (!state || state.status === SILENT);
  if (!showForeign && (!state || state.status === SILENT)) return null;
  const label = showForeign
    ? `Running on the daemon from ${foreign.checkout} — click to replace it with this build’s (ends its terminals)`
    : // Narrowed by the guard above — `running` is the one status with no label, by design.
      LABEL[state!.status as Exclude<DaemonStatus, 'running'>];
  const shown = showForeign ? 'foreign' : state!.status;

  return (
    <button
      type="button"
      className="throng-status-bar__daemon"
      data-testid="status-daemon"
      data-status={shown}
      title={label}
      aria-label={label}
      // FR-009b: a restart already in flight cannot be triggered a second time.
      disabled={shown === 'restarting'}
      onClick={() => void (showForeign ? onReplace() : onRestart())}
    >
      {/*
        Always the RETRY icon, in every state, because that is what this control DOES: restart the
        daemon. There is no `error` icon key, and inventing one would mean new art in the default
        icon set for a decoration. The state is already carried by the
        hover title and by `data-status`, which is what styling keys off.
      */}
      <Icon token="retry" />
    </button>
  );
}
