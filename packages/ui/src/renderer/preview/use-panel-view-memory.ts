/**
 * 082 FR-178 — the panel-level half of "remember the last view": the views a PANEL carries in the layout (its zoom, and a
 * CSV grid's wrap and lock choices). The bodies that keep their view themselves (a PDF, an Image, an SVG) use
 * `remembered-view-store.ts` directly.
 *
 * - **Seed, once.** A preview panel that has never been seeded (`config.viewSeeded`) takes, for each field it has no choice of
 *   its own for, the remembered view of its type, when the type's setting is on; and is marked seeded either way, so the
 *   remembered view is never pushed into it again, however it changes later.
 * - **Record.** After that, a change to any of those fields records the panel's view for its type, when the setting is on.
 */
import { useEffect, useRef } from 'react';
import { panelZoomLevel, remembersView, type Panel, type PreviewPanelConfig, type RememberedView } from '@throng/core';
import { recordRememberedView, rememberedViewOf, useRememberedViewsLoaded } from './remembered-view-store.js';

export interface PanelViewMemoryDeps {
  providerId: string | undefined;
  /** The type's `rememberView` setting (on unless it says otherwise). */
  enabled: boolean;
  panel: Panel;
  config: PreviewPanelConfig | undefined;
  bumpZoom(panelId: string, presses: number): void;
  updatePanelConfig(panelId: string, config: Partial<PreviewPanelConfig>): void;
}

/** The fields this type keeps at panel level, as the panel holds them now. */
function snapshotOf(providerId: string, panel: Panel, config: PreviewPanelConfig | undefined): RememberedView {
  const out: RememberedView = {};
  if (providerId === 'csv' || providerId === 'html') out.zoom = panelZoomLevel(panel);
  if (providerId === 'csv') {
    if (config?.wrapCells !== undefined) out.wrapCells = config.wrapCells;
    if (config?.lockFirstRow !== undefined) out.lockFirstRow = config.lockFirstRow;
    if (config?.lockFirstColumn !== undefined) out.lockFirstColumn = config.lockFirstColumn;
  }
  return out;
}

const PANEL_LEVEL = (id: string): boolean => id === 'csv' || id === 'html';

export function usePanelViewMemory({ providerId, enabled, panel, config, bumpZoom, updatePanelConfig }: PanelViewMemoryDeps): void {
  const ready = useRememberedViewsLoaded();
  const panelId = panel.id;
  const seeded = config?.viewSeeded === true;
  const eligible = providerId !== undefined && remembersView(providerId) && PANEL_LEVEL(providerId) && config !== undefined;

  // Seed, once.
  useEffect(() => {
    if (!ready || !eligible || seeded || providerId === undefined) return;
    const patch: Partial<PreviewPanelConfig> = { viewSeeded: true };
    if (enabled) {
      const view = rememberedViewOf(providerId);
      if (view) {
        if (view.wrapCells !== undefined && config?.wrapCells === undefined) patch.wrapCells = view.wrapCells;
        if (view.lockFirstRow !== undefined && config?.lockFirstRow === undefined) patch.lockFirstRow = view.lockFirstRow;
        if (view.lockFirstColumn !== undefined && config?.lockFirstColumn === undefined) patch.lockFirstColumn = view.lockFirstColumn;
        // A panel zoomed before (even back to the default) has a view of its own; only a never-zoomed one takes the remembered.
        if (view.zoom !== undefined && view.zoom !== 0 && panel.zoom === undefined) bumpZoom(panelId, view.zoom);
      }
    }
    updatePanelConfig(panelId, patch);
  }, [ready, eligible, seeded, enabled, providerId, panelId, panel.zoom, config, bumpZoom, updatePanelConfig]);

  // Record: the first look after seeding only learns what the panel holds, so a seeded or restored view is not "a change".
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!eligible || !seeded || providerId === undefined) {
      last.current = null;
      return;
    }
    const snapshot = snapshotOf(providerId, panel, config);
    const key = JSON.stringify(snapshot);
    if (last.current === null) {
      last.current = key;
      return;
    }
    if (last.current === key) return;
    last.current = key;
    if (enabled) recordRememberedView(providerId, snapshot);
  }, [eligible, seeded, enabled, providerId, panel, config]);
}
