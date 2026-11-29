import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { descriptorForThemeToken, formatGrouped, setAtPath, type Theme } from '@throng/core';

import { useActiveTheme, useAppSettings } from '../../config/config-store.js';
import { scheduleWrite } from '../../config/write-config.js';
import { ColourField } from '../../common/colour-picker.js';
import { IconButton } from '../../common/icon-button.js';
import { useAnchoredPosition } from '../../common/use-anchored-position.js';
import { useTransientOverlay } from '../../common/transient-overlay.js';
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
 * Writes take the Themes tab's path: the whole theme document, debounced through the write module, keyed to the theme
 * named when the edit was made (018 FR-023), compounding off a ref so a colour drag's many changes never build on a
 * stale render.
 */
export const HATCH_KEY = 'colours.pictureHatch';
export const BACKGROUND_KEY = 'colours.pictureBackground';
export const OPACITY_KEY = 'sizes.pictureHatchOpacity';

/** The write debounce, as the Themes tab's. */
const WRITE_MS = 150;

const LABEL = 'Picture Background';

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
  const theme = useActiveTheme();
  const themeName = useAppSettings().appearance.theme;
  const { ref, pos } = useAnchoredPosition<HTMLDivElement>(anchor, 'picture-backdrop');

  const themeRef = useRef<Theme>(theme);
  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);
  const nameRef = useRef(themeName);
  nameRef.current = themeName;

  const commit = useCallback((key: string, value: unknown): void => {
    const next = setAtPath(themeRef.current, key, value) as Theme;
    themeRef.current = next;
    const name = nameRef.current;
    scheduleWrite({ kind: 'theme', name }, () => JSON.stringify(next), WRITE_MS);
  }, []);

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
      </div>
      <div className="picture-backdrop__row" role="group" aria-label="Picture Background" title={background?.description}>
        <span className="picture-backdrop__label">Picture Background</span>
        <ColourField
          value={theme.colours?.pictureBackground ?? ''}
          onCommit={(hex) => commit(BACKGROUND_KEY, hex)}
          testId={`${testId}-background`}
          clearable
        />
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
      </div>
    </div>,
    document.body,
  );
}
