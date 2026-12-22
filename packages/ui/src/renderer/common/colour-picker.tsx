import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import {
  hsvToRgb,
  parseHex,
  parseHexAlpha,
  rgbToCmyk,
  rgbToHsv,
  toHex,
  toHexAlpha,
  type Hsv,
} from '@throng/core';

import { logExpected } from '@throng/core';

import { Icon } from './icon.js';
import { IconButton } from './icon-button.js';
import { clampToViewport } from './clamp-to-viewport.js';
import './colour-picker.css';

/*
 * 083 FR-025 — Escape closes the open colour picker wherever it is, before anything else sees the key.
 *
 * The picker used to listen on the window in the bubble phase, so whatever handled Escape on the way there won: a
 * sub-workspace row's swatch stopped the key, a form or Focus Mode took it for itself. One capture listener, added to
 * the window when this module loads, runs ahead of every capture listener the app adds later (Focus Mode, the key
 * dispatcher, a dialog), and closes the most recently opened picker alone. With none open it does nothing.
 *
 * Enter inside the picker closes it the same way, the colour applied so far standing, so the keyboard user confirms
 * with Enter as in any other field. In the hex box Enter commits what was typed first; a value that is not a colour
 * keeps the picker open with the box outlined.
 */
interface OpenPicker {
  close: () => void;
  /** Enter pressed on `target`: true when the key was the picker's. */
  enter: (target: EventTarget | null) => boolean;
}
const openPickers: OpenPicker[] = [];

function closeTopPickerOnKey(event: KeyboardEvent): void {
  const top = openPickers[openPickers.length - 1];
  if (top === undefined) return;
  if (event.key === 'Escape') top.close();
  else if (event.key !== 'Enter' || !top.enter(event.target)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}

// A test that stubs `window` with a bare object still imports this module, so check for the method, not the global.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('keydown', closeTopPickerOnKey, true);
}

/**
 * THE colour control (018 / US4, FR-020 … FR-026), shared by every place in the app that picks a colour: the Themes
 * editor's colour settings and Icon Colour, the picture preview's backdrop, a project's accent colour and a
 * sub-workspace's colour.
 *
 * It replaced `<input type="color">`, whose popup is the OPERATING SYSTEM'S OWN DIALOG: a light-grey panel in system
 * fonts that no stylesheet can reach. Everything here is drawn from theme tokens.
 *
 * The field is one button (maintainer, 2026-11-29): a colour picker icon while no colour is set, the colour itself
 * once one is. Everything else lives in the picker it opens, top to bottom:
 *
 * - the saturation/brightness area and the hue strip, both keyboard-operable (FR-024);
 * - an alpha strip, for a colour that may be translucent (`alpha`), written `#rrggbbaa`;
 * - the hex box, validated (FR-026): an invalid entry is refused, the last valid colour stands, the box is outlined;
 * - the RGB (RGBA) and CMYK of the colour, read only;
 * - Pick from Screen (the EyeDropper API), and Clear for a colour that may be unset (`clearable`).
 *
 * The caller owns the debounce; `onCommit` fires live while dragging.
 */

const SV_SIZE = 160;
const HUE_MAX = 360;

interface Picked {
  hsv: Hsv;
  /** 0 (clear) to 1 (opaque). */
  a: number;
}

function parse(value: string, alpha: boolean): { r: number; g: number; b: number; a: number } | null {
  if (alpha) return parseHexAlpha(value);
  const rgb = parseHex(value);
  return rgb ? { ...rgb, a: 1 } : null;
}

/** The value a colour is written as: 6-digit hex, or `#rrggbbaa` for a translucent colour where alpha is allowed. */
function format(picked: Picked, alpha: boolean): string {
  const rgb = hsvToRgb(picked.hsv);
  return alpha ? toHexAlpha({ ...rgb, a: picked.a }) : toHex(rgb);
}

/** The window's EyeDropper, where the platform offers one (Chromium on Windows, macOS and X11). */
interface EyeDropperLike {
  open(): Promise<{ sRGBHex: string }>;
}
function eyeDropper(): EyeDropperLike | null {
  const ctor = (window as unknown as { EyeDropper?: new () => EyeDropperLike }).EyeDropper;
  return typeof ctor === 'function' ? new ctor() : null;
}

/** A checkerboard under a translucent colour, so its alpha can be seen. Theme-token squares; no artwork. */
function translucent(colour: string): string {
  return `linear-gradient(${colour}, ${colour}), var(--colour-picker-checker)`;
}

