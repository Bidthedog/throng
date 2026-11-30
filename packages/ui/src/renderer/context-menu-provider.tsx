import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ContextMenu, type MenuAction } from './workspace/context-menu.js';
import { useAppSettings } from './config/config-store.js';
import { useAppModalOpen } from './common/modal-store.js';
import { dismissTransientUi, onDismissMenus } from './common/hover-popup.js';

/** Options for a menu that is folding a bespoke implementation into this one (018 / FR-013). */
export interface OpenMenuOptions {
  /**
   * Override the menu root's test identifier (default `context-menu`).
   *
   * The cog menu is asserted as `cog-menu` by the title-bar suite, and the Key Bindings menu as
   * `binding-context-menu`. Preserving their identifiers is what lets those menus be REBUILT on this
   * one without a test migration — and a unification that forces a test migration is a unification
   * people quietly decline to do (FR-053).
   */
  testId?: string;
}

interface MenuState {
  x: number;
  y: number;
  items: MenuAction[];
  testId?: string;
  /** The element focused when the menu opened, so keyboard/action close can return focus to it. */
  opener?: HTMLElement | null;
  /** This opening's identity (FR-170b/c) — see {@link ContextMenuController.updateMenu}. */
  opId: number;
}

interface ContextMenuController {
  /**
   * Open a context menu at a screen position, replacing any menu already open.
   *
   * `MenuAction[]`, not `MenuItem[]` — this is where FR-049's compile-time guarantee is CLOSED
   * (033 US5). While this took `MenuItem[]`, which admits `{ separator: true }`, any caller could
   * still hand-push a divider and compile, so the guarantee held only for the builders that
   * happened to be extracted while spec, plan and contract all claimed it covered every menu.
   * Dividers are derived from `section` inside `ContextMenu`, per level.
   *
   * Returns an opaque opening id (045 FR-170b/c) — pass it to {@link updateMenu} to revise THIS
   * opening once an async answer arrives, never a later one.
   */
  openMenu(x: number, y: number, items: MenuAction[], options?: OpenMenuOptions): number;
  /**
   * Replace the items of the opening `opId` names, in place — no reposition, no flicker (FR-170b/c:
   * the Link menu opens at once with the renderer-known rows and gains, enables or removes rows when
   * main answers).
   *
   * A no-op when `opId` is not the CURRENTLY open menu's — closed, or replaced by a later opening — so
   * a late answer after close changes nothing (SC-021's "at most one resolution per opening" is only
   * half the guarantee; the other half is that a stale one is silently dropped here).
   */
  updateMenu(opId: number, items: MenuAction[]): void;
  closeMenu(): void;
  /**
   * Is a menu on screen right now?
   *
   * A control that OPENS a menu needs this to TOGGLE. The provider closes the open menu on any window
   * `pointerdown`, which fires before the opener's own click — so an opener that simply calls
   * `openMenu` on click closes the menu and immediately reopens it, and can never close its own menu.
   * The cog lost exactly that when it moved onto the shared menu.
   */
  isOpen: boolean;
  /**
   * The opening id of the menu on screen, or null. An opener that toggles ITS OWN menu shut compares this
   * with the id its `openMenu` returned, so a click while some OTHER menu is open opens its own rather
   * than being swallowed as a toggle (048 R6).
   */
  openId: number | null;
}

const Ctx = createContext<ContextMenuController | null>(null);

/**
 * App-wide context-menu host (FR-036/037). Exactly ONE menu can be open at a time
 * anywhere in the app — opening a new one replaces the previous — and clicking
 * anywhere outside (or Escape) closes it. Components call `useContextMenu()`
 * rather than rendering their own ContextMenu.
 */
export function ContextMenuProvider({ children }: { children: ReactNode }): ReactElement {
  const appModalUp = useAppModalOpen();
  const settings = useAppSettings();
  const [menu, setMenu] = useState<MenuState | null>(null);
  // 045 FR-170b/c — each opening gets its own id, so a later `updateMenu` can tell "still this
  // opening" from "closed, or replaced by a new one" without comparing menu contents.
  const nextOpId = useRef(0);
  const openMenu = useCallback(
    (x: number, y: number, items: MenuAction[], options?: OpenMenuOptions): number => {
      // Capture the surface that had focus (e.g. the File Explorer tree) BEFORE the menu grabs it,
      // so a keyboard/action close can hand focus back with its highlighted item intact (#157 follow-up).
      const opener = document.activeElement as HTMLElement | null;
      const opId = ++nextOpId.current;
      // Opening a menu hides the hover popup that is up (a title tooltip, the link hint, a hover popover).
      dismissTransientUi();
      setMenu({ x, y, items, testId: options?.testId, opener, opId });
      return opId;
    },
    [],
  );
  const updateMenu = useCallback((opId: number, items: MenuAction[]) => {
    setMenu((prev) => (prev && prev.opId === opId ? { ...prev, items } : prev));
  }, []);
  const closeMenu = useCallback(() => setMenu(null), []);
  // Opening a file, or a project or tab switch, closes the menu (`common/hover-popup.ts` `dismissTransientUi`).
  useEffect(() => onDismissMenus(closeMenu), [closeMenu]);
  const value = useMemo<ContextMenuController>(
    () => ({ openMenu, updateMenu, closeMenu, isOpen: menu !== null, openId: menu?.opId ?? null }),
    [openMenu, updateMenu, closeMenu, menu],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {menu ? (
        // Drawn outside the window shell, so an app modal makes it inert itself (v1 review, 2026-11-28).
        <div className="context-menu-layer" inert={appModalUp}>
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menu.items}
          testId={menu.testId}
          opener={menu.opener}
          onClose={closeMenu}
          submenuDelayMs={settings.behaviour.submenuHoverMs}
        />
        </div>
      ) : null}
    </Ctx.Provider>
  );
}

/**
 * The controller, or null where no provider is mounted. For a window-wide listener that must close the
 * open menu when one exists (048 FR-133) but is also mounted bare in tests and has no menu of its own.
 */
export function useOptionalContextMenu(): ContextMenuController | null {
  return useContext(Ctx);
}

/** The menu controller, or `null` outside a `ContextMenuProvider` (a panel that is drawn either way, 068). */
export function useContextMenuOptional(): ContextMenuController | null {
  return useContext(Ctx);
}

export function useContextMenu(): ContextMenuController {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useContextMenu must be used within a ContextMenuProvider');
  return ctx;
}
