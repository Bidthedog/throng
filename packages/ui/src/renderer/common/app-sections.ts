/**
 * App Mode (`keyboard-mode.ts`): the main window's Tab cycle. Tab and Shift+Tab move between the window's SECTIONS, in
 * a fixed order, wrapping at the ends; inside a section the arrow keys move (a group's Left and Right, a list's Up and
 * Down). Each section a keyboard is in is drawn selected on its own. The same listeners run the other modes' Tab (a
 * panel's stops in Panel Mode, the tab's panels in Workspace Mode) and Esc, one mode out.
 *
 * A section is named by `data-section` on the element(s) that hold it, or is a tab group (`data-tab-group`,
 * `tab-groups.ts`), whose name is the section's. Its Tab stop is the element marked `data-section-stop` (the tab body,
 * the workspace's stop), else its first element with `tabIndex >= 0`: a group's current member, a list's current row.
 * A section with no stop — a collapsed pane's list, a minimised panel — is skipped.
 *
 * Tab is the cycle's only where the focused element is the section's own: a text field, and anything inside a
 * `data-section-content` element that is not its stop (a panel's content: a terminal, an editor, a form), keep Tab for
 * themselves. From there, `focus.nextSection` / `focus.previousSection` (Ctrl+Shift+Alt+S / +A) move on.
 */
import { useEffect, type RefObject } from 'react';
import { GROUP, isGroupMember, moveInTabGroup } from './tab-groups.js';
import { FRAME_KEY, keyActsOnContent, keyOfInput, trackInputModality } from './input-modality.js';
import { installSettledFocusTracker } from './settled-focus.js';
import { bodyStop, CHROME, fitBodyBox, isBodyStop, movePanelStop, panelLevelOf } from './panel-chrome.js';
import { listOpen } from './open-list.js';
import { isPanelFrame, keyboardModeOf, panelOf, stepOutOneMode, workspaceNavigator } from './keyboard-mode.js';
import { installModeKeeper } from './mode-keeper.js';

/** A terminal's surface: it keeps Esc in Panel Body Mode, for the program running in it. */
const TERMINAL = '.xterm';

/** The order Tab walks, first to last; Tab past the last returns to the first. */
export const SECTION_ORDER = [
  'projects-head',
  'projects-list',
  'subworkspaces-head',
  'subworkspaces-list',
  'workspace-tabs',
  'workspace-body',
  'explorer-head',
  'explorer-toolbar',
  'explorer-list',
  'notifications-head',
  'notifications-list',
  'status-bar',
  'window-controls',
] as const;

const SECTION = 'data-section';
const FOCUS = 'data-section-focus';
/** Marks the element whose descendants make up the section cycle (`app.tsx`'s window root). */
export const SECTIONS_ROOT = 'data-sections-root';

export function sectionOf(el: Element | null): string | null {
  const host = el?.closest(`[${SECTION}], [${GROUP}]`);
  return host?.getAttribute(SECTION) ?? host?.getAttribute(GROUP) ?? null;
}

/** Laid out, not inert, and not `visibility: hidden` (an inactive tab's ✕), which takes no focus. */
const shown = (el: HTMLElement): boolean =>
  el.closest('[inert]') === null &&
  el.getClientRects().length > 0 &&
  (typeof el.checkVisibility !== 'function' || el.checkVisibility({ visibilityProperty: true }));

function sectionElements(root: ParentNode, id: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(`[${SECTION}="${id}"], [${GROUP}="${id}"]`)).filter(shown);
}

const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex], [contenteditable]:not([contenteditable="false"])';

function focusable(el: HTMLElement): boolean {
  return !(el instanceof HTMLButtonElement && el.disabled) && el.tabIndex >= 0 && shown(el);
}

/** The element Tab lands on in section `id`, or null when the section has none (absent, collapsed, empty). */
export function sectionStop(root: ParentNode, id: string): HTMLElement | null {
  const els = sectionElements(root, id);
  for (const el of els) {
    const explicit = el.matches('[data-section-stop]') ? el : el.querySelector<HTMLElement>('[data-section-stop]');
    if (explicit && shown(explicit)) return explicit;
  }
  for (const el of els) {
    const candidates = [el, ...Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE))];
    const stop = candidates.find((c) => focusable(c) && sectionOf(c) === id && !inContent(c));
    if (stop) return stop;
  }
  return null;
}

const TEXT_ENTRY = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

