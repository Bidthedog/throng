/**
 * The ONE renderer route for opening a file into an EXISTING editor panel (044 T147, FR-106,
 * contracts/navigation-history.md §3 "the consolidated renderer flow").
 *
 * A tree open into the tab's last active editor, a drop on an editor, and Back / Forward all replace a
 * panel's document the same way: ask main whether the file is already open or refused, ask the user when
 * the panel holds unsaved work, and then load. Main records history INSIDE that load (a history move is a
 * load carrying `navigation`), so every FR-106 outcome follows from whether the load runs:
 *
 * | Situation                                   | Here                                          | Outcome            |
 * |---------------------------------------------|-----------------------------------------------|--------------------|
 * | File open in another editor (FR-106b)       | that editor is focused, no load               | `focusedElsewhere` |
 * | Refused (FR-106c)                           | one notice naming the file, no load           | `refused`          |
 * | Missing, on a HISTORY step (FR-106d)        | the refusal is ignored, the load runs         | `loaded`           |
 * | Dirty → Cancel (FR-106a)                    | no load                                       | `cancelled`        |
 * | Dirty → Save & open, save fails             | no load                                       | `saveFailed`       |
 * | Dirty → Discard / Save & open               | load, with the intent                         | `loaded`           |
 * | Dirty → Open in new editor                  | a new panel's first, ordinary load            | `openedInNew`      |
 *
 * The load itself is the panel's own `openFile` (use-editor), which carries `config.history` and the
 * intent to `throng:editor:load`; this module never builds a load request of its own.
 */
import {
  binaryProviderClaims,
  collectPanels,
  isMissingReason,
  logCaught,
  type OpenDecision,
  type PreviewProviderRegistry,
} from '@throng/core';
import type { useWorkspace } from '../state/workspace-store.js';
import { getEditorActions, type EditorActions } from './editor-actions.js';
import { getEditorState } from './editor-state.js';
import { setLastActiveEditor } from './last-active-editor.js';
import { publishRefusedOpen, refusedOpenOf } from './refusal-store.js';
import { promptUnsavedOpen, type UnsavedOpenChoice } from './unsaved-open-store.js';
import { ensurePanelVisible, isPanelHidden, restoreAll } from '../workspace/maximise-store.js';

export type WorkspaceApi = ReturnType<typeof useWorkspace>;

/** An ordinary open, or a step to `index` of this panel's history (Back / Forward). */
export type OpenIntoIntent = { kind: 'open' } | { kind: 'history'; index: number };

export type OpenIntoOutcome = 'loaded' | 'cancelled' | 'focusedElsewhere' | 'refused' | 'openedInNew' | 'saveFailed';

export interface OpenIntoDeps {
  /** The unsaved-open prompt. Default: the dialog's store. */
  prompt?: (fileName: string, editorName: string) => Promise<UnsavedOpenChoice>;
  /** Run once the load is decided and just before it starts — a drop activates the panel it landed on. */
  beforeLoad?: () => void;
}

function basename(p: string): string {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return i < 0 ? p : p.slice(i + 1);
}

/** The tab holding `panelId` in this window's layout, if any. */
function tabOfPanel(ws: WorkspaceApi, panelId: string): string | undefined {
  return ws.layout?.tabs.find((tab) => collectPanels(tab.root).some((p) => p.id === panelId))?.id;
}

/**
 * Main's one-buffer and refusal decision for `absPath` (FR-011a, 041 FR-013). `undefined` without a bridge.
 *
 * 048 FR-129 — `ownerProjectId` names the project the editor will belong to when that is not the
 * layout's own (a sub-workspace window opening a project's file), so main judges the file against that
 * project's root rather than the sub-workspace's synthetic id.
 *
 * `ask` takes the answer without acting on it: on `focus` main raises nothing. A caller that only wants to
 * know (is it binary? which rows does a menu draw?) asks; only an open lets main raise the holder. A menu that
 * raised it switched the window to a background tab, which closes the menu (019 FR-008's AC8).
 */
export async function openDecisionFor(
  ws: WorkspaceApi,
  absPath: string,
  ownerProjectId?: string,
  options: { readonly ask?: boolean } = {},
): Promise<OpenDecision | undefined> {
  return window.throng?.editor?.openInto({
    absPath,
    ownerKind: 'project',
    ownerProjectId: ownerProjectId ?? ws.layout?.projectId,
    ...(options.ask === true ? { ask: true } : {}),
  });
}

/**
 * #719 — is `absPath` a file the editor refuses as BINARY (067 FR-117)? Asked by every menu that would offer
 * it an editor (File Explorer's Open In, the Link menu: 045 FR-170e), so none does.
 *
 * Two halves, one meaning: a binary preview provider claims its type (a PDF, an image, a spreadsheet — no
 * editor by 044 FR-073), or main's own open decision refuses it as binary by its bytes. The second is the
 * question every open already asks (`openDecisionFor`), so a menu and the open it would run cannot disagree.
 * No bridge, or a bridge that fails, reads as "not binary": a menu row the open then refuses is the old
 * behaviour, never a lost one.
 */
export async function editorRefusesAsBinary(
  ws: WorkspaceApi,
  absPath: string,
  registry: PreviewProviderRegistry,
  ownerProjectId?: string,
): Promise<boolean> {
  if (binaryProviderClaims(registry, absPath)) return true;
  if (window.throng?.editor?.openInto === undefined) return false;
  try {
    const decision = await openDecisionFor(ws, absPath, ownerProjectId, { ask: true });
    return decision?.action === 'refuse' && decision.reason === 'binary';
  } catch (error) {
    logCaught('open-into-panel: ask whether the editor refuses a file as binary', error);
    return false;
  }
}

