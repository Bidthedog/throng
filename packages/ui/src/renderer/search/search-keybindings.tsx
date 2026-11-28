/**
 * Search & scrollback key dispatch (013, FR-020).
 *
 * The commands are scoped to the ACTIVE panel and its TYPE, exactly as `editor.*` is:
 * gate on the workspace pane being active, resolve the active tab's active panel (012),
 * then route to that panel's registered search controller. A terminal-only command is
 * inert in an editor and vice versa — the routing, not a mode flag, is what scopes them.
 *
 * Consuming these keys here is also what keeps them OUT of a terminal's shell: the
 * handler calls preventDefault, so find and scrollback navigation never reach the pty
 * (FR-010 / FR-014).
 */
import { useEffect } from 'react';
import {
  collectPanels,
  effectiveActivePanelId,
  resolveAction,
  type ActionId,
  type Panel,
} from '@throng/core';
import { scopeFromKind } from '../keybindings/scope.js';
import { useKeybindings } from '../config/config-store.js';
import { requestRedraw } from '../terminal/redraw.js';
import { useWorkspace } from '../state/workspace-store.js';
import { getActivePane } from '../workspace/active-pane.js';
import { isPanelSectionMaximised } from '../workspace/maximise-store.js';
import { isPanelFindAbsent } from '../preview/unsearchable-panels.js';
import { getPanelSearch } from './search-controller.js';
import {
  closeFind,
  findNext,
  findPrevious,
  followActivePanel,
  getFindSession,
  isFindShowingOn,
  openFind,
  replaceAll,
  replaceCurrent,
  openFind as openFindOn,
  type FindPanelKind,
} from './search-store.js';
import { resolveKeydown } from '../config/chord-key.js';
import { panelModalOpen } from '../common/modal-store.js';

/** Only these actions are ours; every other chord falls through untouched. */
const HANDLED = new Set<ActionId>([
  'search.find',
  'search.findNext',
  'search.findPrevious',
  'search.close',
  'search.replace',
  'search.replaceCurrent',
  'search.replaceAll',
  'terminal.scrollLineUp',
  'terminal.scrollLineDown',
  'terminal.scrollPageUp',
  'terminal.scrollPageDown',
  'terminal.scrollToTop',
  'terminal.scrollToBottom',
  'terminal.redraw',
]);