function inContent(el: Element): boolean {
  const content = el.closest('[data-section-content]');
  if (content === null || content === el) return false;
  // A panel's header, status bar and body element are its Panel Mode stops, not its content. Inside the body is the
  // content: Tab there is the content's.
  const chrome = el.closest(`[${CHROME}]`);
  if (chrome === null || !content.contains(chrome)) return true;
  return isBodyStop(chrome) && chrome !== el;
}

/** Whether Tab on `el` belongs to the cycle: `el` is in a section and is not a text field or a panel's content. */
export function isSectionNavigation(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement) || sectionOf(el) === null) return false;
  if (el.matches(TEXT_ENTRY)) return false;
  return !inContent(el);
}

/**
 * Focus the next (`step` 1) or previous (-1) section's stop after the one holding `from`, skipping sections with
 * none. From outside every section, Tab starts at the first. Returns whether focus moved.
 */
export function moveSection(root: HTMLElement, from: Element | null, step: 1 | -1): boolean {
  const order: readonly string[] = SECTION_ORDER;
  const at = order.indexOf(sectionOf(from) ?? '');
  const n = order.length;
  for (let i = 1; i <= n; i++) {
    const index = at < 0 ? (step === 1 ? i - 1 : n - i) : (((at + step * i) % n) + n) % n;
    const stop = sectionStop(root, order[index]);
    if (!stop) continue;
    stop.focus();
    // A stop that would not take focus is no stop: carry on to the next section rather than strand the key.
    if (root.ownerDocument.activeElement === stop) return true;
  }
  return false;
}

/** For `focus.nextSection` / `focus.previousSection`: move from wherever focus is, in this window's cycle. */
export function moveToSection(step: 1 | -1): void {
  const root = document.querySelector<HTMLElement>(`[${SECTIONS_ROOT}]`);
  if (!root) return;
  // From a panel's header or status bar, the panel's section is the Workspace body: step on from its frame.
  const panel = panelLevelOf(document.activeElement);
  const frame = panel === null ? null : document.querySelector<HTMLElement>(`[data-panel-host="${CSS.escape(panel)}"]`);
  moveSection(root, frame ?? document.activeElement, step);
}

/**
 * While the keyboard walks the sections, the root carries this, and `panes.css` puts away the side panes' active-pane
 * frames: the section's own highlight is then the only box drawn, not a second one round the whole panel.
 */
export const SECTION_WALK = 'data-section-walk';

/**
 * On a panel's body box while the keyboard is inside the content (Panel Body Mode), beside `data-section-focus`:
 * `theme.css` draws that box a pixel thicker than the same box in Panel Mode, so the two modes look different.
 */
export const BODY_MODE = 'data-panel-body-mode';

/** Clear every mark under `root`. */
function clearMarks(root: HTMLElement): void {
  for (const el of root.querySelectorAll<HTMLElement>(`[${FOCUS}]`)) {
    el.removeAttribute(FOCUS);
    el.removeAttribute(BODY_MODE);
  }
}

/** Mark one element with `data-section-focus` (and, for a body in Panel Body Mode, {@link BODY_MODE}). */
function markElement(root: HTMLElement, el: HTMLElement, bodyMode = false): void {
  clearMarks(root);
  root.toggleAttribute(SECTION_WALK, true);
  el.setAttribute(FOCUS, 'true');
  el.toggleAttribute(BODY_MODE, bodyMode);
}

/** Mark every element of section `id` (or of none) with `data-section-focus`, which `theme.css` draws. */
function markSection(root: HTMLElement, id: string | null): void {
  clearMarks(root);
  root.toggleAttribute(SECTION_WALK, id !== null);
  if (id === null) return;
  for (const el of sectionElements(root, id)) el.setAttribute(FOCUS, 'true');
}

/**
 * Run the cycle in `ref`'s subtree: Tab and Shift+Tab between sections, the arrows inside a group, and the highlight on
 * the section the keyboard is in (drawn only for keyboard focus; a click shows none).
 */
