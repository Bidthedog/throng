/**
 * use-explorer-data (004) — owns the file tree's loaded directory data and
 * drives react-arborist, which is the single source of truth for OPEN state.
 * The root's children load eagerly; subfolders load lazily on first open.
 * "Expand" opens the next collapsed level relative to the selection
 * (nextExpandTargets); "Collapse all" resets to the root. Expanded folders + the
 * selected item are read back from react-arborist and persisted PER PROJECT in
 * localStorage, then restored on reopen via `initialOpenState`. Excludes +
 * folders-first sort come from the pure core.
 */
import { rowAfterDelete } from './row-after-delete.js';
import { pathCompareKey, pathSegments, toForwardSlashes, trashTerm, watchFailureMessage } from '@throng/core';
import { createElement, Fragment, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { NodeApi, TreeApi } from 'react-arborist';
import { FLASH_DURATION_MS } from '../workspace/panel-flash.js';

/**
 * react-arborist 3.x no longer exports `OpenMap` from its public entry (it moved to an
 * internal state slice). Mirror the shape it still uses for `<Tree initialOpenState>` —
 * a map of node id → open — so our value stays structurally assignable to that prop.
 */
type OpenMap = { [id: string]: boolean };
import {
  ancestorsWithinRoot,
  deletePaths,
  descendantOpenFolders,
  dropFileOpEntriesNamingProjects,
  pushFileOpRedoEntry,
  pushFileOpUndoEntry,
  removeFileOpById,
  emptyStack,
  immediateChildFolders,
  isExcluded,
  isSuppressedByAncestor,
  nextExpandTargets,
  parentRel,
  plannedMoves,
  recordFileOp,
  redoFileOp as popRedo,
  resolveTarget,
  sortNodes,
  toNodes,
  NOT_UNDOABLE_REASONS,
  notUndoableTop,
  undoFileOp as popUndo,
  validateFileOp,
  type DirEntry,
  type ExpandNode,
  type FailureCause,
  type FileClipboard,
  type FileOpUndoEntry,
  type UndoRefusal,
  type FileOpUndoStack,
  type NoticeSubject,
  type TargetNode,
} from '@throng/core';
import type { FilesOkOrError } from '../global.js';
import { useAppSettings } from '../config/config-store.js';
import { useConfirm } from '../confirm-dialog.js';
import { useServices } from '../composition-root.js';
import { useOpenInOs } from '../links/use-open-in-os.js';
import { deleteOutcome } from './delete-outcome.js';
import { clearFileClipboard, setFileClipboard, useFileClipboard } from './file-clipboard-store.js';
import { hasPendingReveal, subscribeReveal, takeReveal } from './pending-reveal.js';
import { useTransferFailureReporter } from './paste-failure-notice.js';
import {
  carryOverrides,
  onTransferCompleted,
  onUndoStacksChanged,
  undoRecordingSettled,
} from './transfer-completion.js';
import { compileExcluder, hiddenPathGlobs, logCaught, logExpected } from '@throng/core';

/** react-arborist rejects empty-string ids, so the root (relPath "") uses this
 *  non-empty sentinel as its node id; logic keys off `relPath`, not `id`. */
export const ROOT_ID = ' root';

export interface TreeNodeData {
  id: string; // react-arborist node id: relPath, or ROOT_ID for the root
  name: string;
  kind: 'file' | 'folder';
  relPath: string;
  isSymlink: boolean;
  /** #803 — a link's target, shown in the row's popover. */
  linkTarget?: string;
  children?: TreeNodeData[];
  /** 081 FR-070 — git ignores this entry, or a folder above it: drawn faded. Absent until git has answered. */
  ignored?: boolean;
}

export interface ExplorerApi {
  data: TreeNodeData[];
  ready: boolean;
  error: string | null;
  /**
   * What the user was trying to do when {@link error} happened, phrased to complete "…you tried to".
   *
   * The failures here arrive as raw filesystem strings — "EPERM: operation not permitted, unlink" —
   * which say what went wrong and nothing whatever about what was being attempted. The operation is
   * known at the call site and nowhere else, so it is recorded WITH the error rather than guessed at
   * by whoever displays it.
   */
  errorAction: string | null;
  /**
   * 029 FR-018 — the classification main already made for {@link error}, when it made one.
   *
   * The message is spoken by the time it gets here, so the errno is no longer recoverable from it.
   * Carrying the cause is what lets the notice keep the raw text reachable for a bug report and key
   * its suppression on the cause rather than on the wording.
   */
  errorCause: FailureCause | null;
  /**
   * WHAT THE FAILED OPERATION WAS ABOUT (030 FR-019/FR-025, T033a).
   *
   * The file or folder the user acted on, structured rather than spelled — this is the surface #195
   * was filed against, where "An error occurred when you tried to rename this item" is all a user
   * with four projects open was ever told. Recorded WITH the error for the same reason the action
   * is: only the call site knows, and by the time the message exists the answer is gone from it.
   *
   * `{ kind: 'none' }` where the operation genuinely spans a SET — a multi-item move, paste, delete
   * or an undo of one — because a subject names one thing and picking one of several would name an
   * item that may not be the one that failed.
   */
  errorSubject: NoticeSubject | null;
  /** #774 — the failing listing's own name and the earlier ones it replaces; see `reportedListings`. */
  errorLink: NoticeLink | null;
  /** Dismiss the current error banner immediately (011, US1, FR-002). */
  clearError: () => void;
  initialOpenState: OpenMap;
  onToggle: (id: string) => void;
  onSelect: (nodes: NodeApi<TreeNodeData>[]) => void;
  onRename: (args: { id: string; name: string }) => void;
  expandStep: () => void;
  collapseAll: () => void;
  /**
   * 033 US4 (FR-041/FR-042/FR-043) — open `relPath`'s IMMEDIATE child folders, one level, each with
   * its children loaded. A closed anchor opens itself first.
   */
  expandChildren: (relPath: string) => void;
  /**
   * 033 US4 (FR-039/FR-040) — close every expanded descendant of `relPath` at every depth, leaving
   * the anchor itself open. A folder with nothing expanded beneath it is a silent no-op.
   */
  collapseChildren: (relPath: string) => void;
  /**
   * US6 (#137): reveal a file in this tree by its root-relative path (expand ancestors + select).
   *
   * `focus` decides whether the tree also takes the keyboard. It defaults to true because the only
   * original caller is the manual "Reveal File" action — an explicit "take me there" — but the
   * automatic follow-the-editor reveal (#188) passes false, so it cannot pull the caret out of the
   * text the user is typing in (the #144 class of bug).
   */
  /** `silent` marks a reveal nobody asked for (the follow-active one, #778): a folder it cannot list is not reported. */
  revealInTree: (relPath: string, opts?: { focus?: boolean; silent?: boolean }) => Promise<void>;
  /** #794: the row the last reveal landed on, while its flash plays. */
  flash: { relPath: string; tick: number } | null;
  // Selection + operations (US3).
  selectedRelPaths: string[];
  primarySelected: TargetNode | null;
  clipboard: FileClipboard;
  beginRename: (relPath?: string) => void;
  cut: (relPaths: string[]) => void;
  copy: (relPaths: string[]) => void;
  clearClipboard: () => void;
  paste: (target: TargetNode | null) => void;
  remove: (relPaths: string[]) => void;
  createFolder: (target: TargetNode | null) => void;
  createFile: (target: TargetNode | null) => void;
  reveal: (relPath: string) => void;
  /** 067 FR-015 — open the file with the OS default program; one notice when the OS cannot. */
  openInDefaultProgram: (relPath: string) => void;
  drop: (dragRelPaths: string[], destRelDir: string, asCopy: boolean) => void;
  /** 067 FR-004 — files dragged in from the OS, by absolute path, into a folder of the project. */
  dropInbound: (absPaths: readonly string[], destRelDir: string, asMove: boolean) => void;
  // 024 US3 (#85): reverse (or re-apply) the last file OPERATION — move, rename or delete.
  undoFileOp: () => void;
  redoFileOp: () => void;
  /** Whether there is anything to undo / redo, so a menu can grey its item honestly. */
  canUndoFileOp: boolean;
  /** Why Undo is unavailable although the stack holds entries: the newest operation cannot be undone (082 FR-081). */
  undoBlockedReason: string | null;
  canRedoFileOp: boolean;
}

const storageKey = (projectId: string): string => `throng.explorer.tree.${projectId}`;

interface Persisted {
  expanded: string[];
  selectedId: string | null;
}

function loadPersisted(projectId: string): Persisted {
  try {
    const raw = localStorage.getItem(storageKey(projectId));
    if (raw) {
      const o = JSON.parse(raw) as Partial<Persisted>;
      return {
        expanded: Array.isArray(o.expanded) ? o.expanded.filter((s) => typeof s === 'string') : [],
        selectedId: typeof o.selectedId === 'string' ? o.selectedId : null,
      };
    }
  } catch (error) {
    /* corrupt/unavailable storage → empty */
    logExpected('use-explorer-data: read the persisted tree state', 'localStorage may be unavailable or hold a corrupt entry; the tree starts collapsed', error);
  }
  return { expanded: [], selectedId: null };
}

/** True when two directory listings are identical (name/kind/symlink, in order). */
function sameEntries(a: TreeNodeData[] | undefined, b: TreeNodeData[]): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      a[i].name !== b[i].name ||
      a[i].kind !== b[i].kind ||
      a[i].isSymlink !== b[i].isSymlink ||
      a[i].linkTarget !== b[i].linkTarget // issue 803: a link now points elsewhere
    ) {
      return false;
    }
  }
  return true;
}

/**
 * 081 FR-072a — how long the tree gathers folders to ask git about before asking. Long enough that a watch report's
 * re-read and its `.gitignore` re-ask become one question per folder, short enough that the fade reads as part of the
 * listing.
 */
const IGNORE_ASK_SETTLE_MS = 25;

