/**
 * 074 FR-011 — the Maximum file size setting the media providers each declare, in one shape: a slider in 5 MB steps
 * over the range `editor.maxOpenFileBytes` uses, with the field beside it for an exact number (018). Pure data.
 */
import type { ProviderSettingDeclaration } from '../provider.js';

const MB = 1024 * 1024;

/**
 * 077 FR-012 — every file-size cap takes any byte count from 1 KB to 2 GB in its exact-value box; the slider covers the
 * range anyone aims at.
 */
export const MAX_FILE_HARD_BOUNDS = { hardMin: 1024, hardMax: 2048 * MB } as const;

/**
 * 074 FR-027b (2026-11-19) — whether a picture's transparent areas are hatched (in the theme's Picture Transparency
 * Marker colour) or show the canvas plainly. `noun` names the pictures ("images", "SVGs"). Ships on.
 */
export function transparencyHatchSetting(noun: string): ProviderSettingDeclaration {
  return {
    leaf: 'transparencyHatch',
    label: 'Hatch transparent areas',
    description: `Hatch the transparent parts of ${noun}, so their edges show against the background.`,
    control: 'toggle',
    default: true,
  };
}

/**
 * 082 FR-178 — whether new previews of this type start from the view the user last gave one (its zoom, and for a PDF its page
 * layout), remembered per user. `noun` names the files ("PDFs"). Ships on.
 */
export function rememberViewSetting(noun: string): ProviderSettingDeclaration {
  return {
    leaf: 'rememberView',
    label: 'Remember the last view',
    description: `Open new ${noun} previews at the zoom and view you last set in one.`,
    control: 'toggle',
    default: true,
  };
}

/** `noun` names what is capped ("SVG files", "images"); `shipped` is in bytes and sits on a 5 MB stop. */
export function maxFileBytesSetting(noun: string, shipped: number): ProviderSettingDeclaration {
  return {
    leaf: 'maxFileBytes',
    label: 'Maximum file size',
    description: `${noun} larger than this are not read; the preview says how large the file is instead.`,
    control: 'number',
    default: shipped,
    min: 5 * MB,
    max: 250 * MB,
    step: 5 * MB,
    ...MAX_FILE_HARD_BOUNDS,
    storedUnit: 'bytes',
    display: 'MB',
  };
}

/**
 * 073 FR-013, FR-039a, FR-060b, FR-060d — a grid's three view defaults: wrap its cells, lock its first row, lock its first
 * column. Each panel's status-bar toggle overrides its own. The CSV Preview Editor's, and the spreadsheet preview's (#772
 * follow-up, 2026-12-02). All ship off.
 */
export function gridViewSettings(): ProviderSettingDeclaration[] {
  return [
    {
      leaf: 'wrapCells',
      label: 'Wrap cells',
      description: 'Show every cell in full: line breaks kept, values wrapped, rows as tall as their tallest cell.',
      control: 'toggle',
      default: false,
    },
    {
      leaf: 'lockFirstRow',
      label: 'Lock first row',
      description: 'Keep the first row in view however far you scroll down.',
      control: 'toggle',
      default: false,
    },
    {
      leaf: 'lockFirstColumn',
      label: 'Lock first column',
      description: 'Keep the first column in view however far you scroll across.',
      control: 'toggle',
      default: false,
    },
  ];
}
