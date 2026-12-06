import { type ReactElement } from 'react';
import { hostTraits } from '@throng/core';
import { HelpLink } from '../common/help-link.js';
import { WindowControls } from './window-controls.js';
import { CogMenu } from './cog-menu.js';
import { ThrongMark } from './throng-mark.js';
import './title-bar.css';

/**
 * The application-drawn full-width title bar (007, FR-001/003/004/006). Replaces
 * the OS chrome: it carries the brand mark + window-identity (left), an extensible action area
 * (currently the cog — main window only), and the window controls (right). The
 * empty area is the OS drag handle (`-webkit-app-region: drag`, title-bar.css);
 * double-clicking it toggles maximise/restore (FR-004). Sub-workspace windows use
 * the same bar with `showCog={false}` (FR-007).
 *
 * On macOS (070 FR-026, research R16) the window keeps its native traffic lights inside this bar (`windowChrome()`
 * in main), so throng draws no window controls of its own and the bar reserves the lights' inset on the left.
 */
export interface TitleBarProps {
  /** Window-identity text: `throng — <project · context>` or a sub-workspace name. */
  identity: string;
  /** Dominant colour accent (active project / sub-workspace), shown as a dot. */
  colour?: string;
  /** Render the cog action + preferences entry point — main window only (FR-005/007). */
  showCog?: boolean;
  /** Render only the close control (no minimise/maximise) — fixed-size dialogs (020, FR-003). */
  closeOnly?: boolean;
  /** Render the minimise control (US9/FR-034). Preferences passes `false` — it cannot minimise. */
  showMinimise?: boolean;
  /** Replaces the OS minimise for this window (055 FR-085). */
  onMinimise?: () => void;
  /** The guide section this window is about: a (?) at the right of the bar opens it, as F1 does (082 FR-162). */
  help?: { url: string; label: string };
}

export function TitleBar({
  identity,
  colour,
  showCog = false,
  closeOnly = false,
  showMinimise = true,
  onMinimise,
  help,
}: TitleBarProps): ReactElement {
  // A fixed-size dialog has nothing to maximise; double-clicking its bar must be inert.
  const onDoubleClick = (): void => {
    if (!closeOnly) window.throng?.window?.maximize?.();
  };

  // macOS: the native lights close, minimise and zoom; drawing throng's too would put two sets on one bar.
  const trafficLights = hostTraits().os === 'macos';

  return (
    <header className={trafficLights ? 'title-bar title-bar--traffic-lights' : 'title-bar'} data-testid="title-bar">
      <div className="title-bar__drag-zone" onDoubleClick={onDoubleClick}>
        <div className="title-bar__identity" data-testid="title-bar-identity">
          <ThrongMark />
          {colour ? (
            <span className="title-bar__dot" style={{ background: colour }} aria-hidden />
          ) : null}
          <span className="title-bar__identity-text">{identity}</span>
        </div>
      </div>
      {/* 083 FR-037 — the last section of the window's Tab cycle. */}
      <div className="title-bar__actions" data-tab-group="window-controls">
        {showCog ? <CogMenu /> : null}
        {help ? <HelpLink url={help.url} label={help.label} testId="title-bar-help" full className="title-bar__action" /> : null}
        {trafficLights ? null : (
          <WindowControls closeOnly={closeOnly} showMinimise={showMinimise} onMinimise={onMinimise} />
        )}
      </div>
    </header>
  );
}
