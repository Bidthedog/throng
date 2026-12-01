/**
 * preview-ipc — the `throng:preview:*` bridge onto {@link PreviewService} (044 T064,
 * contracts/preview-ipc.md §1–§2).
 *
 * Two rules the whole surface keeps, both copied from `file-search-ipc.ts` for the same reasons:
 *
 * - **The window is `event.sender`, never the payload.** A viewer, a requester and a placing window
 *   are all named by the webContents that sent the message, so pushes only ever reach a window that
 *   asked for them — a renderer-supplied id would let one window aim a run's updates at another.
 *   Project isolation (Principle I) is NOT this rule's doing: a window names the panel it attaches,
 *   and it is `PreviewService.attach` that refuses an existing run whose project differs from the
 *   request's (`outside-project`).
 * - **Failures are returned, never thrown across the bridge** (the `EditorService` convention). Every
 *   payload is coerced rather than trusted, a malformed one never reaches the service, and a service
 *   that throws answers with the failure shape its channel already has.
 *
 * Electron is not imported: `ipcMain` and the window lookups are handed in, so the contract test drives
 * the real handlers on a fake `ipcMain` (T060).
 */
import { logCaught, logExpected, MAX_EMBED_REF_LENGTH, MAX_EMBEDS_PER_READ } from '@throng/core';
import type {
  PersistedHistory,
  PreviewAttachRequest,
  PreviewAttachResponse,
  PreviewFocusMessage,
  PreviewNavigateRequest,
  PreviewNavigateResponse,
  PreviewOpenChanged,
  PreviewOpenRequest,
  PreviewOpenResponse,
  PreviewPathChanged,
  PreviewPlaceMessage,
  PreviewRefreshResponse,
  PreviewUpdate,
  TaskToggleRequest,
  TaskToggleResponse,
} from '@throng/core';
import { broadcastToWindows, type BroadcastContents, type BroadcastTarget } from './broadcast.js';
import type { PreviewPush, PreviewService } from './preview-service.js';

export interface PreviewIpcEvent {
  sender: { id: number };
}

/** The subset of `ipcMain` this registers on. */
export interface PreviewIpcMain {
  handle(channel: string, listener: (event: PreviewIpcEvent, payload: unknown) => unknown): void;
  on(channel: string, listener: (event: PreviewIpcEvent, payload: unknown) => void): void;
}

export type PreviewIpcService = Pick<
  PreviewService,
  | 'open'
  | 'attach'
  | 'detach'
  | 'destroyed'
  | 'navigate'
  | 'refresh'
  | 'isOpen'
  | 'openPaths'
  | 'publishEditorTitle'
  | 'placeDeclined'
  | 'resolveWikiTargets'
  | 'readEmbeds'
>;

const OPEN_FAILED: PreviewOpenResponse = { kind: 'refused', reason: 'no-file' };
/** A request main cannot read names no previewable file: a verdict, so the renderer clears the panel. */
const ATTACH_MALFORMED: PreviewAttachResponse = { ok: false, reason: 'no-provider' };
/** An unexpected error is not a verdict: the renderer keeps the panel and offers Try again. */
const ATTACH_FAILED: PreviewAttachResponse = { ok: false, reason: 'failed' };

const text = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? value : null);
const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/**
 * 047 R8, contracts/preview-ipc-047.md §1 — `target` is entirely optional (absent behaves exactly as
 * 044); a malformed one is dropped rather than refusing the whole open, since `open` without it is
 * still a perfectly good request (FR-011's ordinary standalone placement).
 */
function asTarget(value: unknown): PreviewOpenRequest['target'] {
  const t = record(value);
  if (t.mode !== 'lastActive' && t.mode !== 'new') return undefined;
  const reusePanelId = text(t.reusePanelId);
  return { mode: t.mode, reusePanelId };
}

