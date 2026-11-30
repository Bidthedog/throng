/**
 * The popups every window owns once, whatever kind of window it is: the link popover, which is the `title` tooltip
 * that stands in for the OS's (constitution v6.7.0) and the plain-click link hint (#755). Mounted at the renderer entry every window kind shares (`main.tsx`), beside the window's
 * app, so no root can forget it.
 */
import { useEffect, type ReactElement } from 'react';
import { TitleTooltipHost, installTitleTooltips } from './title-tooltips.js';
import '../links/link-hint.css';
import { dismissTransientUi } from './hover-popup.js';

export function WindowPopups(): ReactElement {
  useEffect(() => installTitleTooltips(), []);
  // A press anywhere, or the window losing focus, hides the hover popup that is up (maintainer, 2026-11-30). A
  // context menu closes itself on both (`workspace/context-menu.tsx`). Capture phase: a handler that stops the event
  // must not keep the popup up.
  useEffect(() => {
    const dismiss = (): void => dismissTransientUi();
    window.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('blur', dismiss);
    return () => {
      window.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('blur', dismiss);
    };
  }, []);
  // THE link popover: hover instructions, the plain-click warning and the held target, in one element (#755).
  return <TitleTooltipHost />;
}
