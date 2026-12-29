import { useEffect, useRef } from 'react';
import {
  PREVIEW_KIND,
  collectPanels,
  defaultOpenActionFor,
  effectiveActivePanelId,
  isPanel,
  relativeToRoot,
  toDisplayPath,
  type EditorOpenTarget,
  type LayoutNode,
} from '@throng/core';
import { useWorkspace } from '../state/workspace-store.js';
import { SubWorkspaceWorkspaceClient } from '../state/subworkspace-window-client.js';
import { useProjects } from '../state/projects-store.js';
import { useAppSettings } from '../config/config-store.js';
import { useReportSubjectFailure } from '../workspace/panel-failure-notice.js';
import { binaryRefusalMessage, missingFileMessage, previewToggleToTurnOn } from './editor-missing-notice.js';
import { drainRefusedOpens, publishRefusedOpen, refusedOpenOf, useRefusedOpens } from './refusal-store.js';
import { editorRegistered, getEditorActions } from './editor-actions.js';
import { getEditorState } from './editor-state.js';
import { getLastActiveEditor, setLastActiveEditor } from './last-active-editor.js';
import {
  createDedicatedEditor,
  focusPanelIfLocal,
  openDecisionFor,
  openIntoEditorPanel,
  replaceInEditorPanel,
} from './open-into-panel.js';
import { headingRevealTarget, revealRangeInEditor, type RevealTarget } from './reveal-range.js';
import type { PreviewEditorOpen } from '../preview/open-in-editor.js';
import { openFromTree } from './open-router.js';
import { claimPanelFrameFocus } from '../workspace/panel-focus.js';
import type { TreeOpenGesture } from '../explorer/explorer-context.js';
import { mountNow } from '../workspace/mount-turns.js';
import { requestPanelFlash } from '../workspace/panel-flash.js';
import { maximisedPanelOf } from '../workspace/maximise-store.js';
import { usePreviewProviders } from '../preview/provider-registry-context.js';
import { linkFailureReport, osLinkActions } from '../links/link-actions.js';
import { refusedAsBinaryToOs } from '../links/open-unsupported-in-os.js';
import { OPEN_IN_OS_EVENT, useOpenInOs, type OpenInOsDetail } from '../links/use-open-in-os.js';
import { dismissTransientUi } from '../common/hover-popup.js';

/**
 * #719 — the asker named on the OS open of a refused binary file. Main's link gate refuses a request with no
 * panel id (`link-ipc.ts`, I2), and a refusal from Quick Open or a drop has no panel of its own; the id only
 * identifies who asked, and carries no authority (core `LinkResolutionRequest.panelId`).
 */
const OPEN_FILE_ASKER = 'open-file';

/**
 * Open-from-tree orchestration (006 Phase B, US2/US9, FR-010/011a). Listens for
 * the explorer's `throng:open-file` intent and routes the file into the tab's
 * **last active editor** — creating the tab's single dedicated editor only if none
 * exists (never a second, FR-010). An already-open file focuses the one existing
 * editor (app-wide one buffer, FR-011a); opening into a dirty editor shows the
 * four-choice prompt (US9). Mounted once inside the workspace.
 */
