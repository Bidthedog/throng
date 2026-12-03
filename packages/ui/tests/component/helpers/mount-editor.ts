import { render } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { createElement, Fragment, type ReactElement } from 'react';
import { vi } from 'vitest';
import { createDefaultLayout, type AppSettings, type Panel, type WorkspaceLayout } from '@throng/core';
import type { ThrongBridge } from '../../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../../src/renderer/state/workspace-client.js';
import { SubWorkspacesClient } from '../../../src/renderer/state/subworkspaces-client.js';
import { DocumentClient } from '../../../src/renderer/state/document-client.js';
import { FileOpUndoClient } from '../../../src/renderer/state/fileop-undo-client.js';
import { PanelNameClient } from '../../../src/renderer/state/panel-name-client.js';
import { ServicesProvider, type Services } from '../../../src/renderer/composition-root.js';
import { WorkspaceProvider } from '../../../src/renderer/state/workspace-store.js';
import { ProjectsProvider } from '../../../src/renderer/state/projects-store.js';
import {
  ConfigProvider,
  useAppSettings,
  useConfigLoaded,
} from '../../../src/renderer/config/config-store.js';
import { NotificationProvider } from '../../../src/renderer/common/notification.js';
import { ContextMenuProvider } from '../../../src/renderer/context-menu-provider.js';
import { ConfirmProvider } from '../../../src/renderer/confirm-dialog.js';
import { EditorPanel } from '../../../src/renderer/editor/editor-panel.js';
import { getEditorActions } from '../../../src/renderer/editor/editor-actions.js';
import { EditorNoticeDialog } from '../../../src/renderer/editor/editor-notice-dialog.js';
import { MissingFileWatcher } from '../../../src/renderer/editor/missing-file-watcher.js';
import { EditorChrome } from '../../../src/renderer/editor/editor-chrome.js';
import { PanelPlaceholder } from '../../../src/renderer/workspace/panel-placeholder.js';

/**
 * Mount a REAL CodeMirror editor panel in jsdom, behind a fake `editor.*` bridge.
 *
 * ══ WHY THIS EXISTS, AND WHY IT WAS BELIEVED IMPOSSIBLE ══
 *
 * Nothing in this suite had ever constructed an `EditorView` with a DOM parent — the closest,
 * `unit/editor-command-semantics.test.ts`, drives commands against a `FakeView` and says so.
 * That made "the editor cannot be mounted below E2E" an assumption nobody had tested, and it is
 * false: `new EditorView({ parent })` mounts in jsdom, renders `.cm-content`, and handles keydown
 * through its own keymap. Measured before this helper was written, with a throwaway spike.
 *
 * What jsdom still cannot do is LAYOUT — every rect is 0×0, so anything about wrapped line heights,
 * the viewport, or a computed cascade stays at E2E under `@reserve:layout`. Everything about the
 * DOCUMENT and the decisions taken over it is reachable here.
 *
 * ══ THE BRIDGE IS A DOCUMENT AUTHORITY, NOT A BAG OF STUBS ══
 *
 * `useEditor` mounts by asking `getContent(panelId)` and adopting whatever comes back, then listens
 * on `onSync`. That is exactly how a real mirrored view or a moved panel adopts UI main's document,
 * so a fake that answers those two faithfully exercises the real mount path rather than a special
 * case. {@link EditorHarness.pushReset} is the other half: the message UI main broadcasts when the
 * document is REPLACED — a second file opened into the panel, a revert, an external reload.
 */

export interface EditorDoc {
  text: string;
  version: number;
  dirty?: boolean;
  /** 082 FR-102 — the language an earlier view chose for the document; `getContent` hands it to a view that mounts. */
  languageOverride?: string | null;
  absPath?: string | null;
  fileMissing?: boolean;
  unloadable?: boolean;
  /** 052 FR-012 — a Replace landed on this dirty document's path: `getContent` says so, so a remount shows the notice. */
  replaced?: boolean;
  /** 052 R1 — a LOAD of this path found another panel's document holding it: the answer names that holder. */
  linkedTo?: string;
  encoding?: string;
  hasBom?: boolean;
  lineEnding?: string;
  /** 059 FR-068 — how the document was read: `getContent` says so, so a remount shows the notice. */
  readNotice?: { kind: 'suspect' | 'reopened'; readAs: string } | null;
  /** 082 FR-103 — the indentation the authority read once from the document; a view adopts it. */
  indent?: { style: 'tabs' } | { style: 'spaces'; width: number } | null;
}