function asOpen(payload: unknown): PreviewOpenRequest | null {
  const p = record(payload);
  const absPath = text(p.absPath);
  const projectId = text(p.projectId);
  if (absPath === null || projectId === null) return null;
  const req: PreviewOpenRequest = { absPath, projectId, hasParentLocally: p.hasParentLocally === true };
  const requester = text(p.requesterPanelId);
  if (requester !== null) req.requesterPanelId = requester;
  const target = asTarget(p.target);
  if (target !== undefined) req.target = target;
  // 047 FR-081 — only a literal `true` counts; anything else is the ordinary open that takes the keyboard.
  if (p.keepFocus === true) req.keepFocus = true;
  // 073 FR-033b — the reader's answer to the unsaved-on-open prompt; anything else is no answer (the first request).
  if (p.unsavedChoice === 'save' || p.unsavedChoice === 'discard' || p.unsavedChoice === 'new') req.unsavedChoice = p.unsavedChoice;
  // 082 FR-184 — the place being left by a Last Active reuse; stored on the entry it leaves.
  if (p.leavingViewState !== undefined) req.leavingViewState = p.leavingViewState;
  return req;
}

/** Only the outer shape is checked; `parseHistory` is tolerant about everything inside it. */
function asHistory(value: unknown): PersistedHistory | undefined {
  const h = record(value);
  return h.v === 1 && Array.isArray(h.entries) ? (value as PersistedHistory) : undefined;
}

function asAttach(payload: unknown): PreviewAttachRequest | null {
  const p = record(payload);
  const panelId = text(p.panelId);
  const projectId = text(p.projectId);
  const filePath = text(p.filePath);
  if (panelId === null || projectId === null || filePath === null) return null;
  const req: PreviewAttachRequest = { panelId, projectId, filePath };
  const reservation = text(p.reservation);
  if (reservation !== null) req.reservation = reservation;
  const history = asHistory(p.history);
  if (history !== undefined) req.history = history;
  return req;
}

function asNavigate(payload: unknown): PreviewNavigateRequest | { invalid: string } {
  const p = record(payload);
  const target = record(p.target);
  const absPath = text(target.absPath);
  const panelId = text(p.panelId);
  const intent = record(p.intent);
  if (panelId === null || absPath === null) return { invalid: absPath ?? '' };
  let parsedIntent: PreviewNavigateRequest['intent'];
  if (intent.kind === 'link') parsedIntent = { kind: 'link' };
  else if (intent.kind === 'history' && Number.isInteger(intent.index)) {
    parsedIntent = { kind: 'history', index: intent.index as number };
  } else if (intent.kind === 'heading') parsedIntent = { kind: 'heading' };
  // 047 R8/R9 (contracts/preview-ipc-047.md §2) — `open` (Last Active reuse) and `drop` (a file
  // dropped on the panel): behave as `link` for history and parenting, so the service's generic
  // (non-heading, non-history) branch already handles them with no dispatch of its own needed.
  else if (intent.kind === 'open') parsedIntent = { kind: 'open' };
  else if (intent.kind === 'drop') parsedIntent = { kind: 'drop' };
  else return { invalid: absPath };
  const req: PreviewNavigateRequest = { panelId, target: { absPath }, intent: parsedIntent };
  const fragment = text(target.fragment);
  if (fragment !== null) req.target.fragment = fragment;
  if (p.leavingViewState !== undefined) req.leavingViewState = p.leavingViewState;
  // Where a jump landed means something for a heading only (FR-115); it reaches no other intent.
  if (parsedIntent.kind === 'heading' && p.arrivingViewState !== undefined) req.arrivingViewState = p.arrivingViewState;
  return req;
}

/**
 * 047 §3 — `{ path: string; rooted: boolean }[]`, capped at 500 by main's own service (never trimmed
 * here: a malformed ENTRY is dropped in place — `{path:'', rooted:false}` — rather than refusing the
 * whole call over one bad item in an otherwise good batch).
 */
function asWikiTargets(payload: unknown): { path: string; rooted: boolean }[] | null {
  const p = record(payload);
  if (!Array.isArray(p.targets)) return null;
  return p.targets.map((raw) => {
    const t = record(raw);
    return { path: typeof t.path === 'string' ? t.path : '', rooted: t.rooted === true };
  });
}

const navigateRefused = (target: string): PreviewNavigateResponse => ({
  kind: 'refused',
  notice: { kind: 'link-missing-file', target },
});

/** Run a fire-and-forget call; a throw is logged and dropped rather than raised into `ipcMain`. */
function quietly(channel: string, call: () => void): void {
  try {
    call();
  } catch (err) {
    console.error(`[preview-ipc] ${channel} failed:`, err);
  }
}

