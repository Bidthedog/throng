/**
 * A preview panel mounted the way a window mounts one, with the SHIPPED Markdown view (044 US6).
 *
 * `preview-panel-mount.test.ts` proves the chrome names no provider by mounting a test provider. The
 * link, notice and menu tests need the opposite: the real Markdown body — its pipeline, its sanitiser
 * hooks, its gestures — inside the real `PanelPlaceholder`, under the same providers, with main's
 * preview bridge replaced by a recording fake. `PreviewCommands` is mounted beside it, because
 * `preview.followLink` is dispatched there (FR-096c).
 */
import { act, render, waitFor } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { expect, vi } from 'vitest';
import {
  PREVIEW_KIND,
  SHIPPED_PREVIEW_PROVIDERS,
  collectPanels,
  createDefaultLayout,
  splitEmbedRef,
  type Panel,
  type PreviewAttachRequest,
  type PreviewNavigateRequest,
  type PreviewNavigateResponse,
  type PreviewOpenChanged,
  type PreviewProviderRegistry,
  type PreviewUpdate,
  type WorkspaceLayout,
} from '@throng/core';
import { ConfigProvider } from '../../../src/renderer/config/config-store.js';
import { __resetPreviewOpenStore } from '../../../src/renderer/preview/preview-open-store.js';
import type { PreviewProviderView } from '../../../src/renderer/preview/provider-view.js';
import type { ThrongBridge } from '../../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../../src/renderer/state/workspace-client.js';
import { SubWorkspacesClient } from '../../../src/renderer/state/subworkspaces-client.js';
import { DocumentClient } from '../../../src/renderer/state/document-client.js';
import { FileOpUndoClient } from '../../../src/renderer/state/fileop-undo-client.js';
import { PanelNameClient } from '../../../src/renderer/state/panel-name-client.js';
import { ServicesProvider, type Services } from '../../../src/renderer/composition-root.js';
import { WorkspaceProvider, useWorkspace } from '../../../src/renderer/state/workspace-store.js';
import { ProjectsProvider } from '../../../src/renderer/state/projects-store.js';
import { NotificationProvider } from '../../../src/renderer/common/notification.js';
import { ContextMenuProvider } from '../../../src/renderer/context-menu-provider.js';
import { ConfirmProvider } from '../../../src/renderer/confirm-dialog.js';
import { PanelPlaceholder } from '../../../src/renderer/workspace/panel-placeholder.js';
import { PreviewProviderRegistryContext } from '../../../src/renderer/preview/provider-registry-context.js';
import { PREVIEW_PROVIDER_VIEWS } from '../../../src/renderer/preview/providers/index.js';
import { PreviewCommands } from '../../../src/renderer/preview/preview-commands.js';
import { setActivePane } from '../../../src/renderer/workspace/active-pane.js';
import { __resetPreviewStore } from '../../../src/renderer/preview/preview-store.js';
import { __resetPreviewRefreshes } from '../../../src/renderer/preview/refresh-preview.js';

export const PROJECT = 'proj-1';
export const ROOT = 'D:/proj';
export const README = `${ROOT}/README.md`;

/** The first import of markdown-it, DOMPurify and yaml through vite's transform is slow (see markdown-body.test.ts). */
export const COLD = { timeout: 10_000 };

/**
 * An update as main builds one. `navigationSeq` is on every real update (044 T177), and a test that
 * simulates a NAVIGATION — a link followed, a history step onto another file — raises it, exactly as main
 * does: a file that changes while it stands still is a re-point, and the body keeps the reader's place.
 */
export const previewUpdate = (over: Partial<PreviewUpdate> & { revision: number }): PreviewUpdate => ({
  panelId: 'p1',
  filePath: README,
  providerId: 'markdown',
  content: { kind: 'text', text: '# Readme\n' },
  dirty: false,
  parent: null,
  notice: null,
  navigationSeq: 0,
  ...over,
});

function fakeDaemon(restored?: WorkspaceLayout): ThrongBridge {
  const layout = restored ?? createDefaultLayout(PROJECT, { tab: 't1', panel: 'p1' });
  return {
    invoke<T>(method: string): Promise<T> {
      switch (method) {
        case 'workspace.load':
          return Promise.resolve({ layout, restored: true } as T);
        case 'workspace.save':
          return Promise.resolve({ ok: true } as T);
        case 'workspace.loadSubWorkspaces':
        case 'subworkspace.list':
          return Promise.resolve({ subWorkspaces: [] } as T);
        case 'projects.list':
          return Promise.resolve({
            projects: [{ id: PROJECT, name: 'proj', rootFolder: ROOT, createdAt: '', lastOpenedAt: '' }],
          } as T);
        case 'projects.categories.list':
          return Promise.resolve({ categories: [] } as T);
        default:
          return Promise.resolve({} as T);
      }
    },
  };
}

