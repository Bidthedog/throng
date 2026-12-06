/**
 * 082 FR-164 — what holds focus, described for core's one resolver (`helpTargetForFocus`).
 *
 * The window dispatcher asks this on F1 and hands the answer to the resolver; nothing here knows a guide page. It reads
 * the focused element and which pane is active, and asks the layout (through `kindOf`) what kind of panel a host is.
 */
import type { HelpFocus, SidePanelId } from '@throng/core';
import { DIAGRAM_FILLS_PANEL_ATTR, DIAGRAM_ZOOM_KEY_ATTR } from '../preview/diagram/diagram-zoom.js';
import type { ActivePane } from '../workspace/active-pane.js';
import { keyboardModeOf, WORKSPACE_STOP } from '../common/keyboard-mode.js';
import { sectionOf, SECTION_ORDER } from '../common/app-sections.js';

/** Set on a preview panel's root by the preview panel: the provider showing in it. */
export const PREVIEW_PROVIDER_ATTR = 'data-preview-provider';

export interface HelpFocusInput {
  /** The focused element (the keydown's target). */
  from: Element | null;
  activePane: ActivePane;
  /** The active panel of the active tab, where the workspace pane is the active one. */
  activePanelId: string | undefined;
  /** The registry kind of a panel in this window's layout; `undefined` for a blank panel or one it cannot find. */
  kindOf: (panelId: string) => string | undefined;
  /** Where to look for the panel's box; defaults to the document. */
  root?: ParentNode;
  /** This is a sub-workspace window: whatever has focus, the sub-workspaces page (082 FR-171). */
  subWorkspaceWindow?: boolean;
}

/** Which side-pane panel each non-workspace active pane is (082 FR-172, FR-173). */
const SIDE_PANEL_OF: Record<Exclude<ActivePane, 'workspace'>, SidePanelId> = {
  projects: 'projects',
  files: 'explorer',
  subworkspaces: 'subWorkspaces',
  notifications: 'notifications',
};

/** Each section of the window's Tab ring, as the guide sees it. Every section has one: a new section needs its help. */
const SECTION_HELP: Readonly<Record<(typeof SECTION_ORDER)[number], HelpFocus>> = {
  'projects-head': { kind: 'sidePanel', panel: 'projects' },
  'projects-list': { kind: 'sidePanel', panel: 'projects' },
  'subworkspaces-head': { kind: 'sidePanel', panel: 'subWorkspaces' },
  'subworkspaces-list': { kind: 'sidePanel', panel: 'subWorkspaces' },
  'workspace-tabs': { kind: 'windowPart', part: 'tabStrip' },
  'workspace-body': { kind: 'windowPart', part: 'workspace' },
  'explorer-head': { kind: 'sidePanel', panel: 'explorer' },
  'explorer-toolbar': { kind: 'windowPart', part: 'explorerToolbar' },
  'explorer-list': { kind: 'sidePanel', panel: 'explorer' },
  'notifications-head': { kind: 'sidePanel', panel: 'notifications' },
  'notifications-list': { kind: 'sidePanel', panel: 'notifications' },
  'status-bar': { kind: 'windowPart', part: 'statusBar' },
  'window-controls': { kind: 'windowPart', part: 'windowControls' },
};

export function helpFocusOf({ from, activePane, activePanelId, kindOf, root = document, subWorkspaceWindow = false }: HelpFocusInput): HelpFocus {
  if (subWorkspaceWindow) return { kind: 'subWorkspaceWindow' };
  // A dialog or a menu has its own keys, and its own (?) where it has a section.
  if (from?.closest?.('[role="dialog"], [aria-modal="true"], [role="menu"]')) return { kind: 'none' };

  // An inline element inside a preview: a framed picture or a Mermaid diagram that is not the whole panel.
  const frame = from?.closest?.(`[${DIAGRAM_ZOOM_KEY_ATTR}]`);
  if (frame && !frame.hasAttribute(DIAGRAM_FILLS_PANEL_ATTR)) {
    return { kind: 'inline', element: frame.querySelector('[data-throng-picture]') ? 'image' : 'diagram' };
  }
  if (from?.closest?.('img')) return { kind: 'inline', element: 'image' };

  // In App Mode, the part of the window focus is on: a side pane's header or list, the tab strip, a toolbar, the
  // status bar. Read from the element, not the active pane, which a Tab round the window does not move.
  if (from instanceof Element && from.closest('[data-panel-host]') === null) {
    if (from.hasAttribute(WORKSPACE_STOP)) return { kind: 'windowPart', part: 'workspace' };
    const section = sectionOf(from);
    const target = section === null ? undefined : (SECTION_HELP as Readonly<Record<string, HelpFocus>>)[section];
    if (target !== undefined) return target;
  }

  // Workspace Mode and Panel Mode have their own sections; Panel Body Mode is the panel's, App Mode the surface's.
  const mode = keyboardModeOf(from);
  if (mode === 'workspace' || mode === 'panel') return { kind: 'keyboardMode', mode };

  const hostId = from?.closest?.('[data-panel-host]')?.getAttribute('data-panel-host') ?? undefined;
  const panelId = hostId ?? (activePane === 'workspace' ? activePanelId : undefined);
  if (panelId === undefined) return activePane === 'workspace' ? { kind: 'none' } : { kind: 'sidePanel', panel: SIDE_PANEL_OF[activePane] };

  const kind = kindOf(panelId);
  if (kind === undefined) return { kind: 'panel' };
  if (kind !== 'preview') return { kind: 'panel', panelType: kind };
  const box = [...root.querySelectorAll('[data-panel-host]')].find((el) => el.getAttribute('data-panel-host') === panelId);
  const provider = box?.querySelector(`[${PREVIEW_PROVIDER_ATTR}]`)?.getAttribute(PREVIEW_PROVIDER_ATTR) ?? undefined;
  return { kind: 'panel', panelType: kind, ...(provider !== undefined ? { provider } : {}) };
}