export interface EditorHarness {
  /** Broadcast a document REPLACEMENT, as UI main does when a different file is opened in place. */
  pushReset(doc: EditorDoc): void;
  /**
   * Open a DIFFERENT file into this panel, by the route a tree click takes.
   *
   * `getEditorActions(panelId).openFile` is that route: it calls `editor.load`, records the new
   * path, and re-derives the language from it before the replacement content arrives — which is the
   * ordering the source calls out as load-bearing (`use-editor.ts:600`). A test that only pushed a
   * reset would skip all of it and prove nothing about a second open.
   */
  openFile(doc: EditorDoc & { absPath: string }): Promise<void>;
  /** 044 US7 — make a later load of `doc.absPath` succeed (a Back / Forward step), without opening it now. */
  serve(doc: EditorDoc & { absPath: string }): void;
  /**
   * Tell the view the file MOVED, as `markMoved` does (019 FR-002).
   *
   * Its path changed and nothing else did: no dirty flag, no reload, no notice. This is the
   * message, not a re-open, and the distinction is the whole of AC1.
   */
  pushMoved(absPath: string): void;
  /** Broadcast any other sync message the authority sends — `externalChange`, `dirty`, `wordWrap`. */
  pushSync(msg: Record<string, unknown>): void;
  /**
   * Broadcast a SETTINGS change, as main's config hot-reload watcher does (`throng:config`).
   *
   * The counterpart of {@link pushSync} for the other live channel. `opts.settings` seeds what the
   * editor mounts WITH; this is what happens after it has mounted — the half of every "takes effect
   * without reopening" requirement that a seed cannot show, because a value present at mount proves
   * only that the mount read it.
   *
   * The payload is the whole config document, exactly as `ConfigProvider` receives it: main
   * broadcasts the document, not a diff, and `guardedSettingsValidator` fills every key the caller
   * leaves out. Wrap the call in `act()` — it drives a React state update.
   */
  pushSettings(settings: Record<string, unknown>): void;
  /**
   * The settings the mounted tree is holding RIGHT NOW — not the ones `opts.settings` asked for.
   *
   * ══ THE TRAP THIS EXISTS TO CLOSE (issue #335) ══
   *
   * `opts.settings` is delivered through `config.get()`, which `ConfigProvider` awaits in an
   * effect. The document arrives on a DIFFERENT promise, through `editor.getContent()`. Waiting
   * for the document — the thing every test here mounts for — says nothing about whether the
   * settings have landed, so a test that waits for the text and then asserts on
   * settings-dependent behaviour is reading a tree still holding `DEFAULT_APP_SETTINGS`.
   *
   * It is invisible locally, because both promises are already resolved and the two effects
   * settle in the same handful of microtasks. On a loaded CI runner it is a coin toss: #335 was
   * `editor.autoSave` still reading its shipped default of `false`, so the auto-save timer the
   * test was counting had never been armed and the assertion saw an empty array.
   *
   * So a test whose subject is a setting waits on {@link settingsLoaded} — or, better, on the
   * observable that setting produces — before it asserts anything.
   */
  settings(): AppSettings;
  /** True once `config.get()`'s payload has been applied to the tree (see {@link settings}). */
  settingsLoaded(): boolean;
  /** Every message the renderer sent back through `editor.dispatch`. */
  readonly dispatched: unknown[];
  /** The live CodeMirror content element. */
  content(): HTMLElement;
  /** The live `EditorView` — the document as CodeMirror holds it, not as the DOM renders it. */
  view(): EditorView;
  /** The document as the view holds it. */
  text(): string;
  readonly calls: Record<string, ReturnType<typeof vi.fn>>;
  /** The panel's `config` in the last layout the store persisted (`undefined` before any save). */
  savedPanelConfig(): Record<string, unknown> | undefined;
  /** The panel's `terminalMemory` in the last layout the store persisted (`undefined` before any save). */
  savedPanelMemory(): Record<string, unknown> | undefined;
  /** Unmount the whole tree — for a test about what its listeners leave behind. */
  unmount(): void;
  /**
   * Replace the editor's component instance with a new one for the SAME panel, as a layout change that
   * re-parents the panel does (a split beside it): the new instance renders before the old one's
   * cleanup runs. Wrap the call in `act()`.
   */
  remount(): void;
}