/** 054 — the task toggle behind `throng:preview:toggleTask`; `TaskToggleService` satisfies it. */
export interface PreviewTaskToggle {
  toggle(req: TaskToggleRequest): Promise<TaskToggleResponse>;
}

const TOGGLE_MAX_LINE = 1_000_000;
const TOGGLE_MAX_ITEM_TEXT = 1024;
const TOGGLE_MALFORMED: TaskToggleResponse = { ok: false, reason: 'io' };

/** contracts/preview-ipc-054.md — anything outside the shape is refused before the service sees it. */
function asTaskToggle(payload: unknown): TaskToggleRequest | null {
  const p = record(payload);
  const panelId = text(p.panelId);
  const filePath = text(p.filePath);
  const { line, expectChecked, itemText } = p;
  if (panelId === null || filePath === null) return null;
  if (typeof line !== 'number' || !Number.isInteger(line) || line < 0 || line > TOGGLE_MAX_LINE) return null;
  if (typeof expectChecked !== 'boolean') return null;
  if (typeof itemText !== 'string' || itemText.length > TOGGLE_MAX_ITEM_TEXT) return null;
  const req: TaskToggleRequest = { panelId, filePath, line, expectChecked, itemText };
  if (p.occurrence !== undefined) {
    const o = record(p.occurrence);
    const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= TOGGLE_MAX_LINE;
    if (!count(o.index) || !count(o.of) || o.index >= o.of) return null;
    req.occurrence = { index: o.index, of: o.of };
  }
  return req;
}

/** 073 — the CSV Preview Editor's channels; `CsvGridService` satisfies it (contracts/preview-ipc-073.md). */
export interface PreviewGridIpc {
  edit(req: { panelId: string; filePath: string; operation: unknown }): Promise<unknown>;
  undo(panelId: string): { ok: boolean };
  redo(panelId: string): { ok: boolean };
  save(panelId: string, absPath?: string): Promise<unknown>;
}

/** 073 R7, 074 R4 — a binary provider's source bytes, or with `asset` that asset of the run, through the protocol handler. */
export type PreviewReadSource = (
  panelId: string,
  asset?: string,
) => Promise<{ ok: true; bytes: Uint8Array; mime: string } | { ok: false; status: number }>;

const GRID_UNAVAILABLE = { ok: false, reason: 'unavailable' } as const;

function panelIdOf(payload: unknown): string | null {
  const p = record(payload);
  return typeof p.panelId === 'string' && p.panelId.length > 0 ? p.panelId : null;
}

