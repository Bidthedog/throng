/**
 * Editor IPC (006, contracts/editor-bridge.md). Registers the `throng:editor:*`
 * ipcMain channels backing the sandboxed renderer's `editor.*` preload bridge —
 * a peer of `files.*`, NOT daemon RPC. Thin adapters over the {@link
 * EditorCoordinator}; the renderer never touches the filesystem or the lock.
 */
import { ipcMain, type IpcMainInvokeEvent, type IpcMainEvent } from 'electron';
import { isCodePageId, isEncodingId, logExpected, type FoldState, type SaveAllScope, type SerialisedHistory } from '@throng/core';
import { senderWebContentsId } from './broadcast.js';
import { parseFormat } from './editor-recovery.js';
import type { EditorCoordinator, DocMeta } from './editor-coordinator.js';
import { editorLoadHistoryFields } from './navigation-history-ipc.js';

/** A project, as MAIN knows it — from the daemon, not from a renderer's say-so. */
export interface OwnedProject {
  id: string;
  rootFolder: string;
}

/**
 * The projects, resolved in MAIN (018 / US9).
 *
 * The confinement rule is parameterised by two facts: which roots exist, and which one this document
 * belongs to. If the RENDERER supplies those facts, then the renderer is choosing the rule it is about
 * to be judged by — it can hand over an empty root list (making "outside every project" vacuously true
 * of every path on the disk) or name any owner root it likes. The check would then be a formality
 * performed on the defendant's own evidence.
 *
 * It is also not merely a theoretical hole. The renderer's project list is EMPTY until its async load
 * resolves, so a panel restoring at startup would, entirely honestly, submit `allProjectRoots: []` —
 * and a sub-workspace editor holding a path inside a project would sail through the very check this
 * story added to stop it.
 *
 * So main asks the daemon. The renderer still says WHICH document and WHICH file; it no longer says
 * what the rules are.
 */
export interface EditorIpcDeps {
  listProjects: () => Promise<readonly OwnedProject[]>;
  /**
   * 047 R3, contracts/preview-ipc-047.md §5 — resolves a PREVIEW panel to its fold key.
   * `PreviewService.foldKeyFor` satisfies it. Optional: a suite that never names a preview panelId
   * omits it, and a panelId this cannot resolve either falls through to `coordinator.foldKeyForPanel`.
   */
  previewFold?: { foldKeyFor(panelId: string): string | undefined };
}

function windowIdOf(event: IpcMainInvokeEvent | IpcMainEvent): string {
  return String(senderWebContentsId(event.sender) ?? 0);
}

/**
 * 047 R3, contracts/preview-ipc-047.md §5 — `panelId` names an editor OR a preview; try the
 * coordinator's registry first (an editor panel, or a document an editor holds), then the injected
 * preview lookup. `undefined` when neither knows the id.
 */
function resolveFoldKey(
  coordinator: EditorCoordinator,
  previewFold: EditorIpcDeps['previewFold'],
  panelId: string,
): string | undefined {
  return coordinator.foldKeyForPanel(panelId) ?? previewFold?.foldKeyFor(panelId);
}

/**
 * 047 contracts/preview-ipc-047.md §5 — `FoldState` is validated in MAIN: `base` one of two values,
 * `flipped` an array of at most 2,000 strings of at most 256 characters each. Anything else is
 * dropped rather than stored, so a compromised or stale renderer cannot grow the map without bound.
 */
function asFoldState(value: unknown): FoldState | null {
  const v = value as { base?: unknown; flipped?: unknown } | null;
  if (!v || (v.base !== 'expanded' && v.base !== 'collapsed')) return null;
  if (!Array.isArray(v.flipped) || v.flipped.length > 2000) return null;
  const flipped: string[] = [];
  for (const slug of v.flipped) {
    if (typeof slug !== 'string' || slug.length > 256) return null;
    flipped.push(slug);
  }
  return { base: v.base, flipped };
}

/** Build a DocMeta from a renderer payload, stamping the sender's window id. */
function toMeta(event: IpcMainInvokeEvent | IpcMainEvent, raw: Record<string, unknown>): DocMeta {
  return {
    panelId: String(raw.panelId),
    windowId: windowIdOf(event),
    ownerKind: raw.ownerKind === 'subworkspace' ? 'subworkspace' : 'project',
    ownerProjectId: typeof raw.ownerProjectId === 'string' ? raw.ownerProjectId : undefined,
    ownerRoot: typeof raw.ownerRoot === 'string' ? raw.ownerRoot : null,
    allProjectRoots: Array.isArray(raw.allProjectRoots)
      ? raw.allProjectRoots.filter((r): r is string => typeof r === 'string')
      : [],
    tabId: typeof raw.tabId === 'string' ? raw.tabId : null,
    absPath: typeof raw.absPath === 'string' ? raw.absPath : null,
    // 059: validated, no longer hard-coded. Only a document main has not read takes these as its start.
    encoding: isEncodingId(raw.encoding) ? raw.encoding : 'utf8',
    hasBom: raw.hasBom === true && !isCodePageId(raw.encoding),
    lineEnding: raw.lineEnding === 'crlf' ? 'crlf' : raw.lineEnding === 'cr' ? 'cr' : 'lf',
    encodingChosen: raw.encodingChosen === true,
  };
}