export function SearchKeybindings(): null {
  const keybindings = useKeybindings();
  const { layout } = useWorkspace();

  const tab = layout?.tabs.find((t) => t.id === layout.activeTabId);
  const activePanelId = tab ? (effectiveActivePanelId(tab) ?? null) : null;
  const activePanel: Panel | undefined = tab
    ? collectPanels(tab.root).find((p) => p.id === activePanelId)
    : undefined;
  const activeKind = activePanel?.kind;

  /*
   * The visible bar follows the active panel (043 FR-002 / FR-004).
   *
   * A bar left showing on a panel that is no longer active would act on the wrong panel, so moving
   * focus elsewhere HIDES it — and moving back SHOWS it again, with the session it kept. It used to
   * close the session outright, which is the half of #220 the user met.
   */
  useEffect(() => {
    followActivePanel(activePanelId);
  }, [activePanelId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      // This component has already resolved which panel is active, so it maps that KIND straight
      // to a scope rather than resolving it a second time. The find bar's own commands are never
      // suppressed by the focus guard — Escape must close it and Enter must find next, from
      // inside the bar (FR-017f protects the DOCUMENT from the bar, not the bar from itself).
      const action = resolveKeydown(e, (ev) => resolveAction(keybindings, ev, scopeFromKind(activeKind)));
      if (!action || !HANDLED.has(action)) return;
      // Panel commands only apply while the workspace (not the file tree) is active.
      if (getActivePane() !== 'workspace') return;
      // #732 — nor to a panel with a modal open (Go to Line…): everything in it but the modal is disabled.
      if (panelModalOpen(activePanelId)) return;
      /*
       * 028 (issue 163) — Ctrl+F5 redraws the FOCUSED terminal, and only that one (FR-049a).
       *
       * Handled here, ahead of the search-controller lookup below, because a redraw has nothing to
       * do with find: making it wait on a controller would silently disable the chord for any
       * terminal whose search registration had not landed yet — exactly the kind of "works most of
       * the time" the rest of this feature exists to remove.
       */
      if (action === 'terminal.redraw') {
        if (activeKind !== 'terminal' || !activePanelId) return;
        e.preventDefault();
        requestRedraw(activePanelId, 'manual');
        return;
      }
      // PanelKind is an open string (custom panel kinds exist), so a bare `!==` guard cannot
      // narrow it to the three kinds the find/replace bar serves (047 US1 adds `preview`, find
      // only — `search.replace` below is still gated to `activeKind === 'editor'`). Capture the
      // membership as a value TypeScript can carry into openFind/openFindOn (search-store's
      // FindPanelKind).
      const findKind: FindPanelKind | null =
        activeKind === 'editor'
          ? 'editor'
          : activeKind === 'terminal'
            ? 'terminal'
            : activeKind === 'preview'
              ? 'preview'
              : null;
      if (!activePanelId || !findKind) return;

      const controller = getPanelSearch(activePanelId);
      if (!controller) return;
      // 054 FR-074 — a preview whose inline diagram is maximised over it has nothing visible to search:
      // every search chord is consumed and does nothing until the diagram is minimised.
      if (findKind === 'preview' && isPanelSectionMaximised(activePanelId)) {
        e.preventDefault();
        return;
      }
      // 074 FR-086a — a preview body with no text: every search chord is consumed and does nothing.
      if (findKind === 'preview' && isPanelFindAbsent(activePanelId)) {
        e.preventDefault();
        return;
      }

      // Every command below resolves THIS panel — never "the current session" (043 FR-003).
      const findOpen = isFindShowingOn(activePanelId);

      switch (action) {
        case 'search.find':
          e.preventDefault();
          openFind(activePanelId, findKind);
          return;

        case 'search.replace':
          // Replace is an editor affordance; on a terminal the chord is inert.
          if (activeKind !== 'editor') return;
          e.preventDefault();
          openFindOn(activePanelId, findKind, { replace: true });
          return;

        // The remaining commands act on a live session only — with no bar open they
        // are not ours to swallow (Escape especially must stay available elsewhere).
        case 'search.close':
          if (!findOpen) return;
          e.preventDefault();
          closeFind(activePanelId);
          return;

        case 'search.findNext':
          if (!findOpen) return;
          e.preventDefault();
          findNext(activePanelId);
          return;

        case 'search.findPrevious':
          if (!findOpen) return;
          e.preventDefault();
          findPrevious(activePanelId);
          return;

        case 'search.replaceCurrent':
          // The same replace-section gate as replaceAll below (FR-093, derived for this command):
          // collapsing the row keeps the session's replacement, so a hidden field must not replace.
          if (!findOpen || activeKind !== 'editor') return;
          if (!getFindSession(activePanelId)?.replaceShown) return;
          e.preventDefault();
          replaceCurrent(activePanelId);
          return;

        case 'search.replaceAll':
          /*
           * 046 FR-093 (T140/T141) — only while the replace section is SHOWN. With the bar open on
           * find only, or the row collapsed again by its disclosure arrow, the session still holds
           * the last replacement string, and running the chord replaced every match with that
           * hidden, stale value. Hidden means not ours: a no-op that passes the key on.
           */
          if (!findOpen || activeKind !== 'editor') return;
          if (!getFindSession(activePanelId)?.replaceShown) return;
          e.preventDefault();
          void replaceAll(activePanelId);
          return;

        default:
          break;
      }

      // Scrollback navigation — terminal only, and never delivered to the program.
      if (controller.panelKind !== 'terminal') return;
      e.preventDefault();
      switch (action) {
        case 'terminal.scrollLineUp':
          controller.scrollLines(-1);
          break;
        case 'terminal.scrollLineDown':
          controller.scrollLines(1);
          break;
        case 'terminal.scrollPageUp':
          controller.scrollPages(-1);
          break;
        case 'terminal.scrollPageDown':
          controller.scrollPages(1);
          break;
        case 'terminal.scrollToTop':
          controller.scrollToTop();
          break;
        case 'terminal.scrollToBottom':
          controller.scrollToLiveBottom();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keybindings, activePanelId, activeKind]);

  return null;
}
