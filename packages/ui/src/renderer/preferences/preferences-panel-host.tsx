import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import type { PreferencesPanelChrome, PreferencesTab } from './preferences-app.js';
import { cogRect, expandFrom } from '../common/expand-from.js';
import { clampPosition, initialPosition, panelSize, type Point, type Size } from './panel-geometry.js';
import './preferences-panel.css';

/**
 * 082 FR-169 — Preferences as a panel inside the main window, under native Wayland.
 *
 * Electron 45.5.0 never sends `xdg_toplevel.set_parent` there, so a separate Preferences window falls behind throng.
 * Here the same Preferences shell is drawn above the window's content, draggable by its title bar and clamped inside
 * the window; nothing behind it is blocked. Main asks for it (`dialogRouter.preferences`), for every caller, and a
 * request that arrives before this host has mounted is taken when it does.
 *
 * Where the user left it is remembered for the run, so reopening Preferences puts it back there.
 *
 * A drag moves the panel with a `transform` written straight to its element, at most once a frame, and commits the final
 * position to state when the pointer is released (082 T363). So React renders the host once per drag, not once per
 * pointer move, the Preferences tree under it is not touched while the panel moves, and the compositor moves the panel
 * without a layout pass.
 */
type Request = { tab: PreferencesTab; section?: string };

let remembered: Point | null = null;

// The whole Preferences tree is its own chunk. It starts loading when the host mounts, and the panel is drawn only once it
// has, so a first open never shows the panel's frame with nothing in it (082 T365).
type PanelContent = typeof import('./preferences-app.js').PreferencesPanelContent;
let loading: Promise<PanelContent> | null = null;
const loadContent = (): Promise<PanelContent> => (loading ??= import('./preferences-app.js').then((m) => m.PreferencesPanelContent));

const viewport = (): Size => ({ width: window.innerWidth, height: window.innerHeight });

/*
 * The control Preferences was opened from, for focus to go back to when it closes. Tracked as the last control focused
 * outside a menu and outside Preferences: opened from a menu (the title bar's cog menu), the request can arrive while
 * focus is still on the menu's item, which is gone by the time Preferences closes, and the control the user went to
 * is the menu's button. Opened by a chord, it is wherever the user was.
 */
const AWAY = '[role="menu"], [data-testid="preferences-window"]';
let lastFocused: HTMLElement | null = null;
const noteFocus = (e: FocusEvent): void => {
  const t = e.target;
  if (t instanceof HTMLElement && t !== document.body && !t.closest(AWAY)) lastFocused = t;
};

export function PreferencesPanelHost(): ReactElement | null {
  const [shown, setShown] = useState<{ initial: Request; request?: Request & { nonce: number } } | null>(null);
  const nonce = useRef(0);
  // 082 FR-176: it expands from the cog, however Preferences was asked for; read when the request arrives.
  const origin = useRef<DOMRect | null>(null);
  // Focus goes back here when Preferences closes, so the control that opened it is the keyboard's focus again and its
  // section is drawn as selected. Taken on the first open only: a second request while open is the same visit.
  const opener = useRef<HTMLElement | null>(null);
  const [Content, setContent] = useState<PanelContent | null>(null);
  useEffect(() => {
    let live = true;
    void loadContent().then((c) => {
      if (live) setContent(() => c);
    });
    return () => {
      live = false;
    };
  }, []);

  const receive = useCallback((request: Request) => {
    nonce.current += 1;
    origin.current = cogRect();
    // A closed panel opens at the request; an open one is told, and keeps what the user has typed and where it is.
    setShown((previous) => {
      if (previous === null) opener.current = lastFocused;
      return previous === null ? { initial: request } : { initial: previous.initial, request: { ...request, nonce: nonce.current } };
    });
    // The request is delivered; main need not hold it any longer.
    void window.throng?.takePreferencesPanelRequest?.();
  }, []);

  useEffect(() => {
    document.addEventListener('focusin', noteFocus, true);
    return () => document.removeEventListener('focusin', noteFocus, true);
  }, []);

  useEffect(() => {
    const off = window.throng?.onPreferencesPanel?.(receive);
    // A request main sent before this host mounted.
    void window.throng?.takePreferencesPanelRequest?.()?.then((request) => {
      if (request) receive(request);
    });
    return () => off?.();
  }, [receive]);

  const close = useCallback(() => setShown(null), []);
  useEffect(() => {
    if (shown !== null) return;
    const el = opener.current;
    opener.current = null;
    if (el?.isConnected) el.focus();
  }, [shown]);
  if (shown === null || Content === null) return null;
  return <PreferencesPanel key="prefs-panel" shown={shown} onClose={close} Content={Content} origin={origin.current} />;
}