export function EditorOpenListener(): null {
  const ws = useWorkspace();
  // US7 (#141): the default open target for a file-tree open (last active editor, or a new one).
  const openTarget = useAppSettings().editor.openTarget;

  /*
   * 044 FR-052/FR-053 — the default open action. Read through a ref so a settings change does not
   * reinstall the listener, and handed to the router with the registry this window draws providers from
   * (FR-070). The refusal drain below reads it too (#719).
   */
  const previews = useAppSettings().editor.previews;
  const { registry } = usePreviewProviders();
  const openUnsupportedInOs = useAppSettings().explorer.openUnsupportedInOs;
  // 074 FR-018 — Open <files> in: Default OS Program, from the tree or a followed link.
  const openInOs = useOpenInOs();
  const routeRef = useRef({ previews, registry, openUnsupportedInOs, openInOs });
  routeRef.current = { previews, registry, openUnsupportedInOs, openInOs };

  /*
   * 041 FR-014 (#327) — turn refused opens into notices.
   *
   * This component is where the two halves meet: `openFileInTab` and friends are modules and cannot
   * hold a hook, so they publish, and this drains. Mounted once inside the workspace, so a refusal
   * from ANY gesture — tree, Quick Open, drop, Open In → New Editor — arrives at one place.
   *
   * The alternative was to report through `useReportPanelFailure`, and it cannot work: that hook
   * opens `if (!place) return`, and after FR-013 there IS no panel. "No panel is created" would have
   * become "no panel and no notification" — worse than the defect, and invisible to any test that
   * only counts panels.
   */
  const refused = useRefusedOpens();
  const reportSubject = useReportSubjectFailure();
  const { projects } = useProjects();
  const osName = window.throng?.osName ?? 'windows';
  const projectId = ws.layout?.projectId;
  const projectRoot = projects.find((p) => p.id === projectId)?.rootFolder;
  useEffect(() => {
    if (refused.length === 0) return;
    for (const { absPath, reason, encoding, size, limit } of drainRefusedOpens()) {
      /*
       * #719 — a file the editor refuses as BINARY, by any route that got this far (Enter in File Explorer,
       * Quick Open, a drop; a double-click and a followed link decide before the editor is asked): with
       * `explorer.openUnsupportedInOs` on it opens in the OS default program, whose own failure is the one
       * notice (067 FR-018); off, the one notice says what is wrong and how to open the file after all.
       */
      const binary = reason === 'binary' ? routeRef.current : undefined;
      // A file whose default open action is its preview keeps today's route (067 FR-131): it is not one
      // throng "cannot open", only one this route could not preview.
      if (binary?.openUnsupportedInOs && defaultOpenActionFor(binary.registry, binary.previews, absPath) !== 'preview') {
        void binary.openInOs(absPath, projectId, OPEN_FILE_ASKER);
        continue;
      }
      reportSubject({
        subject: absPath,
        reason,
        message: binary
          ? binaryRefusalMessage(previewToggleToTurnOn(binary.registry, binary.previews, absPath))
          : missingFileMessage(reason, encoding, size !== undefined && limit !== undefined ? { size, limit } : undefined),
        // FR-018 — the row renders the path RELATIVE to the project root, because the notice's
        // heading already names the project. The absolute form stays in `detail` (FR-018c).
        displayPath: relativeToRoot(absPath, projectRoot),
        detail: `${toDisplayPath(absPath, osName)} (${reason})`,
        ...(projectId ? { projectId } : {}),
      });
    }
  }, [refused, reportSubject, osName, projectRoot, projectId]);

  useEffect(() => {
    const onOpenInOs = (e: Event): void => {
      const detail = (e as CustomEvent<OpenInOsDetail>).detail;
      if (detail?.absPath) void routeRef.current.openInOs(detail.absPath, detail.projectId);
    };
    window.addEventListener(OPEN_IN_OS_EVENT, onOpenInOs);
    return () => window.removeEventListener(OPEN_IN_OS_EVENT, onOpenInOs);
  }, []);
  // 067 FR-131 — the one notice for the OS refusing a link's file, shaped as the other link surfaces shape it.
  const reportOsFailureRef = useRef<(outcome: Parameters<typeof linkFailureReport>[0], projectId: string | undefined) => void>(() => undefined);
  reportOsFailureRef.current = (outcome, ownerProjectId) =>
    reportSubject(linkFailureReport(outcome, { projectRoot, osName, ...(ownerProjectId ? { projectId: ownerProjectId } : {}) }));

  useEffect(() => {
    const handler = (e: Event): void => {
      const detail = (e as CustomEvent).detail as
        | {
            absPath?: string;
            relPath?: string;
            projectId?: string;
            headingFragment?: string;
            gesture?: TreeOpenGesture;
            /** 067 FR-131 — set by a link followed in a preview: the panel it was followed in. */
            link?: { panelId: string; originProjectId?: string };
          }
        | undefined;
      /*
       * 067 FR-131 — a link followed in a preview, to a file the editor refuses as BINARY, with the
       * preference on: the OS default program, as a File Explorer double-click would (or the OS's own
       * message, as the one notice). Anything else about the file — it opens, it is too large, the
       * preference is off, its default open action is its preview — keeps the route it had.
       */
      if (detail?.absPath && detail.link !== undefined) {
        const { absPath, link } = detail;
        void (async () => {
          const { registry: providers, previews: previewSettings } = routeRef.current;
          const opensAsPreview = defaultOpenActionFor(providers, previewSettings, absPath) === 'preview';
          // 082 FR-001, FR-002: an executable the editor refuses is shown in the file manager and never run, whatever
          // Open unsupported files in the OS is set to, and before any consent prompt. One notice says so.
          if (!opensAsPreview) {
            const refuses = refusedAsBinaryToOs(() => ({
              enabled: routeRef.current.openUnsupportedInOs,
              ws,
              ...(link.originProjectId ? { ownerProjectId: link.originProjectId } : {}),
            }));
            if (await refuses({ path: absPath }, { ignoreSetting: true })) {
              const request = {
                text: absPath,
                kind: 'exactPath' as const, // #789
                panelId: link.panelId,
                ...(link.originProjectId ? { originProjectId: link.originProjectId } : {}),
              };
              const resolved = await window.throng?.links?.resolve?.(request);
              if (resolved?.ok === true && resolved.link.executable) {
                const shown = await osLinkActions().revealInOsExplorer(request);
                reportOsFailureRef.current(shown.ok ? { ok: false, reason: 'notRun', path: absPath } : shown, link.originProjectId);
                return;
              }
            }
          }
          if (
            !opensAsPreview &&
            (await refusedAsBinaryToOs(() => ({
              enabled: routeRef.current.openUnsupportedInOs,
              ws,
              ...(link.originProjectId ? { ownerProjectId: link.originProjectId } : {}),
            }))({ path: absPath }))
          ) {
            const outcome = await osLinkActions().openInOsDefaultProgram({
              text: absPath,
              kind: 'exactPath', // #789 — a path throng holds, not text to re-detect
              panelId: link.panelId,
              ...(link.originProjectId ? { originProjectId: link.originProjectId } : {}),
            });
            if (!outcome.ok) {
              // Read through the ref: this effect is installed once per layout, the notice context is not.
              const report = reportOsFailureRef.current;
              report(outcome, link.originProjectId);
            }
            return;
          }
          routeOpen(absPath, undefined, detail.headingFragment);
        })();
        return;
      }
      /*
       * 067 FR-116, FR-117 — a file the editor refuses as BINARY, raised by a File Explorer gesture, with
       * the preference on: a double click hands it to the OS and a single click does nothing at all (no
       * notice). Only the tree names a gesture; every other route to this event (a preview link, a drop)
       * keeps the editor's message. A too-large file is not this case: the editor's message stands.
       */
      if (detail?.absPath && detail.gesture !== undefined) {
        const { absPath, relPath, gesture } = detail;
        void (async () => {
          const { registry: providers, previews: previewSettings } = routeRef.current;
          // A file whose default open action is its preview is not one throng "cannot open".
          const opensAsPreview =
            !!detail.projectId && defaultOpenActionFor(providers, previewSettings, absPath) === 'preview';
          if (routeRef.current.openUnsupportedInOs && !opensAsPreview) {
            const decision = await openDecisionFor(ws, absPath, detail.projectId, { ask: true });
            if (decision?.action === 'refuse' && decision.reason === 'binary') {
              if (gesture !== 'click' && relPath !== undefined) {
                window.dispatchEvent(
                  new CustomEvent('throng:open-in-os', { detail: { projectId: detail.projectId, relPath } }),
                );
              }
              return;
            }
          }
          // The extra event a double click raises only to reach the case above: the file was opened by the first click.
          if (gesture === 'dblclickUnsupportedOnly') return;
          routeOpen(absPath, detail.projectId, detail.headingFragment);
        })();
        return;
      }
      if (detail?.absPath) routeOpen(detail.absPath, detail.projectId, detail.headingFragment);
    };
    // 044 FR-090d — a preview link to a file no preview claims opens here, as from File Explorer; its
    // `#heading` places the caret on that heading's line where the file's language can find one.
    // 044 FR-052 — through the default open action router: a file whose provider says Preview opens its
    // preview. The link case above can never be one (main sends it here only with no enabled provider).
    const routeOpen = (absPath: string, projectId: string | undefined, headingFragment: string | undefined): void => {
      void (async () => {
        const opened = await openFromTree(
        ws,
        absPath,
        openTarget,
        {
          ...routeRef.current,
          // The tree names its project. An intent that names none (a preview link's FR-090d route) has
          // no project to ask a preview for, and a layout's id is not one in a sub-workspace window.
          projectId,
          openInEditor: openFileInTab,
          openInOs: (path) => routeRef.current.openInOs(path, projectId),
        },
        headingRevealTarget(absPath, headingFragment),
        );
        // Opened with Enter in the File Explorer: the file's panel is selected, one Enter away from its content.
        if (opened) claimPanelFrameFocus();
      })();
    };
    window.addEventListener('throng:open-file', handler);
    // UI main raised this window to focus an already-open file's editor (FR-011a).
    const offFocus = window.throng?.editor?.onFocus?.((msg) => focusPanelIfLocal(ws, msg.panelId));
    return () => {
      window.removeEventListener('throng:open-file', handler);
      offFocus?.();
    };
  }, [ws, openTarget]);
  return null;
}

