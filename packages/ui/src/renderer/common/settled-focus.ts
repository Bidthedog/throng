/**
 * The control the keyboard last settled on outside a menu, a dialog or the notice stack. A dialog opened from a menu
 * item opens over an element that is gone by the time it closes; this is where the user was before the menu: the
 * panel's title button, a tree row, a tab. A dialog closing with nowhere else to go returns there (`common/modal.tsx`),
 * and so does a toast left by Esc or dismissed while it held focus (`common/notification.tsx`), which is why the
 * toasts' own controls are passed over too (083 re-plan row 24).
 *
 * A few earlier ones are kept behind it: the control a toast was reached from can close while the toast is read, and
 * the one before it is still somewhere real to go back to.
 *
 * They are held weakly, and one that has left the document is dropped: a removed control is never somewhere to go back
 * to, and a strong hold on it kept whatever it belonged to alive. An editor's text is replaced when it re-renders, and
 * the old one kept its whole editor, a full copy of the document included.
 */
const PASSING = '[role="menu"], [role="dialog"], [role="alertdialog"], .notices';
const KEPT = 8;

/** Newest last. */
const settled: WeakRef<HTMLElement>[] = [];

/** Forget every control that has been collected or has left the document. */
function prune(): void {
  for (let i = settled.length - 1; i >= 0; i--) {
    if (!settled[i]!.deref()?.isConnected) settled.splice(i, 1);
  }
}

let installed = false;

/** Start recording, once per window. */
export function installSettledFocusTracker(doc: Document = document): void {
  if (installed) return;
  installed = true;
  doc.addEventListener(
    'focusin',
    (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement) || t === doc.body || t.closest(PASSING) !== null) return;
      prune();
      const at = settled.findIndex((r) => r.deref() === t);
      if (at >= 0) settled.splice(at, 1);
      settled.push(new WeakRef(t));
      if (settled.length > KEPT) settled.shift();
    },
    true,
  );
}

/** The last control focused outside a menu, a dialog or the notice stack that is still in the document. */
export function settledFocus(): HTMLElement | null {
  prune();
  return settled.at(-1)?.deref() ?? null;
}

/** Tests only. */
export function __resetSettledFocus(): void {
  settled.length = 0;
}

/** Tests only: how many controls are held. */
export function __settledCount(): number {
  return settled.length;
}
