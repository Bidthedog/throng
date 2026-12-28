import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type Ref,
} from 'react';
import { isDestructiveLabel } from '../common/destructive.js';
import { chordLabel, DAEMON_DOWN_MESSAGE, eventToToken, normalizeToken, type IconKey, type MenuSection } from '@throng/core';
import { Icon } from '../common/icon.js';
import { clampToViewport } from '../common/clamp-to-viewport.js';
import { withDividers } from './menu-dividers.js';
import { resolveKeydown } from '../config/chord-key.js';
import { endSplitMode } from './split-mode.js';
import '../common/setting-toggle.css';
import { needsDaemonIf, useDaemonLink } from '../common/daemon-link.js';

/**
 * Match a keydown against an item's advertised shortcut (e.g. "Ctrl+C"), for in-menu shortcuts.
 *
 * Both sides are compared as the platform READS them (`chordLabel`, the identity off macOS), because a row's shortcut
 * comes from `firstBinding`, which on macOS is already the label — `Cmd+C`, never the token `Meta+C` — and a
 * token-to-label comparison there matched nothing (070 FR-029).
 */
export function chordMatchesShortcut(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'shiftKey' | 'altKey'> & { metaKey?: boolean },
  shortcut: string,
): boolean {
  // The label's macOS names back to token names first, so `chordLabel` orders every modifier the same way on both sides.
  const asToken = shortcut.replace(/\bCmd\+/g, 'Meta+').replace(/\bOption\+/g, 'Alt+');
  const wanted = chordLabel(normalizeToken(asToken));
  return (
    resolveKeydown(e, (ev) => {
      const token = eventToToken(ev);
      return token !== null && chordLabel(normalizeToken(token)) === wanted ? true : null;
    }) === true
  );
}

/**
 * One row a user can act on (033 US5, FR-049).
 *
 * `section` is REQUIRED, and that is the whole mechanism: an item added by this or any later feature
 * that declares no section is a compile error rather than an item that silently lands wherever it
 * was pushed. There is no default, because a default is exactly the "it went somewhere" outcome the
 * requirement exists to prevent — the vocabulary lives in `@throng/core` so no menu can hold a
 * different opinion (M1, M7).
 */
/** The gap a window-height menu keeps from the window's top and bottom edges. */
const MENU_EDGE_GAP = 4;

export interface MenuAction {
  /** The row's text. */
  label?: string;
  onClick?: () => void;
  disabled?: boolean;
  /**
   * The row's action needs the daemon: while the daemon cannot be reached the row is drawn disabled, saying why, with
   * the not-allowed cursor. A menu open when the daemon goes, or comes back, follows it.
   */
  needsDaemon?: boolean;
  /** Hover text for the row — chiefly WHY it is disabled, so a greyed row explains itself (055 FR-063). */
  title?: string;
  /** Theme icon token shown before the label (e.g. 'rename', 'send', 'destroy'). */
  icon?: IconKey;
  /**
   * A TOGGLE row's state (069 FR-010): `true` draws the `menuChecked` icon after the label, where the
   * `✓` that used to be written into the label stood, and announces the row as a checked menu item.
   * `false` is an unchecked toggle (announced as such, nothing drawn); omitted is an ordinary action.
   * The label stays the bare action name, so a test id and a chord never depend on the state.
   */
  checked?: boolean;
  /**
   * A row that flips an on/off setting whose status-bar toggle draws `icon` (076 FR-005): the icon is drawn as that
   * toggle draws it, plain while `checked`, struck through while not (`setting-toggle.css`; maintainer, 2026-11-22).
   */
  settingToggle?: boolean;
  /**
   * The command's first keyboard shortcut, shown in brackets after the label in smaller text
   * (US1, #125) — e.g. `Ctrl+C`. Resolved live from the keybindings at the build site via
   * `firstBinding`; absent when the command is unbound (no brackets, no layout shift).
   */
  shortcut?: string;
  /**
   * Which section this item belongs to (FR-047). Its position in the drawn menu follows from this
   * and from `MENU_SECTION_ORDER` — never from where the builder happened to push it.
   */
  section: MenuSection;
  /**
   * #483 — a finer grouping INSIDE a section: a divider is drawn wherever it changes between two adjacent
   * items of one section. Absent on both sides is one group. For a submenu whose rows share a section but
   * fall into kinds worth separating (the File Explorer's Open In).
   */
  group?: string;
  /**
   * A nested submenu, shown as a flyout after a hover dwell. Nests to any depth.
   *
   * `MenuAction[]`, not `MenuItem[]`: a nested level derives its own dividers exactly as the root
   * does, so it must not be able to smuggle one in by hand either (M2, M3).
   */
  submenu?: MenuAction[];
  /**
   * Override the item's test identifier (default `menu-item-<label>`).
   *
   * This exists so a bespoke menu can be folded into this one WITHOUT renaming the identifiers its
   * tests already assert. The cog menu's `cog-menu-settings` is used by roughly ten end-to-end specs
   * to reach the preferences window; renaming it would have turned a menu unification into a
   * ten-file test migration, and the temptation would have been to skip the unification instead.
   */
  testId?: string;
}