function servicesOver(bridge: ThrongBridge): Services {
  return {
    projects: new ProjectsClient(bridge),
    workspace: new WorkspaceClient(bridge),
    subWorkspaces: new SubWorkspacesClient(bridge),
    documents: new DocumentClient(bridge),
    fileOpUndo: new FileOpUndoClient(bridge),
    panelNames: new PanelNameClient(bridge),
  };
}

type Ws = ReturnType<typeof useWorkspace>;
const captured: { ws: Ws | null } = { ws: null };

/** Window-level components a test mounts beside the panel (a key dispatcher, say). */
let hostExtras: ReactElement[] = [];

function Host(): ReactElement | null {
  const ws = useWorkspace();
  captured.ws = ws;
  const tab = ws.layout?.tabs[0];
  if (!tab) return null;
  return createElement(
    'div',
    null,
    createElement(PreviewCommands),
    ...hostExtras,
    ...collectPanels(tab.root).map((p) => createElement(PanelPlaceholder, { key: p.id, panel: p, tabId: tab.id })),
  );
}

export interface MountedPreview {
  id: string;
  preview: {
    attach: ReturnType<typeof vi.fn>;
    navigate: ReturnType<typeof vi.fn<(req: PreviewNavigateRequest) => Promise<PreviewNavigateResponse>>>;
  } & Record<string, ReturnType<typeof vi.fn>>;
  /** `window.throng.linkUri.openExternal` — the one external route every link takes (constitution VI, *Every link acts the same*). */
  openExternal: ReturnType<typeof vi.fn>;
  /** `window.throng.openExternal` — the GENERAL channel (terminal, About); a preview must never use it. */
  generalOpenExternal: ReturnType<typeof vi.fn>;
  clipboardWrite: ReturnType<typeof vi.fn>;
  /**
   * 045 FR-169 – FR-171 — `window.throng.links`, the Link menu's menu-open resolution and its two OS
   * routes. Every method answers a safe default (`resolve`: not resolved; `follow`/`reveal`/`open`:
   * refused) unless a test replaces it — the same pattern `preview.navigate` already uses.
   */
  links: {
    resolve: ReturnType<typeof vi.fn>;
    follow: ReturnType<typeof vi.fn>;
    reveal: ReturnType<typeof vi.fn>;
    open: ReturnType<typeof vi.fn>;
  };
  push(update: PreviewUpdate): void;
  /** 050 — main's `throng:preview:pathChanged` broadcast, to every window. */
  pushPathChanged(evt: { panelId: string; filePath: string; movedOut?: boolean }): void;
  unmount(): void;
}

/**
 * 044 US3 — what a mount can vary beyond the document: the providers (a test provider, a binary one), the
 * settings `config.get` delivers, and which paths main reports open.
 */
export interface MountPreviewOptions {
  /** The registry and views the window holds. Default: the shipped ones (the Markdown provider). */
  providers?: { registry: PreviewProviderRegistry; views: Readonly<Record<string, PreviewProviderView>> };
  /** The provider id main's updates name. Default `markdown`. */
  providerId?: string;
  /** Settings delivered through `config.get`, parsed as a `settings.json` would be. */
  settings?: Record<string, unknown>;
  /** What main answers `openPaths` with. Default: nothing open. */
  openPaths?: string[];
  /** Window-level components mounted beside the panel, inside every provider — each with its own key. */
  extras?: ReactElement[];
  /** 044 US7 — an ancestor around the panels (a real `DndContext`, say), inside every provider. */
  wrap?: (children: ReactElement) => ReactElement;
  /** 044 T232 — fields main's attach answer carries beyond the text (a parent, a saved place). */
  attach?: Partial<PreviewUpdate>;
  /** 050 — further persisted `config` fields on the panel (`movedOut`, say), beside `filePath`. */
  config?: Record<string, unknown>;
  /** 050 R26 — do not reset the per-window preview store: this mount is a remount of an earlier one. */
  keepPreviewStore?: boolean;
  /** 054 US1 — a layout main restores as it is, its previews already typed: no panel is typed after load. */
  layout?: WorkspaceLayout;
  /** 054 — the Mermaid files main answers an embed read with, by reference. Default: none (no reader). */
  embeds?: Record<string, string>;
}

