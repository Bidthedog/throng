/**
 * A row of controls that is ONE Tab stop (083 FR-030, FR-037): each side pane header, File Explorer's toolbar, the
 * workspace tab strip, the status bar and the window controls. Tab reaches the group once; Left and Right, Home and End
 * move between its enabled controls; the next Tab leaves for the next section (`app-sections.ts`). The WAI-ARIA
 * toolbar pattern, with a roving tabindex.
 *
 * A group is named by `data-tab-group` on the elements that hold its controls (or on a control itself). One group may
 * span several elements in DOM order: File Explorer's header and its Hide control, drawn after it, are one. Its
 * members are its buttons and `role="button"` elements (a tab chip), less any marked `data-tab-skip` (a chip's ✕). The
 * member last moved to (or clicked) keeps `tabIndex=0` and the rest `-1`; a disabled one is never the stop, so Dismiss
 * all with nothing to dismiss hands the stop to its neighbour.
 */
import { useEffect, useLayoutEffect, type RefObject } from 'react';

export const GROUP = 'data-tab-group';
const CURRENT = 'tabCurrent';

export function groupOf(el: Element | null): string | null {
  return el?.closest(`[${GROUP}]`)?.getAttribute(GROUP) ?? null;
}

/** Every member of `group` under `root`, in DOM order, disabled ones included. */
function membersOf(root: ParentNode, group: string): HTMLElement[] {
  // Group names are fixed slugs in the source (`projects-head`), never user text, so they need no escaping.
  const sel = `[${GROUP}="${group}"]`;
  const member = (s: string): string => `${s}:not([data-tab-skip])`;
  return Array.from(
    root.querySelectorAll<HTMLElement>(
      [`${sel} ${member('button')}`, `${sel} ${member('[role="button"]')}`, `${member('button')}${sel}`].join(', '),
    ),
  );
}

export const usableMember = (el: HTMLElement): boolean =>
  !(el instanceof HTMLButtonElement && el.disabled) && el.getAttribute('aria-disabled') !== 'true' && el.closest('[inert]') === null;

/** Whether `el` is a member of its group: the controls Left and Right walk. */
export function isGroupMember(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const group = groupOf(el);
  return group !== null && membersOf(el.ownerDocument, group).includes(el);
}

/** Give each group under `root` exactly one Tab stop: its current member, else its first usable one. */
export function normaliseTabGroups(root: HTMLElement): void {
  const groups = new Set(Array.from(root.querySelectorAll(`[${GROUP}]`), (el) => el.getAttribute(GROUP) ?? ''));
  for (const group of groups) {
    if (group === '') continue;
    const all = membersOf(root, group);
    const usableOnes = all.filter(usableMember);
    const current = usableOnes.find((b) => b.dataset[CURRENT] === 'true') ?? usableOnes[0];
    for (const b of all) {
      const want = b === current ? 0 : -1;
      if (b.tabIndex !== want) b.tabIndex = want;
      if (b !== current && b.dataset[CURRENT] !== undefined) delete b.dataset[CURRENT];
    }
  }
}

function makeCurrent(root: HTMLElement, member: HTMLElement): void {
  const group = groupOf(member);
  if (group === null) return;
  for (const b of membersOf(root, group)) delete b.dataset[CURRENT];
  member.dataset[CURRENT] = 'true';
  normaliseTabGroups(root);
}

/** The parts of a keydown {@link moveInTabGroup} reads: a React event or a native one. */
export interface GroupKeyEvent {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  defaultPrevented: boolean;
  target: EventTarget | null;
  preventDefault(): void;
}

/**
 * Handle Left, Right, Home or End on a group's member: focus the neighbour (Left and Right wrap round from one end to the other) and make it the
 * group's Tab stop. `root` holds the group. Returns whether the key was handled.
 */
export function moveInTabGroup(event: GroupKeyEvent, root: HTMLElement): boolean {
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.defaultPrevented) return false;
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return false;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;
  const group = groupOf(target);
  if (group === null) return false;
  const members = membersOf(root, group).filter(usableMember);
  const at = members.indexOf(target);
  if (at < 0) return false;
  const next =
    event.key === 'Home' ? members[0]
    : event.key === 'End' ? members[members.length - 1]
    : members[(at + (event.key === 'ArrowRight' ? 1 : -1) + members.length) % members.length];
  event.preventDefault();
  if (next !== target) {
    makeCurrent(root, next);
    next.focus();
  }
  return true;
}

/**
 * Keep `ref`'s groups at one Tab stop each, as members come and go (a panel minimised, a project opened, a tab added)
 * or change their disabled state, and make a clicked or focused member its group's stop.
 */
export function useTabGroups(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    if (ref.current) normaliseTabGroups(ref.current);
  });
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;
    const observer = new MutationObserver(() => normaliseTabGroups(root));
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'aria-disabled', GROUP] });
    const onFocusIn = (e: FocusEvent): void => {
      const t = e.target;
      if (t instanceof HTMLElement && groupOf(t) !== null && usableMember(t) && membersOf(root, groupOf(t) ?? '').includes(t)) {
        makeCurrent(root, t);
      }
    };
    root.addEventListener('focusin', onFocusIn);
    return () => {
      observer.disconnect();
      root.removeEventListener('focusin', onFocusIn);
    };
  }, [ref]);
}