/**
 * A non-interactive section divider (FR-018a) rather than an action. Renders as a horizontal rule
 * and carries no label/icon/shortcut/action; keyboard navigation skips it (FR-051).
 *
 * DERIVED, never authored: it is produced by {@link withDividers} from the boundaries between two
 * sections, which is why no builder's return type admits one (M2).
 */
export interface MenuSeparator {
  separator: true;
}

/** What a menu LEVEL renders once its sections have been joined. */
export type MenuItem = MenuAction | MenuSeparator;

/**
 * The discriminant is the ABSENCE of a section, not the presence of `separator`.
 *
 * `'separator' in item` is structural, and structural is not the invariant. TypeScript's
 * excess-property check rejects a literal `{ section: 'content', separator: true }` at a builder,
 * but it does not reject the same object arriving by SPREAD from a wider one — and such an item
 * would then render as a horizontal rule, be excluded from `enabled`, and have its `onClick`
 * silently unreachable. Nobody would see a defect; they would see an item that is not there.
 *
 * What actually separates the two is that an ACTION declares a section (FR-049 makes `section`
 * required) and a derived divider carries nothing else at all. Testing for that means a stray
 * `separator` flag on a real action leaves it a real action, which is the safe direction to fail
 * in: a visible, clickable row rather than a missing one.
 */
const isSeparator = (item: MenuItem): item is MenuSeparator => !('section' in item);

const DEFAULT_SUBMENU_DELAY_MS = 100;

/**
 * One level of the context menu. Renders its items and, for any item with a
 * `submenu`, a flyout (recursively another `MenuLevel`) that opens after a hover
 * dwell — so menus nest to arbitrary depth (e.g. "Sync to" → sub-workspace → Tab).
 * Each level tracks which of its own items is open.
 */
