/**
 * Panel type assignment & revert (005 Phase A — pure; FR-006/FR-020). Immutable
 * layout ops that bind a Panel to a confirmed type, or revert a typed Panel back
 * to the untyped form. A Panel's type is fixed only *while it hosts live content*;
 * it is never permanently immutable.
 */
import {
  isPanel,
  type LayoutNode,
  type Panel,
  type PanelConfig,
  type PanelKind,
  type WorkspaceLayout,
} from '../workspace/model.js';
import type { TerminalMemory } from './descriptor.js';

/** Map the Panel with `panelId` through `fn`, rebuilding the split tree immutably. */
function mapPanel(node: LayoutNode, panelId: string, fn: (p: Panel) => Panel): LayoutNode {
  if (isPanel(node)) {
    return node.id === panelId ? fn(node) : node;
  }
  return { ...node, children: node.children.map((c) => mapPanel(c, panelId, fn)) };
}

function updatePanel(
  layout: WorkspaceLayout,
  panelId: string,
  fn: (p: Panel) => Panel,
): WorkspaceLayout {
  return {
    ...layout,
    tabs: layout.tabs.map((tab) => ({ ...tab, root: mapPanel(tab.root, panelId, fn) })),
  };
}

/**
 * Assign `kind`+`config` to a Panel **iff it is currently untyped** (FR-006). A
 * no-op when the Panel is already typed (the type cannot change while content is
 * live) or the Panel is not found. Returns a new layout.
 */
export function setPanelType(
  layout: WorkspaceLayout,
  panelId: string,
  kind: PanelKind,
  config: PanelConfig,
): WorkspaceLayout {
  return updatePanel(layout, panelId, (p) => {
    if (p.kind !== undefined) return p;
    // 002 FR-016a — a typed panel has no former type to offer.
    const { formerKind: _formerKind, formerProviderId: _formerProviderId, ...rest } = p;
    return { ...rest, kind, config };
  });
}

/**
 * Convert an untyped Panel to be owned by `projectId` (024 US4, #114 / FR-012).
 *
 * A tree file dropped on an untyped SUB-WORKSPACE-owned panel must become a project-owned editor, or
 * INV-4 (no cross-project panel in the main layout) would reject it. This rewrites `originProjectId`
 * — the one place a new workspace-model capability is added — and is a no-op once the panel is typed
 * (ownership is fixed while content is live). The caller chains `setPanelType` to open the file.
 * Returns a new layout; the input is untouched.
 */
export function convertPanelToProject(
  layout: WorkspaceLayout,
  panelId: string,
  projectId: string,
): WorkspaceLayout {
  return updatePanel(layout, panelId, (p) =>
    p.kind === undefined ? { ...p, originProjectId: projectId } : p,
  );
}

/**
 * Merge a partial `config` into an already-typed Panel (006). Used to persist an
 * Editor Panel's evolving state (e.g. its `filePath`/encoding/line-ending after a
 * save) into the layout blob so it restores on reopen — without changing the
 * Panel's `kind`. A no-op for an untyped Panel or one that is not found. New layout.
 */
export function updatePanelConfig(
  layout: WorkspaceLayout,
  panelId: string,
  config: PanelConfig,
): WorkspaceLayout {
  return updatePanel(layout, panelId, (p) =>
    p.kind === undefined ? p : { ...p, config: { ...(p.config ?? {}), ...config } },
  );
}

/**
 * Revert a typed Panel back to untyped (`kind`/`config` cleared), called when a
 * Terminal Panel's content ends (FR-020) so the type-selection form returns and
 * the Panel is re-typeable. A no-op when the Panel is not found. New layout.
 */
export function clearPanelType(layout: WorkspaceLayout, panelId: string): WorkspaceLayout {
  return updatePanel(layout, panelId, (p) => {
    if (p.kind === undefined && p.config === undefined) return p;
    // `terminalMemory` is deliberately NOT destructured away (025 FR-007a): a terminal ending is
    // exactly when a Panel must remember what it was running, so the memory rides through on
    // `rest` while kind and config are dropped. Removing it here would silently disable command
    // memory and leave the pre-filled form with nothing to read.
    const { kind: _kind, config: _config, formerProviderId: _formerProviderId, ...rest } = p;
    // 002 FR-016a — remember the type, so the blank form can offer it again; 083 FR-070 — a preview's provider too.
    const providerId = (_config as { providerId?: unknown } | undefined)?.providerId;
    return {
      ...rest,
      type: 'panel',
      ...(_kind !== undefined ? { formerKind: _kind } : {}),
      ...(_kind === 'preview' && typeof providerId === 'string' ? { formerProviderId: providerId } : {}),
    };
  });
}

/**
 * Merge `memory` into a Panel's {@link Panel.terminalMemory} (025). Applies whether or not the
 * Panel is currently typed — capture happens as the terminal goes away, by which point
 * {@link clearPanelType} has already run. A no-op for an unknown panel; returns a new layout.
 */
export function setTerminalMemory(
  layout: WorkspaceLayout,
  panelId: string,
  memory: Partial<TerminalMemory>,
): WorkspaceLayout {
  return updatePanel(layout, panelId, (p) => ({
    ...p,
    terminalMemory: { ...(p.terminalMemory ?? {}), ...memory },
  }));
}

/**
 * 039 FR-022/FR-027 (#293) — mark a Terminal Panel dormant, or wake it.
 *
 * Setting `false` DELETES the key rather than storing it, so "not dormant" has exactly one
 * representation in a persisted layout instead of two. A layout written before 039 has no key at
 * all, and waking a panel must return it to that same shape — otherwise every workspace slowly
 * accumulates `dormant: false` entries that mean nothing, and a diff of two equivalent layouts
 * stops being empty.
 */
export function setPanelDormant(
  layout: WorkspaceLayout,
  panelId: string,
  dormant: boolean,
): WorkspaceLayout {
  return updatePanel(layout, panelId, (p) => {
    if (!dormant) {
      const { dormant: _drop, ...rest } = p;
      return rest;
    }
    return { ...p, dormant: true };
  });
}
