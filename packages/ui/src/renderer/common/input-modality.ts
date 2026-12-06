/**
 * #755 — whether the latest focus in a document came from the pointer or the keyboard.
 *
 * The link popup stays up while a link holds KEYBOARD focus. In Chromium a primary press focuses an anchor, so a
 * plain click on a link would otherwise keep the popup up after the pointer leaves. `:focus-visible` cannot tell
 * the two apart here: jsdom never matches it, and an iframe's document needs its own reading anyway.
 *
 * A press switches the document to pointer; a key switches it back. A focus that lands while the pointer holds
 * the document is the pointer's. Listens in the capture phase so no handler below can hide the input from it.
 */
export interface InputModality {
  /** Whether the last input in the document was a pointer press. */
  pointer(): boolean;
  /** Removes the listeners. */
  stop(): void;
}

export function trackInputModality(doc: Document): InputModality {
  let pointer = false;
  const onPress = (): void => {
    pointer = true;
  };
  const onKey = (): void => {
    pointer = false;
  };
  doc.addEventListener('pointerdown', onPress, true);
  doc.addEventListener('mousedown', onPress, true);
  // On the window, not the document: a window capture listener registered after this one (`app-sections.ts`'s Tab) runs
  // before any document listener, and moved focus while this still said "pointer", so the first Tab after a click drew no
  // section highlight.
  const keys: Document | Window = doc.defaultView ?? doc;
  keys.addEventListener('keydown', onKey, true);
  return {
    pointer: () => pointer,
    stop: () => {
      doc.removeEventListener('pointerdown', onPress, true);
      doc.removeEventListener('mousedown', onPress, true);
      keys.removeEventListener('keydown', onKey, true);
    },
  };
}