export function registerPreviewIpc(
  ipc: PreviewIpcMain,
  service: PreviewIpcService,
  taskToggle?: PreviewTaskToggle,
  extras: { grid?: PreviewGridIpc; readSource?: PreviewReadSource } = {},
): void {
  const { grid, readSource } = extras;
  // 073 — grid edits, undo, redo and save. The operation's shape is validated by the service (core's
  // `validateGridOperation`); a throw is an answer, never a rejection across the bridge.
  ipc.handle('throng:preview:gridEdit', async (_event, payload) => {
    const p = record(payload);
    const panelId = panelIdOf(payload);
    if (grid === undefined || panelId === null || typeof p.filePath !== 'string') return GRID_UNAVAILABLE;
    try {
      return await grid.edit({
        panelId,
        filePath: p.filePath,
        operation: p.operation,
        ...(typeof p.textFingerprint === 'string' ? { textFingerprint: p.textFingerprint } : {}),
      });
    } catch (error) {
      logCaught('preview-ipc: gridEdit', error);
      return GRID_UNAVAILABLE;
    }
  });
  for (const step of ['undo', 'redo'] as const) {
    ipc.handle(step === 'undo' ? 'throng:preview:gridUndo' : 'throng:preview:gridRedo', (_event, payload) => {
      const panelId = panelIdOf(payload);
      if (grid === undefined || panelId === null) return { ok: false };
      try {
        return grid[step](panelId);
      } catch (error) {
        logCaught(`preview-ipc: grid ${step}`, error);
        return { ok: false };
      }
    });
  }
  ipc.handle('throng:preview:gridSave', async (_event, payload) => {
    const panelId = panelIdOf(payload);
    if (grid === undefined || panelId === null) return { ok: false, reason: 'io', error: 'No preview to save.' };
    try {
      // FR-035a — Save As: an optional absolute path the renderer's own dialog chose; main's save path confines it.
      const target = record(payload).absPath;
      return await grid.save(panelId, typeof target === 'string' && target.length > 0 ? target : undefined);
    } catch (error) {
      logCaught('preview-ipc: gridSave', error);
      return { ok: false, reason: 'io', error: error instanceof Error ? error.message : String(error) };
    }
  });
  ipc.handle('throng:preview:readSource', async (_event, payload) => {
    const panelId = panelIdOf(payload);
    const asset = record(payload).asset;
    if (readSource === undefined || panelId === null) return { ok: false, status: 404 };
    if (asset !== undefined && (typeof asset !== 'string' || asset.length === 0 || asset.length > 4096)) {
      return { ok: false, status: 404 };
    }
    try {
      return await (asset === undefined ? readSource(panelId) : readSource(panelId, asset));
    } catch (error) {
      logCaught('preview-ipc: readSource', error);
      return { ok: false, status: 404 };
    }
  });

  // 054 FR-022 – FR-029 — the one input in a preview that changes the source. A malformed request never
  // reaches the service, and a throw is an answer rather than a rejection across the bridge.
  ipc.handle('throng:preview:toggleTask', async (_event, payload) => {
    const req = asTaskToggle(payload);
    if (req === null || taskToggle === undefined) return TOGGLE_MALFORMED;
    try {
      return await taskToggle.toggle(req);
    } catch (err) {
      console.error('[preview-ipc] toggleTask failed:', err);
      return TOGGLE_MALFORMED;
    }
  });

  ipc.handle('throng:preview:open', async (event, payload) => {
    const req = asOpen(payload);
    if (req === null) return OPEN_FAILED;
    try {
      return await service.open(event.sender.id, req);
    } catch (error) {
      logCaught('preview-ipc: open', error);
      return OPEN_FAILED;
    }
  });

  ipc.handle('throng:preview:attach', async (event, payload) => {
    const req = asAttach(payload);
    if (req === null) return ATTACH_MALFORMED;
    try {
      return await service.attach(event.sender.id, req);
    } catch (err) {
      console.error('[preview-ipc] attach failed:', err);
      return ATTACH_FAILED;
    }
  });

  ipc.handle('throng:preview:navigate', async (event, payload) => {
    const req = asNavigate(payload);
    if ('invalid' in req) return navigateRefused(req.invalid);
    try {
      return await service.navigate(event.sender.id, req);
    } catch (err) {
      console.error('[preview-ipc] navigate failed:', err);
      // Refused, so the preview's position does not move and no file is created (FR-090e, FR-106c) — in
      // the vocabulary of the intent: Back or Forward is not a broken link (adversarial review hardening).
      if (req.intent.kind === 'history') {
        return {
          kind: 'refused',
          notice: { kind: 'history-refused', target: req.target.absPath, reason: 'unavailable' },
        } satisfies PreviewNavigateResponse;
      }
      return navigateRefused(req.target.absPath);
    }
  });

  ipc.handle('throng:preview:refresh', async (_event, payload) => {
    const panelId = text(record(payload).panelId);
    const none: PreviewRefreshResponse = { update: null };
    if (panelId === null) return none;
    try {
      return await service.refresh(panelId);
    } catch (error) {
      logCaught('preview-ipc: refresh', error);
      return none;
    }
  });

  ipc.handle('throng:preview:isOpen', (_event, payload) => {
    const absPath = text(record(payload).absPath);
    if (absPath === null) return false;
    try {
      return service.isOpen(absPath);
    } catch (error) {
      logCaught('preview-ipc: isOpen', error);
      return false;
    }
  });

  // §1 (amended, US1 review) — the compare-form paths with a run, a new window's open-set seed. No
  // payload. A failure is an empty seed, never a throw: the window's broadcasts still carry it forward.
  ipc.handle('throng:preview:openPaths', () => {
    try {
      return service.openPaths();
    } catch (error) {
      logCaught('preview-ipc: openPaths', error);
      return [];
    }
  });

  // 047 §3 — which wiki targets name a real file. `panelId` says WHICH run's project and document
  // folder to resolve from; a malformed payload (no `panelId`, no `targets` array) answers every
  // target `null` rather than refusing the call outright — a batched, best-effort lookup, not a verdict.
  ipc.handle('throng:preview:resolveWikiTargets', async (_event, payload) => {
    const panelId = text(record(payload).panelId);
    const targets = asWikiTargets(payload);
    if (panelId === null || targets === null) return { resolved: [] };
    try {
      return await service.resolveWikiTargets(panelId, targets);
    } catch (error) {
      logCaught('preview-ipc: resolveWikiTargets', error);
      return { resolved: targets.map(() => null) };
    }
  });

  // 054 — the text of the Mermaid files a preview embeds. A malformed payload reads nothing; each reference
  // is a string of at most MAX_EMBED_REF_LENGTH, at most MAX_EMBEDS_PER_READ of them (the rest are dropped).
  // 068 FR-013 — a reference may carry its spelling flag (`wikiEmbedRef`); it is forwarded untouched and
  // `PreviewService.readOneEmbed` reads it.
  ipc.handle('throng:preview:readEmbeds', async (_event, payload) => {
    const panelId = text(record(payload).panelId);
    const raw = record(payload).refs;
    if (panelId === null || !Array.isArray(raw)) return { results: [] };
    const refs = raw
      .slice(0, MAX_EMBEDS_PER_READ)
      .filter((r): r is string => typeof r === 'string' && r.length > 0 && r.length <= MAX_EMBED_REF_LENGTH);
    try {
      return await service.readEmbeds(panelId, refs);
    } catch (error) {
      logCaught('preview-ipc: readEmbeds', error);
      return { results: [] };
    }
  });

  ipc.on('throng:preview:detach', (event, payload) => {
    const panelId = text(record(payload).panelId);
    if (panelId !== null) quietly('detach', () => service.detach(event.sender.id, panelId));
  });

  ipc.on('throng:preview:destroyed', (_event, payload) => {
    const panelId = text(record(payload).panelId);
    if (panelId !== null) quietly('destroyed', () => service.destroyed(panelId));
  });

  ipc.on('throng:preview:publishEditorTitle', (_event, payload) => {
    const p = record(payload);
    const panelId = text(p.panelId);
    const title = typeof p.title === 'string' ? p.title : null;
    if (panelId !== null && title !== null) {
      quietly('publishEditorTitle', () => service.publishEditorTitle(panelId, title));
    }
  });

  ipc.on('throng:preview:placeDeclined', (_event, payload) => {
    const requestId = text(record(payload).requestId);
    if (requestId !== null) quietly('placeDeclined', () => service.placeDeclined(requestId));
  });
}