export function useAppSections(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    const doc = root.ownerDocument;
    const win = doc.defaultView;
    if (!win) return undefined;
    const modality = trackInputModality(doc);
    // Where a dialog opened from a menu returns focus (`settled-focus.ts`): recorded from the window's start.
    installSettledFocusTracker(doc);
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || !root.contains(target)) return;
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (!isSectionNavigation(target)) return;
        // Prevented, never stopped: later listeners (the input-modality tracker among them) still see the key, and
        // every handler that would act on Tab checks `defaultPrevented`.
        e.preventDefault();
        // In Panel Mode, Tab cycles the panel's header, body and status bar and never leaves the panel.
        if (movePanelStop(target, e.shiftKey ? -1 : 1)) return;
        // In Workspace Mode, Tab steps through the tab's panels in layout order.
        if (isPanelFrame(target)) {
          workspaceNavigator()?.cycle(e.shiftKey ? -1 : 1);
          return;
        }
        moveSection(root, target, e.shiftKey ? -1 : 1);
        return;
      }
      if (isGroupMember(target)) moveInTabGroup(e, root);
    };
    // Esc steps out one mode, heard last: a dialog, menu, find bar, completion list or editor that uses Esc prevents
    // it first. A terminal always keeps it, and App Mode has nowhere further out.
    const onEscape = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || !root.contains(target)) return;
      // A menu or dialog closes on Esc itself, whichever listener hears it first.
      if (target.closest('[role="menu"], [role="dialog"], [aria-modal="true"]') !== null) return;
      // So does a control's open list (a drop-down's picker, a history field's suggestions): the mode stays.
      if (listOpen(target)) return;
      const mode = keyboardModeOf(target);
      if (mode === 'app') return;
      if (mode === 'panelBody' && target.closest(TERMINAL) !== null) return;
      if (stepOutOneMode(doc)) e.preventDefault();
    };
    const onFocusIn = (e: FocusEvent): void => {
      const t = e.target instanceof Element ? e.target : null;
      const walking = !modality.pointer() && isSectionNavigation(t);
      // A panel's frame (Workspace Mode) and its body stop (Panel Mode) are drawn on their own: their section is the
      // whole workspace, which would box every panel.
      if (walking && (isBodyStop(t) || isPanelFrame(t))) {
        markElement(root, t);
        return;
      }
      // Panel Body Mode, reached from the keyboard: the panel's body box, the one ring for every panel type. The
      // content draws no box round itself; reached with the pointer, only the panel's frame shows it is active.
      if (!walking && markBodyMode(t)) return;
      markSection(root, walking ? sectionOf(t) : null);
    };
    // Box the body of the panel whose content `t` is in, while a key was the last input. Returns whether it did.
    const markBodyMode = (t: Element | null): boolean => {
      const mode = keyboardModeOf(t);
      // Caret Selection Mode is inside the body: the same box.
      const body = modality.keyboard() && (mode === 'panelBody' || mode === 'caretSelection') ? bodyStop(panelOf(t) ?? '', doc) : null;
      if (!body) return false;
      fitBodyBox(body);
      markElement(root, body, true);
      return true;
    };
    // A key pressed in content the pointer put focus in switches Panel Body Mode to the keyboard without moving focus,
    // so no focusin draws the box: the key draws it. Heard after the modality tracker, which has just said "keyboard".
    // A key an HTML Preview's page keeps for itself reaches the window only as `FRAME_KEY`, so that draws it too.
    // A lone modifier or a function key the content does not read (MT-11: F7 drew the box) is not the keyboard entering
    // the content, and draws nothing.
    const onKeyInBody = (e: Event): void => {
      const active = doc.activeElement;
      if (!active || !root.contains(active)) return;
      if (!keyActsOnContent(keyOfInput(e), active)) return;
      if (bodyStop(panelOf(active) ?? '', doc)?.hasAttribute(BODY_MODE)) return;
      markBodyMode(active);
    };
    const onFocusOut = (e: FocusEvent): void => {
      const next = e.relatedTarget instanceof Element ? e.relatedTarget : null;
      if (next === null || !root.contains(next)) markSection(root, null);
    };
    // A press is the pointer's, even on the element that already has focus (no focusin then): the highlight goes.
    const onPress = (): void => markSection(root, null);
    win.addEventListener('keydown', onKeyInBody, true);
    win.addEventListener(FRAME_KEY, onKeyInBody, true);
    win.addEventListener('keydown', onKeyDown, true);
    win.addEventListener('keydown', onEscape);
    // A re-render that removes the focused element keeps the keyboard in its mode (`mode-keeper.ts`).
    const stopModeKeeper = installModeKeeper(root);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    root.addEventListener('pointerdown', onPress, true);
    return () => {
      modality.stop();
      win.removeEventListener('keydown', onKeyInBody, true);
      win.removeEventListener(FRAME_KEY, onKeyInBody, true);
      win.removeEventListener('keydown', onKeyDown, true);
      win.removeEventListener('keydown', onEscape);
      stopModeKeeper();
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      root.removeEventListener('pointerdown', onPress, true);
    };
  }, [ref]);
}
