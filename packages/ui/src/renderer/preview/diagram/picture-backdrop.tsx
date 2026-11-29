import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import {
  buildShippedDefaults,
  descriptorForThemeToken,
  formatGrouped,
  getAtPath,
  isThemeTokenOverridden,
  setAtPath,
  toCssVariables,
  type Theme,
} from '@throng/core';

import { useActiveTheme, useAppSettings } from '../../config/config-store.js';
import { cancelWrite, scheduleWrite, writeConfig } from '../../config/write-config.js';
import { ColourField } from '../../common/colour-picker.js';
import { IconButton } from '../../common/icon-button.js';
import { useAnchoredPosition } from '../../common/use-anchored-position.js';
import { useTransientOverlay } from '../../common/transient-overlay.js';
import { RowActions } from '../../preferences/row-actions.js';
import './picture-backdrop.css';

/**
 * #748 — the picture preview's backdrop settings, dropped down from the view controls after Zoom Out.
 *
 * Three fields, each a setting of the ACTIVE THEME, so a change redraws every Image and SVG preview in every window
 * (the theme's CSS variables reach them all) and is saved like any edit in Preferences › Themes:
 *
 * - Hatch Colour — `colours.pictureHatch`, the Picture Transparency Marker;
 * - Picture Background — `colours.pictureBackground`, behind the picture's own area and under the hatch;
 * - Hatch Opacity — `sizes.pictureHatchOpacity`.
 *
 * Writes take the Themes tab's path: the whole theme document through the write module, keyed to the theme named
 * when the edit was made (018 FR-023), compounding off a ref so a drag's many changes never build on a stale render.
 * They are throttled rather than debounced, and this window repaints ahead of them (`commit`).
 */
export const HATCH_KEY = 'colours.pictureHatch';
export const BACKGROUND_KEY = 'colours.pictureBackground';
export const OPACITY_KEY = 'sizes.pictureHatchOpacity';

/** The write throttle: at most one theme write per this many ms while a value is being dragged. */
const WRITE_MS = 150;

const LABEL = 'Picture Background';

/** The shipped themes, for Reset: a built-in theme's own value for each setting. */
const SHIPPED = buildShippedDefaults();

/** The root CSS variables the three fields drive: what `paintNow` sets ahead of the theme round trip. */
const LIVE_VARS = ['--throng-colour-pictureHatch', '--throng-colour-pictureBackground', '--throng-picture-hatch-opacity'];

/**
 * Paint `theme`'s three backdrop variables onto this window's root now, as the theme provider will once the write has
 * come back (`theme-provider.tsx`). An optional colour the theme leaves unset is removed, so its fallback applies.
 */
function paintNow(theme: Theme): void {
  const vars = toCssVariables(theme);
  const root = document.documentElement;
  for (const name of LIVE_VARS) {
    const value = vars[name];
    if (value === undefined) root.style.removeProperty(name);
    else root.style.setProperty(name, value);
  }
}

export function PictureBackdropButton({ testId }: { testId: string }): ReactElement {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  // One overlay at a time (033 FR-071), with no scrim: the form is anchored inside the panel, as the language picker is.
  useTransientOverlay(open, close, { scrim: false });

  return (
    <span className="picture-backdrop" ref={setAnchor}>
      <IconButton
        token="pictureBackdrop"
        title={LABEL}
        onClick={() => setOpen((o) => !o)}
        testId={testId}
        ariaExpanded={open}
      />
      {open ? <PictureBackdropForm anchor={anchor} onClose={close} testId={`${testId}-form`} /> : null}
    </span>
  );
}

