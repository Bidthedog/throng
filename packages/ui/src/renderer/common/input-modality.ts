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
/**
 * A key pressed in a same-origin frame's page (an HTML Preview), told to the window as this bubbling event on the frame
 * element. The page keeps its own arrows, paging and typing, so they never reach the window as a `keydown`; the
 * window still needs to know the keyboard is in use.
 */
export const FRAME_KEY = 'throng-frame-key';

/** What a {@link FRAME_KEY} event carries: the key pressed in the page. */
export interface FrameKeyDetail {
  key: string;
}

/** Whether `key` is a function key, F1 to F24. */
export const isFunctionKey = (key: string): boolean => /^F([1-9]|1[0-9]|2[0-4])$/.test(key);

const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS', 'Fn', 'Hyper', 'Super', 'CapsLock']);

/**
 * MT-11 — whether a key pressed with focus in panel content is input the content reads, and so the keyboard's use of
 * the content. A lone modifier never is. A function key is a command key (Help, Rename, Find Next, Refresh, or
 * nothing), except in a terminal, which sends it to the program running there. Neither switches the keyboard into the
 * content, so neither draws the Panel Body Mode box.
 */
export function keyActsOnContent(key: string | undefined, target: EventTarget | null): boolean {
  if (key === undefined) return true;
  if (MODIFIERS.has(key)) return false;
  if (!isFunctionKey(key)) return true;
  return target instanceof Element && target.closest('.xterm') !== null;
}

/** The key a `keydown` or a {@link FRAME_KEY} event carries, or `undefined` when it carries none. */
export function keyOfInput(e: Event): string | undefined {
  if ('key' in e && typeof e.key === 'string') return e.key;
  const detail = (e as CustomEvent<Partial<FrameKeyDetail> | null>).detail;
  return typeof detail?.key === 'string' ? detail.key : undefined;
}

/**
 * Whether the latest input that can scroll a view was a key. A scroll event does not say what caused it, so this remembers:
 * any key but a lone modifier (Find Next scrolls from the find bar, outside the view) against the wheel, a touch or a
 * press, which includes one on a scrollbar. Heard in the window's capture phase, before any view acts on it.
 */
export function trackKeyboardScroll(win: Window): { keyboard(): boolean; stop(): void } {
  let keyboard = false;
  const onKey = (e: KeyboardEvent): void => {
    if (!MODIFIERS.has(e.key)) keyboard = true;
  };
  const onPointer = (): void => {
    keyboard = false;
  };
  const pointerEvents = ['wheel', 'pointerdown', 'touchmove'] as const;
  win.addEventListener('keydown', onKey, true);
  for (const type of pointerEvents) win.addEventListener(type, onPointer, { capture: true, passive: true });
  return {
    keyboard: () => keyboard,
    stop: () => {
      win.removeEventListener('keydown', onKey, true);
      for (const type of pointerEvents) win.removeEventListener(type, onPointer, true);
    },
  };
}

export interface InputModality {
  /** Whether the last input in the document was a pointer press. */
  pointer(): boolean;
  /** Whether the last input in the document was a key: false before any input, so focus the app moves at start is not. */
  keyboard(): boolean;
  /** Removes the listeners. */
  stop(): void;
}

export function trackInputModality(doc: Document): InputModality {
  let pointer = false;
  let keyboard = false;
  const onPress = (): void => {
    pointer = true;
    keyboard = false;
  };
  const onKey = (e: Event): void => {
    // A lone modifier or a function key leaves the reading alone (MT-11): focus coming back after F1's Help window
    // closes is still the pointer's, and draws no box.
    if (!keyActsOnContent(keyOfInput(e), e.target)) return;
    pointer = false;
    keyboard = true;
  };
  doc.addEventListener('pointerdown', onPress, true);
  doc.addEventListener('mousedown', onPress, true);
  // On the window, not the document: a window capture listener registered after this one (`app-sections.ts`'s Tab) runs
  // before any document listener, and moved focus while this still said "pointer", so the first Tab after a click drew no
  // section highlight.
  const keys: Document | Window = doc.defaultView ?? doc;
  keys.addEventListener('keydown', onKey, true);
  keys.addEventListener(FRAME_KEY, onKey, true);
  return {
    pointer: () => pointer,
    keyboard: () => keyboard,
    stop: () => {
      doc.removeEventListener('pointerdown', onPress, true);
      doc.removeEventListener('mousedown', onPress, true);
      keys.removeEventListener('keydown', onKey, true);
      keys.removeEventListener(FRAME_KEY, onKey, true);
    },
  };
}