function PreferencesPanel({
  shown,
  onClose,
  Content: Body,
  origin,
}: {
  shown: { initial: Request; request?: Request & { nonce: number } };
  onClose: () => void;
  Content: PanelContent;
  origin: DOMRect | null;
}): ReactElement {
  const [size, setSize] = useState<Size>(() => panelSize(viewport()));
  const [at, setAt] = useState<Point>(() => remembered ?? initialPosition(size, viewport()));
  const box = useRef<HTMLDivElement>(null);
  // Read by the drag handlers, which are made once so the Preferences content is not handed new props mid-drag.
  const live = useRef({ at, size });
  live.current = { at, size };
  const drag = useRef<{ dx: number; dy: number; from: Point; next: Point; frame: number | null } | null>(null);

  useLayoutEffect(() => {
    if (box.current) expandFrom(box.current, origin);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the panel opens
  }, []);

  // Keep it inside a window that is resized.
  useEffect(() => {
    const onResize = (): void => {
      const next = panelSize(viewport());
      setSize(next);
      setAt((current) => clampPosition(current, next, viewport()));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const dragProps = useMemo<PreferencesPanelChrome['dragProps']>(() => {
    const place = (e: { clientX: number; clientY: number }): Point | null => {
      const d = drag.current;
      return d ? clampPosition({ left: e.clientX - d.dx, top: e.clientY - d.dy }, live.current.size, viewport()) : null;
    };
    // Ends the drag: the final position is committed to state once, and the transform it stood in for is dropped in the
    // same task, so no frame shows the panel at the old position.
    const finish = (final: Point | null): void => {
      const d = drag.current;
      drag.current = null;
      if (!d) return;
      if (d.frame !== null) cancelAnimationFrame(d.frame);
      const el = box.current;
      if (el) {
        el.style.transform = '';
        el.style.willChange = '';
      }
      const committed = final ?? d.next;
      remembered = committed;
      setAt(committed);
    };
    return {
      onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        const from = live.current.at;
        drag.current = { dx: e.clientX - from.left, dy: e.clientY - from.top, from, next: from, frame: null };
        if (box.current) box.current.style.willChange = 'transform';
        e.currentTarget.setPointerCapture?.(e.pointerId);
      },
      onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
        const d = drag.current;
        const next = place(e);
        if (!d || !next) return;
        d.next = next;
        if (d.frame !== null) return;
        d.frame = requestAnimationFrame(() => {
          d.frame = null;
          if (box.current) box.current.style.transform = `translate(${d.next.left - d.from.left}px, ${d.next.top - d.from.top}px)`;
        });
      },
      onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => {
        finish(null);
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      },
      onPointerCancel: () => finish(null),
    };
  }, []);

  // The content is one element for as long as its inputs hold, so the host's own renders (the end of a drag, a resize)
  // never re-render the Preferences tree.
  const content = useMemo(
    () => (
      <Suspense fallback={null}>
        <Body
          initialTab={shown.initial.tab}
          initialSection={shown.initial.section}
          panel={{ onClose, dragProps, ...(shown.request ? { request: shown.request } : {}) }}
        />
      </Suspense>
    ),
    [shown, onClose, dragProps, Body],
  );

  return (
    <div
      ref={box}
      className="prefs-panel"
      data-testid="prefs-panel"
      role="region"
      aria-label="Preferences"
      tabIndex={-1}
      style={{ left: at.left, top: at.top, width: size.width, height: size.height }}
    >
      {content}
    </div>
  );
}