type Ws = ReturnType<typeof useWorkspace>;

/** How long an open waits for an editor it has asked to mount; past it, the open goes on as if there were none. */
const MOUNT_BOUND_MS = 2000;

/** The panels of a tab mount one after another (#922). An editor still waiting for its turn is there to take a file. */
async function mountIfWaiting(panelId: string): Promise<void> {
  if (mountNow(panelId)) await editorRegistered(panelId, MOUNT_BOUND_MS);
}

/** Editor panelIds present in the given tab (in document order). */
function editorPanelsInTab(root: LayoutNode): string[] {
  return collectPanels(root)
    // 073 — a CSV Preview Editor publishes editor state while it holds its document, but it is a preview: an
    // editor open never reuses or replaces it.
    .filter((p) => (isPanel(p) && p.kind === 'editor') || (getEditorState(p.id) !== undefined && !(isPanel(p) && p.kind === PREVIEW_KIND)))
    .map((p) => p.id);
}

/** The owner recorded on panel `id` within `root`. */
function originOf(root: LayoutNode, id: string): string | undefined {
  return collectPanels(root).find((p) => p.id === id)?.originProjectId;
}

/**
 * 048 FR-129 — the project an editor this open creates or reuses must belong to, or `undefined` for
 * "the layout's own", which is every main-window open.
 *
 * Only a SUB-WORKSPACE window answers anything else. There the caller's `ownerProjectId` wins; without
 * one, the tab's active panel speaks for the file — a link followed from a project's terminal or
 * preview, a Find in Files row, a drop — when that panel belongs to a project. A panel the
 * sub-workspace itself owns gives no project, and the open stays sub-workspace-owned, as before.
 */