function MenuLevel({
  actions,
  onClose,
  submenuDelayMs,
  testId,
  isRoot = false,
  rootRef,
  style,
  onExitToParent,
  autoFocusFirst = false,
}: {
  actions: MenuAction[];
  onClose: () => void;
  submenuDelayMs: number;
  testId: string;
  /**
   * Close THIS sub-menu and return focus to its parent item (024 US6, FR-018b). Provided by the
   * parent level; undefined at the root, where ArrowLeft/Escape have nowhere to step back to.
   */
  onExitToParent?: () => void;
  /** Focus the first item on open (a sub-menu opened by keyboard), rather than the list (024 US6). */
  autoFocusFirst?: boolean;
  /**
   * Passed explicitly rather than inferred from `testId === 'context-menu'`, which is how it used to
   * be decided. That inference broke the moment a folded-in menu (the cog) kept its own root id: the
   * root would have been treated as a SUBMENU, taking the flyout's positioning and losing the root's
   * flip/clamp — a bug you would only ever see near a screen edge.
   */
  isRoot?: boolean;
  rootRef?: Ref<HTMLUListElement>;
  style?: CSSProperties;
}): ReactElement {
  /*
   * FR-048 — the dividers are derived HERE, per level, from the sections the items declare. Every
   * level does it for itself, which is what makes "including inside every submenu" true by
   * construction rather than by each nested call site remembering.
   */
  const daemonDown = useDaemonLink().link === 'unreachable';
  const items: MenuItem[] = withDividers(
    daemonDown ? actions.map((a) => (a.needsDaemon === true ? { ...a, disabled: true, title: DAEMON_DOWN_MESSAGE } : a)) : actions,
  );
  /** The action at `index`, or undefined when that row is a derived divider. */
  const actionAt = (index: number): MenuAction | undefined => {
    const item = items[index];
    return item && !isSeparator(item) ? item : undefined;
  };

  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [openLabel, setOpenLabel] = useState<string | null>(null);
  // Whether the currently-open sub-menu was opened by keyboard (→ / Enter) — if so it takes focus of
  // its first item; a hover-opened sub-menu does not steal focus (024 US6, FR-018b).
  const [openViaKeyboard, setOpenViaKeyboard] = useState(false);

  /*
   * Keyboard navigation (018 / FR-013a).
   *
   * This menu handled Escape and nothing else — no arrows, no Enter, no roles. That was survivable
   * while it was only ever opened by a right-click, but FR-013 folds the COG MENU into it, and the
   * cog menu today is a list of real <button role="menuitem"> elements that a keyboard user can
   * reach. Migrating it onto a mouse-only menu would have been an ACCESSIBILITY REGRESSION shipped
   * under the banner of unifying the menus.
   *
   * Roving focus: exactly one item is tabbable at a time and holds DOM focus; the arrows move it.
   */
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);
  // Separators (FR-018a) and disabled items are not keyboard-navigable.
  const enabled = items
    .map((it, i) => (isSeparator(it) || it.disabled ? -1 : i))
    .filter((i) => i >= 0);
  /**
   * NOTHING is active until the user says so.
   *
   * This used to start on the first item, and the menu opened with that item FOCUSED — so it looked
   * highlighted, permanently, whether or not the pointer was anywhere near it. Opening the cog menu
   * pre-selected "Settings" and the user had to move the mouse away from a highlight they had not
   * asked for. A menu should open with nothing chosen; a highlight is an answer to a question the user
   * has not yet asked.
   *
   * Keyboard navigation is unaffected: the LIST takes focus on open (so the first arrow key lands in
   * the menu rather than scrolling the page behind it), and the first Down/Up moves onto a real item.
   */
  const NONE = -1;
  const [active, setActive] = useState<number>(NONE);

  const focusItem = (index: number): void => {
    setActive(index);
    itemRefs.current[index]?.focus();
  };

  const step = (delta: number): void => {
    if (enabled.length === 0) return;
    // From "nothing chosen", Down lands on the first item and Up on the last — which is what every
    // menu on this platform does, and what a keyboard user reaches for without thinking.
    if (active === NONE) {
      focusItem((delta > 0 ? enabled[0] : enabled.at(-1))!);
      return;
    }
    const at = enabled.indexOf(active);
    // Wrap: Down on the last item returns to the first.
    const next = enabled[(at + delta + enabled.length) % enabled.length]!;
    focusItem(next);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLUListElement>): void => {
    // 024 US6 (#157 follow-up): an advertised shortcut executes its item and closes the menu — e.g.
    // Ctrl+C copies, Ctrl+X cuts, then the user pastes elsewhere. Only chords with a modifier are
    // considered (a bare letter is never a menu shortcut), so this never eats plain-key navigation.
    if (e.ctrlKey || e.altKey || e.metaKey) {
      const hit = items
        .filter((it): it is MenuAction => !isSeparator(it))
        .find(
          (it) => !it.disabled && it.onClick && it.shortcut && chordMatchesShortcut(e, it.shortcut),
        );
      if (hit) {
        e.preventDefault();
        e.stopPropagation();
        hit.onClick?.();
        onClose();
        return;
      }
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        e.stopPropagation();
        step(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        e.stopPropagation();
        step(-1);
        break;
      case 'Home':
        e.preventDefault();
        if (enabled[0] !== undefined) focusItem(enabled[0]);
        break;
      case 'End':
        e.preventDefault();
        if (enabled.at(-1) !== undefined) focusItem(enabled.at(-1)!);
        break;
      case 'ArrowRight': {
        const item = actionAt(active);
        if (item?.submenu?.length) {
          e.preventDefault();
          e.stopPropagation();
          // Open the sub-menu AND move focus to its first child (FR-018b).
          setOpenViaKeyboard(true);
          setOpenLabel(item.label ?? null);
        }
        break;
      }
      case 'ArrowLeft':
        if (openLabel !== null) {
          // Close an open grandchild first (existing behaviour).
          e.preventDefault();
          e.stopPropagation();
          setOpenLabel(null);
        } else if (onExitToParent) {
          // This IS a sub-menu with nothing open below it → step back out to the parent (FR-018b).
          e.preventDefault();
          e.stopPropagation();
          onExitToParent();
        }
        break;
      case 'Escape':
        // In a sub-menu, Escape closes just THIS level and returns to the parent; only at the root does
        // it close the whole menu (left to the window listener). Stop it reaching that listener here.
        if (openLabel !== null) {
          e.preventDefault();
          e.stopPropagation();
          setOpenLabel(null);
        } else if (onExitToParent) {
          e.preventDefault();
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
          onExitToParent();
        }
        break;
      case 'Enter':
      case ' ': {
        const item = actionAt(active);
        if (!item || item.disabled) return;
        e.preventDefault();
        e.stopPropagation();
        if (item.submenu?.length) {
          // Idempotent OPEN, never a toggle (#157 / FR-018): a parent must never close its own
          // sub-menu; only a sibling parent, a leaf action, an outside click or Escape closes it.
          // Enter also moves focus into the sub-menu's first child (FR-018b).
          setOpenViaKeyboard(true);
          setOpenLabel(item.label ?? null);
          return;
        }
        item.onClick?.();
        onClose();
        break;
      }
      default:
        break;
    }
  };

  // Take focus when the menu opens, so the very first arrow key lands somewhere sensible rather than
  // scrolling the page behind it.
  //
  // Deliberately ON MOUNT ONLY. `enabled` is rebuilt on every render, so depending on it would
  // re-run this whenever the item list changed — snatching focus back from a submenu the user had
  // just arrowed into. The ref makes that explicit rather than suppressing the lint rule.
  const focusedOnOpen = useRef(false);
  useEffect(() => {
    if (focusedOnOpen.current) return;
    focusedOnOpen.current = true;
    // A sub-menu opened by keyboard (→ / Enter) focuses its FIRST item, so the user lands inside it
    // ready to choose (024 US6, FR-018b). Otherwise focus the LIST, not an item — a menu opened by
    // right-click or hover should not open with a choice already highlighted.
    if (autoFocusFirst && enabled[0] !== undefined) focusItem(enabled[0]);
    else ulRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // A nested flyout opens to the right (left:100%); if that would push it off the
  // screen (deeply nested menus near the right edge — only a scrollbar showed
  // before), flip it to open leftward / upward so every item stays fully visible.
  const ulRef = useRef<HTMLUListElement | null>(null);
  const [flipX, setFlipX] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const setUlRef = (node: HTMLUListElement | null): void => {
    ulRef.current = node;
    if (typeof rootRef === 'function') rootRef(node);
    else if (rootRef) (rootRef as { current: HTMLUListElement | null }).current = node;
  };
  useLayoutEffect(() => {
    if (isRoot || !ulRef.current) return;
    const r = ulRef.current.getBoundingClientRect();
    if (r.right > window.innerWidth) setFlipX(true);
    if (r.bottom > window.innerHeight) setFlipY(true);
  }, [isRoot]);

  const cancelHover = (): void => {
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  };

  return (
    <ul
      ref={setUlRef}
      className={`context-menu${isRoot ? '' : ' context-menu--sub'}${flipX ? ' context-menu--flip-x' : ''}${flipY ? ' context-menu--flip-y' : ''}`}
      style={style}
      data-testid={testId}
      role="menu"
      // Focusable, but not in the tab order: it is a focus HOLDER so the arrow keys reach the menu
      // without any item having to look chosen.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, index) => {
        // FR-018a — a section divider: non-interactive, no role="menuitem", skipped by navigation.
        if (isSeparator(item)) {
          return <li key={`sep-${index}`} className="context-menu__separator" role="separator" aria-hidden />;
        }
        const hasSub = !!item.submenu && item.submenu.length > 0;
        return (
          <li
            // A list of files can hold one label twice; its rows carry their own test ids (#847).
            key={item.testId ?? item.label}
            ref={(node) => {
              itemRefs.current[index] = node;
            }}
            className={`context-menu__item${item.disabled ? ' context-menu__item--disabled' : ''}${hasSub ? ' context-menu__item--parent' : ''}`}
            data-testid={item.testId ?? `menu-item-${item.label}`}
            role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.checked}
            title={item.title}
            {...needsDaemonIf(item.needsDaemon === true)}
            // 083 FR-031 — a Destroy, Delete or Remove row's icon turns the danger colour on hover and focus.
            data-destructive={isDestructiveLabel(item.label) ? 'true' : undefined}
            aria-disabled={item.disabled ?? false}
            aria-haspopup={hasSub || undefined}
            // Roving tabindex: one item is reachable, and it is the one that has focus.
            tabIndex={index === active && !item.disabled ? 0 : -1}
            onFocus={() => setActive(index)}
            // A press must not FOCUS the item: `:focus` paints the hover highlight (FR-013a), so a press dragged
            // onto another item left two items highlighted — the pressed one by focus, the other by hover. The
            // click still fires (press and release on one item), and the arrow keys still move focus.
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => {
              cancelHover();
              if (hasSub && !item.disabled) {
                hoverTimer.current = setTimeout(() => {
                  setOpenViaKeyboard(false); // a hover-opened sub-menu must not steal focus
                  setOpenLabel(item.label ?? null);
                }, submenuDelayMs);
              } else {
                setOpenLabel(null);
              }
            }}
            onMouseLeave={cancelHover}
            onClick={(e) => {
              if (item.disabled) return;
              if (hasSub) {
                e.stopPropagation();
                cancelHover();
                setOpenViaKeyboard(false); // a click-opened sub-menu does not grab keyboard focus
                setOpenLabel(item.label ?? null); // idempotent open, never a toggle (#157 / FR-018)
                return;
              }
              item.onClick?.();
              onClose();
            }}
          >
            <span
              className={
                item.settingToggle === true
                  ? `context-menu__icon setting-toggle-icon${item.checked === true ? '' : ' setting-toggle-icon--off'}`
                  : 'context-menu__icon'
              }
              aria-hidden
            >
              {item.icon ? <Icon token={item.icon} /> : ''}
            </span>
            <span className="context-menu__label">{item.label}</span>
            {item.checked ? (
              <span className="context-menu__check" data-testid={`menu-checked-${item.label}`} aria-hidden>
                <Icon token="menuChecked" />
              </span>
            ) : null}
            {item.shortcut ? (
              // US1 (#125): the command's first binding, in smaller text after the label. Only
              // rendered when present, so an unbound item is byte-identical to before (FR-004).
              <span className="context-menu__shortcut" data-testid={`menu-shortcut-${item.label}`}>
                ({chordLabel(item.shortcut)})
              </span>
            ) : null}
            {hasSub ? (
              // The submenu arrow was a literal ▸ character, while the theme has shipped a `chevron`
              // icon token all along. An icon drawn from a hard-coded glyph is an icon outside the
              // theming system, which is the whole complaint of FR-014.
              <span className="context-menu__chevron" aria-hidden>
                <Icon token="chevron" />
              </span>
            ) : null}
            {hasSub && openLabel === item.label ? (
              <MenuLevel
                actions={item.submenu!}
                onClose={onClose}
                submenuDelayMs={submenuDelayMs}
                testId={`submenu-${item.label}`}
                autoFocusFirst={openViaKeyboard}
                onExitToParent={() => {
                  setOpenLabel(null);
                  focusItem(index); // return focus to the parent item (FR-018b)
                }}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * A lightweight right-click context menu rendered at a screen position
 * (FR-036/037), with themeable per-item icons and **arbitrarily nested** submenus
 * that open after a configurable hover dwell. Closes on an outside pointer-press
 * or Escape.
 */
export function ContextMenu({
  x,
  y,
  items,
  onClose,
  submenuDelayMs = DEFAULT_SUBMENU_DELAY_MS,
  testId = 'context-menu',
  opener,
}: {
  x: number;
  y: number;
  /** The menu's ACTIONS. Dividers are derived per level from their sections — see `withDividers`. */
  items: MenuAction[];
  onClose: () => void;
  submenuDelayMs?: number;
  /** Root test id. A menu folded into this one keeps its own (e.g. `cog-menu`) — see FR-053. */
  testId?: string;
  /**
   * The element focused when the menu opened (the invoking surface, e.g. the File Explorer tree).
   * On a KEYBOARD close (Escape) or after an ACTION, focus returns to it so the pane is usable again
   * with its highlighted item intact (#157 follow-up). An outside CLICK does NOT restore — focus
   * belongs wherever the user clicked.
   */
  opener?: HTMLElement | null;
}): ReactElement {
  const ref = useRef<HTMLUListElement>(null);

  // 048 FR-022 — a menu opening ends split mode (the pulse and the pending text with it): the next key
  // goes to the menu, not to a chord that is no longer waiting. Every menu in the app mounts through here.
  useEffect(() => {
    endSplitMode();
  }, []);

  // Close AND hand focus back to the opener — but only if, once the menu has gone, focus fell to the
  // body (nothing else claimed it). An action that opens its own input (Rename, New File) focuses that
  // input, so `activeElement` is no longer the body and we leave it alone. Deferred a frame so it runs
  // after React unmounts the menu (which drops focus to the body) and after any autofocus.
  const closeAndRestore = useCallback(() => {
    onClose();
    requestAnimationFrame(() => {
      const ae = document.activeElement;
      // Without scrolling: the action may have moved the view away from its opener on purpose — Open Link on a PDF
      // page link goes to that page, and focusing the link with the default scroll pulled the view straight back.
      if ((ae === null || ae === document.body) && opener && opener.isConnected) opener.focus?.({ preventScroll: true });
    });
  }, [onClose, opener]);

  // Keep the root menu fully on-screen (FR-089): when it would overflow the right
  // edge, open it to the LEFT of the cursor; when it would overflow the bottom,
  // open it ABOVE the cursor — then clamp so no part is off-screen. The cursor is a
  // POINT anchor (zero-size rect). Shared with the colour picker via clampToViewport
  // (US11/FR-036). Measured before paint (useLayoutEffect) so it never flashes off-screen.
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: x, top: y });
  // A menu taller than its window (a long title menu in a small sub-workspace) is capped at the window's height and
  // scrolls, so its last rows — Destroy, since 8.0.0 — stay reachable. Only then: a scrolling menu clips the flyouts
  // its submenus open beside it, so a menu that fits keeps overflowing freely.
  const [maxHeight, setMaxHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const room = Math.max(0, window.innerHeight - 2 * MENU_EDGE_GAP);
    const tooTall = el.scrollHeight > room;
    setMaxHeight(tooTall ? room : null);
    setPos(
      clampToViewport(
        { left: x, top: y, right: x, bottom: y },
        { width: r.width, height: tooTall ? room : r.height },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [x, y, items]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent): void => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); // the menu used it: nothing else steps out on it
      closeAndRestore(); // keyboard close → focus back to the opener
    };
    // FR-017a — close when the window loses focus.
    //
    // The single-menu-open invariant holds WITHIN a window: the provider keeps one menu state, so
    // opening any menu replaces any other. It cannot reach ACROSS windows, because throng runs the
    // main window, each sub-workspace and the preferences window as separate renderer processes —
    // and coordinating them would need inter-process messaging for no benefit the user can name.
    //
    // Closing on blur delivers what "application-wide" was actually reaching for: the user never
    // sees a menu hanging open in a window they have clicked away from. One listener, no protocol.
    const onBlur = (): void => onClose();
    // A menu is placed against the window as it was drawn, so a resize (a double-click on the title bar maximising or
    // restoring it, which the drag region sends to the page as no press and no blur) or a minimise leaves it hanging
    // where its opener no longer is, or off the window. Either closes it, in every window.
    const onWindowChange = (): void => onClose();
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') onClose();
    };
    /*
     * Escape and blur listen IMMEDIATELY; only the outside-POINTER listener waits a macrotask.
     *
     * The deferral exists for exactly one reason: the pointer event that OPENS a menu is still
     * travelling when the menu mounts, and a `pointerdown` listener attached synchronously would
     * catch that very event and close the menu it had just opened. No menu is opened by Escape or by
     * a blur, so neither of those needs the same protection — and deferring them cost real
     * behaviour: for one macrotask the menu was visible, focused, and deaf. Pressing Escape the
     * instant a menu appears did nothing, which on a busy event loop (application startup, a project
     * switch) is a window wide enough for a person to hit — measured here at 1 run in 5, and up to 5
     * in 10 while the app was still starting up.
     */
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onWindowChange);
    document.addEventListener('visibilitychange', onVisibility);
    const handle = setTimeout(() => {
      window.addEventListener('pointerdown', onPointerDown);
    }, 0);
    return () => {
      clearTimeout(handle);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onWindowChange);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [onClose, closeAndRestore]);

  return (
    <MenuLevel
      actions={items}
      // Actions (leaf click / Enter, and an in-menu shortcut) close via this, restoring focus to the
      // opener. Outside-click and blur close via the window listeners above with plain onClose.
      onClose={closeAndRestore}
      submenuDelayMs={submenuDelayMs}
      testId={testId}
      isRoot
      rootRef={ref}
      style={maxHeight === null ? { left: pos.left, top: pos.top } : { left: pos.left, top: pos.top, maxHeight, overflowY: 'auto' }}
    />
  );
}