const PROJECT = 'proj-editor';

/**
 * Resolve `value` `ticks` macrotasks from now — zero ticks resolves as a plain promise would.
 *
 * Macrotasks rather than microtasks on purpose: a chain of `await`s would still settle inside the
 * same task, so React could flush everything before any test code ran and the delay would prove
 * nothing. A `setTimeout(…, 0)` yields to the event loop, which is where the two channels of
 * issue #335 actually get reordered.
 */
function afterTicks<T>(ticks: number, value: T): Promise<T> {
  if (ticks <= 0) return Promise.resolve(value);
  return new Promise<T>((resolve) => {
    let left = ticks;
    const step = (): void => {
      if (left-- <= 0) {
        resolve(value);
        return;
      }
      setTimeout(step, 0);
    };
    step();
  });
}

export function mountEditor(opts: {
  panelId?: string;
  /** The document the panel adopts on mount — as `getContent` would answer for a live document. */
  doc: EditorDoc;
  /** Extra settings overrides, merged over the shipped defaults. */
  settings?: Record<string, unknown>;
  projectRoot?: string | null;
  /** A sub-workspace editor: no project root, and the opposite save boundary (FR-078). */
  rootless?: boolean;
  /**
   * Also mount `EditorNoticeDialog`, the adapter that turns an editor notice into a notification.
   *
   * Off by default: it is a second subject, and a test that does not assert on notices should not
   * have one rendering beside the editor.
   */
  withNotices?: boolean;
  /**
   * Also mount `MissingFileWatcher`, the once-per-tab-activation scan that reports each panel refused a
   * file that is there (030 FR-035). A missing file raises nothing since #781.
   *
   * Off by default, for the same reason as `withNotices`: it is a second subject. It is available
   * here — rather than in `component/missing-file-watcher.test.ts`, which drives the watcher against
   * a hand-written `editor-state` fixture — because the defect it is needed for is about WHEN this
   * panel's own mount publishes its load state, and a fixture that writes those flags by hand is
   * precisely what cannot express "the open has not answered yet".
   */
  withMissingFileWatcher?: boolean;
  /**
   * Hold `config.get()`'s answer back by this many macrotasks, so the settings channel provably
   * loses its race with the document channel (issue #335).
   *
   * Zero — the default — changes nothing: the promise resolves as it always did. Any positive
   * value turns a race that CI loses occasionally into one this machine loses every time, which
   * is what makes a settings-dependent assertion testable rather than merely lucky. A test that
   * waits on {@link EditorHarness.settingsLoaded} passes at any value; one that waits only for
   * the document text fails at 1.
   */
  configDelayTicks?: number;
  /**
   * 044 — mount the panel the way a window does, for tests about WIRING rather than about the editor:
   * through `PanelPlaceholder` (its header, its menu, `PanelBody`'s choice of root), with `EditorChrome`
   * beside it, and the project registered so the panel has an origin project whose root is
   * `projectRoot`. All off by default; each is a further subject.
   */
  withHeader?: boolean;
  withChrome?: boolean;
  registerProject?: boolean;
  /** Keybindings delivered with the settings, as `config.get` would — merged over the defaults. */
  keybindings?: Record<string, string[]>;
  /** 047 R3 — what the fold authority answers for this document: a state some other view already set. */
  foldAuthority?: { base: 'expanded' | 'collapsed'; flipped: string[] };
  /** Extra `window.throng` members (a fake `preview` bridge, say), merged over the harness's own. */
  throng?: Record<string, unknown>;
  /** 044 US7 — window-level components mounted beside the panel (a key handler, say), each with its own key. */
  extras?: ReactElement[];
  /** 044 US7 — further persisted `config` fields on the panel (its `history`, say), beside `filePath`. */
  panelConfig?: Record<string, unknown>;
  /** 044 US7 — mount by a restoring LOAD rather than by adopting a live document (see `restoring`). */
  restoreByLoad?: boolean;
  /** 050 — the crash-recovery snapshot `recoverOne` answers for this panel (unsaved text that survived a restart). */
  recovered?: { text: string; version?: number; history?: unknown };
  /**
   * 052 US3 — what `editor.link(panelId, ownerId)` answers on a restore: the OWNER's document, which this
   * panel then adopts (its `getContent` answers that document from then on), or `null` — the owner is not
   * open, so the panel drops its link and loads `filePath` itself. Absent means `null`.
   */
  linkOwner?: EditorDoc | null;
  /**
   * 076 — the layout holds THIS panel instead of the editor, and no editor is mounted: the caller mounts the
   * component for it in `extras` (a `TerminalPanel`, say), so a write through the store finds the panel it is for.
   */
  layoutPanel?: Panel;
  /** 076 — while this answers true, `workspace.save` rejects (a config write that fails). */
  saveFails?: () => boolean;
}): EditorHarness {
  const panelId = opts.panelId ?? 'p-ed';
  const projectRoot = opts.projectRoot ?? 'C:/proj';

  let current: EditorDoc = { dirty: false, absPath: null, ...opts.doc };
  const listeners: ((msg: unknown) => void)[] = [];
  /** Subscribers to the config hot-reload channel — see {@link EditorHarness.pushSettings}. */
  const configListeners: ((payload: unknown) => void)[] = [];
  const dispatched: unknown[] = [];
  /** Every layout the workspace store persisted (`workspace.save`), oldest first. */
  const savedLayouts: WorkspaceLayout[] = [];
  /** Files this harness will serve to a subsequent `openFile`, keyed by path. */
  const pendingOpens = new Map<string, EditorDoc>();
  /**
   * 044 US7 — mount the way a RESTORE does: UI main holds no document for the panel yet, so the first
   * `getContent` answers `null` and the mount LOADS `config.filePath` (served from `opts.doc`).
   */
  let restoring = opts.restoreByLoad === true;
  if (restoring && opts.doc.absPath) pendingOpens.set(opts.doc.absPath, opts.doc);
  const broadcastReset = (doc: EditorDoc): void => {
    for (const fn of [...listeners]) {
      fn({
        panelId,
        reset: {
          documentId: panelId,
          text: doc.text,
          version: doc.version,
          dirty: doc.dirty ?? false,
          ...(doc.indent !== undefined ? { indent: doc.indent } : {}),
        },
      });
    }
  };
  const calls: Record<string, ReturnType<typeof vi.fn>> = {
    // 052 T024 — registering a document as REPLACED (a restore of one): detached, so `getContent` says so.
    register: vi.fn((meta?: { replaced?: boolean }) => {
      if (meta?.replaced === true) current = { ...current, replaced: true };
    }),
    destroy: vi.fn(),
    verifyPath: vi.fn(),
    save: vi.fn(() => Promise.resolve({ ok: true })),
    // 059 — the encoding and line-format calls (contracts/editor-encoding.md). Succeed unless a test says otherwise.
    // 059 FR-055 — Change Encoding: the document changes and nothing is written (round 2).
    changeEncoding: vi.fn(() => Promise.resolve({ ok: true, changed: true })),
    reopenWithEncoding: vi.fn(() => Promise.resolve({ ok: true })),
    dismissReadNotice: vi.fn(() => Promise.resolve()),
    convertLineEndings: vi.fn(() => Promise.resolve({ ok: true, changed: true })),
    revert: vi.fn(),
    reload: vi.fn(() => Promise.resolve({ ok: true })),
    undo: vi.fn(),
    redo: vi.fn(),
    // The one-buffer oracle (FR-011a): the file is open nowhere else and not refused, unless a test says so.
    openInto: vi.fn(() => Promise.resolve({ action: 'open' })),
    // 050 — a crash-recovery snapshot for this panel, when a test seeds one (`opts.recovered`).
    recoverOne: vi.fn(() => Promise.resolve(opts.recovered ?? null)),
    // 052 US3 — re-link a restored linked panel to its owner's document (see `opts.linkOwner`).
    link: vi.fn((_id: string, ownerId: string) => {
      if (!opts.linkOwner) return Promise.resolve(null);
      current = { dirty: false, ...opts.linkOwner };
      return Promise.resolve({
        documentId: ownerId,
        text: current.text,
        version: current.version,
        dirty: current.dirty ?? false,
        filePath: current.absPath ?? undefined,
      });
    }),
    // Save As's dialog: cancelled unless a test says otherwise.
    chooseSavePath: vi.fn(() => Promise.resolve(null as string | null)),
    // 052 FR-012 — drop a replaced document's buffer; the outcome reaches the view as a relay.
    discardReplaced: vi.fn(() => Promise.resolve({ ok: true, linkedTo: null })),
    restoreRecovered: vi.fn((_id: string, text: string) => {
      current = { ...current, text, dirty: true };
    }),
  };

  /*
   * jsdom implements no text geometry, and CodeMirror's selection LAYER measures it on every
   * update — `textRange(...).getClientRects is not a function`, thrown inside a `measure` callback
   * it swallows. Harmless to every assertion here, and noisy enough to hide a real failure in the
   * scrollback, so the two methods it reaches for return empty. Nothing below asserts on geometry;
   * anything that needs to is `@reserve:layout` and stays at E2E.
   */
  const range = globalThis.Range?.prototype as unknown as Record<string, unknown> | undefined;
  if (range && typeof range.getClientRects !== 'function') {
    range.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
    range.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });
  }

  Reflect.set(window, 'throng', {
    panel: { notifyDestroyed: vi.fn(), notifyRenamed: vi.fn() },
    config: {
      get: () =>
        afterTicks(opts.configDelayTicks ?? 0, {
          settings: opts.settings,
          ...(opts.keybindings ? { keybindings: { bindings: opts.keybindings } } : {}),
        }),
      /*
       * A REAL subscription, not a stub that returns an unsubscribe and forgets the callback.
       *
       * The version this replaced — `onChange: () => () => {}` — stored nothing, so no settings
       * change could ever be pushed to a mounted editor and every "this takes effect live"
       * requirement was unprovable below E2E. It looked complete, which is why it survived: the
       * signature is right and the unsubscribe works.
       */
      onChange: (fn: (payload: unknown) => void) => {
        configListeners.push(fn);
        return () => {
          const at = configListeners.indexOf(fn);
          if (at >= 0) configListeners.splice(at, 1);
        };
      },
    },
    editor: {
      ...calls,
      /*
       * The coordinator's contract in miniature: a load REPLACES the document and broadcasts the
       * replacement to every view of it. The renderer's `openFile` awaits this answer, records the
       * new path from it, and re-derives the language BEFORE the reset lands — so the broadcast has
       * to happen inside the same call, not be left to the test to fire afterwards.
       */
      // Recorded (044 US7): a history step is a load carrying `navigation`, and that request is the claim.
      load: (calls.load = vi.fn((req: { absPath: string }) => {
        const next = pendingOpens.get(req.absPath);
        if (!next) return Promise.resolve({ ok: false as const, reason: 'io' });
        current = { dirty: false, ...next };
        queueMicrotask(() => broadcastReset(next));
        return Promise.resolve({
          ok: true as const,
          text: next.text,
          version: next.version,
          encoding: next.encoding ?? 'utf8',
          hasBom: next.hasBom ?? false,
          lineEnding: next.lineEnding ?? 'lf',
          ...(next.linkedTo !== undefined ? { linkedTo: next.linkedTo } : {}),
        });
      })),
      getContent: () =>
        restoring
          ? ((restoring = false), Promise.resolve(null))
          : Promise.resolve({
          text: current.text,
          version: current.version,
          dirty: current.dirty ?? false,
          absPath: current.absPath ?? null,
          fileMissing: current.fileMissing ?? false,
          unloadable: current.unloadable ?? false,
          replaced: current.replaced ?? false,
          ...(current.indent !== undefined ? { indent: current.indent } : {}),
          languageOverride: current.languageOverride ?? null,
          encoding: current.encoding ?? 'utf8',
          hasBom: current.hasBom ?? false,
          lineEnding: current.lineEnding ?? 'lf',
          readNotice: current.readNotice ?? null,
        }),
      onSync: (fn: (msg: unknown) => void) => {
        listeners.push(fn);
        return () => {
          const at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      },
      dispatch: (msg: unknown) => dispatched.push(msg),
      /*
       * 047 R3 — the fold-state seed round trip in miniature: answers whatever `seed` it was asked
       * for, at CALL time. `use-editor.ts`'s seed-fetch effect re-fires once the real settings have
       * loaded (its deps include the live preference), so a test seeding a NON-default
       * `editor.markdownSectionsOpen` still settles correctly — the same self-correction word wrap's
       * own `wordWrap` fetch relies on, `applyFoldStateFromSync` overwriting the optimistic guess a
       * panel's first render made before settings arrived (issue #335's class).
       */
      foldState: (_panelId: string, seed: 'expanded' | 'collapsed') =>
        Promise.resolve(opts.foldAuthority ?? { base: seed, flipped: [] }),
      setFoldState: () => {},
    },
    ...opts.throng,
  });

  const panel: Panel = {
    type: 'panel',
    id: panelId,
    originProjectId: PROJECT,
    title: 'Panel 1',
    kind: 'editor',
    ...(current.absPath || opts.panelConfig
      ? { config: { ...(current.absPath ? { filePath: current.absPath } : {}), ...opts.panelConfig } }
      : {}),
  };

  /*
   * The layout holds THIS panel, kind and all — not the placeholder `createDefaultLayout` makes.
   *
   * `makePanel` builds `{ type, id, originProjectId, title }` with NO `kind`, because a fresh tab's
   * panel has not been given one yet. Every consumer that asks what kind of panel this is therefore
   * got `undefined` from the layout while the mounted component was plainly an editor — and one of
   * them filters on it: `missing-file-watcher` scans `collectPanels(tab.root).filter(p => p.kind ===
   * EDITOR_KIND)`, which over the placeholder is the empty list.
   *
   * That is silent in the worst way. A test mounting the watcher would see it report nothing, which
   * is what a passing scan looks like, and a repro written against it would be red because the scan
   * never ran rather than because of the defect it was written for. Measured exactly once, on #369.
   */
  const layout: WorkspaceLayout = createDefaultLayout(PROJECT, { tab: 't1', panel: opts.layoutPanel?.id ?? panelId });
  layout.tabs[0].root = opts.layoutPanel ?? panel;
  const bridge: ThrongBridge = {
    invoke<T>(method: string, args?: unknown): Promise<T> {
      switch (method) {
        case 'workspace.load':
          return Promise.resolve({ layout, restored: true } as T);
        case 'workspace.save':
          if (opts.saveFails?.()) return Promise.reject(new Error('the config write failed'));
          savedLayouts.push((args as { layout: WorkspaceLayout }).layout);
          return Promise.resolve({ ok: true } as T);
        case 'workspace.loadSubWorkspaces':
        case 'subworkspace.list':
          return Promise.resolve({ subWorkspaces: [] } as T);
        case 'projects.list':
          return Promise.resolve({
            projects: opts.registerProject
              ? [
                  {
                    id: PROJECT,
                    name: 'Proj',
                    colour: '#336699',
                    rootFolder: projectRoot,
                    isActive: true,
                    createdAt: '2026-01-01T00:00:00.000Z',
                    updatedAt: '2026-01-01T00:00:00.000Z',
                    hiddenPaths: [],
                  },
                ]
              : [],
          } as T);
        case 'projects.categories.list':
          return Promise.resolve({ categories: [] } as T);
        default:
          return Promise.resolve({} as T);
      }
    },
  };
  const services: Services = {
    projects: new ProjectsClient(bridge),
    workspace: new WorkspaceClient(bridge),
    subWorkspaces: new SubWorkspacesClient(bridge),
    documents: new DocumentClient(bridge),
    fileOpUndo: new FileOpUndoClient(bridge),
    panelNames: new PanelNameClient(bridge),
  };

  /**
   * What the tree's config context holds, refreshed on every render that changes it.
   *
   * A witness rather than a second read of `opts.settings`: the question a test needs answered is
   * whether the PROVIDER has adopted the payload yet, and only something rendered under the
   * provider can answer that. It sits beside the editor in the same subtree, so it re-renders in
   * the same commit — when this says the settings have landed, `use-editor`'s `metaRef` is holding
   * them too.
   */
  const witness: { settings: AppSettings | null; loaded: boolean } = {
    settings: null,
    loaded: false,
  };
  const SettingsWitness = (): null => {
    witness.settings = useAppSettings();
    witness.loaded = useConfigLoaded();
    return null;
  };

  /** Bumped by {@link EditorHarness.remount}: a new key is a new component instance for the same panel. */
  let mountKey = 0;
  const tree = (): ReactElement =>
    createElement(
      ConfigProvider,
      null,
      createElement(SettingsWitness, null),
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
                createElement(
                  ContextMenuProvider,
                  null,
                  createElement(
                    Fragment,
                    null,
                    opts.layoutPanel
                      ? null
                      : opts.withHeader
                      ? createElement(PanelPlaceholder, { key: mountKey, panel, tabId: 't1' })
                      : createElement(EditorPanel, {
                          key: mountKey,
                          panel,
                          tabId: 't1',
                          projectRoot,
                          rootless: opts.rootless ?? false,
                        }),
                    opts.withChrome ? createElement(EditorChrome, null) : null,
                    opts.withNotices ? createElement(EditorNoticeDialog, null) : null,
                    opts.withMissingFileWatcher ? createElement(MissingFileWatcher, null) : null,
                    ...(opts.extras ?? []),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );

  const rendered = render(tree());

  return {
    dispatched,
    calls,
    savedPanelConfig: () => {
      const root = savedLayouts.at(-1)?.tabs[0]?.root as { config?: Record<string, unknown> } | undefined;
      return root?.config;
    },
    savedPanelMemory: () => {
      const root = savedLayouts.at(-1)?.tabs[0]?.root as { terminalMemory?: Record<string, unknown> } | undefined;
      return root?.terminalMemory;
    },
    unmount: () => rendered.unmount(),
    remount: () => {
      mountKey += 1;
      rendered.rerender(tree());
    },
    pushReset(doc: EditorDoc) {
      current = { ...current, ...doc };
      broadcastReset(doc);
    },
    pushMoved(absPath: string) {
      current = { ...current, absPath };
      for (const fn of [...listeners]) fn({ panelId, movedTo: absPath });
    },
    pushSync(msg: Record<string, unknown>) {
      for (const fn of [...listeners]) fn({ panelId, ...msg });
    },
    pushSettings(settings: Record<string, unknown>) {
      for (const fn of [...configListeners]) fn({ settings });
    },
    settings(): AppSettings {
      if (!witness.settings) throw new Error('the config provider has not rendered yet');
      return witness.settings;
    },
    settingsLoaded(): boolean {
      return witness.loaded;
    },
    serve(doc: EditorDoc & { absPath: string }) {
      pendingOpens.set(doc.absPath, doc);
    },
    async openFile(doc: EditorDoc & { absPath: string }) {
      pendingOpens.set(doc.absPath, doc);
      const actions = getEditorActions(panelId);
      if (!actions) throw new Error('the editor registered no actions — did it finish mounting?');
      await actions.openFile(doc.absPath);
    },
    content(): HTMLElement {
      const el = document.querySelector<HTMLElement>('.cm-content');
      if (!el) throw new Error('the editor did not mount a CodeMirror content element');
      return el;
    },
    view(): EditorView {
      /*
       * Read the DOCUMENT from the view rather than from the rendered `.cm-line`s. CodeMirror
       * virtualises its viewport, and in jsdom — where every rect is 0×0 — what is in the DOM is not
       * a reliable statement about what is in the document. `state.doc` is.
       */
      const el = document.querySelector<HTMLElement>('.cm-editor');
      const found = el ? EditorView.findFromDOM(el) : null;
      if (!found) throw new Error('no live EditorView — did the panel finish mounting?');
      return found;
    },
    text(): string {
      const el = document.querySelector<HTMLElement>('.cm-editor');
      if (!el) throw new Error('no editor');
      return [...el.querySelectorAll('.cm-line')].map((l) => l.textContent ?? '').join('\n');
    },
  };
}