export function openOwner(ws: Pick<Ws, 'layout'>, tabId: string, ownerProjectId?: string): string | undefined {
  const layout = ws.layout;
  if (!layout || SubWorkspaceWorkspaceClient.subWorkspaceIdOf(layout.projectId) === null) return undefined;
  if (ownerProjectId !== undefined) return ownerProjectId;
  const tab = layout.tabs.find((t) => t.id === tabId);
  const active = tab ? effectiveActivePanelId(tab) : undefined;
  const origin = tab && active ? originOf(tab.root, active) : undefined;
  if (origin === undefined || SubWorkspaceWorkspaceClient.subWorkspaceIdOf(origin) !== null) return undefined;
  return origin;
}

/**
 * Open `absPath` into a specific tab's editor (Open In menu / click). Focuses the
 * existing editor if the file is already open anywhere (one buffer, FR-011a), else
 * routes into the tab's last active editor (creating its dedicated editor if none,
 * FR-010), prompting on a dirty target (US9).
 *
 * ══ THE RETURN VALUE: DID A FILE ACTUALLY GET OPENED? ══
 *
 * `true` when the file was routed somewhere the user can see it — a new editor, the last active
 * one, or the existing editor that already held it. `false` for every branch that ends with
 * NOTHING opened: no layout, no such tab, Cancel at the unsaved-changes prompt, or a Save that
 * chose to open and then failed.
 *
 * It exists because "the file opened" and "the call returned" are not the same event, and a caller
 * that treats them as one gets it wrong in exactly the case the user notices: 033 FR-061 remembers
 * the Quick Open query that OPENED a file, and recording it before this call meant a user who chose
 * a row, was asked about unsaved changes and said Cancel had their query remembered for a file that
 * never opened. The settings editor promises them "the last query that actually opened a file", so
 * the signal has to come from here — this is the only code that knows.
 *
 * NOT a report on whether the document loaded. `EditorActions.openFile` returns `void`; a file that
 * is missing or too large is reported by the editor itself, and by then the open HAS happened —
 * the user is looking at that editor and at that message.
 */