export function ColourPicker({
  value,
  onCommit,
  testId,
  onClose,
  anchor,
  clearable = false,
  alpha = false,
}: {
  /** The current colour, as it stands in the document. Empty or invalid: no colour is set. */
  value: string;
  /** Apply a colour; `''` clears it. Called live while dragging — the caller owns the debounce. */
  onCommit: (hex: string) => void;
  testId: string;
  onClose: () => void;
  /**
   * The field it opens from. The picker is portaled to the body, so a scrolling list or a clipped panel (the
   * Sub-workspaces panel, a drop-down form) never cuts it off, and it is placed against this element.
   */
  anchor: HTMLElement | null;
  /** May the colour be unset? Offers Clear. */
  clearable?: boolean;
  /** May the colour be translucent? Offers the alpha strip and writes `#rrggbbaa`. */
  alpha?: boolean;
}): ReactElement {
  const initial = parse(value, alpha) ?? { r: 0, g: 0, b: 0, a: 1 };
  const [picked, setPicked] = useState<Picked>(() => ({ hsv: rgbToHsv(initial), a: initial.a }));
  const ref = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState<{ left: number; top: number } | null>(null);

  // FR-013 / FR-036 — flip and clamp on both axes, via the shared clampToViewport, anchored under its field. Measured
  // before paint (held hidden until then) so it never flashes off-screen.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const GAP = 6;
    const r = el.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    setOffset(
      clampToViewport(
        { left: a.left, right: a.right, top: a.top - GAP, bottom: a.bottom + GAP },
        { width: r.width, height: r.height },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [anchor]);
  const svRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  // Follow the document when it changes underneath (a reset, a theme switch, the hot-reload round trip), never while
  // dragging, or the drag would fight the echo of its own writes.
  useEffect(() => {
    if (dragging.current) return;
    const next = parse(value, alpha);
    if (!next) return;
    setPicked((cur) => {
      const derived = rgbToHsv(next);
      // HUE IS UNDEFINED FOR AN ACHROMATIC COLOUR. Re-deriving it from a grey would answer 0 and snap the hue strip
      // home on every step of a drag out of white. The hue lives in the picker, not in the colour, so keep it.
      return { hsv: derived.s === 0 || derived.v === 0 ? { ...derived, h: cur.hsv.h } : derived, a: next.a };
    });
  }, [value, alpha]);

  const apply = (next: Picked): void => {
    setPicked(next);
    onCommit(format(next, alpha));
  };

  /** Map a pointer position inside the saturation/value area onto the colour it names. */
  const fromPointer = (clientX: number, clientY: number): void => {
    const box = svRef.current?.getBoundingClientRect();
    if (!box) return;
    const s = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    const v = 1 - Math.min(1, Math.max(0, (clientY - box.top) / box.height));
    apply({ ...picked, hsv: { ...picked.hsv, s, v } });
  };

  useEffect(() => {
    const move = (e: PointerEvent): void => {
      if (dragging.current) fromPointer(e.clientX, e.clientY);
    };
    const up = (): void => {
      dragging.current = false;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  });

  // Escape closes and the last applied value stands (FR-024/AC-4). So does a click away — but not a click on the
  // field that opened it, whose own click toggles the picker (closing on its pointerdown would reopen it on click).
  useEffect(() => {
    // Escape hands focus back to the field that opened the picker, so the keyboard carries on from there.
    const onEscape = (): void => {
      onClose();
      anchor?.querySelector<HTMLElement>('button')?.focus();
    };
    const onDown = (e: PointerEvent): void => {
      if (!(e.target instanceof Node)) return;
      if (ref.current?.contains(e.target) || anchor?.contains(e.target)) return;
      onClose();
    };
    const entry: OpenPicker = {
      close: onEscape,
      enter: (target) => {
        if (!(target instanceof Node) || !ref.current?.contains(target)) return false;
        if (target === hexRef.current && !enterInHex.current(hexRef.current.value)) return true;
        onEscape();
        return true;
      },
    };
    // Escape arms at once: behind the timer, an Escape pressed before it ran did nothing (seen on a loaded runner).
    // Only click-away waits, so the click that opened the picker cannot close it.
    openPickers.push(entry);
    const handle = setTimeout(() => {
      window.addEventListener('pointerdown', onDown);
    }, 0);
    return () => {
      clearTimeout(handle);
      const at = openPickers.lastIndexOf(entry);
      if (at >= 0) openPickers.splice(at, 1);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [onClose, anchor]);

  // Open with focus in the saturation area, so the keyboard user can start immediately. Once PLACED: the picker is
  // `visibility: hidden` until it has measured where it goes, and a browser will not focus a hidden element (jsdom
  // will, which is why only a real window caught this).
  const placed = offset !== null;
  useLayoutEffect(() => {
    if (placed) svRef.current?.focus();
  }, [placed]);

  /** Arrow keys drive the saturation/value area — this is what makes it keyboard-operable. */
  const onSvKey = (e: React.KeyboardEvent): void => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const { hsv } = picked;
    const moves: Record<string, () => Hsv> = {
      ArrowLeft: () => ({ ...hsv, s: Math.max(0, hsv.s - step) }),
      ArrowRight: () => ({ ...hsv, s: Math.min(1, hsv.s + step) }),
      ArrowUp: () => ({ ...hsv, v: Math.min(1, hsv.v + step) }),
      ArrowDown: () => ({ ...hsv, v: Math.max(0, hsv.v - step) }),
    };
    const next = moves[e.key];
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    apply({ ...picked, hsv: next() });
  };

  // The hex box: local text, so typing is never fought by the round trip. A valid colour applies live; an invalid one
  // is refused only once the user has finished (blur or Enter), when the box is outlined (FR-026).
  const isSet = parse(value, alpha) !== null;
  const shown = isSet ? format(picked, alpha) : '';
  const [text, setText] = useState(shown);
  const [invalid, setInvalid] = useState(false);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(shown);
  }, [shown]);
  /** Take the hex box's text: true when it was a colour (or an empty box that may be cleared) and was applied. */
  const commitText = (raw: string, report: boolean): boolean => {
    if (raw.trim() === '') {
      if (clearable) {
        setInvalid(false);
        onCommit('');
        return true;
      }
      if (report) setInvalid(true);
      return false;
    }
    const next = parse(raw, alpha);
    if (!next) {
      if (report) setInvalid(true);
      return false;
    }
    setInvalid(false);
    const hsv = rgbToHsv(next);
    setPicked({ hsv: hsv.s === 0 || hsv.v === 0 ? { ...hsv, h: picked.hsv.h } : hsv, a: next.a });
    onCommit(alpha ? toHexAlpha(next) : toHex(next));
    return true;
  };
  const hexRef = useRef<HTMLInputElement>(null);
  // Enter in the hex box, read by the picker's key listener: the latest render's commit, so it sees the current props.
  const enterInHex = useRef<(raw: string) => boolean>(() => true);
  enterInHex.current = (raw) => commitText(raw, true);

  const rgb = hsvToRgb(picked.hsv);
  const channels = { r: Math.round(rgb.r), g: Math.round(rgb.g), b: Math.round(rgb.b) };
  const cmyk = rgbToCmyk(channels);
  const pure = toHex(hsvToRgb({ h: picked.hsv.h, s: 1, v: 1 }));
  const opaque = toHex(rgb);
  const dropper = typeof window !== 'undefined' && 'EyeDropper' in window;

  const pickFromScreen = (): void => {
    const tool = eyeDropper();
    if (!tool) return;
    tool
      .open()
      .then(({ sRGBHex }) => {
        const got = parseHex(sRGBHex);
        if (got) apply({ hsv: rgbToHsv(got), a: picked.a });
      })
      // Escape in the platform's eyedropper rejects the promise: a cancel, and nothing changes.
      .catch((error: unknown) => logExpected('colour-picker: pick from screen', 'Escape cancels the eyedropper', error));
  };

  return createPortal(
    <div
      className="colour-picker"
      ref={ref}
      data-testid={`${testId}-picker`}
      role="dialog"
      aria-label="Choose a colour"
      style={{ left: offset?.left ?? 0, top: offset?.top ?? 0, visibility: offset ? 'visible' : 'hidden' }}
    >
      <div
        ref={svRef}
        className="colour-picker__sv"
        data-testid={`${testId}-sv`}
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuetext={opaque}
        style={{ width: SV_SIZE, height: SV_SIZE, background: pure }}
        onPointerDown={(e) => {
          dragging.current = true;
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          fromPointer(e.clientX, e.clientY);
        }}
        onKeyDown={onSvKey}
      >
        <div className="colour-picker__sv-white" />
        <div className="colour-picker__sv-black" />
        <div className="colour-picker__thumb" style={{ left: `${picked.hsv.s * 100}%`, top: `${(1 - picked.hsv.v) * 100}%` }} />
      </div>

      <input
        type="range"
        className="colour-picker__hue"
        data-testid={`${testId}-hue`}
        aria-label="Hue"
        min={0}
        max={HUE_MAX}
        value={Math.round(picked.hsv.h)}
        onChange={(e) => apply({ ...picked, hsv: { ...picked.hsv, h: Number(e.target.value) } })}
      />

      {alpha ? (
        <input
          type="range"
          className="colour-picker__alpha"
          data-testid={`${testId}-alpha`}
          aria-label="Opacity"
          aria-valuetext={`${Math.round(picked.a * 100)}%`}
          min={0}
          max={100}
          value={Math.round(picked.a * 100)}
          style={{ background: `linear-gradient(to right, transparent, ${opaque}), var(--colour-picker-checker)` }}
          onChange={(e) => apply({ ...picked, a: Number(e.target.value) / 100 })}
        />
      ) : null}

      <div className="colour-picker__value">
        <span
          className="colour-picker__preview"
          data-testid={`${testId}-preview`}
          style={{ background: isSet ? translucent(format(picked, alpha)) : 'transparent' }}
        />
        <input
          ref={hexRef}
          type="text"
          className={`colour-picker__hex${invalid ? ' colour-picker__hex--invalid' : ''}`}
          data-testid={`${testId}-hex`}
          aria-label="Hex colour"
          aria-invalid={invalid}
          spellCheck={false}
          placeholder={clearable ? 'Not set' : ''}
          value={text}
          onFocus={() => {
            editing.current = true;
          }}
          onChange={(e) => {
            setText(e.target.value);
            setInvalid(false);
            commitText(e.target.value, false);
          }}
          onBlur={(e) => {
            editing.current = false;
            commitText(e.currentTarget.value, true);
          }}
        />
      </div>

      <dl className="colour-picker__readout">
        <dt>{alpha ? 'RGBA' : 'RGB'}</dt>
        <dd data-testid={`${testId}-rgb`}>
          {isSet ? `${channels.r}, ${channels.g}, ${channels.b}${alpha ? `, ${Math.round(picked.a * 100)}%` : ''}` : '—'}
        </dd>
        <dt>CMYK</dt>
        <dd data-testid={`${testId}-cmyk`}>{isSet ? `${cmyk.c}%, ${cmyk.m}%, ${cmyk.y}%, ${cmyk.k}%` : '—'}</dd>
      </dl>

      <div className="colour-picker__actions">
        <IconButton
          token="eyedropper"
          testId={`${testId}-eyedropper`}
          title={dropper ? 'Pick a colour from the screen' : 'Picking from the screen is not available on this system'}
          disabled={!dropper}
          onClick={pickFromScreen}
        />
        {clearable ? (
          <IconButton
            token="destroy"
            testId={`${testId}-clear`}
            title={isSet ? 'Clear the colour' : 'No colour is set'}
            disabled={!isSet}
            onClick={() => {
              setText('');
              setInvalid(false);
              onCommit('');
            }}
          />
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

/**
 * The field that OPENS the picker: one button. A colour picker icon while no colour is set; the colour once one is,
 * over a checkerboard where it may be translucent.
 */
export function ColourField({
  value,
  onCommit,
  testId,
  clearable = false,
  alpha = false,
  label,
  tabIndex,
  beforeOpen,
}: {
  value: string;
  onCommit: (hex: string) => void;
  /** Asked before the picker opens; `false` keeps it shut (a colour the daemon cannot save while it is down). */
  beforeOpen?: () => boolean;
  testId: string;
  /** -1 takes the swatch out of the Tab order, where its row is the list's one stop (083 FR-020). */
  tabIndex?: number;
  /** May this colour be UNSET? Only where its absence has a meaning (018); the picker then offers Clear. */
  clearable?: boolean;
  /** May it be translucent? The picker then offers an alpha strip. */
  alpha?: boolean;
  /** What the colour is for, in its hover title ("Project accent colour"). */
  label?: string;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [host, setHost] = useState<HTMLSpanElement | null>(null);
  // MEMOISED, and not as a micro-optimisation: the picker's Escape and click-away listeners are keyed on it and arm
  // behind a setTimeout(0). A fresh function every render (the picker re-renders on every colour change) re-armed
  // them dozens of times a second during a drag, and Escape intermittently did nothing.
  const close = useCallback(() => setOpen(false), []);
  const set = parse(value, alpha);
  const name = label ?? 'colour';
  const title = set ? `${label ?? 'Colour'} ${value}` : `Choose ${label ? `the ${name.toLowerCase()}` : 'a colour'}`;

  return (
    <span className="ctl ctl--colour" ref={setHost}>
      <button
        type="button"
        className={`ctl__colour-swatch${set ? '' : ' ctl__colour-swatch--unset'}`}
        data-testid={testId}
        data-colour={set ? value : ''}
        title={title}
        aria-label={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        tabIndex={tabIndex}
        style={set ? { background: translucent(value) } : undefined}
        onClick={() => {
          if (!open && beforeOpen && !beforeOpen()) return;
          setOpen((o) => !o);
        }}
      >
        {set ? null : <Icon token="colourPicker" />}
      </button>
      {open ? (
        <ColourPicker
          value={value}
          testId={testId}
          onCommit={onCommit}
          onClose={close}
          anchor={host}
          clearable={clearable}
          alpha={alpha}
        />
      ) : null}
    </span>
  );
}