/** A listing's entries, order-free: two listings with the same signature need the same question asked of git. */
function listingSignature(kids: readonly TreeNodeData[]): string {
  return kids
    .map((k) => `${k.kind === 'folder' ? 'd' : 'f'}:${k.relPath}`)
    .sort()
    .join('\n');
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

/**
 * The rendered tree as the pure core's `ExpandNode` view (033 US4, contract C5).
 *
 * react-arborist is the single source of truth for open-state, so the view is read from IT and not
 * from anything we keep alongside — which is what stops the two disagreeing (#120). A closed folder
 * carries no `children`, matching the convention `expand.ts` documents: a closed folder's listing is
 * not what is on screen, so it is not part of this view of it.
 *
 * `expandStep` builds the same shape inline. It is deliberately left alone rather than folded into
 * this helper: FR-046 / contract D9 require the toolbar's Expand and Collapse all to be UNCHANGED,
 * in code as well as in behaviour, and US4's independent-test promise rests on that.
 */
function toExpandNode(node: NodeApi<TreeNodeData>): ExpandNode {
  const isRoot = node.data.relPath === '';
  return {
    relPath: node.data.relPath,
    kind: node.data.kind,
    open: isRoot ? true : node.isOpen,
    children: isRoot || node.isOpen ? (node.children ?? []).map(toExpandNode) : undefined,
  };
}

function savePersisted(projectId: string, expanded: string[], selectedId: string | null): void {
  try {
    localStorage.setItem(storageKey(projectId), JSON.stringify({ expanded, selectedId }));
  } catch (error) {
    /* storage unavailable → skip */
    logExpected('use-explorer-data: persist the tree state', 'localStorage may be full or unavailable; the tree state is simply not remembered', error);
  }
}

/** A listing failure's own name, and the earlier ones it replaces (#774) — handed to the notice as they are. */
export interface NoticeLink {
  noticeKey: string;
  displaces: readonly string[];
}

/** Is `dir` inside `ancestor` (project-relative; `''` is the root)? Core's ancestor walk, so the two rules agree. */
function isWithin(dir: string, ancestor: string): boolean {
  if (ancestor === '') return dir !== '';
  return ancestorsWithinRoot(dir, '').includes(ancestor);
}

/**
 * 041 FR-003/FR-003c (#278) — is this listing failure a CAUSE, or a casualty of one?
 *
 * ══ THE DEFECT ══
 *
 * One `git worktree remove` produced five dialogs. Every expanded folder under the removed one
 * fails its next listing, and each failure mints its own cause key — `path-missing:<folder>`, keyed
 * on the last segment of the path the errno quotes — so `shouldSuppressForCause` compares five
 * DIFFERENT keys, matches none, and 029 FR-019's one-cause-one-notice rule never engages. The keys
 * were never wrong. Four of those five failures simply were not causes.
 *
 * ══ WHY IT ASKS THE FILESYSTEM RATHER THAN THE OTHER EVENTS ══
 *
 * The tempting implementation waits: buffer the failures briefly, keep the shallowest. 030 FR-036
 * forbids grouping "by time or by window", and FR-003b does not supersede it — but the stronger
 * argument is that waiting is unnecessary. "Is an ancestor of this also gone?" is answerable from
 * this path alone, so a watcher may report the descendants before the folder the user actually
 * removed and the answer is unchanged. That is what makes SC-006f's permutation sweep meaningful:
 * the outcome is identical under all 120 arrival orders because no ordering is ever consulted.
 *
 * BOTH halves are core's, deliberately: `ancestorsWithinRoot` says which paths are in scope and
 * `isSuppressedByAncestor` says what their absence means. This file supplies only the probe, because
 * only it can reach the filesystem — the split Constitution II asks for, and the reason the rule can
 * be asserted at all without an app.
 *
 * A probe that itself fails is treated as PRESENT: refusing to report a real failure because a
 * check about it was inconclusive is the worse error of the two.
 */
async function suppressedByAncestor(
  relDir: string,
  rawError: string,
  projectId: string,
): Promise<boolean> {
  // Paths here are project-relative, so the root is the empty prefix and every proper ancestor of
  // `relDir` is in scope. `relDir` itself is excluded by the walk — it is the thing that failed.
  const ancestors = ancestorsWithinRoot(relDir, '');

  /*
   * ══ RESOLVE ABSENCE FIRST, THEN ASK CORE — RATHER THAN DECIDING HERE (T062) ══
   *
   * This loop used to return `true` the moment it found an absent ancestor, which made it a SECOND
   * statement of the rule `isSuppressedByAncestor` already states. Two statements of one rule is one
   * rule and one lookalike, and it was the lookalike that ran: `ancestor-suppression.test.ts` — the
   * 120-permutation sweep SC-006f rests on, and SC-001's "one cause for five descendants" — exercised
   * core's predicate, which production did not call. Every one of those assertions would have stayed
   * green with the suppression here deleted outright.
   *
   * So the probe stays here, where the IPC is, and the DECISION goes back to the one place that
   * defines it. The cost is that every ancestor is probed rather than stopping at the first absent
   * one: bounded by tree depth, each a cheap `exists`, and paid to keep the rule single-valued.
   *
   * A probe that itself fails is treated as PRESENT — see the header.
   */
  const absent = new Set<string>();
  for (const ancestor of ancestors) {
    const stillThere = await window.throng?.files?.exists?.(ancestor).catch((error: unknown) => {
      logCaught('use-explorer-data: probe an ancestor of a failed listing', error);
      return true;
    });
    if (stillThere === false) absent.add(ancestor);
  }
  if (!isSuppressedByAncestor(relDir, '', (path) => absent.has(path))) return false;

  // The nearest absent ancestor, because `ancestorsWithinRoot` walks outwards from the failure and
  // that is the one a reader of the log is looking for.
  const cause = ancestors.find((ancestor) => absent.has(ancestor));
  // FR-005a — suppression is a PRESENTATION rule. One removal defeating five tree nodes is one
  // notice and five records, so the screen count falls while the log's does not.
  console.warn(
    `[explorer] suppressing "${relDir}" for project ${projectId}: ancestor "${cause}" is also gone. ${rawError}`,
  );
  return true;
}

/**
 * Put `entry` in the place of the entry with its id, in whichever list holds it (050 T061).
 *
 * A `paste` REDO re-recycles the replaced items at a new time, so main hands back a refreshed entry
 * (same id, new `trashedAt`); storing the OLD one would make the next undo look for Recycle-Bin items
 * under a timestamp that no longer exists. An entry without an id, or one the stack does not hold,
 * leaves the stack untouched.
 */
/** What `applyEntry` answers when main refused the entry for good (082 FR-083a). */
const DROPPED = 'dropped' as const;

function withEntry(stack: FileOpUndoStack, entry: FileOpUndoEntry): FileOpUndoStack {
  if (!entry.id) return stack;
  const swap = (list: readonly FileOpUndoEntry[]): FileOpUndoEntry[] =>
    list.map((e) => (e.id === entry.id ? entry : e));
  return { undo: swap(stack.undo), redo: swap(stack.redo) };
}

export function useExplorerData(
  rootFolder: string | null,
  projectId: string,
  treeRef: RefObject<TreeApi<TreeNodeData> | null>,
  rootName: string,
  hiddenPaths: string[],
): ExplorerApi {
  const settings = useAppSettings();
  const confirm = useConfirm();
  const reportFailures = useTransferFailureReporter();
  const services = useServices();
  const { documents, fileOpUndo, projects: projectsClient } = services;
  const globs = settings.explorer.excludeGlobs;
  const globsKey = globs.join(' ');
  const sortOrder = settings.explorer.sortOrder;

  /**
   * Carry a document's language override with the file across a move (016, FR-028e).
   *
   * `moved: false` simply means the file had no override, which is the common case — it is not a
   * failure, and neither is a store that cannot be reached. A file operation must never fail
   * because a preference could not follow it.
   */
  const carryOverride = useCallback(
    (fromRel: string, destDir: string) => {
      const leaf = pathSegments(fromRel).pop() ?? fromRel;
      const to = destDir ? `${destDir}/${leaf}` : leaf;
      void documents.movePath(projectId, fromRel, to).catch((error: unknown) => {
        /* see the doc comment: nothing here is worth failing a move over */
        logCaught('use-explorer-data: carry a language override', error);
      });
    },
    [documents, projectId],
  );

  /*
   * FILE-OPERATION UNDO (024 US3, #85).
   *
   * The stack is per PROJECT and persisted through the daemon, so undo survives a restart: a user
   * who deletes the wrong folder and closes throng before noticing can still put it back. The pure
   * engine in core decides WHAT to reverse; this decides how to apply it, because only the renderer
   * knows the project root that turns an entry's absolute paths back into the confined,
   * root-relative paths the `files.*` bridge accepts.
   *
   * Entries record ABSOLUTE paths deliberately. A relative path is meaningless the moment the
   * project root changes, and a stack that outlives a session must still name the same files.
   */
  const [stack, setStack] = useState<FileOpUndoStack>(emptyStack());
  const stackRef = useRef(stack);
  stackRef.current = stack;

  /** Absolute path for a root-relative one, in the root's own separator style. */
  const toAbs = useCallback(
    (rel: string): string => {
      const root = (rootFolder ?? '').replace(/[\\/]+$/, '');
      const sep = root.includes('\\') ? '\\' : '/';
      return rel ? `${root}${sep}${rel.split('/').join(sep)}` : root;
    },
    [rootFolder],
  );

  /** Root-relative path for an absolute one, or null when it lies outside this project. */
  const toRel = useCallback(
    (abs: string): string | null => {
      const norm = (v: string): string => toForwardSlashes(v).replace(/\/+$/, '');
      const root = norm(rootFolder ?? '');
      const path = norm(abs);
      if (!root || pathCompareKey(path) === pathCompareKey(root)) return null;
      if (!pathCompareKey(path).startsWith(`${pathCompareKey(root)}/`)) return null;
      return path.slice(root.length + 1);
    },
    [rootFolder],
  );

  /** Push an entry and persist the new stack. Recording never fails an operation that succeeded. */
  const pushUndo = useCallback(
    (entry: FileOpUndoEntry) => {
      const next = recordFileOp(stackRef.current, entry);
      stackRef.current = next;
      setStack(next);
      void fileOpUndo.save(projectId, next);
    },
    [fileOpUndo, projectId],
  );

  /**
   * Read this project's persisted history into memory.
   *
   * An entry that names a project which no longer exists is dropped here, on load (050 Assumptions: a
   * cross-project entry exists only while both its projects do) — so removing a project needs no visit
   * to the other project's stack, and an undo of something whose other half is gone is never offered.
   * If the project list cannot be read the stack is used as it is: refusing to show a history because
   * a check about it failed would be the worse error.
   */
  const loadStack = useCallback(async (): Promise<FileOpUndoStack> => {
    const [loaded, list] = await Promise.all([
      fileOpUndo.load(projectId),
      projectsClient.list().catch((error: unknown) => {
        logCaught('use-explorer-data: list projects to prune the undo stack', error);
        return null;
      }),
    ]);
    if (!list) return loaded;
    const live = dropFileOpEntriesNamingProjects(
      loaded,
      list.map((p) => p.id),
    );
    if (live !== loaded) void fileOpUndo.save(projectId, live);
    return live;
  }, [fileOpUndo, projectsClient, projectId]);

  // Load this project's history when it opens. A project with none simply starts empty.
  useEffect(() => {
    let cancelled = false;
    void loadStack().then((loaded) => {
      if (cancelled) return;
      stackRef.current = loaded;
      setStack(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [loadStack]);

  /** This tree's re-read of a stack the window just wrote, while one is in flight — undo waits on it. */
  const stackReread = useRef<Promise<void> | null>(null);

  // The window recorded something in this project's stack (a finished paste, 050 FR-020): re-read it.
  useEffect(
    () =>
      onUndoStacksChanged((ids) => {
        if (!ids.includes(projectId)) return;
        const reread = loadStack().then((loaded) => {
          stackRef.current = loaded;
          setStack(loaded);
        });
        stackReread.current = reread;
        const settled = (): void => {
          if (stackReread.current === reread) stackReread.current = null;
        };
        reread.then(settled, settled);
      }),
    [loadStack, projectId],
  );

  const [childrenMap, setChildrenMap] = useState<Map<string, TreeNodeData[]>>(new Map());
  const [initialOpenState, setInitialOpenState] = useState<OpenMap>({ [ROOT_ID]: true });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedRelPaths, setSelectedRelPaths] = useState<string[]>([]);
  const clipboard = useFileClipboard();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorAction, setErrorAction] = useState<string | null>(null);
  const [errorCause, setErrorCause] = useState<FailureCause | null>(null);
  const [errorSubject, setErrorSubject] = useState<NoticeSubject | null>(null);
  const [errorLink, setErrorLink] = useState<NoticeLink | null>(null);
  const deleteMode = settings.explorer.deleteMode;

  /** Record a failure with what was attempted, what it was about, and how main classified it. */
  const fail = useCallback(
    (message: string | null, action?: string, subject?: NoticeSubject, cause?: FailureCause, link?: NoticeLink) => {
      setError(message);
      setErrorAction(message === null ? null : (action ?? null));
      setErrorSubject(message === null ? null : (subject ?? null));
      setErrorCause(message === null ? null : (cause ?? null));
      setErrorLink(message === null ? null : (link ?? null));
    },
    [],
  );
  /**
   * #774 — the folders whose listing failure this tree has REPORTED, so a later failure of one of their ancestors can
   * name them as replaced. `rm -rf` and `git worktree remove` empty a folder before removing it: the watcher sees
   * `a/b` go while `a` is still there, so `a/b` is rightly its own cause at that moment (041 FR-003a) and the
   * ancestor probe cannot know better. When `a` follows, `a/b` was a casualty after all, and `a`'s notice takes its
   * place instead of joining it — one removal, one notice, naming the folder that went (FR-002).
   */
  const reportedListings = useRef(new Set<string>());
  const failRef = useRef(fail);
  failRef.current = fail;
  /**
   * `nodeSubject`, reachable from the async listing path (030 FR-025).
   *
   * Assigned below, once `kindOf` exists. `fetchChildren` is declared long before it and is only
   * ever CALLED from an effect or a handler, so the ref is always populated by then — and reading
   * it through a ref keeps `fetchChildren`'s identity independent of the loaded tree, which is what
   * stops a re-list from re-running every effect that depends on it.
   */
  const nodeSubjectRef = useRef<(relPath: string) => NoticeSubject>(() => ({ kind: 'none' }));

  // Read directory contents, filter excludes, sort folders-first. No state writes.
  const fetchChildren = useCallback(
    /**
     * `silent` marks a SPECULATIVE read — one the user did not ask for (026 / #197, FR-021).
     *
     * Restoring a project re-reads every folder localStorage remembers as open. Those paths are a
     * guess about a filesystem that may have moved on: a folder renamed or deleted outside throng
     * while the project was closed is *expected* to be gone, and telling the user their remembered
     * expansion could not be listed reports a problem they neither caused nor have. Worse, it names
     * the OLD path, so it reads as though throng has lost track of a folder they renamed on purpose.
     *
     * A read the user DID ask for — clicking a folder open — still reports, because then the
     * failure is about something they are trying to do right now (FR-022).
     */
    async (relDir: string, silent = false): Promise<TreeNodeData[] | null> => {
      const res = await window.throng?.files?.list?.(relDir);
      if (!res || 'error' in res) {
        if (res && 'error' in res) {
          if (silent) {
            // Discarded, not reported — but never invisible. An intermittent restore failure that
            // leaves no trace is how #186 survived four wrong diagnoses (FR-021, SC-013).
            console.warn(
              `[explorer] discarding unresolvable persisted path "${relDir}" for project ${projectId}: ${res.error}`,
            );
          } else if (await suppressedByAncestor(relDir, res.error, projectId)) {
            // 041 FR-003/FR-003c (#278) — a folder whose ancestor also went is a CASUALTY of that
            // ancestor's removal, not a cause of its own. Logged, never raised: FR-005a is explicit
            // that suppression narrows what is SHOWN and never what is recorded.
          } else {
            // FR-025 — "this folder" named nothing; the folder is now the subject, and the action
            // ends where the subject begins: "Couldn't list the contents of Src".
            const keyOf = (dir: string): string => `explorer-listing:${projectId}:${dir}`;
            const replaced = [...reportedListings.current].filter((dir) => isWithin(dir, relDir));
            for (const dir of replaced) reportedListings.current.delete(dir);
            reportedListings.current.add(relDir);
            failRef.current(res.error, 'list the contents of', nodeSubjectRef.current(relDir), res.cause, {
              noticeKey: keyOf(relDir),
              displaces: replaced.map(keyOf),
            });
          }
        }
        return null;
      }
      /*
       * A SUCCESSFUL READ CLEARS NOTHING.
       *
       * This used to clear the error, and directory reads happen constantly — the file watcher
       * reloads every loaded folder on any change, including the change the user's own failed
       * operation did not make. So a real failure ("that name already exists") was wiped off the
       * screen a few hundred milliseconds later by an unrelated background listing, and an error
       * that silently vanishes is exactly what the notification model exists to prevent. Listing a
       * folder is not the user succeeding at the thing they were refused; only the next OPERATION
       * (see `report`) is, and only a dismissal is their acknowledgement.
       */
      return toNodes(res.entries as DirEntry[], relDir, sortOrder)
        .filter((n) => !isExcluded(n.relPath, globs))
        .map((n) => ({
          id: n.id,
          name: n.name,
          kind: n.kind,
          relPath: n.relPath,
          isSymlink: n.isSymlink,
          ...(n.linkTarget !== undefined ? { linkTarget: n.linkTarget } : {}),
        }));
    },
    [globs, projectId, sortOrder],
  );
  const fetchRef = useRef(fetchChildren);
  fetchRef.current = fetchChildren;
  // Latest childrenMap for the live-sync reloader (avoids stale closures).
  const childrenMapRef = useRef(childrenMap);
  childrenMapRef.current = childrenMap;
  /*
   * LATEST-ISSUED LISTING WINS, per folder (gate flake on `explorer-keyboard-selection.e2e.ts:53`).
   *
   * Listings are read concurrently — the watcher's re-read, a finished paste's reconcile, a lazy
   * expand — and their answers can arrive in any order. A read ISSUED before a move, answering after
   * the paste's own re-read, used to be merged over it: the moved file's source row came back and
   * nothing re-read the folder again, so it stayed as a ghost. Each read now takes a ticket when it is
   * issued, and a folder's listing is only replaced by an answer whose ticket is newer than the one
   * already applied. `listingEpoch` is the ticket the current project's restore started at: anything
   * issued before it belongs to a tree that no longer exists.
   */
  const listingTicket = useRef(0);
  const appliedTicket = useRef(new Map<string, number>());
  const listingEpoch = useRef(0);
  /** Whether a listing of `dir` read under `ticket` may still be applied — and if so, claims it. */
  const claimListing = useCallback((dir: string, ticket: number): boolean => {
    if (ticket < listingEpoch.current) return false;
    if (ticket < (appliedTicket.current.get(dir) ?? 0)) return false;
    appliedTicket.current.set(dir, ticket);
    return true;
  }, []);
  // True once the persisted selection has been restored (or there was none). Used
  // to ignore react-arborist's spurious empty onSelect on mount, which would
  // otherwise clobber the restored selection.
  const selectionDone = useRef(false);
  // Open-state to (re)apply once the target nodes exist in the tree (#120): a MOVE
  // migrates a folder's expansion to its new path by prefix, so the moved folder
  // stays open where it lands instead of being stranded at the old, path-keyed id.
  const pendingOpen = useRef<Set<string>>(new Set());
  // A relPath to select once it appears (#122): after a rename the node's id
  // changes, so the old selection no longer matches — re-select the NEW path.
  const pendingSelect = useRef<string | null>(null);

  // Restore on project (or exclude-list) change: load the root + every
  // persisted-open folder, then seed react-arborist's initial open-state.
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    window.throng?.files?.setRoot?.(rootFolder ?? null);
    // A new tree: every listing issued before this point was read for the one it replaces.
    listingEpoch.current = ++listingTicket.current;
    appliedTicket.current.clear();
    if (!rootFolder) {
      setChildrenMap(new Map());
      setInitialOpenState({ [ROOT_ID]: true });
      setSelectedId(null);
      setReady(true);
      return;
    }
    void (async () => {
      const persisted = loadPersisted(projectId);
      const map = new Map<string, TreeNodeData[]>();
      /** The ticket each listing below was issued under — see `claimListing`. */
      const tickets = new Map<string, number>();
      tickets.set('', ++listingTicket.current);
      const rootKids = await fetchRef.current('');
      if (cancelled) return;
      // Prune the document rows whose file has vanished (016, FR-028e) — the backstop for files
      // deleted OUTSIDE throng. Only once the root has been listed (082 FR-032): a root that could not
      // be listed says nothing about which files exist, and the daemon checks the root again itself.
      // Fire-and-forget, deliberately: FR-028e forbids this from sitting on the path that opens a file.
      if (rootKids !== null) {
        void documents.pruneMissing(projectId).catch((error: unknown) => {
          /* a store that cannot be pruned is not a reason to fail opening a project */
          logCaught('use-explorer-data: prune missing document rows', error);
        });
      }
      map.set('', rootKids ?? []);
      await Promise.all(
        // `silent` — these paths are a GUESS about a filesystem that may have moved on while the
        // project was closed. An unresolvable one is discarded and logged, never raised at the user
        // (026 / #197, FR-021).
        persisted.expanded.map(async (rel) => {
          tickets.set(rel, ++listingTicket.current);
          const kids = await fetchRef.current(rel, true);
          if (kids) map.set(rel, kids);
        }),
      );
      if (cancelled) return;
      const open: OpenMap = { [ROOT_ID]: true };
      for (const rel of persisted.expanded) if (map.has(rel)) open[rel] = true;
      // Keep whatever a NEWER read already applied to this tree (a watcher re-read that overtook
      // the restore); everything else comes from the restore itself.
      const overtaken = new Set(appliedTicket.current.keys());
      const claimed = new Set([...map.keys()].filter((dir) => claimListing(dir, tickets.get(dir)!)));
      setChildrenMap((prev) => {
        const next = new Map<string, TreeNodeData[]>();
        for (const dir of overtaken) {
          const kept = prev.get(dir);
          if (kept) next.set(dir, kept);
        }
        for (const [dir, kids] of map) if (claimed.has(dir)) next.set(dir, kids);
        return next;
      });
      setInitialOpenState(open);
      setSelectedId(persisted.selectedId);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [rootFolder, projectId, globsKey, documents, claimListing]);

  /*
   * #470 — a change of `explorer.sortOrder` re-sorts every loaded folder in place, straight away.
   * Nothing is re-read: the entries have not changed, only their order, so a re-listing would cost a
   * round-trip per open folder to learn nothing. Listings fetched after the change are sorted by
   * `fetchChildren` itself.
   */
  const appliedSortOrder = useRef(sortOrder);
  useEffect(() => {
    if (appliedSortOrder.current === sortOrder) return;
    appliedSortOrder.current = sortOrder;
    setChildrenMap((prev) => new Map([...prev].map(([dir, kids]) => [dir, sortNodes(kids, sortOrder)])));
  }, [sortOrder]);

  // The project's hidden list, applied on top of the global excludeGlobs. Its entries are globs (#827).
  const isHidden = useMemo(() => compileExcluder(hiddenPathGlobs(hiddenPaths)), [hiddenPaths]);

  /*
   * 081 US8 (FR-070, FR-072a) — which listed entries git ignores, per folder: `dir → relPaths` (no trailing `/`).
   *
   * A listing is drawn the moment it arrives; this is asked AFTER, so the tree never waits on git and the ignored rows
   * fade in when the answer lands. Asked per listing, when a folder's entries load or change (`askedFor` remembers
   * which entries each folder was last asked about, so a re-sort or an unchanged re-read asks nothing), and for every
   * listed folder again when the watch reports a `.gitignore` change. The asks of one burst go out together after
   * {@link IGNORE_ASK_SETTLE_MS}, each with the folder's latest entries.
   */
  const [ignoredByDir, setIgnoredByDir] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
  const askedFor = useRef(new Map<string, string>());
  const ignoreAsks = useRef<{ dirs: Set<string>; timer: ReturnType<typeof setTimeout> | null }>({ dirs: new Set(), timer: null });
  const ignoreGeneration = useRef(0);
  const askIgnored = useCallback((dirs: Iterable<string>): void => {
    const pending = ignoreAsks.current;
    for (const dir of dirs) pending.dirs.add(dir);
    if (pending.timer !== null || pending.dirs.size === 0) return;
    pending.timer = setTimeout(() => {
      pending.timer = null;
      const ask = window.throng?.files?.ignored;
      const batch = [...pending.dirs];
      pending.dirs.clear();
      if (!ask) return;
      const generation = ignoreGeneration.current;
      for (const dir of batch) {
        const kids = childrenMapRef.current.get(dir) ?? [];
        const signature = listingSignature(kids);
        askedFor.current.set(dir, signature);
        const settle = (ignored: readonly string[]): void => {
          // A newer tree, or a newer listing of this folder, has its own question in flight.
          if (generation !== ignoreGeneration.current || askedFor.current.get(dir) !== signature) return;
          const next = new Set(ignored.map((p) => (p.endsWith('/') ? p.slice(0, -1) : p)));
          setIgnoredByDir((prev) => {
            const was = prev.get(dir);
            if (was ? sameSet(was, next) : next.size === 0) return prev;
            const map = new Map(prev);
            map.set(dir, next);
            return map;
          });
        };
        if (kids.length === 0) {
          settle([]);
          continue;
        }
        ask(kids.map((k) => (k.kind === 'folder' ? `${k.relPath}/` : k.relPath))).then(
          (res) => settle(res?.ignored ?? []),
          (error: unknown) => logCaught('use-explorer-data: ask which entries git ignores', error),
        );
      }
    }, IGNORE_ASK_SETTLE_MS);
  }, []);

  // A new tree forgets the old one's answers; one still in flight is dropped by its generation.
  useEffect(() => {
    ignoreGeneration.current += 1;
    askedFor.current.clear();
    setIgnoredByDir(new Map());
  }, [rootFolder, projectId]);

  // A folder whose entries were never asked about, or have changed since, is asked about now.
  useEffect(() => {
    const changed: string[] = [];
    for (const [dir, kids] of childrenMap) {
      if (askedFor.current.get(dir) !== listingSignature(kids)) changed.push(dir);
    }
    askIgnored(changed);
  }, [childrenMap, askIgnored]);

  // Git is one of the external programs the user may set, allow or deny (082 FR-014c): when their stored values change, what
  // fades is asked again for every listed folder, so enabling git fades the ignored entries now and denying it stops
  // the fading, without a reload of the project.
  useEffect(() => {
    const programs = window.throng?.externalPrograms;
    if (!programs) return undefined;
    return programs.onChanged(() => {
      askedFor.current.clear();
      askIgnored(childrenMapRef.current.keys());
    });
  }, [askIgnored]);

  useEffect(
    () => () => {
      const pending = ignoreAsks.current;
      if (pending.timer !== null) clearTimeout(pending.timer);
      pending.timer = null;
      pending.dirs.clear();
    },
    [],
  );

  // Derive react-arborist data (single root node + nested loaded children),
  // dropping any entry the project has hidden (reactive — no re-fetch needed).
  // An entry git ignores, or one beneath an ignored folder, is marked `ignored` (081 FR-070).
  const data = useMemo<TreeNodeData[]>(() => {
    const build = (dir: string, inIgnored: boolean): TreeNodeData[] => {
      const ignoredHere = ignoredByDir.get(dir);
      return (childrenMap.get(dir) ?? [])
        .filter((k) => !isHidden(k.relPath))
        .map((k) => {
          const ignored = inIgnored || (ignoredHere?.has(k.relPath) ?? false);
          const node: TreeNodeData = ignored ? { ...k, ignored } : { ...k };
          return k.kind === 'folder' ? { ...node, children: build(k.relPath, ignored) } : node;
        });
    };
    return [
      { id: ROOT_ID, name: rootName, kind: 'folder', relPath: '', isSymlink: false, children: build('', false) },
    ];
  }, [childrenMap, rootName, isHidden, ignoredByDir]);

  // Snapshot the currently-open folder relPaths from react-arborist (the source
  // of truth for open-state), excluding the always-open root.
  const snapshotOpen = useCallback((): string[] => {
    const api = treeRef.current;
    if (!api) return [];
    const open: string[] = [];
    const walk = (node: NodeApi<TreeNodeData>): void => {
      for (const child of node.children ?? []) {
        if (child.data.kind === 'folder' && child.isOpen && child.data.relPath !== '') {
          open.push(child.data.relPath);
        }
        walk(child);
      }
    };
    walk(api.root);
    return open;
  }, [treeRef]);

  /**
   * #386 — the folders whose contents are ON SCREEN: open, under a chain of open ancestors. `null`
   * before the tree has mounted, when nothing is known to be hidden.
   *
   * Unlike {@link snapshotOpen} this stops at a closed folder: a folder that is itself open but sits
   * inside a collapsed one is remembered as open, and is still not something the user can see.
   */
  const visibleOpenRef = useRef<() => Set<string> | null>(() => null);
  visibleOpenRef.current = (): Set<string> | null => {
    const api = treeRef.current;
    if (!api) return null;
    const shown = new Set<string>();
    const walk = (node: NodeApi<TreeNodeData>): void => {
      for (const child of node.children ?? []) {
        if (child.data.kind !== 'folder' || !child.isOpen) continue;
        shown.add(child.data.relPath);
        walk(child);
      }
    };
    walk(api.root);
    return shown;
  };

  const persist = useCallback(
    (sel: string | null) => {
      if (projectId) savePersisted(projectId, snapshotOpen(), sel);
    },
    [projectId, snapshotOpen],
  );

  // Restore the persisted selection. The tree api + the target node may not be
  // present (or a load may transiently clear the selection) on the first ready
  // renders under load, so poll briefly: re-apply until react-arborist confirms
  // the node is selected, then stop (so it never fights later user clicks).
  useEffect(() => {
    selectionDone.current = false; // re-arm per project
  }, [projectId]);
  useEffect(() => {
    if (!ready || selectedId === null || selectionDone.current) return;
    const id = selectedId === '' ? ROOT_ID : selectedId;
    let applyTries = 0;
    const timer = setInterval(() => {
      const api = treeRef.current;
      const node = api?.get(id);
      // Keep waiting (cheaply) until the tree mounts + the node loads — don't
      // spend the retry budget on that.
      if (!node) return;
      if (node.isSelected || applyTries++ > 20) {
        selectionDone.current = true;
        clearInterval(timer);
        return;
      }
      // `{ focus: false }` — HIGHLIGHT the open file's row without moving KEYBOARD FOCUS into the tree
      // (issue 144). react-arborist's `select` otherwise dispatches a focus to the node, and its
      // row renderer `.focus()`es that row in an effect whenever the node is focused — so this
      // programmatic sync (which runs on every load, project switch and tab switch, to keep the tree
      // highlight in step with the active editor) would yank DOM focus OUT of the editor and into
      // "File Explorer" every time, overriding the active-panel focus. Selection is a highlight; it
      // must not steal the caret.
      api?.select(id, { focus: false });
    }, 50);
    // Safety stop after ~12s so the interval can't leak.
    const stop = setTimeout(() => clearInterval(timer), 12_000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [ready, selectedId, projectId, treeRef]);

  // Re-read directories and merge. With no argument every currently-loaded dir is
  // re-read (US2 watcher-driven live sync). Given explicit dirs, only those already
  // loaded are re-read (plus the always-loaded root) — used to reconcile from an
  // awaited operation result (see paste), which converges the tree even when the
  // fs-watch re-read is missed or coalesced. Folders that vanished are dropped; new
  // entries appear. react-arborist keeps open + selected state by id, so
  // expansion/selection are preserved for survivors.
  //
  // `speculative` marks a re-read nobody asked for — the watcher's. It defaults to "no dirs given",
  // and the watcher's TARGETED re-read (#482) passes it explicitly, so a folder it names that the
  // user cannot see stays as quiet as it is in a full re-read.
  const reloadDirs = useCallback(async (
    dirs?: readonly string[],
    speculative = dirs === undefined,
  ): Promise<Set<string>> => {
    const loaded = childrenMapRef.current;
    const keys = (dirs ?? [...loaded.keys()]).filter((k) => k === '' || loaded.has(k));
    if (keys.length === 0) return new Set();
    /*
     * #386 — a watcher-driven re-read of a folder the user cannot see is SPECULATIVE (026 FR-021).
     *
     * Collapsing hides a folder but keeps its listing, so this reload re-reads folders the user closed
     * long ago; one deleted outside throng then raised "Couldn't list the contents of …" for something
     * nothing on screen was showing. 004 FR-010 scopes live reflection to the expanded parts of the
     * tree, and 041 FR-003a's one notice for an EXPANDED folder that vanished still stands. A failed
     * silent read still drops the folder from the cache below. Explicit `dirs` come from an operation
     * the user just made, and keep reporting.
     */
    const visible = speculative ? visibleOpenRef.current() : null;
    const results = await Promise.all(
      keys.map(async (k) => {
        const ticket = ++listingTicket.current; // taken as the read is ISSUED — see `claimListing`
        return [k, await fetchRef.current(k, visible !== null && k !== '' && !visible.has(k)), ticket] as const;
      }),
    );
    // The child relPaths that EXIST after this re-read, across every dir we reloaded.
    // Returned so callers can bound a stale pending open/select target: a move/rename
    // whose node never materialised must not linger and later act on a same-named
    // node created at that exact path (Finding 2).
    //
    // A read issued before one already applied to the same folder answers about an older disk, and
    // is dropped (`claimListing`) — that folder's present children are the newer listing's.
    const applied = results.filter(([k, , ticket]) => claimListing(k, ticket));
    const present = new Set<string>();
    for (const [k, kids, ticket] of results) {
      const shown = applied.some(([a, , t]) => a === k && t === ticket) ? kids : childrenMapRef.current.get(k);
      if (shown) for (const kid of shown) present.add(kid.relPath);
    }
    if (applied.length === 0) return present;
    setChildrenMap((prev) => {
      const next = new Map(prev);
      let changed = false;
      for (const [k, kids] of applied) {
        if (kids) {
          if (!sameEntries(prev.get(k), kids)) {
            next.set(k, kids);
            changed = true;
          }
        } else if (k !== '' && prev.has(k)) {
          next.delete(k); // a loaded folder disappeared
          changed = true;
        }
      }
      // No real change (e.g. a spurious watch event) → keep the SAME map ref so
      // react-arborist doesn't rebuild and lose open/selection state.
      return changed ? next : prev;
    });
    return present;
  }, [claimListing]);

  /**
   * The watcher's re-read (#482): the loaded folders among `dirs`, or every loaded folder when the
   * report could not name its directories.
   *
   * A folder that has LEFT its parent's listing is then re-read too, with whatever was loaded beneath
   * it. That is what the full re-read used to do for it by accident — and it is what keeps 041
   * FR-003a's one notice for an EXPANDED folder deleted outside throng, while a collapsed one is
   * dropped quietly (#386), and nothing stale survives in the cache to reappear if the name returns.
   */
  const reloadChanged = useCallback(async (dirs?: readonly string[]): Promise<void> => {
    if (!dirs) {
      await reloadDirs();
      return;
    }
    const loaded = childrenMapRef.current;
    const targets = dirs.filter((d) => d === '' || loaded.has(d));
    if (targets.length === 0) return;
    const before = targets.flatMap((d) =>
      (loaded.get(d) ?? []).filter((kid) => kid.kind === 'folder').map((kid) => kid.relPath),
    );
    const present = await reloadDirs(targets, true);
    const gone = before.filter((p) => !present.has(p));
    if (gone.length === 0) return;
    const beneath = [...loaded.keys()].filter((k) => gone.some((g) => k === g || k.startsWith(`${g}/`)));
    if (beneath.length > 0) await reloadDirs(beneath, true);
  }, [reloadDirs]);

  // 026 / #186 (FR-010a) — live sync has stopped for good. Until now the tree just froze, which is
  // indistinguishable from a project in which nothing is happening; the user keeps acting on a
  // listing that has quietly stopped being true. Reported as an ordinary dismissable error notice.
  useEffect(() => {
    if (!rootFolder) return;
    return window.throng?.files?.onWatchFailed?.(({ reason }) => {
      /*
        * 030 FR-025 — the FOLDER being watched is the subject, so the action stops standing in for
        * it ("keep this folder up to date" named nothing at all).
        *
        * The MESSAGE is deliberately untouched. `editor-stranded-restart.e2e.ts:163` asserts this
        * exact sentence is ABSENT after a recovery, and an assertion of absence is silently
        * satisfied by any rewording — changing it here would turn someone else's guard into a
        * no-op without a single test going red. It restates no subject, so FR-023 is not at stake.
        */
      failRef.current(
        watchFailureMessage(reason),
        'keep watch on',
        nodeSubjectRef.current(''),
      );
    });
  }, [rootFolder]);

  /*
   * Live sync (US2): re-read the loaded directories a watcher report touched.
   *
   * #482 — every report used to re-read EVERY folder loaded this session, one `files:list` round
   * trip each, so steady churn anywhere under the root cost the whole tree once a second. A report
   * that names its directories (`relDirs`) now costs those of them that are loaded — none at all for
   * churn under a folder nobody opened. A report that cannot name them still re-reads everything.
   */
  useEffect(() => {
    if (!rootFolder) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    /** The directories the reports in this coalescing window named, or null once one named none. */
    let named: Set<string> | null = new Set();
    /** Whether a report in this coalescing window named a `.gitignore` (081 FR-072a). */
    let rulesChanged = false;
    const off = window.throng?.files?.onChange?.((evt) => {
      if (evt?.ignoreRulesChanged) rulesChanged = true;
      if (named) {
        if (evt?.relDirs) for (const d of evt.relDirs) named.add(d);
        else named = null;
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const dirs = named;
        const rules = rulesChanged;
        named = new Set();
        rulesChanged = false;
        const reread = reloadChanged(dirs ? [...dirs] : undefined);
        // 081 FR-072a — a changed `.gitignore` can move any listed entry, in any folder: once the re-read has
        // landed, ask git about every listed folder again.
        if (rules) {
          reread.then(
            () => {
              askedFor.current.clear();
              askIgnored(childrenMapRef.current.keys());
            },
            (error: unknown) => logCaught('use-explorer-data: re-read after a .gitignore change', error),
          );
        }
      }, 80); // coalesce bursts
    });
    return () => {
      if (timer) clearTimeout(timer);
      off?.();
    };
  }, [rootFolder, reloadChanged, askIgnored]);

  /**
   * Ensure a folder's children are loaded (lazy, on first open).
   *
   * 033 US4 — it now HANDS BACK that listing, which is purely additive: every existing caller
   * ignores the value and behaves exactly as before (FR-046/D9 — the toolbar's Expand is one of
   * them and is untouched). `expandChildren` needs it because `data` is rebuilt by a React render
   * that has not happened yet on the tick a folder is first loaded in, so a folder opened a moment
   * ago still renders as childless — reading the listing itself is the only way to name the
   * children of a folder that was CLOSED when the user asked for this (FR-042).
   *
   * `undefined` means the listing FAILED (the folder is gone, or unreadable). That is the signal
   * `expandChildren` refuses to open on, which is what keeps FR-043/SC-009 true rather than hopeful.
   */
  const ensureLoaded = useCallback(
    async (rel: string, silent = false): Promise<TreeNodeData[] | undefined> => {
      const cached = childrenMap.get(rel);
      if (cached !== undefined) return cached;
      const ticket = ++listingTicket.current;
      const kids = await fetchRef.current(rel, silent);
      // A newer listing of this folder already landed (a watcher re-read overtook this one): it wins.
      if (!kids) return undefined;
      if (!claimListing(rel, ticket)) return childrenMapRef.current.get(rel) ?? kids;
      setChildrenMap((p) => new Map(p).set(rel, kids));
      return kids;
    },
    [childrenMap, claimListing],
  );

  // #120 — reconcile the two independent "is it open?" signals so they can never
  // disagree. react-arborist decides open-ness from its own open map (keyed by id
  // = relPath), which is NOT migrated when a folder moves and is NOT pruned when a
  // folder disappears. A stale entry — left by a move, or restored from
  // localStorage — makes a folder render OPEN while its children were never
  // loaded: `build(dir)` yields `[]` for an unloaded folder, indistinguishable
  // from a genuinely empty one, so it wedges open-but-empty and never loads.
  //
  // The cure is to make "open" self-healing: whenever react-arborist reports a
  // folder open but we have not loaded its children, load them. An unloaded folder
  // thus resolves to its real contents (or provably nothing), and the chevron +
  // glyph always end up agreeing with what is actually shown.
  //
  // #386 — a folder open inside a COLLAPSED one is healed silently: nothing on screen shows it, so a
  // folder that has gone is not the user's problem yet (026 FR-021). A failed silent load changes no
  // state, so it cannot re-trigger this effect.
  useEffect(() => {
    const api = treeRef.current;
    if (!api) return;
    const walk = (node: NodeApi<TreeNodeData>, shown: boolean): void => {
      for (const child of node.children ?? []) {
        const rel = child.data.relPath;
        if (child.data.kind === 'folder' && rel !== '' && child.isOpen && !childrenMap.has(rel)) {
          void ensureLoaded(rel, !shown);
        }
        walk(child, shown && child.isOpen);
      }
    };
    walk(api.root, true);
  }, [data, childrenMap, ensureLoaded, treeRef]);

  // #120 — drain the migrated open-state a MOVE queued (see `drop`). Once the node
  // exists at its NEW path, open it; the self-healing effect above then loads its
  // children. Runs on every data change until the target has appeared.
  useEffect(() => {
    if (pendingOpen.current.size === 0) return;
    const api = treeRef.current;
    if (!api) return;
    let opened = false;
    for (const rel of [...pendingOpen.current]) {
      if (api.get(rel)) {
        pendingOpen.current.delete(rel);
        api.open(rel);
        opened = true;
      }
    }
    // Finding 5 — persist the migrated expansion the instant it applies, so a MOVE
    // survives an IMMEDIATE close/reload (not only the next user toggle/select). Do it
    // explicitly and intentionally here rather than leaning on api.open's onToggle
    // side-effect. Guarded on `opened`, so it fires once per real migration and never on
    // the no-op runs this effect makes on every unrelated data change — no localStorage
    // thrash.
    if (opened) persist(selectedId);
  }, [data, treeRef, persist, selectedId]);

  // #122 — drain a pending re-selection (see `onRename`). react-arborist re-keys
  // the renamed node, so the old selectedId no longer matches; re-select the new
  // path once it appears. Selecting never opens an editor (that only happens on a
  // row click), so the rename cannot fire an open-file intent.
  useEffect(() => {
    const rel = pendingSelect.current;
    if (rel === null) return;
    const api = treeRef.current;
    if (api?.get(rel)) {
      pendingSelect.current = null;
      // 026 — TAKE FOCUS HERE, unlike every other programmatic select in this file.
      //
      // Issue 144's `{ focus: false }` is right for the editor-sync select (see the selection
      // restore above): that one runs on every load, project switch and tab switch to keep the
      // tree's highlight in step with the active editor, and it must never yank the caret out of
      // the text the user is typing in.
      //
      // THIS drain is a different animal. It is reached only from `onRename`, which is only ever
      // reached from the tree's own inline editor — so the user is, by construction, working in
      // the tree and has just finished an action there. Suppressing focus left the pane dead to
      // the keyboard afterwards: arrows stopped moving the selection and F2 would not start
      // another rename until the tree was clicked again.
      //
      // Cancelling a rename never had this problem, which is what pins the cause here rather than
      // on the input unmounting — Escape takes neither path and keeps focus fine.
      api.select(rel);
    }
  }, [data, treeRef]);

  const onToggle = useCallback(
    (id: string) => {
      // react-arborist also fires onToggle for its INTERNAL root (e.g. during
      // closeAll), whose id is not one of our nodes. Only act on a real folder
      // node — otherwise we'd try to list a bogus path (ENOENT).
      const node = treeRef.current?.get(id);
      if (node && node.data.kind === 'folder' && node.data.relPath !== '') {
        void ensureLoaded(node.data.relPath);
      }
      // Persist the new open-state (the snapshot runs after react-arborist has
      // applied the toggle — onToggle fires post-op).
      persist(selectedId);
    },
    [ensureLoaded, persist, selectedId, treeRef],
  );

  const onSelect = useCallback(
    (nodes: NodeApi<TreeNodeData>[]) => {
      // react-arborist emits an empty onSelect on mount; ignore it until the
      // persisted selection has been restored, so it can't clobber it.
      if (nodes.length === 0 && !selectionDone.current) return;
      const sel = nodes.length > 0 ? nodes[nodes.length - 1].data.relPath : null;
      setSelectedId(sel);
      setSelectedRelPaths(nodes.map((n) => n.data.relPath));
      persist(sel);
    },
    [persist],
  );

  const expandStep = useCallback(() => {
    const api = treeRef.current;
    if (!api) return;
    // Build the open/closed view from react-arborist (the source of truth).
    const toExpand = (node: NodeApi<TreeNodeData>): ExpandNode => ({
      relPath: node.data.relPath,
      kind: node.data.kind,
      open: node.data.relPath === '' ? true : node.isOpen,
      children: node.isOpen || node.data.relPath === '' ? (node.children ?? []).map(toExpand) : undefined,
    });
    const rootNode = api.root.children?.[0];
    if (!rootNode) return;
    const rootExpand = toExpand(rootNode);

    const anchorRel =
      selectedId == null
        ? ''
        : selectedId !== '' && api.get(selectedId)?.data.kind === 'file'
          ? parentRel(selectedId)
          : selectedId;
    const targets = nextExpandTargets(rootExpand, anchorRel);
    if (targets.length === 0) return;

    void Promise.all(targets.map((t) => ensureLoaded(t)))
      .then(() => {
        const a = treeRef.current;
        if (!a) return;
        for (const t of targets) a.open(t);
        persist(selectedId);
      })
      // A `files.list` that REJECTS (the channel is gone, the handler threw) is not the failure
      // `fetchChildren` reports — that one resolves with an `error` and is already announced. This
      // one escapes as an unhandled rejection, which is invisible to the user and to the suite.
      // Nothing is expanded and nothing is claimed to have been; the console keeps the trace.
      // (See `expandChildren` for why this line touches the toolbar's path despite D9.)
      .catch((error: unknown) => console.error('[explorer] expand step failed', error));
  }, [treeRef, selectedId, ensureLoaded, persist]);

  const collapseAll = useCallback(() => {
    const api = treeRef.current;
    if (!api) return;
    api.closeAll();
    api.open(ROOT_ID); // the root stays open
    persist(selectedId);
  }, [treeRef, selectedId, persist]);

  /*
   * 033 US4 — COLLAPSE ALL CHILDREN (FR-039/FR-040, contract D1–D3).
   *
   * Which folders to close is decided by the pure core over the same `ExpandNode` view the
   * toolbar's Expand reads, deepest-first — so they close in ONE pass and no child outlives its
   * parent's collapse (C2). The anchor is excluded by construction, which is what leaves the folder
   * itself open (C1/D1), and makes the project root a case that needs no special handling: the root
   * is the tree, and it is never a descendant of itself (D3).
   *
   * Nothing expanded beneath it → an empty target list → we change nothing and error on nothing
   * (D2). The early return also keeps a no-op off localStorage.
   *
   * ══ "EXPANDED" MEANS EXPANDED AND ON SCREEN — decided, not defaulted (033 review, MINOR 5) ══
   *
   * A descendant behind a CLOSED ancestor is invisible to this action and stays that way: open `a`,
   * open `a/b`, close `a`, then Collapse All Children on `a` — `a/b` is not closed, and `persist`
   * still records it, so reopening `a` shows `b` expanded again. That is the intended behaviour, and
   * the two halves are one mechanism rather than a bug and its symptom:
   *
   *  - `toExpandNode` gives a closed folder `children: undefined`, per `expand.ts`'s convention that
   *    a closed folder's listing is not what is on screen — so the walk stops at a closed ancestor.
   *  - `snapshotOpen` records `isOpen` regardless of ancestry, which is exactly what makes reopening
   *    a folder restore the shape it had (026 / #197). Pruning it would delete the tree's memory as a
   *    side effect of a collapse the user aimed at something they could see.
   *
   * FR-039 is written for a folder the user can see and act on — it requires the anchor to be left
   * "itself open", which only means anything for an anchor that WAS open. Collapsing an ancestor has
   * already achieved everything the user could observe; re-deciding the hidden state beneath it would
   * be this action reaching past what it was pointed at. Recorded in contracts §B.2 (D1).
   */
  const collapseChildren = useCallback(
    (relPath: string): void => {
      const api = treeRef.current;
      const rootNode = api?.root.children?.[0];
      if (!api || !rootNode) return;
      const targets = descendantOpenFolders(toExpandNode(rootNode), relPath);
      if (targets.length === 0) return;
      for (const target of targets) api.close(target);
      // D8 — persist exactly as a manual collapse does: same key, same shape, so the result
      // survives a project switch and a reload (FR-045).
      persist(selectedId);
    },
    [treeRef, persist, selectedId],
  );

  /*
   * 033 US4 — EXPAND ALL CHILDREN (FR-041 to FR-043, contract D4–D7, D10).
   *
   * ONE LEVEL, and every folder it opens has its children loaded first — the `ensureLoaded` →
   * `open` → `persist` path a chevron click and `expandStep` already take, which is the whole of
   * FR-043 and SC-009. The failure it must not reproduce is #120: a folder marked open whose
   * children were never loaded renders as an empty folder that never fills, because `build(dir)`
   * cannot tell "not loaded" from "genuinely empty".
   *
   * So a folder is opened ONLY once its own listing has come back. A listing that fails — the
   * folder was deleted between the right-click and the click — leaves that folder closed rather
   * than open-and-lying, and `fetchChildren` has already reported the failure.
   */
  const expandChildren = useCallback(
    (relPath: string): void => {
      /*
       * The `.catch` is not decoration (033 review, MINOR 6).
       *
       * `fetchChildren` reports the failure it can SEE: `files.list` resolving with an `error`. A
       * REJECTED invoke — the channel torn down mid-expand, the handler throwing — takes a different
       * route out: `ensureLoaded` rejects, `Promise.all` rejects, and this `void`-ed async function
       * rejects with nobody listening. That is an unhandled rejection: no opens, no notice, no trace,
       * and a test that would pass through it.
       *
       * It logs rather than raising a notice, deliberately. The renderer has no message for "the IPC
       * channel threw" that is not a raw error string on screen, and the app's failure model forbids
       * that; what the user sees instead is a tree that did not expand, which is the truth. The
       * anchor stays open — D5 opened it on a listing that DID arrive.
       *
       * `expandStep` above carries the same guard for the same reason. Adding it there touches the
       * toolbar's code, which contract D9 puts off limits; the exemption is recorded in
       * `contracts/explorer-actions.md` rather than taken quietly, because a fix applied to the new
       * copy of a shared shape and not the old one leaves the defect where it started.
       */
      void (async () => {
        if (!treeRef.current) return;
        // D5/FR-042 — a CLOSED anchor opens itself first, and its listing is what names the
        // children to open. Loaded before the open, for the same reason every other folder is.
        const anchorKids = await ensureLoaded(relPath);
        const api = treeRef.current;
        if (!api || anchorKids === undefined) return;
        // The root is always open and is keyed by ROOT_ID, not by its (empty) relPath.
        if (relPath !== '') api.open(relPath);

        /*
         * The immediate child folders, decided by the pure core (C4) over the listing just
         * guaranteed above rather than over the rendered rows: `data` is rebuilt by a React render
         * that has not happened yet on this tick, so a folder opened a moment ago still renders as
         * childless and would expand into nothing at all.
         *
         * D7 — the project's hidden paths are applied here because they are applied to `data` and
         * not to the listing; the global exclude globs were already applied by `fetchChildren`. An
         * excluded folder is not in the tree, so it is not something to expand into.
         */
        const anchorView: ExpandNode = {
          relPath,
          kind: 'folder',
          open: true,
          children: anchorKids.map((kid) => ({
            relPath: kid.relPath,
            kind: kid.kind,
            open: false,
          })),
        };
        const targets = immediateChildFolders(anchorView, relPath).filter((r) => !isHidden(r));
        if (targets.length === 0) return;

        // D10 — the loads are issued TOGETHER and the opens applied in ONE pass, exactly as
        // `expandStep` does, so a folder with hundreds of children does not appear to hang.
        // Each target reports whether its own listing arrived; only those are opened (D6).
        const loaded = await Promise.all(
          targets.map(async (target) => ((await ensureLoaded(target)) === undefined ? null : target)),
        );
        const a = treeRef.current;
        if (!a) return;
        for (const target of loaded) if (target !== null) a.open(target);
        persist(selectedId);
      })().catch((error: unknown) => console.error('[explorer] expand all children failed', error));
    },
    [treeRef, ensureLoaded, isHidden, persist, selectedId],
  );

  /*
   * #794 — the row a reveal lands on flashes, so the eye finds it. One path at a time: a newer reveal
   * replaces the flash, and the timer only clears the flash it set (`tick` keeps two reveals of one row apart).
   */
  const [flash, setFlash] = useState<{ relPath: string; tick: number } | null>(null);
  const flashTick = useRef(0);
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash((f) => (f === flash ? null : f)), FLASH_DURATION_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  // US6 (#137) — reveal a file IN THIS TREE: lazily load and open each ancestor (shallow → deep so
  // each level's children exist before the next opens), then select the file and flash it.
  //
  // #794 — every reveal goes through here: Follow the active file (an editor's or a preview's) and Find
  // in File Explorer. The select scrolls the row to the MIDDLE of the pane once its folders are open;
  // react-window's default ('smart') put a row that was just out of view at the pane's edge. A row
  // already in view is centred too (the #419 guard lets a centred scroll through); only the list's top
  // or bottom stops it short of the middle line.
  const revealInTree = useCallback(
    async (relPath: string, opts?: { focus?: boolean; silent?: boolean }): Promise<void> => {
      if (!treeRef.current || !relPath) return;
      const silent = opts?.silent ?? false;
      const ancestors: string[] = [];
      for (let p = parentRel(relPath); p !== ''; p = parentRel(p)) ancestors.unshift(p);
      for (const dir of ancestors) {
        // A folder that cannot be listed ends the walk: nothing below it can be shown either.
        if (!(await ensureLoaded(dir, silent))) return;
        treeRef.current?.open(dir);
      }
      const parent = parentRel(relPath);
      if (parent) await ensureLoaded(parent, silent);
      const a = treeRef.current;
      if (!a || !a.get(relPath)) return;
      a.select(relPath, { focus: opts?.focus ?? true, align: 'center' });
      flashTick.current += 1;
      setFlash({ relPath, tick: flashTick.current });
      persist(relPath);
    },
    [treeRef, ensureLoaded, persist],
  );

  /*
   * REVEAL WHAT A PASTE PLACED (050 FR-025b, R12).
   *
   * The window queues a finished run's placed paths under the project they landed in
   * (`transfer-completion.tsx` → `pending-reveal.ts`); this tree drains ITS project's queue whenever it
   * is ready. That one rule covers both cases the requirement names: the run ended while this project
   * was showing (drained at once), and it ended while another was (drained when the user next shows
   * this one — never by switching to it).
   *
   * Three steps, because each depends on the one before: re-read the folders the items landed in (so
   * the new rows exist), open every ancestor shallow → deep (so the rows are visible), then select the
   * rows — which can only happen once React has rendered them, so the selection is a PENDING target
   * drained from the data effect below, exactly as the rename's re-selection is.
   *
   * ══ WHICH COMMIT MAY GIVE UP ON A ROW ══
   *
   * The drain runs as a passive effect, and a passive effect can run AFTER the async steps above have
   * finished while still belonging to an OLDER commit — one rendered before the placed folder's listing
   * landed. Measured on the gate (`explorer-keyboard-selection.e2e.ts`): the source folder's re-read
   * committed first, the reveal's listing of the target arrived before that commit's effects had run,
   * and the stale effect saw the placed row absent with the steps "done" and dropped the reveal — the
   * folder opened and nothing was selected. An absent row there means "not rendered yet", not "gone".
   *
   * So the steps record the tick they end on (`placedTick`), and only a commit that has rendered that
   * tick — and therefore every listing and open the steps queued before it — may conclude a row is
   * absent. An earlier commit can still SELECT a row it already has; it just cannot give up on one.
   */
  const [revealTick, setRevealTick] = useState(0);
  /** The last tick requested, read synchronously — `revealTick` only says what a commit has rendered. */
  const revealTickRequested = useRef(0);
  const bumpReveal = useCallback((): number => {
    revealTickRequested.current += 1;
    setRevealTick(revealTickRequested.current);
    return revealTickRequested.current;
  }, []);
  useEffect(() => subscribeReveal(() => void bumpReveal()), [bumpReveal]);
  const ensureLoadedRef = useRef(ensureLoaded);
  ensureLoadedRef.current = ensureLoaded;
  const pendingPlaced = useRef<string[]>([]);
  /**
   * The tick whose commit carries the placed rows' listings and opened folders; until a commit has
   * rendered it, an absent row is awaited. `null` while no reveal is pending.
   */
  const placedTick = useRef<number | null>(null);
  useEffect(() => {
    if (!ready || !treeRef.current || !hasPendingReveal(projectId)) return;
    const rels = takeReveal(projectId)
      .map(toRel)
      .filter((r): r is string => r !== null && r !== '');
    if (rels.length === 0) return;
    void (async () => {
      const parents = [...new Set(rels.map(parentRel))];
      await reloadDirs(parents);
      const ancestors = new Set<string>();
      for (const rel of rels) for (let p = parentRel(rel); p !== ''; p = parentRel(p)) ancestors.add(p);
      for (const dir of [...ancestors].sort((a, b) => a.split('/').length - b.split('/').length)) {
        await ensureLoadedRef.current(dir);
        treeRef.current?.open(dir);
      }
      pendingPlaced.current = rels;
      // Re-run the drain below once the rows are rendered — and only from the commit that has them.
      placedTick.current = bumpReveal();
    })();
    // `revealTick` is a trigger, not an input. The loader is read through a ref: its identity changes
    // with every listing it adds, and re-running this effect mid-flight would abandon the reveal.
  }, [ready, projectId, revealTick, toRel, reloadDirs, treeRef, bumpReveal]);
  useEffect(() => {
    const api = treeRef.current;
    if (!api || pendingPlaced.current.length === 0) return;
    const present = pendingPlaced.current.filter((rel) => api.get(rel));
    if (present.length > 0) {
      // The FIRST placed row takes the selection AND the keyboard; the rest join the selection quietly.
      api.select(present[0]!, { focus: true });
      for (const rel of present.slice(1)) api.selectMulti(rel, { focus: false });
      persist(present[present.length - 1]!);
      pendingPlaced.current = [];
      placedTick.current = null;
    } else if (placedTick.current !== null && revealTick >= placedTick.current) {
      // This commit has rendered every listing the steps loaded, and the rows are not there (moved on
      // again, or deleted): stop waiting. An OLDER commit's effect never reaches here — see above.
      pendingPlaced.current = [];
      placedTick.current = null;
    }
  }, [data, revealTick, treeRef, persist]);

  /*
   * The folders a finished paste touched are re-read from the awaited result rather than left to the
   * watcher alone — the same reconcile every other mutation does ("even when the debounced fs-watch
   * is missed or coalesced"). Both sides: where the items landed, and — for a cut — where they left.
   */
  useEffect(
    () =>
      onTransferCompleted((result) => {
        if (result.targetProjectId !== projectId && result.sourceProjectId !== projectId) return;
        const dirs = new Set<string>();
        if (result.targetProjectId === projectId) {
          for (const abs of result.placed) {
            const rel = toRel(abs);
            if (rel !== null) dirs.add(parentRel(rel));
          }
        }
        if (result.sourceProjectId === projectId && result.undo) {
          const moves =
            result.undo.kind === 'move'
              ? result.undo.items
              : result.undo.kind === 'paste'
                ? result.undo.moved
                : [];
          for (const m of moves) {
            const rel = toRel(m.from);
            if (rel !== null) dirs.add(parentRel(rel));
          }
        }
        if (dirs.size > 0) void reloadDirs([...dirs]);
      }),
    [projectId, toRel, reloadDirs],
  );

  // --- File operations (US3). All mutations go through the sandboxed files.*
  // bridge (confinement + naming enforced in the main process); the live-sync
  // watcher then refreshes the tree. Errors surface in the pane's error banner. ---
  const report = useCallback(
    (res: FilesOkOrError | undefined | null, action: string, subject: NoticeSubject): void => {
      if (res && 'error' in res) fail(res.error, action, subject, res.cause);
      else fail(null);
    },
    [fail],
  );

  const kindOf = useCallback(
    (relPath: string): 'file' | 'folder' | null => {
      if (relPath === '') return 'folder';
      for (const arr of childrenMap.values()) {
        const hit = arr.find((e) => e.relPath === relPath);
        if (hit) return hit.kind;
      }
      return null;
    },
    [childrenMap],
  );
  /**
   * A tree path as a NOTICE SUBJECT (030 FR-025).
   *
   * File or folder is answered by the tree's own listing, because that is what the user is looking
   * at; a path the tree has not loaded is reported as a folder, which is the harmless direction —
   * only the word "file"/"folder" would be wrong, never the NAME, and the name is the answer #195
   * is asking for.
   *
   * The containing folder rides along as `dir` (FR-025: include the path where the name alone would
   * be ambiguous), and the empty path is the project's ROOT folder, named by its own last segment
   * rather than by the project — 029 FR-017 is about the folder, and they can differ.
   */
  const nodeSubject = useCallback(
    (relPath: string): NoticeSubject => {
      const segments = (p: string): string[] => p.split(/[\\/]/).filter(Boolean);
      if (relPath === '') {
        const root = rootFolder ? segments(rootFolder).pop() : undefined;
        return { kind: 'folder', name: root ?? rootName };
      }
      const parts = segments(relPath);
      const name = parts[parts.length - 1] ?? relPath;
      const dir = parts.length > 1 ? parts[parts.length - 2] : undefined;
      return { kind: kindOf(relPath) === 'file' ? 'file' : 'folder', name, dir };
    },
    [kindOf, rootFolder, rootName],
  );
  nodeSubjectRef.current = nodeSubject;

  const primarySelected = useMemo<TargetNode | null>(() => {
    if (selectedId === null) return null;
    const kind = kindOf(selectedId);
    // A selection that no longer exists (e.g. just deleted externally) falls back
    // to the root so the next operation still has a valid target.
    return kind === null ? null : { relPath: selectedId, kind };
  }, [selectedId, kindOf]);

  const beginRename = useCallback(
    (relPath?: string) => {
      const rel = relPath ?? selectedId;
      if (rel == null || rel === '') return; // the root cannot be renamed
      treeRef.current?.edit(rel);
    },
    [selectedId, treeRef],
  );

  const onRename = useCallback(
    ({ id, name }: { id: string; name: string }) => {
      const rel = id === ROOT_ID ? '' : id;
      const next = name.trim();
      if (rel === '' || next.length === 0) return;
      // Confirming an unchanged name is a no-op — never an "already exists" error
      // (FR-070). The old leaf name is the last path segment of the rel path.
      const current = pathSegments(rel).pop() ?? rel;
      if (next === current) return;
      const parentDir = parentRel(rel); // '' at the root, else the containing dir
      const newRel = parentDir ? `${parentDir}/${next}` : next;
      // 026 / #197 — MIGRATE THE OPEN STATE, exactly as a move already does.
      //
      // `drop` migrates every open descendant by prefix into `pendingOpen` and re-persists the
      // instant it applies (#120 "Finding 5"). A rename had no equivalent, and it is the same
      // fact — a folder's path changed — so the same migration is owed. Without it the renamed
      // folder is simply no longer open, and #122's re-selection below then drains through
      // `onSelect → persist`, re-snapshotting the open state and writing the stale entry OUT of
      // localStorage before it can ever be restored. The user loses the expansion and is told
      // nothing.
      //
      // Captured BEFORE the await: the rename re-keys the node, so reading open state afterwards
      // would read a tree the old ids no longer match.
      for (const open of snapshotOpen()) {
        if (open === rel || open.startsWith(`${rel}/`)) {
          pendingOpen.current.add(newRel + open.slice(rel.length));
        }
      }
      void window.throng?.files?.rename?.(rel, next).then((res) => {
        report(res, 'rename', nodeSubject(rel));
        if (!(res && 'error' in res)) {
          // 024 US3: a successful rename is undoable. Recorded with ABSOLUTE paths so the entry
          // still names the same file after a restart.
          pushUndo({ kind: 'rename', from: toAbs(rel), to: toAbs(newRel), at: Date.now() });
          // #122 — the rename changed the node's id, so the old selection no longer
          // matches. Keep the renamed file SELECTED at its new path (never opening
          // an editor). Reconcile the parent dir from the awaited result so the new
          // node materialises deterministically for the pending-select drain.
          pendingSelect.current = newRel;
          const parentLoaded = parentDir === '' || childrenMapRef.current.has(parentDir);
          void reloadDirs([parentDir]).then((present) => {
            // Finding 2 — if the renamed node never appears (e.g. it is immediately
            // deleted, or an external rename moved it again), drop the pending
            // re-selection so a later node created at that same path isn't spuriously
            // selected. Only prune when we actually re-read its parent (else absence
            // isn't proven), and only if a newer op hasn't already superseded it.
            if (parentLoaded && pendingSelect.current === newRel && !present.has(newRel)) {
              pendingSelect.current = null;
            }
          });
        }
        // The document's language override follows the FILE, not its name (016, FR-028e).
        // Without this, renaming a file silently discards the user's explicit choice about it.
        void documents.movePath(projectId, rel, newRel).catch((error: unknown) => {
          /* no override to carry is the common case, and a failure must not break the rename */
          logCaught('use-explorer-data: carry a language override on rename', error);
        });
      });
    },
    [report, nodeSubject, documents, projectId, reloadDirs, pushUndo, toAbs, snapshotOpen],
  );

  /*
   * CUT / COPY / CLEAR go to MAIN (050 FR-001..FR-005). The clipboard is the application's, not this
   * tree's: main resolves the root-relative paths against the active project into absolute ones and
   * pushes the result to every window, which is how the rows grey here AND in whichever tree the user
   * switches to. The root row is refused by main as well; filtering it here only avoids the round trip.
   */
  const cut = useCallback(
    (relPaths: string[]) => {
      const items = relPaths.filter((r) => r !== '');
      if (items.length === 0) return;
      void setFileClipboard('cut', items).then((res) => report(res, 'cut these items', { kind: 'none' }));
    },
    [report],
  );

  const copy = useCallback(
    (relPaths: string[]) => {
      const items = relPaths.filter((r) => r !== '');
      if (items.length === 0) return;
      void setFileClipboard('copy', items).then((res) => report(res, 'copy these items', { kind: 'none' }));
    },
    [report],
  );

  const clearClipboard = useCallback(() => clearFileClipboard(), []);

  /*
   * PASTE is a JOB that main runs (050 R2). All the renderer sends is the TARGET folder, by the shared
   * rule (004 FR-017: a folder is itself, a file its parent): main snapshots its own clipboard when it
   * accepts the job, so the items are never re-sent from here and cannot be stale. What happens next —
   * progress, the clash questions, the result — arrives on the transfer channels and is handled
   * window-wide (`transfer-completion.tsx`, `paste-progress-notice.tsx`), not by this tree, because a
   * paste outlives the project it was started in.
   */
  const paste = useCallback(
    (target: TargetNode | null) => {
      const dest = resolveTarget(target);
      void (async () => {
        /*
         * 067 FR-001 — main picks the source (research D3): the internal record, or a file list another
         * program put on the OS clipboard. With no internal record the OS list is the only thing there
         * is to paste, so ask whether one exists; a text-only clipboard leaves Paste unavailable and
         * starts nothing.
         */
        if (!clipboard && !(await window.throng?.fileClipboard?.osFiles?.())) return;
        const res = await window.throng?.transfer?.pasteAuto?.(dest);
        if (res && 'error' in res) fail(res.error, 'paste these items', { kind: 'none' }, res.cause);
      })();
    },
    [clipboard, fail],
  );

  const remove = useCallback(
    async (relPaths: string[]) => {
      const items = relPaths.filter((r) => r !== '');
      if (items.length === 0) return;
      const what = items.length === 1 ? 'this item' : `these ${items.length} items`;
      // The question names what goes: each item's full path, under the sentence, so the user can check before answering.
      const ok = await confirm({
        title: 'Delete',
        message: createElement(
          Fragment,
          null,
          deleteMode === 'permanent'
            ? `Permanently delete ${what}? This cannot be undone.`
            : `Delete ${what}? It will be moved to the ${trashTerm()}.`,
          // Spans, drawn as lines: the message sits in a paragraph, which may not hold a list.
          createElement(
            'span',
            { className: 'confirm-paths', 'data-testid': 'confirm-paths' },
            items.map((rel) => createElement('span', { key: rel, className: 'confirm-paths__path' }, toAbs(rel))),
          ),
        ),
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!ok) return;
      // The row the keyboard lands on once the selection goes, read before the rows do (083 slice 1 row 7).
      const landing = rowAfterDelete(treeRef.current?.visibleNodes.map((n) => n.id) ?? [], items);
      // 026 / #186 (FR-009) — DELETE IS THE ONE MUTATION THAT RECONCILED NOTHING. `onRename`,
      // `drop` and paste all re-read from their awaited result precisely so the tree converges
      // "even if the debounced fs-watch is missed or coalesced"; delete relied wholly on the
      // watcher. A working watcher hid that, and any watcher gap turned a delete that DID happen
      // into one that looked like it had not.
      //
      // Removed optimistically so the node goes at once, and — FR-009a — put back if the delete
      // fails. A failure is not rare on Windows: a file open in another program refuses with EPERM
      // (#196). Leaving an optimistic removal standing for an item still on disk would be the same
      // class of untruth this feature exists to remove, just in the other direction.
      const parents = [...new Set(items.map(parentRel))];
      const beforeDelete = childrenMapRef.current;
      setChildrenMap((prev) => {
        const next = new Map(prev);
        let changed = false;
        for (const [dir, kids] of prev) {
          const kept = kids.filter((k) => !items.some((rel) => k.relPath === rel));
          if (kept.length !== kids.length) {
            next.set(dir, kept);
            changed = true;
          }
        }
        // Drop any loaded directory that lived inside something just deleted.
        for (const dir of prev.keys()) {
          if (items.some((rel) => dir === rel || dir.startsWith(`${rel}/`))) {
            next.delete(dir);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      void window.throng?.files?.delete?.(items, deleteMode).then((res) => {
        // One item is a subject; several are a set. The wording follows the same split, which is
        // what removes the "this item" stand-in without pretending a batch has one subject.
        report(
          res,
          items.length === 1 ? 'delete' : 'delete these items',
          items.length === 1 ? nodeSubject(items[0]!) : { kind: 'none' },
        );
        // A partial failure still removed some items: those get the undo entry and lose their override (082 FR-086, FR-087).
        const outcome = deleteOutcome(items, res);
        if (outcome.failed) {
          // Restore exactly what was on screen, then reconcile the parents from the filesystem so a
          // PARTIAL batch failure converges on the truth rather than on our optimistic guess.
          setChildrenMap(beforeDelete);
        }
        void reloadDirs(parents);
        // The tree drops a deleted row without a select event, so the selection would go on naming it: the toolbar's
        // Delete then asked about it again. What went, and anything under it, leaves the selection.
        if (outcome.removed.length > 0) {
          const gone = (rel: string): boolean => outcome.removed.some((r) => rel === r || rel.startsWith(`${r}/`));
          setSelectedRelPaths((prev) => prev.filter((rel) => !gone(rel)));
          setSelectedId((prev) => (prev !== null && gone(prev) ? null : prev));
          // With nothing focused the tree's keys did nothing until Home or a click: the row after the deleted
          // selection, else the one before, takes the selection and the keyboard. Only while the keyboard is still the
          // tree's (or nobody's): a toolbar Delete hands focus back to its button, which keeps it.
          const api = treeRef.current;
          const tree = api?.listEl.current?.closest<HTMLElement>('[role="tree"]') ?? null;
          const active = document.activeElement;
          // The rows went when the delete began: a row the user has picked since keeps the selection.
          const pickedSince = [...(api?.selectedIds ?? [])].some((id) => !gone(id));
          if (api && tree && landing !== null && !pickedSince && (active === null || active === document.body || tree.contains(active))) {
            api.select(landing, { focus: true });
            tree.focus();
          }
        }
        // Only a RECYCLED delete is undoable — a permanent one has nothing to restore from, and
        // recording it would offer the user an undo that could not possibly work (FR-007).
        if (outcome.removed.length > 0 && deleteMode === 'recycle') {
          pushUndo({
            kind: 'delete',
            items: outcome.removed.map((rel) => ({ originalPath: toAbs(rel) })),
            at: Date.now(),
          });
        }
        // Remove the override with the file (016, FR-028e). Pruning is only an opportunistic
        // backstop for files deleted OUTSIDE throng — relying on it here would let a file
        // re-created at the same path silently inherit the deleted file's language.
        for (const rel of outcome.removed) {
          void documents.setState(projectId, rel, null).catch((error: unknown) => {
            /* a file with no override is the common case */
            logCaught('use-explorer-data: drop a deleted file\'s language override', error);
          });
        }
      });
    },
    [confirm, deleteMode, report, nodeSubject, documents, projectId, pushUndo, toAbs, reloadDirs, treeRef],
  );

  // After creating a folder, enter inline rename on it once it appears (FR-033).
  const pendingRename = useRef<string | null>(null);
  useEffect(() => {
    const rel = pendingRename.current;
    if (rel && treeRef.current?.get(rel)) {
      pendingRename.current = null;
      treeRef.current.edit(rel);
    }
  }, [data, treeRef]);

  const createFolder = useCallback(
    async (target: TargetNode | null) => {
      const dest = resolveTarget(target);
      // Expand the destination folder (loading it if needed) so the new folder
      // is visible and can immediately enter inline rename (FR-033).
      if (dest !== '') {
        await ensureLoaded(dest);
        treeRef.current?.open(dest);
      }
      const res = await window.throng?.files?.newFolder?.(dest);
      // The DESTINATION is the subject: the new folder has no name yet, and the thing that refused
      // the create is the folder it was to go in.
      if (res && 'error' in res) fail(res.error, 'create a new folder in', nodeSubject(dest), res.cause);
      else if (res && 'relPath' in res) pendingRename.current = res.relPath;
    },
    [ensureLoaded, treeRef, fail, nodeSubject],
  );

  // New File (FR-096): create under the selected folder (a file → its parent),
  // then enter inline rename — mirrors createFolder.
  const createFile = useCallback(
    async (target: TargetNode | null) => {
      const dest = resolveTarget(target);
      if (dest !== '') {
        await ensureLoaded(dest);
        treeRef.current?.open(dest);
      }
      const res = await window.throng?.files?.newFile?.(dest);
      if (res && 'error' in res) fail(res.error, 'create a new file in', nodeSubject(dest), res.cause);
      else if (res && 'relPath' in res) pendingRename.current = res.relPath;
    },
    [ensureLoaded, treeRef, fail, nodeSubject],
  );

  const reveal = useCallback(
    (relPath: string) => {
      void window.throng?.files
        ?.reveal?.(relPath)
        .then((res) => report(res, 'reveal', nodeSubject(relPath)));
    },
    [report, nodeSubject],
  );

  /*
   * 067 FR-018, #792: the double-click's request and notice (`useOpenInOs`), for the path the double-click builds
   * (`file-tree.tsx` onOpenFile), on the explicit route: the user chose the item, so main opens it without asking
   * and an executable runs (082 FR-001a).
   */
  const openInOs = useOpenInOs();
  const openInDefaultProgram = useCallback(
    (relPath: string) => {
      if (!rootFolder) return;
      void openInOs(`${rootFolder}/${relPath}`, projectId, undefined, 'explicit');
    },
    [openInOs, rootFolder, projectId],
  );

  // Drag-and-drop result (FR-019): plain drag moves; Ctrl+drag copies. Targets
  // are confined to the root in the main process; the watcher refreshes.
  const drop = useCallback(
    (dragRelPaths: string[], destRelDir: string, asCopy: boolean) => {
      const items = dragRelPaths.filter((r) => r !== '');
      if (items.length === 0) return;
      // #120 — snapshot open folders BEFORE a MOVE so expansion can follow the
      // folder to its new path. Open-state is keyed by relPath, so a move would
      // otherwise strand it (the folder lands closed) and leave a stale entry at
      // the old id. A COPY leaves the original in place, so nothing migrates.
      const openBefore = asCopy ? [] : snapshotOpen();
      /*
       * THE ENGINE RUNS IT (050 FR-017, FR-019e). The renderer sends the items, the destination and
       * the mode and works from what comes back; a name that already exists is asked about by main
       * (the clash prompt), so nothing is overwritten silently. No progress and no cancel for a drag.
       */
      void window.throng?.transfer?.drop(items, destRelDir, asCopy ? 'copy' : 'cut').then(async (res) => {
        if (!res) return;
        if ('error' in res) {
          fail(res.error, asCopy ? 'copy these items' : 'move these items', { kind: 'none' }, res.cause);
          return;
        }
        fail(null);
        // FR-013 — a drag that could not place every item says which, in one notice.
        reportFailures(res);

        /*
         * What REALLY moved, from the journal main built — not from the request. A kept-both item
         * landed under a different name, a skipped one did not move at all, and the undo entry,
         * the open-state migration and the language override must all follow the real destination.
         */
        const entry = res.undo;
        const moved =
          entry?.kind === 'move' ? entry.items : entry?.kind === 'paste' ? entry.moved : [];
        // A plain copy has no entry (nothing was lost); a move, or a drag that replaced something, does.
        if (entry) pushUndo(entry);

        const pairs = moved
          .map((m) => ({ from: toRel(m.from), to: toRel(m.to) }))
          .filter((p): p is { from: string; to: string } => p.from !== null && p.to !== null);

        // Whether we can PROVE a moved node's absence after the reload: only if the
        // destination is loaded (else reloadDirs skips it and can't tell us).
        const destLoaded = destRelDir === '' || childrenMapRef.current.has(destRelDir);
        for (const { from, to } of pairs) {
          // The moved folder itself, and every open descendant, migrate by prefix.
          for (const open of openBefore) {
            if (open === from || open.startsWith(`${from}/`)) {
              pendingOpen.current.add(to + open.slice(from.length));
            }
          }
          // A MOVE carries the override with the file; a COPY deliberately does not — the copy
          // is a new document, and inheriting a language the user chose for a different file
          // would be a guess, not a decision.
          void documents.movePath(projectId, from, to).catch((error: unknown) => {
            /* nothing here is worth failing a move over */
            logCaught('use-explorer-data: carry a language override on move', error);
          });
        }
        // Reconcile the moved-from parents + destination from the awaited result,
        // so the tree converges even if the debounced fs-watch is coalesced. This is also what
        // materialises the moved node at its new path for the pending-open drain to find.
        const affected = [...new Set([...items.map(parentRel), destRelDir])];
        const present = await reloadDirs(affected);
        // Finding 2 — if a moved node never materialised at its destination (deleted
        // or externally renamed mid-move), drop the open-state we just queued for it.
        // Left in place it would linger for the whole session and spuriously open a
        // DIFFERENT folder later created at that exact path.
        if (destLoaded) {
          for (const { to } of pairs) {
            if (!present.has(to)) {
              for (const t of [...pendingOpen.current]) {
                if (t === to || t.startsWith(`${to}/`)) pendingOpen.current.delete(t);
              }
            }
          }
        }
      });
    },
    [fail, reportFailures, documents, projectId, toRel, snapshotOpen, reloadDirs, pushUndo],
  );

  /*
   * 067 FR-004 — a drop of OS files runs as an engine job whose sources lie outside any project
   * (research D2), so collisions, partial failure and undo are the engine's own. Nothing here moves
   * within the tree, so there is no open-state to migrate: report, record the undo entry, re-read.
   */
  const dropInbound = useCallback(
    (absPaths: readonly string[], destRelDir: string, asMove: boolean) => {
      if (absPaths.length === 0) return;
      void window.throng?.transfer
        ?.dropInbound?.(absPaths, destRelDir, asMove ? 'cut' : 'copy')
        .then(async (res) => {
          if (!res) return;
          if ('error' in res) {
            fail(res.error, asMove ? 'move these items' : 'copy these items', { kind: 'none' }, res.cause);
            return;
          }
          fail(null);
          reportFailures(res);
          if (res.undo) pushUndo(res.undo);
          await reloadDirs([destRelDir]);
        });
    },
    [fail, reportFailures, pushUndo, reloadDirs],
  );

  /**
   * Apply one entry in one direction (FR-006/007/008).
   *
   * Validated FIRST against the world as it is now: the world moves on between an operation and its
   * undo — the file was renamed again by hand, something else now occupies the name, the item was
   * emptied from the Recycle Bin — and replaying blindly would either fail obscurely or overwrite
   * something the user never agreed to lose. A refusal is REPORTED, never silent (FR-008): a user
   * who pressed undo and saw nothing at all would reasonably conclude undo is broken.
   */
  const applyEntry = useCallback(
    async (entry: FileOpUndoEntry, direction: 'undo' | 'redo'): Promise<FileOpUndoEntry | null | typeof DROPPED> => {
      const action = direction === 'undo' ? 'undo that file operation' : 'redo that file operation';

      /*
       * AN ENTRY MAIN MUST APPLY (050 R10). A cross-project move names paths in TWO roots, and a
       * `paste` entry restores replaced items from the Recycle Bin — neither fits the root-relative,
       * single-project bridge below. Routed BY KIND (a `paste` entry has no `projects` when it stayed
       * inside one project), applied by main over absolute paths confined to some project root, inside
       * the same queue and move bracket as a paste so editors follow the move. Main validates the
       * world; a refusal comes back as an error and is reported like any other (024 FR-008a).
       */
      // 050 R16 — an entry that created folders (FR-033) goes to main too: the root-relative bridge
      // cannot remove a folder, nor recreate one on redo.
      if (
        entry.kind === 'paste' ||
        (entry.kind === 'move' && (entry.projects !== undefined || entry.createdDirs !== undefined))
      ) {
        const res = await window.throng?.transfer?.applyUndo(entry, direction);
        if (res && 'error' in res) {
          fail(res.error, action, { kind: 'none' }, res.cause);
          // A refusal no retry can clear takes the entry off the stack, so the next undo reaches the one below (082 FR-083a).
          return (res as { refusal?: UndoRefusal }).refusal?.dropped ? DROPPED : null;
        }
        const paths: string[] =
          entry.kind === 'move'
            ? entry.items.flatMap((m) => [m.from, m.to])
            : entry.kind === 'paste'
              ? [
                  ...entry.moved.flatMap((m) => [m.from, m.to]),
                  ...entry.copied.map((m) => m.to),
                  ...entry.replaced.map((r) => r.path),
                ]
              : [];
        const dirs = new Set<string>();
        // A removed or recreated folder changes its PARENT's listing.
        if (entry.kind === 'move' || entry.kind === 'paste') paths.push(...(entry.createdDirs ?? []));
        for (const abs of paths) {
          const rel = toRel(abs);
          if (rel !== null) dirs.add(parentRel(rel));
        }
        if (dirs.size > 0) void reloadDirs([...dirs]);
        // An undone move takes the file back, so its override goes back with it.
        const named = entry.projects;
        const source = named?.source ?? projectId;
        const target = named?.target ?? projectId;
        void carryOverrides(
          plannedMoves(entry, direction),
          direction === 'undo' ? target : source,
          direction === 'undo' ? source : target,
          services,
        );
        return res?.entry ?? entry;
      }

      /*
       * Existence is asked of the CONFINED bridge — not of the loaded tree.
       *
       * The obvious shortcut is to consult `childrenMap`, since the tree has already listed the
       * folders it is showing. It is wrong: a folder the user never expanded has no listing, so
       * every file inside it reads as MISSING, and an undo that moves a file back out of an
       * unexpanded folder refuses itself with "it is no longer there" — about a file that is
       * plainly there. What the tree happens to have loaded is a rendering detail; the world is
       * the world.
       *
       * `validate` wants a SYNC predicate, so the paths it will ask about are resolved first —
       * they are known from the entry — and it is handed the answers.
       */
      const candidates = new Set<string>(
        entry.kind === 'delete'
          ? deletePaths(entry)
          : plannedMoves(entry, direction).flatMap((m) => [m.from, m.to]),
      );
      const known = new Map<string, boolean>();
      await Promise.all(
        [...candidates].map(async (abs) => {
          const rel = toRel(abs);
          known.set(abs, rel === null ? false : ((await window.throng?.files?.exists?.(rel)) ?? false));
        }),
      );
      const exists = (abs: string): boolean => known.get(abs) ?? false;
      const check = validateFileOp(entry, direction, exists);
      if (!check.ok) {
        // NO SUBJECT: an undo entry can carry many moves, and the refusal may be about any of them.
        fail(check.reason, action, { kind: 'none' });
        return null;
      }

      if (entry.kind === 'delete') {
        // Undo restores from the Recycle Bin; redo trashes again. A permanent delete cannot be
        // undone at all, and `validate` has already said so by the time we get here.
        const rels = deletePaths(entry).map(toRel).filter((r): r is string => r !== null);
        if (rels.length === 0) return null;
        const res =
          direction === 'undo'
            ? await Promise.all(rels.map((rel) => window.throng?.files?.restore?.(rel, entry.at)))
            : [await window.throng?.files?.delete?.(rels, deleteMode)];
        const failed = res.find((r) => r && 'error' in r);
        if (failed && 'error' in failed) {
          fail(failed.error, action, { kind: 'none' }, failed.cause);
          return null;
        }
        await reloadDirs([...new Set(rels.map(parentRel))]);
        return entry;
      }

      // A move and a rename are the same shape once planned: take `from` to `to`. Which BRIDGE call
      // that is depends only on whether the parent changed — renaming in place, or moving across.
      for (const move of plannedMoves(entry, direction)) {
        const fromRel = toRel(move.from);
        const toRelPath = toRel(move.to);
        if (fromRel === null || toRelPath === null) {
          fail('That file is no longer inside this project.', action, { kind: 'none' });
          return null;
        }
        const sameParent = parentRel(fromRel) === parentRel(toRelPath);
        const leaf = toRelPath.split('/').pop() ?? toRelPath;
        const res = sameParent
          ? await window.throng?.files?.rename?.(fromRel, leaf)
          : await window.throng?.files?.move?.([fromRel], parentRel(toRelPath));
        if (res && 'error' in res) {
          fail(res.error, action, { kind: 'none' }, res.cause);
          return null;
        }
        carryOverride(fromRel, parentRel(toRelPath));
        await reloadDirs([...new Set([parentRel(fromRel), parentRel(toRelPath)])]);
      }
      return entry;
    },
    [toRel, fail, deleteMode, reloadDirs, carryOverride, projectId, services],
  );

  /**
   * One entry in two stacks (050 FR-020): having applied a cross-project entry from THIS project, move
   * it in the other project's persisted stack by \`id\` — off whichever list holds it, onto the redo list
   * after an undo and the undo list after a redo. That is what keeps the two histories agreeing about
   * whether the operation is currently done. The other stack is not live in memory (only one explorer
   * is mounted at a time), so it goes through the client.
   */
  const syncOtherStack = useCallback(
    async (entry: FileOpUndoEntry, direction: 'undo' | 'redo'): Promise<void> => {
      const named = entry.kind === 'move' || entry.kind === 'paste' ? entry.projects : undefined;
      if (!named || !entry.id) return;
      for (const other of new Set([named.source, named.target])) {
        if (other === projectId) continue;
        const theirs = await fileOpUndo.load(other);
        const without = removeFileOpById(theirs, entry.id);
        await fileOpUndo.save(
          other,
          direction === 'undo' ? pushFileOpRedoEntry(without, entry) : pushFileOpUndoEntry(without, entry),
        );
      }
    },
    [fileOpUndo, projectId],
  );

  /** An entry that can never be applied leaves the other project's stack too (082 FR-083a). */
  const dropFromOtherStack = useCallback(
    async (entry: FileOpUndoEntry): Promise<void> => {
      const named = entry.kind === 'move' || entry.kind === 'paste' ? entry.projects : undefined;
      if (!named || !entry.id) return;
      for (const other of new Set([named.source, named.target])) {
        if (other === projectId) continue;
        await fileOpUndo.save(other, removeFileOpById(await fileOpUndo.load(other), entry.id));
      }
    },
    [fileOpUndo, projectId],
  );

  /**
   * Whether an undo or redo is already being applied. Two quick presses would otherwise pop the SAME
   * entry twice — the stack only moves once the first has been applied — and ask main to do it again.
   */
  const applying = useRef(false);

  /**
   * Run `act` against the stack as it WILL be once every entry the window is recording has reached it.
   *
   * A finished paste is redrawn by this tree while its undo entry is still being written by the window
   * and then re-read here — so a Ctrl+Z in that gap used to pop an empty stack and silently do nothing,
   * leaving the file where it was moved to (050 FR-020: what the host recorded is undoable at once).
   * With nothing in flight `act` runs synchronously, exactly as before; otherwise the press is held,
   * and counts as `applying` so a second press cannot jump the queue.
   */
  const onSettledStack = useCallback((act: () => void) => {
    const recordingNow = undoRecordingSettled();
    if (!recordingNow && !stackReread.current) {
      act();
      return;
    }
    applying.current = true;
    void (async () => {
      try {
        await recordingNow;
        // Read only now: the window announces the entry as its recording settles, starting the re-read.
        await stackReread.current;
      } catch (error) {
        logCaught('use-explorer-data: wait for a recorded undo entry', error);
      } finally {
        applying.current = false;
      }
      act();
    })();
  }, []);

  const undoNow = useCallback(() => {
    if (applying.current) return;
    // An operation that cannot be undone holds the top: Undo does not reach past it to an older one (082 FR-081).
    if (notUndoableTop(stackRef.current) !== null) return;
    const popped = popUndo(stackRef.current);
    if (!popped) return; // nothing to undo is not a failure, and says so by being silent
    applying.current = true;
    void applyEntry(popped.entry, 'undo')
      .then(async (applied) => {
        if (!applied) return; // a refused entry STAYS on the undo stack — the user may fix the world and retry
        if (applied === DROPPED) {
          // The entry can never be applied: out of the undo list, and not onto the redo list.
          const next = { undo: popped.stack.undo, redo: stackRef.current.redo };
          stackRef.current = next;
          setStack(next);
          void fileOpUndo.save(projectId, next);
          await dropFromOtherStack(popped.entry);
          return;
        }
        popped.stack = withEntry(popped.stack, applied);
        stackRef.current = popped.stack;
        setStack(popped.stack);
        void fileOpUndo.save(projectId, popped.stack);
        await syncOtherStack(applied, 'undo');
      })
      .finally(() => {
        applying.current = false;
      });
  }, [applyEntry, dropFromOtherStack, fileOpUndo, projectId, syncOtherStack]);

  const redoNow = useCallback(() => {
    if (applying.current) return;
    const popped = popRedo(stackRef.current);
    if (!popped) return;
    applying.current = true;
    void applyEntry(popped.entry, 'redo')
      .then(async (applied) => {
        if (!applied || applied === DROPPED) return;
        popped.stack = withEntry(popped.stack, applied);
        stackRef.current = popped.stack;
        setStack(popped.stack);
        void fileOpUndo.save(projectId, popped.stack);
        await syncOtherStack(applied, 'redo');
      })
      .finally(() => {
        applying.current = false;
      });
  }, [applyEntry, fileOpUndo, projectId, syncOtherStack]);

  const undoFileOp = useCallback(() => {
    if (!applying.current) onSettledStack(undoNow);
  }, [onSettledStack, undoNow]);
  const redoFileOp = useCallback(() => {
    if (!applying.current) onSettledStack(redoNow);
  }, [onSettledStack, redoNow]);

  return {
    data,
    ready,
    error,
    errorAction,
    errorCause,
    errorSubject,
    errorLink,
    clearError: () => fail(null),
    initialOpenState,
    onToggle,
    onSelect,
    onRename,
    expandStep,
    collapseAll,
    expandChildren,
    collapseChildren,
    revealInTree,
    flash,
    selectedRelPaths,
    primarySelected,
    clipboard,
    beginRename,
    cut,
    copy,
    clearClipboard,
    paste,
    remove,
    createFolder,
    createFile,
    reveal,
    openInDefaultProgram,
    drop,
    dropInbound,
    undoFileOp,
    redoFileOp,
    canUndoFileOp: stack.undo.length > 0 && notUndoableTop(stack) === null,
    undoBlockedReason: ((marker) => (marker === null ? null : NOT_UNDOABLE_REASONS[marker.reason]))(notUndoableTop(stack)),
    canRedoFileOp: stack.redo.length > 0,
  };
}
