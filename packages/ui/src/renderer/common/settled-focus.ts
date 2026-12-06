/**
 * The control the keyboard last settled on outside a menu or a dialog. A dialog opened from a menu item opens over an
 * element that is gone by the time it closes; this is where the user was before the menu: the panel's title button, a
 * tree row, a tab. A dialog closing with nowhere else to go returns there (`common/modal.tsx`).
 */
const PASSING = '[role="menu"], [role="dialog"], [role="alertdialog"]';

let settled: HTMLElement | null = null;
let installed = false;

/** Start recording, once per window. */
export function installSettledFocusTracker(doc: Document = document): void {
  if (installed) return;
  installed = true;
  doc.addEventListener(
    'focusin',
    (e) => {
      const t = e.target;
      if (t instanceof HTMLElement && t !== doc.body && t.closest(PASSING) === null) settled = t;
    },
    true,
  );
}

/** The last control focused outside a menu or dialog, while it is still in the document. */
export function settledFocus(): HTMLElement | null {
  return settled !== null && settled.isConnected ? settled : null;
}

/** Tests only. */
export function __resetSettledFocus(): void {
  settled = null;
}
