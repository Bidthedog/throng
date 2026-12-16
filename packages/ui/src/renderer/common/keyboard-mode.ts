/**
 * The keyboard's five modes, the one vocabulary for them across the renderer.
 *
 * - **App Mode**: Tab and Shift+Tab walk the window's sections (`app-sections.ts`); the arrows move inside a section.
 *   The workspace is one section, its stop the tab body, drawn as one box round the whole workspace.
 * - **Workspace Mode**: Enter on the tab body. The active tab's panels, one highlighted at a time: its frame
 *   (`data-panel-host`) holds focus. The arrows and the panel moves (`focus.left` … `focus.down`) move the highlight,
 *   Tab and Shift+Tab step through the panels in layout order, Enter enters Panel Mode, Esc returns to App Mode.
 * - **Panel Mode**: Enter on a highlighted panel. Its header, body and status bar are its stops (`panel-chrome.ts`);
 *   Tab cycles them and never leaves the panel, Left and Right move along the header's and status bar's controls,
 *   Enter on the body enters Panel Body Mode, Esc returns to Workspace Mode.
 * - **Panel Body Mode**: Enter on the body. Every key is the panel's own and Tab stays inside the panel
 *   (`panel-tab-stop.ts`). Esc returns to Panel Mode where the content leaves Esc unused; a terminal keeps it.
 * - **Caret Selection Mode**: Ctrl+Shift+M (macOS Shift+Cmd+M) in a preview or a terminal. A caret the keys move
 *   through the panel's text, Shift with them selecting (`caret-selection.ts`). Esc returns to Panel Body Mode.
 *
 * Select panel (`focus.panel`, Ctrl+Shift+Alt+Z) steps out one mode from any of them.
 */
import { caretSelectionAt, exitCaretSelectionAt } from './caret-selection.js';
import { bodyStop, focusBodyStop, panelFrameOf, panelLevelOf } from './panel-chrome.js';

export type KeyboardMode = 'app' | 'workspace' | 'panel' | 'panelBody' | 'caretSelection';

/** Each mode's name, as the app shows it (the window status bar's pill) and the guide teaches it. */
export const KEYBOARD_MODE_LABEL: Readonly<Record<KeyboardMode, string>> = {
  app: 'App Mode',
  workspace: 'Workspace Mode',
  panel: 'Panel Mode',
  panelBody: 'Panel Body Mode',
  caretSelection: 'Caret Selection Mode',
};

/** The tab body's marker: the workspace's App Mode stop. */
export const WORKSPACE_STOP = 'data-workspace-stop';

/** The tab body of the window, the workspace's App Mode stop, or `null` (no project, no tab). */
export function workspaceStop(doc: Document = document): HTMLElement | null {
  return doc.querySelector<HTMLElement>(`[${WORKSPACE_STOP}]`);
}

/** Whether `el` is a panel's frame: the panel as one thing, in Workspace Mode. */
export function isPanelFrame(el: Element | null): el is HTMLElement {
  return el instanceof HTMLElement && el.hasAttribute('data-panel-host');
}

/** The mode the keyboard is in with focus on `el`. */
export function keyboardModeOf(el: Element | null): KeyboardMode {
  if (!(el instanceof Element)) return 'app';
  if (isPanelFrame(el)) return 'workspace';
  if (panelLevelOf(el) !== null) return 'panel';
  // Inside a panel, and not on its frame or one of its Panel Mode stops: the panel's content, or a caret in its text.
  if (el.closest('[data-panel-host]') === null) return 'app';
  return caretSelectionAt(el) !== null ? 'caretSelection' : 'panelBody';
}

/** The panel that `el` is in, whatever the mode, or `null`. */
export function panelOf(el: Element | null): string | null {
  return el instanceof Element ? (el.closest('[data-panel-host]')?.getAttribute('data-panel-host') ?? null) : null;
}

/**
 * One mode out from wherever focus is: Caret Selection Mode to Panel Body Mode (the caret put away, focus where it
 * was), Panel Body Mode to Panel Mode (the body stop), Panel Mode to Workspace Mode (the
 * frame), Workspace Mode to App Mode (the tab body). From App Mode, into Workspace Mode on the active panel, as
 * Select panel always has from outside a panel. Returns whether focus moved.
 */
export function stepOutOneMode(doc: Document = document): boolean {
  const active = doc.activeElement;
  const mode = keyboardModeOf(active);
  const panelId = panelOf(active);
  let target: HTMLElement | null;
  if (mode === 'caretSelection') return exitCaretSelectionAt(active);
  if (mode === 'panelBody' && panelId !== null) {
    const body = bodyStop(panelId, doc);
    if (body) {
      focusBodyStop(body);
      return doc.activeElement === body;
    }
    target = panelFrameOf(panelId, doc);
  } else if (mode === 'panel') {
    const level = panelLevelOf(active);
    target = level !== null ? panelFrameOf(level, doc) : null;
  } else if (mode === 'workspace') {
    target = workspaceStop(doc);
  } else {
    target = doc.querySelector<HTMLElement>('[data-panel-host][data-active-frame="true"]');
  }
  if (!target) return false;
  target.focus();
  return doc.activeElement === target;
}

type KeyLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>;

const unmodified = (e: KeyLike): boolean => !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;

const ARROWS: Readonly<Record<string, 'left' | 'right' | 'up' | 'down'>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

/** A plain arrow's direction, for Workspace Mode's moves; `undefined` for any other key. */
export function workspaceArrow(e: KeyLike): 'left' | 'right' | 'up' | 'down' | undefined {
  return unmodified(e) ? ARROWS[e.key] : undefined;
}

/** Enter on the tab body (App Mode): Workspace Mode on the active panel. Returns whether it was taken. */
export function enterWorkspaceMode(e: KeyLike, activePanelId: string | undefined, doc: Document = document): boolean {
  if (e.key !== 'Enter' || !unmodified(e) || activePanelId === undefined) return false;
  const frame = panelFrameOf(activePanelId, doc);
  if (!frame) return false;
  frame.focus();
  return doc.activeElement === frame;
}

/**
 * What the window's panel commands do in Workspace Mode, registered by the window dispatcher: the arrows run the panel
 * moves and Tab runs the cycle, through the same code the chords use.
 */
export interface WorkspaceNavigator {
  move(direction: 'left' | 'right' | 'up' | 'down'): void;
  cycle(step: 1 | -1): void;
}

let navigator: WorkspaceNavigator | null = null;

export function registerWorkspaceNavigator(next: WorkspaceNavigator | null): void {
  navigator = next;
}

export function workspaceNavigator(): WorkspaceNavigator | null {
  return navigator;
}
