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

/** What holds focus, as the window dispatcher reads it from the DOM and the layout. */
export type HelpFocus =
  /** Nothing the guide has a section for: the start page. */
  | { readonly kind: 'none' }
  /** A side-pane panel, each with a page of its own (082 FR-173). */
  | { readonly kind: 'sidePanel'; readonly panel: SidePanelId }
  /** Any focus in a sub-workspace window (082 FR-171). */
  | { readonly kind: 'subWorkspaceWindow' }
  /**
   * A panel. `panelType` is the registry kind, and absent for a blank panel. A preview names its provider id.
   */
  | { readonly kind: 'panel'; readonly panelType?: string; readonly provider?: string }
  /** An inline element inside a preview: a diagram or a picture. */
  | { readonly kind: 'inline'; readonly element: 'diagram' | 'image' };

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
/** The sub-workspaces page, at its first task: F1 anywhere in a sub-workspace window opens it (082 FR-171). */
export const SUBWORKSPACE_HELP = t('sub-workspaces', 'tear-a-tab-or-panel-off-into-its-own-window');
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
    case 'subWorkspaceWindow':
      return SUBWORKSPACE_HELP;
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
