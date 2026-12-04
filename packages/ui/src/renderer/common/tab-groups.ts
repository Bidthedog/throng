/**
 * A side pane's header controls are ONE Tab stop each (083 FR-030): Projects', Sub-workspaces', File Explorer's
 * (Project settings, Hide File Explorer and the toolbar) and Notifications'. Tab reaches the group once; Left and
 * Right, Home and End move between its enabled buttons; the next Tab leaves for what follows (the project list, the
 * tree, the next header). The WAI-ARIA toolbar pattern, with a roving tabindex.
 *
 * A group is named by `data-tab-group` on the elements that hold its buttons (or on a button itself). One group may
 * span several elements in DOM order: File Explorer's header, its Hide control and its toolbar are one. The button
 * last moved to (or clicked) keeps `tabIndex=0` and the rest `-1`; a disabled button is never the stop, so Dismiss
 * all with nothing to dismiss hands the stop to its neighbour.
 */
import { useEffect, useLayoutEffect, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { keepTabInPanel } from './panel-tab-stop.js';

const GROUP = 'data-tab-group';
const CURRENT = 'tabCurrent';

function groupOf(el: Element | null): string | null {
  return el?.closest(`[${GROUP}]`)?.getAttribute(GROUP) ?? null;
}

/** Every button of `group` under `root`, in DOM order, disabled ones included. */
function buttonsOf(root: HTMLElement, group: string): HTMLButtonElement[] {
  // Group names are fixed slugs in the source (`projects-head`), never user text, so they need no escaping.
  const sel = `[${GROUP}="${group}"]`;
  return Array.from(root.querySelectorAll<HTMLButtonElement>(`${sel} button, button${sel}`));
}

const usable = (b: HTMLButtonElement): boolean => !b.disabled && b.closest('[inert]') === null;

/** Give each group under `root` exactly one Tab stop: its current button, else its first usable one. */
export function normaliseTabGroups(root: HTMLElement): void {
  const groups = new Set(Array.from(root.querySelectorAll(`[${GROUP}]`), (el) => el.getAttribute(GROUP) ?? ''));
  for (const group of groups) {
    if (group === '') continue;
    const all = buttonsOf(root, group);
    const usableOnes = all.filter(usable);
    const current = usableOnes.find((b) => b.dataset[CURRENT] === 'true') ?? usableOnes[0];
    for (const b of all) {
      const want = b === current ? 0 : -1;
      if (b.tabIndex !== want) b.tabIndex = want;
      if (b !== current && b.dataset[CURRENT] !== undefined) delete b.dataset[CURRENT];
    }
  }
}

function makeCurrent(root: HTMLElement, button: HTMLButtonElement): void {
  const group = groupOf(button);
  if (group === null) return;
  for (const b of buttonsOf(root, group)) delete b.dataset[CURRENT];
  button.dataset[CURRENT] = 'true';
  normaliseTabGroups(root);
}

/**
 * Handle Left, Right, Home or End on a group's button: focus the neighbour (stopping at the ends) and make it the
 * group's Tab stop. Returns whether the key was handled.
 */
export function moveInTabGroup(event: ReactKeyboardEvent<HTMLElement>): boolean {
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.defaultPrevented) return false;
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return false;
  const target = event.target;
  if (!(target instanceof HTMLButtonElement)) return false;
  const group = groupOf(target);
  if (group === null) return false;
  const root = event.currentTarget;
  const members = buttonsOf(root, group).filter(usable);
  const at = members.indexOf(target);
  if (at < 0) return false;
  const next =
    event.key === 'Home' ? members[0]
    : event.key === 'End' ? members[members.length - 1]
    : members[Math.max(0, Math.min(members.length - 1, at + (event.key === 'ArrowRight' ? 1 : -1)))];
  event.preventDefault();
  if (next !== target) {
    makeCurrent(root, next);
    next.focus();
  }
  return true;
}

/** A side pane's `onKeyDown`: its header groups' arrow keys, then Tab kept inside the pane (FR-017). */
export function sidePaneKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
  if (moveInTabGroup(event)) return;
  keepTabInPanel(event);
}

/**
 * Keep `ref`'s groups at one Tab stop each, as buttons come and go (a panel minimised, a project opened) or change
 * their disabled state, and make a clicked or focused button its group's stop.
 */
export function useTabGroups(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    if (ref.current) normaliseTabGroups(ref.current);
  });
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    const observer = new MutationObserver(() => normaliseTabGroups(root));
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', GROUP] });
    const onFocusIn = (e: FocusEvent): void => {
      if (e.target instanceof HTMLButtonElement && groupOf(e.target) !== null && usable(e.target)) makeCurrent(root, e.target);
    };
    root.addEventListener('focusin', onFocusIn);
    return () => {
      observer.disconnect();
      root.removeEventListener('focusin', onFocusIn);
    };
  }, [ref]);
}
