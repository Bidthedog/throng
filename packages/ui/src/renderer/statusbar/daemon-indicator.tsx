import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type { DaemonLinkState, DaemonState, DaemonStatus } from '@throng/core';
import { Icon } from '../common/icon.js';
import { useNotify } from '../common/notification.js';
import { onDaemonRefusal, useDaemonLink } from '../common/daemon-link.js';
import { useConfirm } from '../confirm-dialog.js';
import type { DaemonUnreachable } from '../global.js';
import { restartDaemon } from './restart-daemon.js';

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
 * The main window's status bar renders unconditionally: `editor.showStatusBar` / `terminals.showStatusBar` are
 * per-panel settings and do not hide it. A sub-workspace window has no daemon status of its own; its daemon banner
 * restarts through the same `restartDaemon`.
 */

/*
 * #860 hand test — the indicator is always there, green, yellow or red; it used to draw nothing while the daemon
 * was healthy. A daemon that was there and not answering left it hidden, because its process had not stopped, while
 * every action failed on its own; the user had no way to see the daemon was the trouble, nor a way to restart it.
 */
const SILENT: DaemonStatus = 'running';

/** What the indicator says, by what it shows. */
function labelFor(link: DaemonLinkState, status: DaemonStatus | undefined): string {
  if (status === 'restarting') return 'Restarting the daemon…';
  if (link.link === 'unreachable') {
    return link.hung
      ? 'Daemon not answering. Click to restart it (this ends its terminals)'
      : 'Daemon stopped. Click to restart it';
  }
  if (status === 'reconnecting') return 'Daemon reconnecting…';
  if (link.link === 'degraded') return 'Daemon answering slowly';
  return 'Daemon connected';
}

/** The notice for a daemon throng cannot reach. The cause message (`DAEMON_DOWN_MESSAGE`) says the same. */
const DOWN_TITLE = 'throng can’t reach its daemon';
const DOWN_MESSAGE =
  'Nothing that needs it will work until it answers again. Click the red daemon status at the right of the main window’s status bar to restart it.';
/** The icon drawn in every state; the colour says which. */
const STATUS_ICON = 'daemonStatus';
/** How long the indicator flashes when an action is refused. */
const FLASH_MS = 900;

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
   * Say it ONCE, when the daemon becomes unreachable, stopped or not answering; take it back when it answers again.
   *
   * Keyed on entering `unreachable`, not on rendering while it lasts, so a re-render for any other reason cannot
   * re-announce it. `degraded` is silent: a blip the user never noticed is not news. The same cause key as every
   * failed call's notice, so whichever comes first is the one notice the user sees.
   */
  const link = useDaemonLink();
  const down = link.link === 'unreachable';
  const raisedDown = useRef(false);
  const raiseDown = useCallback(() => {
    raisedDown.current = true;
    notify({
      severity: 'error',
      // No subject: the daemon is not a member of the subject union, and this notice's own title names it.
      subject: { kind: 'none' },
      title: DOWN_TITLE,
      message: DOWN_MESSAGE,
      testId: 'daemon-error',
      causeKey: 'daemon-stopped:throng',
    });
  }, [notify]);
  useEffect(() => {
    if (down) raiseDown();
    else if (raisedDown.current) {
      raisedDown.current = false;
      withdraw('daemon-error');
    }
  }, [down, raiseDown, withdraw]);

  /* An action refused while the daemon is down: the indicator flashes, and the notice says why once more. */
  const [flashing, setFlashing] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = onDaemonRefusal(() => {
      raiseDown();
      setFlashing(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setFlashing(false), FLASH_MS);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [raiseDown]);

  const confirm = useConfirm();
  const onRestart = useCallback(() => restartDaemon({ confirm, notify }), [confirm, notify]);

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
  const showForeign = foreign !== null && !down && (!state || state.status === SILENT);
  const label = showForeign
    ? `Running on the daemon from ${foreign.checkout}. Click to replace it with this build’s (ends its terminals)`
    : labelFor(link, state?.status);
  const shown = showForeign ? 'foreign' : down && link.hung ? 'hung' : (state?.status ?? SILENT);
  const actionable = showForeign || down;
  const common = {
    className: `throng-status-bar__daemon${flashing ? ' throng-status-bar__daemon--flash' : ''}`,
    'data-testid': 'status-daemon',
    'data-status': shown,
    'data-link': showForeign ? 'foreign' : link.link,
    title: label,
    'aria-label': label,
  };

  /*
   * A button only while there is something to do: restart a daemon throng cannot reach, or replace another
   * checkout's. Otherwise it reports, and a control that does nothing would not be one.
   */
  if (!actionable) {
    return (
      <span {...common} role="img">
        <Icon token={STATUS_ICON} />
      </span>
    );
  }
  return (
    <button
      type="button"
      {...common}
      // A restart already in flight cannot be triggered a second time.
      disabled={shown === 'restarting'}
      onClick={() => void (showForeign ? onReplace() : onRestart())}
    >
      <Icon token={STATUS_ICON} />
    </button>
  );
}