export interface MountedPreviewWindow extends MountedPreview {
  /** 074 R6 — deliver main's `throng:preview:frameLink` (a Ctrl+clicked link in a sandboxed page). */
  pushFrameLink(link: { panelId: string; href: string }): void;
  /** `window.throng.editor.openInto`, answering `open` unless a test says otherwise. */
  openInto: ReturnType<typeof vi.fn>;
  /** `window.throng.files.revealDocument`. */
  revealDocument: ReturnType<typeof vi.fn>;
  /** `window.throng.clipboard.writeRich`. */
  writeRich: ReturnType<typeof vi.fn>;
  /** The live workspace store. */
  ws(): Ws;
  /** Deliver a new settings document, as main's config watcher broadcasts one. */
  setSettings(settings: Record<string, unknown>): void;
}

/** Mount a window holding one preview of `filePath` whose attach answers `text`. */
export async function mountMarkdownPreview(
  text: string,
  filePath = README,
  opts: MountPreviewOptions = {},
): Promise<MountedPreviewWindow> {
  captured.ws = null;
  hostExtras = opts.extras ?? [];
  setActivePane('workspace');
  // The store is per window and module-level: every mount here reuses panel id `p1`, and a previous
  // test's revision would make this mount's attach look stale.
  // 050 R26 — a REMOUNT keeps the window's store: the preview store outlives the panel's view.
  if (!opts.keepPreviewStore) {
    __resetPreviewStore();
    __resetPreviewRefreshes();
  }
  __resetPreviewOpenStore();
  const providerId = opts.providerId ?? 'markdown';
  // Loaded before anything is timed. The panel imports it on its first draw, and a wait for that draw timed the import: on
  // a stalled macOS runner it took more than the 10 s allowed, for a draw that takes 0.1 s.
  if (providerId === 'markdown') await import('../../../src/renderer/preview/providers/markdown/markdown-renderer.js');
  const updateListeners = new Set<(u: PreviewUpdate) => void>();
  const openChangedListeners = new Set<(evt: PreviewOpenChanged) => void>();
  type PathChanged = { panelId: string; filePath: string; movedOut?: boolean };
  const pathChangedListeners = new Set<(evt: PathChanged) => void>();
  const configListeners = new Set<(payload: { settings: unknown }) => void>();
  const openExternal = vi.fn();
  const generalOpenExternal = vi.fn();
  const frameLinkListeners = new Set<(link: { panelId: string; href: string }) => void>();
  const embeds = opts.embeds;
  const preview = {
    ...(embeds === undefined
      ? {}
      : {
          readEmbeds: vi.fn((_panelId: string, refs: string[]) =>
            Promise.resolve({
              // 068 FR-013 — a `![[ ]]` embed's reference arrives flagged with its spelling; the answer echoes it.
              results: refs.map((ref) => {
                const plain = splitEmbedRef(ref).ref;
                return plain in embeds
                  ? { ref, ok: true as const, text: embeds[plain]! }
                  : { ref, ok: false as const, reason: 'missing' as const };
              }),
            }),
          ),
        }),
    // The preview's old channel: nothing may use it now, so it is a fresh mock no test reads.
    openExternal: vi.fn(),
    attach: vi.fn((req: PreviewAttachRequest) =>
      Promise.resolve({
        ok: true as const,
        update: previewUpdate({
          panelId: req.panelId,
          filePath: req.filePath,
          providerId,
          content: { kind: 'text', text },
          revision: 1,
          ...opts.attach,
        }),
      }),
    ),
    navigate: vi.fn(
      (_req: PreviewNavigateRequest): Promise<PreviewNavigateResponse> =>
        Promise.resolve({ kind: 'refused', notice: { kind: 'link-missing-file', target: 'unset' } }),
    ),
    detach: vi.fn(),
    // Main's answer to `destroyed`: the run is gone, so every window hears the path is no longer open.
    destroyed: vi.fn((panelId: string) => {
      const path = captured.ws?.layout?.tabs
        .flatMap((t) => collectPanels(t.root) as Panel[])
        .find((p) => p.id === panelId)?.config?.filePath;
      if (typeof path !== 'string') return;
      for (const l of [...openChangedListeners]) l({ path, open: false });
    }),
    refresh: vi.fn(() => Promise.resolve({ update: null })),
    open: vi.fn(() => Promise.resolve({ kind: 'refused', reason: 'no-file' })),
    placeDeclined: vi.fn(),
    openPaths: vi.fn(() => Promise.resolve(opts.openPaths ?? ([] as string[]))),
    onUpdate: vi.fn((cb: (u: PreviewUpdate) => void) => {
      updateListeners.add(cb);
      return () => updateListeners.delete(cb);
    }),
    onOpenChanged: vi.fn((cb: (evt: PreviewOpenChanged) => void) => {
      openChangedListeners.add(cb);
      return () => openChangedListeners.delete(cb);
    }),
    onPathChanged: vi.fn((cb: (evt: PathChanged) => void) => {
      pathChangedListeners.add(cb);
      return () => pathChangedListeners.delete(cb);
    }),
    onPlace: vi.fn(() => () => {}),
    onFocus: vi.fn(() => () => {}),
    // 074 R6 — a Ctrl+clicked link in a sandboxed page, delivered by `pushFrameLink`.
    onFrameLink: vi.fn((cb: (link: { panelId: string; href: string }) => void) => {
      frameLinkListeners.add(cb);
      return () => frameLinkListeners.delete(cb);
    }),
    // 054 R4 — `throng:preview:toggleTask`: applied, unless a test answers a refusal.
    toggleTask: vi.fn(() => Promise.resolve({ ok: true as const, savedToDisk: true })),
  };
  const clipboardWrite = vi.fn(() => Promise.resolve());
  const writeRich = vi.fn(() => Promise.resolve());
  const openInto = vi.fn(() => Promise.resolve({ action: 'open' }));
  const revealDocument = vi.fn(() => Promise.resolve());
  // 045 FR-169 – FR-171 — the Link menu's menu-open resolution and its two OS routes. Safe defaults
  // (not resolved; refused) so a test that does not care about the Link menu is unaffected; a test
  // that does replaces the relevant method on `window.throng.links` before it opens the menu.
  const links = {
    resolve: vi.fn(() => Promise.resolve({ ok: false as const })),
    follow: vi.fn(() => Promise.resolve({ kind: 'refused' as const, path: '' })),
    reveal: vi.fn(() => Promise.resolve({ ok: false as const, reason: 'refused' as const, path: '' })),
    open: vi.fn(() => Promise.resolve({ ok: false as const, reason: 'refused' as const, path: '' })),
  };
  Reflect.set(window, 'throng', {
    panel: { notifyDestroyed: vi.fn(), onDestroyed: () => () => {}, notifyTyped: vi.fn() },
    preview,
    links,
    openExternal: generalOpenExternal,
    linkUri: { openExternal, refusedSchemes: () => Promise.resolve([]) },
    clipboard: { write: clipboardWrite, writeRich, paste: vi.fn() },
    editor: { openInto },
    files: { revealDocument },
    config: {
      get: () => Promise.resolve({ settings: opts.settings }),
      onChange: (cb: (payload: { settings: unknown }) => void) => {
        configListeners.add(cb);
        return () => configListeners.delete(cb);
      },
    },
  });
  const services = servicesOver(fakeDaemon(opts.layout));
  const providers = opts.providers ?? { registry: SHIPPED_PREVIEW_PROVIDERS, views: PREVIEW_PROVIDER_VIEWS };
  const view = render(
    createElement(
      ConfigProvider,
      null,
      createElement(
        PreviewProviderRegistryContext.Provider,
        { value: providers },
        createElement(
          ServicesProvider,
          { services },
          createElement(
            ProjectsProvider,
            { client: services.projects },
            createElement(
              WorkspaceProvider,
              { client: services.workspace, activeProjectId: PROJECT },
              createElement(
                NotificationProvider,
                null,
                createElement(
                  ConfirmProvider,
                  null,
                  createElement(ContextMenuProvider, null, opts.wrap ? opts.wrap(createElement(Host)) : createElement(Host)),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  await waitFor(() => expect(captured.ws?.layout).toBeTruthy(), COLD);
  const layout = captured.ws!.layout as WorkspaceLayout;
  const id = (collectPanels(layout.tabs[0].root) as Panel[]).find((p) => opts.layout === undefined || p.kind === PREVIEW_KIND)!.id;
  if (opts.layout === undefined) act(() => captured.ws!.setPanelType(id, PREVIEW_KIND, { filePath, ...opts.config }));
  const push = (u: PreviewUpdate): void => {
    act(() => {
      for (const l of [...updateListeners]) l(u);
    });
  };
  return {
    id,
    pushFrameLink: (link) => {
      act(() => {
        for (const l of [...frameLinkListeners]) l(link);
      });
    },
    preview: preview as unknown as MountedPreview['preview'],
    openExternal,
    generalOpenExternal,
    clipboardWrite,
    links,
    writeRich,
    openInto,
    revealDocument,
    push,
    pushPathChanged: (evt) => {
      act(() => {
        for (const l of [...pathChangedListeners]) l(evt);
      });
    },
    ws: () => captured.ws as Ws,
    setSettings: (settings) => {
      act(() => {
        for (const l of [...configListeners]) l({ settings });
      });
    },
    unmount: () => {
      view.unmount();
      Reflect.deleteProperty(window, 'throng');
    },
  };
}
