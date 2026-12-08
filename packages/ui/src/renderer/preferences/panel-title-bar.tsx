import type { HTMLAttributes, ReactElement } from 'react';
import { HelpLink } from '../common/help-link.js';
import { IconButton } from '../common/icon-button.js';
import { GROUP } from '../common/tab-groups.js';

/**
 * 082 FR-169 — the title bar of Preferences drawn as a panel inside the main window: the identity, which is the drag
 * handle, then the (?) for Preferences' guide section and the close control. It carries no window controls, since the
 * panel is not a window.
 */
export function PanelTitleBar({
  identity,
  help,
  dragProps,
  onClose,
}: {
  identity: string;
  help: { url: string; label: string };
  dragProps: HTMLAttributes<HTMLDivElement>;
  onClose: () => void;
}): ReactElement {
  return (
    <header className="prefs-panel__title" data-testid="prefs-panel-title">
      <div className="prefs-panel__drag" data-testid="prefs-panel-drag" {...dragProps}>
        <span className="prefs-panel__identity">{identity}</span>
      </div>
      {/* One Tab stop, Left and Right along it, as the main window's title bar. */}
      <div className="prefs-panel__actions" {...{ [GROUP]: 'prefs-title' }}>
        <HelpLink url={help.url} label={help.label} testId="prefs-panel-help" full className="title-bar__action" />
        <IconButton token="windowClose" className="title-bar__action" title="Close Preferences" testId="prefs-panel-close" onClick={onClose} />
      </div>
    </header>
  );
}
