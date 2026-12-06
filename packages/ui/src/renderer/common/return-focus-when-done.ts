/**
 * A control pressed from the keyboard whose action passes through something else (a name box opened on a new row, a
 * confirmation dialog, Quick Open) gets focus back once that is over, so the keyboard carries on from the control it
 * started on: the File Explorer toolbar's New folder, Delete and Quick Open.
 *
 * "Over" is focus coming back to the page rather than going on to something new: to the body, or to the area the
 * action works on (`scope`, the tree), which takes focus back for itself as a name box ends. Focus that goes into an
 * input, a dialog, a menu or a list box is the action still running, and is waited out. Focus the user puts on any
 * other control ends the wait and is left there, as does a minute with no answer.
 */
const TRANSIENT = 'input, textarea, [contenteditable="true"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [role="combobox"]';
const WAIT_MS = 60_000;

/** The waits still running: an action that sends focus somewhere on purpose calls them off. */
const pending = new Set<() => void>();

/** Call off every pending return: a file chosen in Quick Open takes focus to its panel, not back to the toolbar. */
export function cancelReturnFocus(): void {
  for (const stop of [...pending]) stop();
}

export function returnFocusWhenDone(control: HTMLElement, scope: string): void {
  const doc = control.ownerDocument;
  const maybeWin = doc.defaultView;
  if (!maybeWin) return;
  const win: Window = maybeWin;
  let done = false;
  const stop = (): void => {
    done = true;
    pending.delete(stop);
    doc.removeEventListener('focusin', onIn, true);
    doc.removeEventListener('focusout', onOut, true);
    doc.removeEventListener('keydown', onKey, true);
    win.clearTimeout(timer);
  };
  // The area may take focus a frame or two after the box or dialog has gone: put it back for a few frames.
  const back = (frames = 4): void => {
    if (!control.isConnected || (control as HTMLButtonElement).disabled) return;
    if (doc.activeElement !== control) control.focus();
    if (frames > 0) win.requestAnimationFrame(() => back(frames - 1));
  };
  const settled = (t: Element | null): boolean =>
    t === null || t === doc.body || (t.closest(scope) !== null && t.closest(TRANSIENT) === null);
  // Escape in what the control opened (Find in Files' input) may send focus anywhere: for a few frames, wherever focus
  // lands outside the control is that, and it comes back.
  let escaped = false;
  // The control's own group (a toolbar inside the area it serves): focus reaching another of its members is the user
  // moving along it with Left or Right, never the area taking focus back.
  const group = control.closest('[data-tab-group]');
  function onIn(e: FocusEvent): void {
    if (done) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t === control || (t !== null && t.closest(TRANSIENT) !== null)) return;
    stop();
    if (t !== null && group !== null && group.contains(t)) return;
    if (escaped || settled(t)) back();
  }
  function onKey(e: KeyboardEvent): void {
    if (done) return;
    if (e.key !== 'Escape' || doc.activeElement?.closest(TRANSIENT) == null) return;
    escaped = true;
    let frames = 3;
    const expire = (): void => {
      frames -= 1;
      if (frames <= 0) escaped = false;
      else win.requestAnimationFrame(expire);
    };
    win.requestAnimationFrame(expire);
  }
  function onOut(e: FocusEvent): void {
    if (done || e.relatedTarget !== null) return;
    // Focus is leaving for nowhere (a box or dialog going away): see where it is once that has finished.
    win.requestAnimationFrame(() => {
      if (done) return;
      const now = doc.activeElement;
      if (now === null || now === doc.body) {
        stop();
        back();
      }
    });
  }
  const timer = win.setTimeout(stop, WAIT_MS);
  pending.add(stop);
  doc.addEventListener('focusin', onIn, true);
  doc.addEventListener('focusout', onOut, true);
  doc.addEventListener('keydown', onKey, true);
}