export async function openFileInTab(
  ws: Ws,
  tabId: string,
  absPath: string,
  openTarget: EditorOpenTarget = 'lastActive',
  /**
   * 043 T073/T074 (FR-038) — the text to SELECT once the file is open, in absolute document
   * offsets. Absent for every gesture that opens a file without naming a place inside it.
   *
   * A parameter here rather than a second call the caller makes afterwards, because the caller does
   * not know WHICH panel the file landed in: that is decided branch by branch below — the editor
   * that already held it, the tab's last active one, or a dedicated one created on the spot. A
   * caller wanting to reveal would have to re-derive that, and would get it wrong in exactly the
   * case FR-037 is about (a dirty target answered with "New Editor").
   *
   * 044 FR-090d: or a resolver, for a place — a heading a preview link named — that can only be found in
   * the document once the editor holds it.
   */
  range?: RevealTarget,
  /**
   * 047 FR-083 — flash the panel the file lands in. Set by the File Explorer routes, whose opens leave the
   * keyboard in the tree (FR-081) and so need another way to show where the file went.
   */
  opts: {
    flash?: boolean;
    /**
     * 048 FR-129 — the project the file belongs to (Quick Open: the project whose root it listed).
     * Read ONLY in a sub-workspace window, where an editor created without it would be owned by the
     * sub-workspace and refuse the file (006 FR-036). Absent there, it is derived from the tab's active
     * panel; in the main window it is ignored and the layout's project owns the editor, as ever.
     */
    ownerProjectId?: string;
  } = {},
): Promise<boolean> {
  // Opening a file hides the hover popup and closes a context menu (maintainer, 2026-11-30; `common/hover-popup.ts`).
  dismissTransientUi({ menus: true });
  const landedAt = (panelId: string): string => {
    if (opts.flash === true) requestPanelFlash(panelId);
    return panelId;
  };
  const owner = openOwner(ws, tabId, opts.ownerProjectId);
  // 1) Already open anywhere → focus that one editor (no second buffer, FR-011a / one-doc-one-state
  //    #68). This holds regardless of the open-target preference (US7 / FR-027).
  //    Counts as opened: the file the caller asked for is what the user is now looking at, whether
  //    this window raised it or UI-main raised the window holding it.
  const decision = await openDecisionFor(ws, absPath, owner);
  if (decision?.action === 'focus') {
    // A panel in another window is raised by main; only one here can be flashed.
    if (focusPanelIfLocal(ws, decision.panelId)) landedAt(decision.panelId);
    // The one-buffer rule and the reveal are not in tension: the file is already open, so the match
    // is selected in the editor that holds it (FR-011a with FR-038). A panel in ANOTHER window is
    // raised by main and revealed there, not here, which is why this is gated on it being local.
    reveal(ws, decision.panelId, range);
    return true;
  }
  // 041 FR-013 (#327) — throng will not open this file, so NO PANEL IS CREATED, and the refusal goes
  // to the sink `EditorOpenListener` drains into a notice. Published rather than returned because
  // FR-013a binds every entry point, and a reason each caller must remember to forward is a rule the
  // next entry point will forget — which is how `openFileInNewEditor` came to bypass this check.
  if (decision?.action === 'refuse') {
    publishRefusedOpen(refusedOpenOf(absPath, decision));
    return false;
  }

  const layout = ws.layout;
  if (!layout) return false;
  const tab = layout.tabs.find((t) => t.id === tabId);
  if (!tab) return false;
  if (layout.activeTabId !== tabId) ws.setActiveTab(tabId);

  /*
   * Focus Mode, option (a) (manual test decision, 2026-10-11) — with an editor maximised in this tab, the file
   * opens IN it, so Focus Mode survives the open: any other target would be hidden behind it, and placing
   * or revealing one restores the tab. Any other maximised kind leaves the routes below to restore it.
   */
  const focused = maximisedPanelOf(tabId);
  if (focused !== null) await mountIfWaiting(focused);
  const focusedEditor =
    focused !== null &&
    editorPanelsInTab(tab.root).includes(focused) &&
    (owner === undefined || originOf(tab.root, focused) === owner) &&
    getEditorActions(focused) !== undefined
      ? focused
      : null;
  if (focusedEditor !== null) {
    const { outcome, panelId: landed } = await replaceInEditorPanel(ws, focusedEditor, absPath, { kind: 'open' });
    if (outcome === 'cancelled' || outcome === 'saveFailed') return false;
    void revealRange(landedAt(landed), range);
    return true;
  }

  // US7 (#141): with "New Editor", a not-yet-open file lands in a NEW editor panel each time,
  // rather than reusing the tab's last active editor.
  if (openTarget === 'new') {
    void revealRange(landedAt(openFileInNewEditor(ws, tabId, absPath, owner)), range);
    return true;
  }

  // 2) Resolve the target editor: the tab's last active editor, else any editor in
  //    the tab, else create the tab's single dedicated editor (FR-010).
  //    048 FR-129 — with an owner named, only an editor THAT project owns may take the file: a
  //    sub-workspace-owned one would refuse it, and another project's would breach 006 FR-036.
  const editorsHere = editorPanelsInTab(tab.root).filter(
    (id) => owner === undefined || originOf(tab.root, id) === owner,
  );
  const last = getLastActiveEditor(tabId);
  const targetId = last && editorsHere.includes(last) ? last : editorsHere[0];

  if (!targetId) {
    void revealRange(landedAt(createDedicatedEditor(ws, tabId, absPath, owner)), range);
    return true;
  }

  await mountIfWaiting(targetId);
  if (!getEditorActions(targetId)) {
    void revealRange(landedAt(createDedicatedEditor(ws, tabId, absPath, owner)), range);
    return true;
  }

  // 3) Replace the target's document — through the ONE in-place flow (044 T156): a dirty target gets the
  //    four-choice prompt (US9), and Cancel or a failed save opens nothing. The one-buffer decision was
  //    already taken above, so only the prompt-and-load half runs here.
  const { outcome, panelId: landed } = await replaceInEditorPanel(ws, targetId, absPath, { kind: 'open' });
  if (outcome === 'cancelled' || outcome === 'saveFailed') return false;
  void revealRange(landedAt(landed), range);
  return true;
}

