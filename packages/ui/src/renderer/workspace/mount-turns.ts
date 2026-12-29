import { useLayoutEffect, useState } from 'react';

/**
 * One panel body at a time (#922).
 *
 * A tab's terminals, editors and previews each build a whole view as they mount. Mounted together, in the one commit a
 * tab switch makes, they held the window for as long as all of them took, on top of taking the old tab down. Each mounts
 * in a turn of its own, the panel in use first, so the window draws and answers between them. A panel with no other view
 * beside it mounts with the tab. Its box and header are drawn from the start either way.
 */

export type MountWhen =
  /** With the tab. */
  | 'now'
  /** In the next turn: the panel in use. */
  | 'first'
  | 'inTurn';

type Grant = () => void;

/** How long a turn waits for a frame that never comes: a window that is hidden or covered draws none. */
const NO_FRAME_MS = 100;

const waiting: Grant[] = [];
/** The same turns, by the panel that waits for each. */
const byPanel = new Map<string, Grant>();
/** A turn is on its way. */
let due = false;

function takeTurn(): void {
  due = false;
  const grant = waiting.shift();
  if (waiting.length > 0) {
    due = true;
    afterNextFrame(takeTurn);
  }
  grant?.();
}

/**
 * Once the window has drawn. A terminal does its first, costly drawing in the frame after it mounts, and two mounted
 * within one frame did it together.
 */
function afterNextFrame(next: () => void): void {
  const go = (): void => {
    cancelAnimationFrame(frame);
    clearTimeout(noFrame);
    setTimeout(next, 0);
  };
  const frame = requestAnimationFrame(go);
  const noFrame = setTimeout(go, NO_FRAME_MS);
}

function waitForTurn(grant: Grant, first: boolean): () => void {
  if (first) waiting.unshift(grant);
  else waiting.push(grant);
  if (!due) {
    due = true;
    setTimeout(takeTurn, 0);
  }
  return () => {
    const at = waiting.indexOf(grant);
    if (at >= 0) waiting.splice(at, 1);
  };
}

/** Something needs `panelId`'s view: mount it without waiting for its turn. False when it was not waiting for one. */
export function mountNow(panelId: string): boolean {
  const grant = byPanel.get(panelId);
  if (grant === undefined) return false;
  grant();
  return true;
}

/** Whether this panel's body may mount yet. Once true it stays true, whatever `when` becomes. */
export function useMountTurn(when: MountWhen, panelId: string): boolean {
  const [granted, setGranted] = useState(when === 'now');
  useLayoutEffect(() => {
    if (granted) return undefined;
    if (when === 'now') {
      setGranted(true);
      return undefined;
    }
    // Asked again when `when` changes: a panel put in use while it waits goes to the front.
    const grant = (): void => setGranted(true);
    const leave = waitForTurn(grant, when === 'first');
    byPanel.set(panelId, grant);
    return () => {
      leave();
      if (byPanel.get(panelId) === grant) byPanel.delete(panelId);
    };
  }, [granted, when, panelId]);
  return granted || when === 'now';
}