function PictureBackdropForm({
  anchor,
  onClose,
  testId,
}: {
  anchor: HTMLElement | null;
  onClose: () => void;
  testId: string;
}): ReactElement | null {
  const saved = useActiveTheme();
  const themeName = useAppSettings().appearance.theme;
  const { ref, pos } = useAnchoredPosition<HTMLDivElement>(anchor, 'picture-backdrop');
  const nameRef = useRef(themeName);
  nameRef.current = themeName;

  /*
   * A drag must answer at once (maintainer, 2026-11-29: the slider lagged). Three things made it wait, and each is
   * taken out of the drag's path:
   *
   * - every field was bound to the SAVED theme, so the slider's thumb moved only when a write had gone through the
   *   file and come back through the config watcher. The form shows its OWN latest edit (`edited`) until the saved
   *   theme carries the same three values, and builds every next edit on it;
   * - the pictures repainted on the same round trip. This window's previews take the new value at once, straight onto
   *   the root's CSS variables (`paintNow`), and a write from earlier in the drag coming back cannot paint over it;
   * - a trailing debounce saved nothing until the drag paused. Writes are THROTTLED instead: one at once, then at most
   *   one per WRITE_MS while the drag goes on, and a last one for where it stops. Other windows follow each.
   */
  const [edited, setEdited] = useState<Theme | null>(null);
  const editedRef = useRef<Theme | null>(null);
  editedRef.current = edited;
  useEffect(() => {
    const mine = editedRef.current;
    if (mine === null) return;
    const ours = toCssVariables(mine);
    const theirs = toCssVariables(saved);
    if (LIVE_VARS.every((name) => ours[name] === theirs[name])) {
      setEdited(null);
      return;
    }
    // The theme provider paints the saved theme in its own effect, which runs after this one (a parent's effects
    // follow its children's): put the latest edit back once the effects have flushed.
    queueMicrotask(() => {
      if (editedRef.current !== null) paintNow(editedRef.current);
    });
  }, [saved]);
  const theme = edited ?? saved;

  const lastWrite = useRef(Number.NEGATIVE_INFINITY);
  const commit = useCallback(
    (key: string, value: unknown): void => {
      const next = setAtPath(editedRef.current ?? saved, key, value) as Theme;
      editedRef.current = next;
      setEdited(next);
      paintNow(next);
      const id = { kind: 'theme', name: nameRef.current } as const;
      const now = performance.now();
      if (now - lastWrite.current >= WRITE_MS) {
        lastWrite.current = now;
        cancelWrite(id);
        void writeConfig(id, JSON.stringify(next));
      } else {
        scheduleWrite(id, () => JSON.stringify(next), WRITE_MS - (now - lastWrite.current));
      }
    },
    [saved],
  );

  // A click anywhere off the form and its button closes it; Escape closes it too. The button is part of the anchor,
  // so its own click toggles rather than closing on mousedown and reopening on click.
  useEffect(() => {
    const onPointerDown = (e: MouseEvent): void => {
      const target = e.target as Node | null;
      if (target && (ref.current?.contains(target) || anchor?.contains(target))) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      // An open colour picker takes the first Escape for itself; the next one closes the form.
      if (e.target instanceof Element && e.target.closest('.colour-picker')) return;
      e.stopPropagation();
      onClose();
      anchor?.querySelector('button')?.focus();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [anchor, onClose, ref]);

  /*
   * Reset and Clear, as each row offers them in Preferences › Themes (`RowActions`, issue #76):
   * - Reset returns the setting to the value its theme ships with. A custom theme ships nothing, so its rows decline
   *   Reset, exactly as the Themes tab's do.
   * - Clear empties a colour, which hands it back to what it inherits (the mixed hatch, the canvas showing through).
   *   The opacity has no empty value, so it declines Clear; Reset takes it back to its theme's value.
   */
  const shipped: Theme | undefined = SHIPPED.themes[themeName];
  const actions = (key: string, label: string, clearable: boolean): ReactElement => (
    <RowActions
      kind="theme"
      itemKey={key}
      label={label}
      overridden={isThemeTokenOverridden(theme, shipped, key)}
      clearable={clearable && String(getAtPath(theme, key) ?? '') !== ''}
      {...(shipped ? { onReset: () => commit(key, getAtPath(shipped, key)) } : {})}
      {...(clearable ? { onClear: () => commit(key, '') } : {})}
    />
  );

  const hatch = descriptorForThemeToken(HATCH_KEY);
  const background = descriptorForThemeToken(BACKGROUND_KEY);
  const opacity = descriptorForThemeToken(OPACITY_KEY);
  const min = opacity?.min ?? 0;
  const max = opacity?.max ?? 1;
  const step = opacity?.step ?? 0.05;
  const opacityValue = theme.sizes?.pictureHatchOpacity ?? max;
  const percent = (value: number): string => `${formatGrouped(Math.round(value * 100))}%`;

  if (!anchor) return null;
  return createPortal(
    <div
      ref={ref}
      className="picture-backdrop__form"
      role="dialog"
      aria-label={LABEL}
      data-testid={testId}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
    >
      <div className="picture-backdrop__row" role="group" aria-label="Hatch Colour" title={hatch?.description}>
        <span className="picture-backdrop__label">Hatch Colour</span>
        <ColourField
          value={theme.colours?.pictureHatch ?? ''}
          onCommit={(hex) => commit(HATCH_KEY, hex)}
          testId={`${testId}-hatch`}
          clearable
        />
        {actions(HATCH_KEY, 'Hatch Colour', true)}
      </div>
      <div className="picture-backdrop__row" role="group" aria-label="Picture Background" title={background?.description}>
        <span className="picture-backdrop__label">Picture Background</span>
        <ColourField
          value={theme.colours?.pictureBackground ?? ''}
          onCommit={(hex) => commit(BACKGROUND_KEY, hex)}
          testId={`${testId}-background`}
          clearable
        />
        {actions(BACKGROUND_KEY, 'Picture Background', true)}
      </div>
      <div className="picture-backdrop__row" role="group" aria-label="Hatch Opacity" title={opacity?.description}>
        <span className="picture-backdrop__label">Hatch Opacity</span>
        <span className="picture-backdrop__opacity">
          <input
            type="range"
            className="picture-backdrop__slider"
            aria-label="Hatch Opacity"
            data-testid={`${testId}-opacity`}
            min={min}
            max={max}
            step={step}
            value={opacityValue}
            aria-valuetext={percent(opacityValue)}
            onChange={(e) => commit(OPACITY_KEY, Number(e.currentTarget.value))}
          />
          <span className="picture-backdrop__value" data-testid={`${testId}-opacity-value`}>
            {percent(opacityValue)}
          </span>
        </span>
        {actions(OPACITY_KEY, 'Hatch Opacity', false)}
      </div>
    </div>,
    document.body,
  );
}