/**
 * Start the reveal, without making the open wait for it (043 FR-038).
 *
 * Deliberately not awaited by `openFileInTab`: its return value answers "did a file get opened?",
 * and 033 FR-061 reads that answer to decide whether to remember a Quick Open query. Awaiting a
 * highlight that polls for a view that has not mounted yet would hold that answer for up to two
 * seconds, and the open has already happened by then.
 */
function revealRange(panelId: string, range: RevealTarget | undefined): string {
  if (range) void revealRangeInEditor(panelId, range);
  return panelId;
}

/** The same, for a panel id resolved rather than created — reads as one call at each branch. */
function reveal(ws: Ws, panelId: string, range: RevealTarget | undefined): void {
  if (!range) return;
  const layout = ws.layout;
  if (!layout) return;
  if (layout.tabs.some((tab) => collectPanels(tab.root).some((p) => p.id === panelId))) {
    void revealRangeInEditor(panelId, range);
  }
}

/**
 * Open `absPath` into ONE NAMED PANEL — the one the user dropped it on (018 follow-up).
 *
 * `openFileInTab` routes to the tab's LAST ACTIVE editor, which is exactly right when the request came
 * from the tree: the user asked for a file, not for a place. A DROP is the opposite. It is a gesture at
 * a place, and sending the file to whichever editor happened to be focused a minute ago ignores the
 * only thing the gesture actually said.
 *
 * Everything else is shared with `openFileInTab`, deliberately: the one-buffer rule still focuses an
 * editor that already holds the file rather than opening a second copy of it, and a DIRTY target still
 * asks before it is replaced.
 */
