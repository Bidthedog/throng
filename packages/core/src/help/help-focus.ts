/**
 * 082 FR-164 — F1 opens the guide at what has focus.
 *
 * ONE pure resolver, so the window dispatcher only describes what holds focus and this decides where that goes. A panel
 * type and a preview provider each DECLARE their own section in their descriptor, and the resolver reads it from the
 * registry: no shared surface names a provider (044 FR-070). Every target is a guide-map task (`helpUrl` throws for one
 * the map lacks, and `docs-currency` keeps the map and the pages in step), so a section renamed or removed fails the
 * build rather than sending F1 nowhere.
 */
import { defaultPanelTypeRegistry } from '../panel-type/default-registry.js';
import type { PanelTypeRegistry } from '../panel-type/registry.js';
import { SHIPPED_PREVIEW_PROVIDERS } from '../preview/providers/index.js';
import type { PreviewProviderRegistry } from '../preview/provider.js';
import type { GuidePageSlug } from './guide-map.js';

/** The four side-pane panels: Projects and Sub-workspaces on the left, the File Explorer and Notifications on the right. */
export type SidePanelId = 'projects' | 'explorer' | 'subWorkspaces' | 'notifications';

/** The parts of the main window outside the panels and side-pane panels that have a guide section of their own. */
export type WindowPartId = 'tabStrip' | 'workspace' | 'explorerToolbar' | 'statusBar' | 'windowControls';

/** What holds focus, as the window dispatcher reads it from the DOM and the layout. */
export type HelpFocus =
  /** Nothing the guide has a section for: the start page. */
  | { readonly kind: 'none' }
  /** A side-pane panel, each with a page of its own (082 FR-173). */
  | { readonly kind: 'sidePanel'; readonly panel: SidePanelId }
  /** A part of the main window with a section of its own: the tab strip, the status bar, a toolbar. */
  | { readonly kind: 'windowPart'; readonly part: WindowPartId }
  /** Any focus in a sub-workspace window (082 FR-171). */
  | { readonly kind: 'subWorkspaceWindow' }
  /**
   * A panel. `panelType` is the registry kind, and absent for a blank panel. A preview names its provider id.
   */
  | { readonly kind: 'panel'; readonly panelType?: string; readonly provider?: string }
  /** An inline element inside a preview: a diagram or a picture. */
  | { readonly kind: 'inline'; readonly element: 'diagram' | 'image' }
  /**
   * A keyboard mode with a section of its own: Workspace Mode (a panel highlighted as one thing) or Panel Mode (a
   * panel's title bar, body or status bar). Panel Body Mode is the panel's own, and App Mode the surface's.
   */
  | { readonly kind: 'keyboardMode'; readonly mode: 'workspace' | 'panel' };

export interface HelpTarget {
  readonly page: GuidePageSlug;
  /** The section on the page; absent opens the top of the page (082 FR-177). */
  readonly anchor?: string;
}

const t = (page: GuidePageSlug, anchor: string): HelpTarget => ({ page, anchor });

/** Each side-pane panel's own page (082 FR-173), opened at its top (FR-180). */
export const SIDE_PANEL_HELP: Readonly<Record<SidePanelId, HelpTarget>> = {
  projects: { page: 'projects' },
  explorer: { page: 'files' },
  subWorkspaces: { page: 'sub-workspaces' },
  notifications: { page: 'notifications' },
};
/** Each part of the main window's own section. */
export const WINDOW_PART_HELP: Readonly<Record<WindowPartId, HelpTarget>> = {
  tabStrip: t('layout', 'use-the-tab-strip'),
  workspace: t('layout', 'understand-panes-tabs-and-panels'),
  explorerToolbar: t('files', 'use-the-file-explorer-toolbar'),
  statusBar: t('layout', 'read-the-status-bar'),
  windowControls: t('layout', 'use-the-title-bars-buttons'),
};
/** The sub-workspaces page, at its first task: F1 anywhere in a sub-workspace window opens it (082 FR-171). */
export const SUBWORKSPACE_HELP = t('sub-workspaces', 'tear-a-tab-or-panel-off-into-its-own-window');
/** Each keyboard mode's own section, for F1 in Workspace Mode and Panel Mode. */
export const KEYBOARD_MODE_HELP: Readonly<Record<'workspace' | 'panel', HelpTarget>> = {
  workspace: t('layout', 'move-between-panels-workspace-mode'),
  panel: t('layout', 'work-with-one-panel-panel-mode'),
};
/** The generic panel section: what a blank panel is and how it becomes a panel type. */
export const BLANK_PANEL_HELP = t('layout', 'choose-what-a-panel-shows');

export interface HelpRegistries {
  readonly panelTypes: PanelTypeRegistry;
  readonly previewProviders: PreviewProviderRegistry;
}

const SHIPPED: HelpRegistries = { panelTypes: defaultPanelTypeRegistry, previewProviders: SHIPPED_PREVIEW_PROVIDERS };

/** Where F1 goes for `focus`, or `undefined` for the start page. */
export function helpTargetForFocus(focus: HelpFocus, registries: HelpRegistries = SHIPPED): HelpTarget | undefined {
  switch (focus.kind) {
    case 'none':
      return undefined;
    case 'sidePanel':
      return SIDE_PANEL_HELP[focus.panel];
    case 'windowPart':
      return WINDOW_PART_HELP[focus.part];
    case 'subWorkspaceWindow':
      return SUBWORKSPACE_HELP;
    case 'keyboardMode':
      return KEYBOARD_MODE_HELP[focus.mode];
    case 'inline':
      // Whichever provider owns that kind of element says where its section is.
      return registries.previewProviders.list().find((p) => p.inlineHelp?.[focus.element] !== undefined)?.inlineHelp?.[focus.element];
    case 'panel': {
      if (focus.panelType === undefined) return BLANK_PANEL_HELP;
      const type = registries.panelTypes.get(focus.panelType);
      if (focus.provider !== undefined) {
        const provider = registries.previewProviders.get(focus.provider);
        if (provider !== undefined) return provider.help;
      }
      // A panel type that declares no section gets the generic panel section rather than the start page.
      return type?.help ?? BLANK_PANEL_HELP;
    }
  }
}
