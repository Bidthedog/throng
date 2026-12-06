import { panelChrome } from '../common/panel-chrome.js';
import type { ReactElement } from 'react';
import type { IconKey, TerminalToggleId } from '@throng/core';
import { SettingToggleButton } from '../common/setting-toggle-button.js';
import { FOCUS_MODE_STRIP_CLASS, FocusModeBadge, usePanelInFocusMode } from '../workspace/focus-mode-badge.js';

/**
 * The terminal's per-panel status bar (024 US1, #152) — a NEW surface; terminals had none.
 *
 * Left: the shell FLAVOUR label — a real, terminal-specific status, not an empty row (spec 024, analyze-pass
 * decision / FR-001) — which the header (title/cwd) does not duplicate. The hovered link's target is not drawn here:
 * the panel's link popup shows it (#755, `link-target-popover.tsx`). Visibility is preference-controlled by the
 * caller (`terminals.showStatusBar`, FR-001b).
 *
 * Right (076 FR-001): the panel's toggles, in the order `TERMINAL_PANEL_TOGGLES` declares — Remember the last
 * running command, Reopen in the last directory, Terminal notifications. Each is an icon control from the
 * theme's icon set, pressed while on, named with its state (FR-002). The row never shrinks: under width pressure
 * the flavour label gives way (FR-007). Every toggle is also a checkable item in the
 * terminal's content menu, so hiding this bar strands none of them (FR-005). 024 FR-001's prohibition on a
 * wrap toggle stands: 076 dropped terminal word wrap (#169) at clarification.
 */
export interface TerminalStatusToggle {
  id: TerminalToggleId;
  label: string;
  icon: IconKey;
  /** The resolved value: the panel's own, else the preference (076 FR-003). */
  on: boolean;
  /** The chord its command is bound to, when one is. */
  chord?: string;
  onToggle: () => void;
}

export interface TerminalStatusBarProps {
  panelId: string;
  /** The shell flavour's display label (e.g. "PowerShell", "Git Bash"). */
  flavourLabel: string;
  /** 076 — the per-panel toggles, in display order. Absent draws none. */
  toggles?: readonly TerminalStatusToggle[];
}

export function TerminalStatusBar({ panelId, flavourLabel, toggles = [] }: TerminalStatusBarProps): ReactElement {
  // 081 FR-090 — Focus Mode paints this bar as it paints an editor's strip: the shared class and badge, no styling here.
  const focusMode = usePanelInFocusMode(panelId);
  return (
    <div
      className={`terminal-status-bar${focusMode ? ` ${FOCUS_MODE_STRIP_CLASS}` : ''}`}
      data-testid={`terminal-status-bar-${panelId}`}
      {...panelChrome('status', panelId)}
    >
      <FocusModeBadge panelId={panelId} active={focusMode} />
      <span className="terminal-status-bar__flavour">{flavourLabel}</span>
      {toggles.length > 0 && (
        <div className="terminal-status-bar__toggles">
          {toggles.map((t) => (
            <SettingToggleButton
              key={t.id}
              token={t.icon}
              label={t.label}
              on={t.on}
              chord={t.chord}
              onToggle={t.onToggle}
              testId={`terminal-toggle-${t.id}-${panelId}`}
              className="terminal-status-bar__toggle"
            />
          ))}
        </div>
      )}
    </div>
  );
}