export async function openFileInPanel(
  ws: Ws,
  tabId: string,
  panelId: string,
  absPath: string,
  /**
   * 045 FR-170 row 2 — the place to reveal once the file is in THIS panel: a Link menu's
   * Open In ▸ <editor name> carries the link's line and column (FR-052). Revealed only when the load
   * ran here; an already-open file is focused where it is, as a drop always has been.
   */
  range?: RevealTarget,
): Promise<void> {
  await mountIfWaiting(panelId);
  if (!getEditorActions(panelId)) {
    // The panel is not an editor yet (or its view has gone). Fall back to the tab-level route rather
    // than dropping the file on the floor. That route takes the same one-buffer decision first — an
    // already-open file is focused and a refused one creates no panel (041 FR-013) — so nothing here
    // needs to ask main before handing over.
    await openFileInTab(ws, tabId, absPath, 'lastActive', range);
    return;
  }

  // The ONE in-place flow (044 T156): already open anywhere → that editor is focused (FR-011a); refused →
  // one notice and nothing opened (041 FR-013); a dirty target → the four-choice prompt (US9), because
  // dropping a file onto unsaved work must not discard it just because the gesture was a drag. The drop
  // activates the panel it landed on, once the load is decided.
  const outcome = await openIntoEditorPanel(ws, panelId, absPath, { kind: 'open' }, {
    beforeLoad: () => {
      // A drop's panel is always in the tab on screen; a Link menu's named editor may not be.
      if (ws.layout?.activeTabId !== tabId) ws.setActiveTab(tabId);
      ws.setActivePanel(tabId, panelId);
      setLastActiveEditor(tabId, panelId);
    },
  });
  if (outcome === 'loaded') void revealRange(panelId, range);
}

/**
 * Force `absPath` into a BRAND-NEW dedicated Editor Panel in `tabId` (Open In →
 * "New Editor", FR-072). The caller gates on the file not already being open
 * anywhere (app-wide one-buffer, FR-011a), so no focus/reuse path is needed.
 */
export function openFileInNewEditor(ws: Ws, tabId: string, absPath: string, ownerProjectId?: string): string {
  return createDedicatedEditor(ws, tabId, absPath, ownerProjectId);
}

/**
 * 075 FR-093b (the maintainer, 2026-11-20) — "Open files in" = Last Active Editor, for an open that would otherwise
 * place a new editor of its own (a preview's Open in Editor): open `absPath` through {@link openFileInTab}, which
 * reuses the tab's last active editor as every other open does — one-buffer focus, a refusal, a maximised editor
 * and the unsaved-changes prompt included. `null` when the tab holds no editor that open could reuse: the caller
 * then places its own, rather than `openFileInTab`'s dedicated editor wherever it lands.
 */
export function reuseLastActiveEditor(ws: Ws, tabId: string, absPath: string, ownerProjectId?: string): Promise<boolean> | null {
  const tab = ws.layout?.tabs.find((t) => t.id === tabId);
  if (tab === undefined) return null;
  const owner = openOwner(ws, tabId, ownerProjectId);
  const reusable = editorPanelsInTab(tab.root).some((id) => owner === undefined || originOf(tab.root, id) === owner);
  if (!reusable) return null;
  return openFileInTab(ws, tabId, absPath, 'lastActive', undefined, ownerProjectId !== undefined ? { ownerProjectId } : {});
}

/** What a preview's Open in Editor needs of the editor side: the setting, and the resolver above over `ws`. */
export function previewEditorOpen(ws: () => Ws, openTarget: EditorOpenTarget): PreviewEditorOpen {
  return { openTarget, reuse: (tabId, absPath, ownerProjectId) => reuseLastActiveEditor(ws(), tabId, absPath, ownerProjectId) };
}
