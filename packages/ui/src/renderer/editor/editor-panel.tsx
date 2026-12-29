import { useCallback, useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import { zoomFactor, panelZoomLevel, type Panel } from '@throng/core';
import { useEditor } from './use-editor.js';
import { FindBar } from '../search/find-bar.js';
import { StatusStrip } from './status-strip.js';
import { EditorFailureBanner } from './editor-failure-banner.js';
import { registerPickerReveal, unregisterPickerReveal, type PickerRequest } from './picker-request.js';
import { toRelPath } from './language-override.js';
import { PanelSkeleton, useDelayedFlag } from '../common/loading.js';
import { panelLoaded } from '../state/project-load-store.js';
import { useAppSettings } from '../config/config-store.js';
import { LinkTargetPopover } from '../common/link-target-popover.js';
import { useEditorCaretLinkTarget, useEditorLinkTarget } from './editor-hovered-link-store.js';
import { useRemeasureOnZoom } from './use-remeasure-on-zoom.js';
import './editor.css';

/**
 * The inline plain-text editor view for a confirmed Editor Panel (006 / FR-001).
 * Mounts a CodeMirror 6 view (via {@link useEditor}) bound to the document keyed
 * by the Panel id, themed by the active theme's editor colour tokens. Unlike a
 * terminal it is UI-main + renderer (no daemon): file I/O, the dirty-file lock,
 * recovery, and cross-window mirror all flow through the `editor.*` bridge.
 */
export function EditorPanel({
  panel,
  tabId,
  projectRoot,
  rootless = false,
  ownerProjectId,
}: {
  panel: Panel;
  tabId: string;
  projectRoot: string | null;
  rootless?: boolean;
  ownerProjectId?: string;
}): ReactElement {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  // Show a themed skeleton over the empty view until its content is adopted, so a
  // switch shows a loading placeholder rather than a blank editor that fills in
  // (issue 132 follow-up). `giveUp` is a safety net so the skeleton can never stick
  // if the ready signal is somehow missed.
  const [loaded, setLoaded] = useState(false);
  const onReady = useCallback(() => setLoaded(true), []);
  const giveUp = useDelayedFlag(4000);
  useEditor({ panel, tabId, projectRoot, rootless, ownerProjectId, container, onReady });
  // Per-panel editor zoom (012, per-instance): this panel's own zoom factor scales
  // only its CodeMirror text (editor.css `calc(... * var(--throng-zoom-editor))`).
  // Presentation only — file content, encoding and line endings are untouched.
  const zoom = zoomFactor(panelZoomLevel(panel));
  const zoomStyle = {
    ['--throng-zoom-editor']: String(zoom),
  } as CSSProperties;
  useRemeasureOnZoom(panel.id, zoom);
  const filePath = (panel.config as { filePath?: string } | undefined)?.filePath ?? null;
  const showStatusBar = useAppSettings().editor.showStatusBar;
  useEffect(() => {
    if (loaded || giveUp) panelLoaded(panel.id);
    // Said again for another file: one opened into a blank editor makes it part of a load it had no part in before.
  }, [loaded, giveUp, panel.id, filePath]);
  // 024 US1 follow-up: with the status bar hidden, "Set Language…" had nowhere to open — the strip
  // owns the picker, and an unmounted strip cannot show one, so the menu item did nothing at all.
  // Asking for the picker now REVEALS the strip for as long as the picker is up, then puts it away
  // again. The preference still decides whether the bar is normally on screen; it does not decide
  // whether the user can reach their own language setting.
  // 059 — and the same for the encoding picker (Reopen with Encoding / Change Encoding), so a hidden bar strands
  // neither command (FR-033, SC-006). The request names WHICH picker the strip is revealed for.
  const [revealedFor, setRevealedFor] = useState<PickerRequest | null>(null);
  const revealedForPicker = revealedFor !== null;
  useEffect(() => {
    registerPickerReveal(panel.id, (request) => setRevealedFor(request));
    return () => unregisterPickerReveal(panel.id);
  }, [panel.id]);
  // #755 — the hovered link's target, or the one the keyboard caret sits in, in the popup at the panel's
  // bottom-left. Read against the same root the strip's preview button uses: a rootless (sub-workspace-owned)
  // editor has none.
  const linkRoot = rootless ? null : projectRoot;
  const linkTarget = useEditorLinkTarget(panel.id, linkRoot);
  const caretLinkTarget = useEditorCaretLinkTarget(panel.id, linkRoot);
  const stripShown = showStatusBar || revealedForPicker;
  return (
    <div className="editor-panel-wrap">
      <div
        className="editor-panel"
        data-testid={`editor-${panel.id}`}
        style={zoomStyle}
        ref={setContainer}
      />
      {!loaded && !giveUp && <PanelSkeleton testId={`editor-skeleton-${panel.id}`} />}
      {/* 027 / #161: while the path cannot be read, say so — the text below it is not the file.
          030 FR-039: said through the banner EVERY panel type shares, not markup of the editor's own. */}
      <EditorFailureBanner panelId={panel.id} />
      {/* The one shared find bar (013); renders only while find is open on this panel. */}
      <FindBar panelId={panel.id} />
      {/* The language indicator (016, FR-010) — the ONLY way to see what the editor detected, and
          the way to correct it. It sits BELOW the text area (the wrap is a flex column), never
          over it. */}
      {/* 024 US1 (FR-001b/c): the status strip is preference-controlled. Hidden → its row is
          reclaimed for content, and the wrap command + language picker stay reachable by chord/menu. */}
      <LinkTargetPopover panelId={panel.id} hover={linkTarget} focus={caretLinkTarget} statusBar={stripShown} />
      {stripShown && (
        <StatusStrip
          panelId={panel.id}
          projectId={ownerProjectId ?? null}
          relPath={toRelPath(projectRoot, filePath)}
          // 044 FR-001/FR-004 — the preview button is decided against this editor's own root; a
          // sub-workspace-owned (rootless) editor has none, and is offered no preview.
          projectRoot={rootless ? null : projectRoot}
          autoOpenPicker={revealedFor?.kind === 'language'}
          autoOpenEncodingPicker={revealedFor?.kind === 'encoding' ? revealedFor.mode : undefined}
          onPickerClosed={() => setRevealedFor(null)}
        />
      )}
    </div>
  );
}