/** The window lookups the push needs. `main.ts` passes `webContents.fromId` and `getAllWindows`. */
export interface PreviewPushWindows {
  fromId(webContentsId: number): BroadcastContents | null | undefined;
  all(): readonly BroadcastTarget[];
}

/** §2 — `update`, `focus` and `place` to ONE window; `openChanged` and `pathChanged` to every window. */
export function createPreviewPush(windows: PreviewPushWindows): PreviewPush {
  /** Whether it was delivered — `place` needs to know (§2; a dead window is a decline). */
  const toOne = (webContentsId: number, channel: string, payload: unknown): boolean => {
    try {
      const target = windows.fromId(webContentsId);
      // A window can close between a run's viewer set being read and the send reaching it.
      if (!target || target.isDestroyed()) return false;
      target.send(channel, payload);
      return true;
    } catch (error) {
      // Destroyed between the guard and the send — the same race `broadcastToWindows` absorbs.
      logExpected('preview-ipc: send to one window', 'a window destroyed between the guard and the send is a decline', error);
      return false;
    }
  };
  return {
    update: (id, update: PreviewUpdate) => void toOne(id, 'throng:preview:update', update),
    broadcastOpenChanged: (payload: PreviewOpenChanged) =>
      broadcastToWindows(windows.all(), 'throng:preview:openChanged', payload),
    broadcastPathChanged: (payload: PreviewPathChanged) =>
      broadcastToWindows(windows.all(), 'throng:preview:pathChanged', payload),
    sendFocus: (id, payload: PreviewFocusMessage) => void toOne(id, 'throng:preview:focus', payload),
    sendPlace: (id, payload: PreviewPlaceMessage) => toOne(id, 'throng:preview:place', payload),
  };
}