/**
 * Open `absPath` into editor panel `panelId`, with the intent the caller names.
 *
 * With no live editor registered for the panel there is nothing to load into and nothing is done
 * (`cancelled`): a caller that can create an editor instead (the tree route) checks for one first.
 */
export async function openIntoEditorPanel(
  ws: WorkspaceApi,
  panelId: string,
  absPath: string,
  intent: OpenIntoIntent,
  deps: OpenIntoDeps = {},
): Promise<OpenIntoOutcome> {
  const decision = await openDecisionFor(ws, absPath);
  if (decision?.action === 'focus') {
    // A history entry naming the file this very panel holds is a move, not a focus: the load runs.
    if (!(intent.kind === 'history' && decision.panelId === panelId)) {
      focusPanelIfLocal(ws, decision.panelId);
      return 'focusedElsewhere';
    }
  }
  if (decision?.action === 'refuse') {
    // FR-106d — the one deliberate bypass: a history step onto a file that is no longer there still moves,
    // so the panel shows its could-not-read state and the user can step past it.
    if (!(intent.kind === 'history' && isMissingReason(decision.reason))) {
      publishRefusedOpen(refusedOpenOf(absPath, decision));
      return 'refused';
    }
  }
  return (await replaceInEditorPanel(ws, panelId, absPath, intent, deps)).outcome;
}

/**
 * The prompt-and-load half, for a caller that has ALREADY taken main's one-buffer decision (the tree route,
 * which must decide before it knows which panel the file lands in). Answers the outcome and the panel the
 * file is now in — the new one for `openedInNew`.
 */
export async function replaceInEditorPanel(
  ws: WorkspaceApi,
  panelId: string,
  absPath: string,
  intent: OpenIntoIntent,
  deps: OpenIntoDeps = {},
): Promise<{ outcome: OpenIntoOutcome; panelId: string }> {
  const actions: EditorActions | undefined = getEditorActions(panelId);
  if (!actions) return { outcome: 'cancelled', panelId };

  if (actions.isDirty()) {
    const editorName = getEditorState(panelId)?.displayName ?? 'This editor';
    const choice = await (deps.prompt ?? promptUnsavedOpen)(basename(absPath), editorName);
    if (choice === 'cancel') return { outcome: 'cancelled', panelId };
    if (choice === 'new') {
      const tabId = tabOfPanel(ws, panelId);
      if (!tabId) return { outcome: 'cancelled', panelId };
      // The new panel's first load is an ordinary one: its history starts with this file (FR-106a).
      // It belongs to whoever owned the panel it stands in for (048 FR-129): the same project in a
      // sub-workspace window, and the layout's project — as ever — in the main one.
      const owner = ws.layout?.tabs
        .flatMap((tab) => collectPanels(tab.root))
        .find((p) => p.id === panelId)?.originProjectId;
      return { outcome: 'openedInNew', panelId: createDedicatedEditor(ws, tabId, absPath, owner) };
    }
    // A moved-out editor cannot Save (050 FR-036): its "save" is Save As.
    if (choice === 'save' && !(await actions.saveForClose())) {
      return { outcome: 'saveFailed', panelId }; // a failed save must not be followed by the open
    }
  }

  // 054 FR-074 — the file is about to land in this panel; if a maximised panel hides it, restore first.
  ensurePanelVisible(panelId);
  deps.beforeLoad?.();
  if (intent.kind === 'history') {
    await actions.openFile(absPath, { navigation: { kind: 'history', index: intent.index, filePath: absPath } });
  } else {
    await actions.openFile(absPath);
  }
  return { outcome: 'loaded', panelId };
}

/**
 * Create the tab's dedicated editor Panel already pointed at `absPath` (FR-010).
 *
 * Returns the panel it made. 043 FR-038 needs that id: the match has to be selected in the editor the file
 * actually landed in, and this is the only code that knows which one that is.
 *
 * 048 FR-129 — `originProjectId` is the project the editor belongs to. Absent, it is the layout's own:
 * the main window's project, or — in a sub-workspace window — the sub-workspace, which 006 FR-036
 * forbids from holding a project's file. So a sub-workspace route opening a project's file passes that
 * project.
 */
export function createDedicatedEditor(
  ws: WorkspaceApi,
  tabId: string,
  absPath: string,
  originProjectId?: string,
): string {
  // 054 FR-074 — a new panel in a tab with something maximised would land hidden: restore the tab first,
  // so the user sees where the file went.
  restoreAll(tabId);
  const newId = ws.addPanel(tabId, originProjectId);
  ws.setPanelType(newId, 'editor', { filePath: absPath });
  window.throng?.panel?.notifyTyped?.(newId, 'editor', { filePath: absPath });
  ws.setActivePanel(tabId, newId);
  setLastActiveEditor(tabId, newId);
  return newId;
}

/** If the given panel is in this window's layout, activate it (local focus). Returns whether it was. */
export function focusPanelIfLocal(ws: WorkspaceApi, panelId: string): boolean {
  const layout = ws.layout;
  if (!layout) return false;
  for (const tab of layout.tabs) {
    if (collectPanels(tab.root).some((p) => p.id === panelId)) {
      // 054 FR-074 — focusing a panel a maximised one hides restores its tab first.
      if (isPanelHidden(tab.id, panelId)) restoreAll(tab.id);
      ws.setActiveTab(tab.id);
      ws.setActivePanel(tab.id, panelId);
      setLastActiveEditor(tab.id, panelId);
      return true;
    }
  }
  return false;
}
