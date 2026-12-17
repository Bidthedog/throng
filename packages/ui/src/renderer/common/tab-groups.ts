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
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

export const GROUP = 'data-tab-group';
const CURRENT = 'tabCurrent';

export function groupOf(el: Element | null): string | null {
  return el?.closest(`[${GROUP}]`)?.getAttribute(GROUP) ?? null;
}

const MEMBER = 'button:not([data-tab-skip]), [role="button"]:not([data-tab-skip])';

/**
 * Every member of `group` under `root`, in DOM order, disabled ones included: a holder that is itself a button, and the
 * buttons inside each holder. Asked holder by holder, because one root-wide query with descendant selectors made
 * jsdom match every button in the window against every holder, seconds a test in the Preferences window.
 */
/** The elements under `root` matching `selector`, and `root` itself when it matches: a group can be its own root. */
function holdersIn(root: ParentNode, selector: string): HTMLElement[] {
  const found = Array.from(root.querySelectorAll<HTMLElement>(selector));
  return root instanceof HTMLElement && root.matches(selector) ? [root, ...found] : found;
}

function membersOf(root: ParentNode, group: string): HTMLElement[] {
  // Group names are fixed slugs in the source (`projects-head`), never user text, so they need no escaping.
  const holders = holdersIn(root, `[${GROUP}="${group}"]`);
  const found = new Set<HTMLElement>();
  for (const holder of holders) {
    if (holder instanceof HTMLButtonElement && !holder.hasAttribute('data-tab-skip')) found.add(holder);
    for (const el of holder.querySelectorAll<HTMLElement>(MEMBER)) found.add(el);
  }
  const members = Array.from(found);
  if (holders.length > 1) {
    members.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  }
  return members;
}

/** Whether a mutation can change a group's members or stop: it touches a holder, or something inside or holding one. */
function touchesGroup(m: MutationRecord): boolean {
  const target = m.target instanceof Element ? m.target : m.target.parentElement;
  if (target?.closest(`[${GROUP}]`)) return true;
  if (m.type !== 'childList') return false;
  const holds = (n: Node): boolean => n instanceof Element && (n.hasAttribute(GROUP) || n.querySelector(`[${GROUP}]`) !== null);
  return Array.from(m.addedNodes).some(holds) || Array.from(m.removedNodes).some(holds);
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
  const groups = new Set(holdersIn(root, `[${GROUP}]`).map((el) => el.getAttribute(GROUP) ?? ''));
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
 * or change their disabled state, and make a clicked or focused member its group's stop. Follows the element the ref
 * holds after every render: a toolbar drawn in another place (a diagram's, moved into Focus Mode and back) is a new
 * element, and a listener left on the old one never heard its focus.
 */
export function useTabGroups(ref: RefObject<HTMLElement | null>): void {
  const watched = useRef<{ root: HTMLElement; stop: () => void } | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (root) normaliseTabGroups(root);
    if (watched.current?.root === root) return;
    watched.current?.stop();
    watched.current = root ? { root, stop: watchGroups(root) } : null;
  });
  useEffect(
    () => () => {
      watched.current?.stop();
      watched.current = null;
    },
    [],
  );
}

/** Watch `root`'s groups: renormalise on a change that can move a stop, and make a focused member the stop. */
function watchGroups(root: HTMLElement): () => void {
  // Only a change that can move a group's stop: a terminal or a list redrawing its rows touches no group.
  const observer = new MutationObserver((records) => {
    if (records.some(touchesGroup)) normaliseTabGroups(root);
  });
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
}