/** A save's optional new location and owner, from a renderer payload — one parse for Save and Save with Encoding. */
function saveLocation(raw: Record<string, unknown>) {
  return {
    absPath: typeof raw.absPath === 'string' ? raw.absPath : undefined,
    ownerKind: raw.ownerKind === 'subworkspace' ? 'subworkspace' : raw.ownerKind === 'project' ? 'project' : undefined,
    ownerRoot: typeof raw.ownerRoot === 'string' ? raw.ownerRoot : raw.ownerRoot === null ? null : undefined,
    allProjectRoots: Array.isArray(raw.allProjectRoots)
      ? raw.allProjectRoots.filter((r): r is string => typeof r === 'string')
      : undefined,
  } as const;
}

export function registerEditorIpc(coordinator: EditorCoordinator, deps: EditorIpcDeps): void {
  /**
   * Replace the renderer's claimed roots with MAIN's own.
   *
   * `ownerRoot` is DERIVED from the owning project's id rather than taken on trust, so a renderer
   * cannot widen its own confinement by naming a root it does not own. If the daemon cannot be asked,
   * we fail CLOSED: an unknown project list cannot prove a file is in scope, and a check that gives up
   * and says yes is not a check.
   */
  const authoritative = async (meta: DocMeta): Promise<DocMeta | null> => {
    let projects: readonly OwnedProject[];
    try {
      projects = await deps.listProjects();
    } catch (error) {
      logExpected('editor-ipc: list projects for confinement', 'the daemon is unreachable; the supervisor reports the disconnect and this request fails closed', error);
      return null;
    }
    const ownerRoot =
      meta.ownerKind === 'project' && meta.ownerProjectId !== undefined
        ? (projects.find((p) => p.id === meta.ownerProjectId)?.rootFolder ?? null)
        : null;
    return { ...meta, ownerRoot, allProjectRoots: projects.map((p) => p.rootFolder) };
  };

  ipcMain.handle('throng:editor:load', async (event, raw: Record<string, unknown>) => {
    const claimed = toMeta(event, raw);
    if (!claimed.absPath) return { ok: false, reason: 'io', error: 'No path to load.' };
    const meta = await authoritative(claimed);
    if (!meta) {
      return { ok: false, reason: 'io', error: 'The project list is unavailable, so this file cannot be opened.' };
    }
    // 044 US7 — the Back/Forward intent, and the layout's `config.history` a restoring load carries so it
    // is adopted before anything records (contracts/navigation-history.md §3, §6). Malformed → dropped.
    const { navigation, history } = editorLoadHistoryFields(raw);
    return coordinator.load({
      panelId: meta.panelId,
      windowId: meta.windowId,
      ownerKind: meta.ownerKind,
      ownerProjectId: meta.ownerProjectId,
      ownerRoot: meta.ownerRoot,
      allProjectRoots: meta.allProjectRoots,
      tabId: meta.tabId,
      absPath: meta.absPath!,
      ...(navigation ? { navigation } : {}),
      ...(history ? { history } : {}),
    });
  });

  /**
   * Decide whether a dropped path may be opened here (018 / US9, FR-057…FR-066).
   *
   * THE DECISION IS MADE IN MAIN. The renderer supplies the path the operating system gave it; it does
   * not supply the verdict. Main resolves the symlinks and applies the SAME confinement rule the save
   * path applies — so a file that could not be saved is never opened, and the user never types into a
   * buffer that has nowhere to go (SC-012).
   *
   * It resolves ONE path. A drop carries n files, and that loop lives in the renderer, so that a folder
   * among them is refused individually rather than failing the whole drop (FR-065).
   */
  ipcMain.handle('throng:editor:resolveDrop', async (event, raw: Record<string, unknown>) => {
    const claimed = toMeta(event, raw);
    if (!claimed.absPath) return { ok: false, reason: 'io', error: 'No path to open.' };
    const meta = await authoritative(claimed);
    if (!meta) {
      return { ok: false, reason: 'not-found', error: 'The project list is unavailable, so this file cannot be opened.' };
    }
    return coordinator.resolveDrop({
      absPath: meta.absPath!,
      ownerKind: meta.ownerKind,
      ownerRoot: meta.ownerRoot,
      allProjectRoots: meta.allProjectRoots,
    });
  });

  ipcMain.on('throng:editor:register', (event, raw: Record<string, unknown>) => {
    const text = typeof raw.text === 'string' ? raw.text : '';
    // `unloadable` says this panel adopted a path it could NOT read (027 / #161). Recorded on the
    // document so a later remount — which never re-attempts the load — still knows.
    // 050 FR-035 — `movedOut`: a panel restored with `config.movedOut`, registered detached.
    coordinator.register(toMeta(event, raw), text, {
      unloadable: raw.unloadable === true,
      movedOut: raw.movedOut === true,
      // 052 T024 — `replaced`: a panel restored with `config.replaced`, registered detached, Save refused.
      replaced: raw.replaced === true,
    });
  });

  /**
   * A view dispatches an edit it has ALREADY shown its user (016, FR-028f).
   *
   * The metadata rides along because it is mutable — projects come and go, a Save-As
   * re-points the file — and the authority's owner must not act on a stale copy of it.
   * It replaces 006's `notifyDirty`, which pushed the WHOLE DOCUMENT on every keystroke.
   */
  ipcMain.on('throng:editor:dispatch', (event, raw: Record<string, unknown>) => {
    if (typeof raw.panelId !== 'string' || typeof raw.viewId !== 'string') return;
    if (typeof raw.baseVersion !== 'number') return;
    coordinator.dispatchChange(toMeta(event, raw), {
      documentId: raw.panelId,
      viewId: raw.viewId,
      changes: raw.changes,
      baseVersion: raw.baseVersion,
      selectionBefore: raw.selectionBefore ?? null,
      mergeClass:
        raw.mergeClass === 'type' || raw.mergeClass === 'delete' ? raw.mergeClass : null,
      // 059 FR-061 — Insert Line Break names the ending its break takes.
      ...(raw.insertedLineEnding === 'lf' || raw.insertedLineEnding === 'cr' || raw.insertedLineEnding === 'crlf'
        ? { insertedLineEnding: raw.insertedLineEnding }
        : {}),
    });
  });

  // Undo/redo are performed by the AUTHORITY, not the view: the stack belongs to the
  // document, so an Undo pressed in one mirrored view must revert an edit made in the
  // other (FR-026c). A view-local history could never do that.
  ipcMain.on('throng:editor:undo', (_event, raw: Record<string, unknown>) => {
    if (typeof raw.panelId !== 'string' || typeof raw.viewId !== 'string') return;
    coordinator.undo(raw.panelId, raw.viewId);
  });

  ipcMain.on('throng:editor:redo', (_event, raw: Record<string, unknown>) => {
    if (typeof raw.panelId !== 'string' || typeof raw.viewId !== 'string') return;
    coordinator.redo(raw.panelId, raw.viewId);
  });

  // 024 US1 (FR-001a): wrap belongs to the DOCUMENT, so the renderer asks the coordinator to set it
  // and the coordinator tells every Panel showing that document, in every window.
  ipcMain.on('throng:editor:setWordWrap', (_event, req: unknown) => {
    const r = req as { panelId?: unknown; on?: unknown } | null;
    if (!r || typeof r.panelId !== 'string' || typeof r.on !== 'boolean') return;
    coordinator.setWordWrap(r.panelId, r.on);
  });
  // 082 FR-102: the language override is DOCUMENT state too; the other windows' views hear it from here.
  ipcMain.on('throng:editor:setLanguage', (event, req: unknown) => {
    const r = req as { panelId?: unknown; languageId?: unknown } | null;
    if (!r || typeof r.panelId !== 'string') return;
    if (r.languageId !== null && typeof r.languageId !== 'string') return;
    coordinator.setLanguage(r.panelId, r.languageId, event.sender.id);
  });
  ipcMain.handle('throng:editor:wordWrap',(_event, req: unknown) => {
    const r = req as { panelId?: unknown; seedDefault?: unknown } | null;
    if (!r || typeof r.panelId !== 'string') return true;
    return coordinator.wordWrapFor(r.panelId, r.seedDefault !== false);
  });

  // 047 R3, contracts/preview-ipc-047.md §5 — fold state, beside word wrap: `panelId` names an editor
  // OR a preview; main resolves it to a key and never trusts the renderer's own idea of one.
  ipcMain.on('throng:editor:setFoldState', (event, raw: Record<string, unknown>) => {
    const panelId = typeof raw.panelId === 'string' ? raw.panelId : null;
    if (panelId === null) return;
    const state = asFoldState(raw.state);
    if (state === null) {
      console.error(`[editor-ipc] setFoldState: invalid state for ${panelId}`);
      return;
    }
    const key = resolveFoldKey(coordinator, deps.previewFold, panelId);
    if (key === undefined) return;
    coordinator.setFoldState(key, state, senderWebContentsId(event.sender) ?? -1);
  });
  ipcMain.handle('throng:editor:foldState', (_event, raw: Record<string, unknown>) => {
    const panelId = typeof raw.panelId === 'string' ? raw.panelId : null;
    const seed = raw.seed === 'collapsed' ? 'collapsed' : 'expanded';
    const key = panelId === null ? undefined : resolveFoldKey(coordinator, deps.previewFold, panelId);
    // An unresolvable panelId answers a plain seeded value without ever touching the map — never a
    // stray entry under a key nothing can name again.
    if (key === undefined) return { base: seed, flipped: [] } satisfies FoldState;
    return coordinator.foldStateFor(key, seed);
  });
  ipcMain.handle('throng:editor:revert', (_event, panelId: unknown) =>
    typeof panelId === 'string' ? coordinator.revert(panelId) : false,
  );

  /**
   * Re-read the document's path on demand (027 / #161, FR-013) — `Reload from disk`.
   *
   * Distinct from `revert` above, which restores throng's CACHED belief about the file and refuses
   * when there is nothing cached. This one reads the disk, which is the only thing that can rescue
   * a stranded editor.
   */
  ipcMain.handle('throng:editor:reload', (_event, panelId: unknown) =>
    typeof panelId === 'string'
      ? coordinator.reload(panelId)
      : { ok: false, reason: 'io', error: 'No such open document.' },
  );

  /**
   * A view mounted onto an already-open document: check its path still reads (027 / #161).
   *
   * Fire-and-forget from the renderer — nothing waits on it, because the answer arrives as the
   * ordinary sync broadcast every view of that document is already listening to.
   */
  ipcMain.on('throng:editor:verifyPath', (_event, panelId: unknown) => {
    if (typeof panelId === 'string') void coordinator.verifyPath(panelId);
  });

  /**
   * 052 FR-012 — Discard on a replaced document: its buffer goes, and the panel shows the file now at its
   * path (linked to that file's editor, or read itself when none holds it). contracts/editor-replace.md.
   */
  ipcMain.handle('throng:editor:discardReplaced', (_event, panelId: unknown) =>
    typeof panelId === 'string'
      ? coordinator.discardReplaced(panelId)
      : { ok: false, error: 'No such open document.' },
  );

  /**
   * 052 R7 "Persisted" — a panel restored with `config.linkedTo` re-links to its owner's document. `null`
   * means the owner is not open: the renderer drops the link and loads `filePath` itself.
   */
  ipcMain.handle('throng:editor:link', (event, raw: unknown) => {
    const req = raw as { panelId?: unknown; ownerId?: unknown; tabId?: unknown } | null;
    if (typeof req?.panelId !== 'string' || typeof req.ownerId !== 'string') return null;
    // R7b — the linked panel's own window, stamped here like every DocMeta, so a hand-over raises it.
    return coordinator.link(req.panelId, req.ownerId, {
      windowId: windowIdOf(event),
      tabId: typeof req.tabId === 'string' ? req.tabId : null,
    });
  });

  ipcMain.handle('throng:editor:resync', (_event, panelId: unknown) =>
    typeof panelId === 'string' ? coordinator.resync(panelId) : null,
  );

  // Crash-recovered content goes into the AUTHORITY, not into the view that found it (FR-102) —
  // and so does its undo history, so the past the user is restored to is the one they had when the
  // app died, not an empty one (FR-027a).
  ipcMain.handle('throng:editor:restoreRecovered', (_event, raw: Record<string, unknown>) => {
    if (typeof raw.panelId !== 'string' || typeof raw.text !== 'string') return;
    coordinator.restoreRecovered(
      raw.panelId,
      raw.text,
      (raw.history as SerialisedHistory | undefined) ?? undefined,
      parseFormat(raw.format),
    );
  });

  // 059 FR-024 — read the file again in a chosen encoding. The renderer asked about unsaved work first.
  ipcMain.handle('throng:editor:reopenWithEncoding', (_event, raw: Record<string, unknown> | null) => {
    if (typeof raw?.panelId !== 'string' || !isEncodingId(raw.encoding)) {
      return { ok: false, reason: 'io', error: 'No such open document.' };
    }
    return coordinator.reopenWithEncoding(raw.panelId, raw.encoding);
  });

  // 059 FR-068 — the user dismissed the document's read notice; every view of it loses the notice.
  ipcMain.handle('throng:editor:dismissReadNotice', (_event, raw: Record<string, unknown> | null) => {
    if (typeof raw?.panelId === 'string') coordinator.dismissReadNotice(raw.panelId);
  });

  // 059 FR-055 — Change Encoding: dirty, one undo step, nothing written until a save.
  ipcMain.handle('throng:editor:changeEncoding', (_event, raw: Record<string, unknown> | null) => {
    if (typeof raw?.panelId !== 'string' || !isEncodingId(raw.encoding)) return { ok: true, changed: false };
    return coordinator.changeEncoding(raw.panelId, raw.encoding, raw.hasBom === true);
  });

  // 059 FR-035, FR-057 — Convert to LF / CR / CRLF: one undoable step, on the canonical stream.
  ipcMain.handle('throng:editor:convertLineEndings', (_event, raw: Record<string, unknown> | null) => {
    if (typeof raw?.panelId !== 'string' || !(raw.target === 'lf' || raw.target === 'cr' || raw.target === 'crlf')) {
      return { ok: true, changed: false };
    }
    return coordinator.convertLineEndings(raw.panelId, raw.target);
  });

  ipcMain.handle('throng:editor:save', (_event, raw: Record<string, unknown>) =>
    coordinator.save({ panelId: String(raw.panelId), ...saveLocation(raw) }),
  );

  ipcMain.handle('throng:editor:saveAll', (_event, raw: Record<string, unknown>) => {
    const scope: SaveAllScope =
      raw.scope === 'tab' || raw.scope === 'all' ? raw.scope : 'project';
    return coordinator.saveAll(scope, {
      activeTabId: typeof raw.activeTabId === 'string' ? raw.activeTabId : null,
      activeProjectId: typeof raw.activeProjectId === 'string' ? raw.activeProjectId : null,
    });
  });

  ipcMain.handle('throng:editor:openInto', async (event, raw: Record<string, unknown>) => {
    const absPath = String(raw.absPath);
    /*
     * 041 FR-013 — the ownership context comes from `authoritative`, NOT from the renderer.
     *
     * The first draft of this took `ownerRoot` and `allProjectRoots` off the payload, which is
     * exactly what the comment on `authoritative` above exists to forbid: a renderer supplying the
     * roots is choosing the rule it is about to be judged by, and can hand over an empty list to make
     * "outside every project" vacuously false. 018 US9 settled that, and this must not reopen it —
     * the refusal check runs the same confinement rule as `load`, so it needs the same authority.
     *
     * Fails CLOSED in the same direction `load` does: if the project list is unavailable we decline
     * to REFUSE rather than declining to open. A refusal invented from an unknown root list would
     * stop a user opening a file that is perfectly in scope, which is worse than the panel that
     * FR-013 is removing.
     */
    const meta = await authoritative(toMeta(event, { ...raw, absPath }));
    const decision = await coordinator.openInto(
      absPath,
      meta
        ? {
            ownerKind: meta.ownerKind,
            ownerRoot: meta.ownerRoot,
            allProjectRoots: meta.allProjectRoots,
          }
        : undefined,
    );
    // An `ask` (a menu deciding its rows, #719) gets the answer and raises nothing: raising the holder switched
    // the window to a background tab and closed the menu that asked (019 FR-008's AC8).
    if (decision.action === 'focus' && raw.ask !== true) coordinator.focusExisting(decision.windowId, decision.panelId);
    return decision;
  });

  ipcMain.handle('throng:editor:isOpen', (_event, absPath: unknown) =>
    coordinator.isOpen(String(absPath)),
  );

  ipcMain.handle('throng:editor:getContent', (_event, panelId: unknown) =>
    coordinator.getContent(String(panelId)),
  );

  ipcMain.handle('throng:editor:list', () => coordinator.list());

  ipcMain.handle('throng:editor:recover', () => coordinator.recover());

  // One panel's snapshot. A view has no business holding the deleted text of documents it is not
  // showing (016, FR-027b).
  ipcMain.handle('throng:editor:recoverOne', (_event, panelId: unknown) =>
    typeof panelId === 'string' ? coordinator.recoverOne(panelId) : null,
  );

  ipcMain.handle('throng:editor:subWsFiles', () => coordinator.openSubWorkspaceEditorFiles());

  ipcMain.on('throng:editor:destroy', (_event, panelId: unknown) => {
    if (typeof panelId === 'string') coordinator.destroy(panelId);
  });
}
