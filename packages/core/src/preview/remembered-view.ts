/**
 * 082 FR-178 — the view a preview panel of one type last had, remembered per user.
 *
 * Stored OUTSIDE `settings.json` (the user's state folder, written by main), one entry per preview type. A new preview
 * panel of that type, with no view of its own, starts from it while the type's `rememberView` setting is on. Pure: no
 * OS, no DOM. The file is read once and parsed here, field by field: a wrong type, an unknown type or an out-of-range
 * number drops that field and nothing else.
 */

/** The preview types that remember a view, with the fields each one keeps. */
export const REMEMBERED_VIEW_FIELDS = {
  /** Fit or a zoom scale, and how the pages are laid out. */
  pdf: ['fit', 'scale', 'layout'],
  /** Fit or a zoom scale. */
  image: ['fit', 'scale'],
  svg: ['fit', 'scale'],
  /** The panel's zoom level, and the grid's wrap and lock choices. */
  csv: ['zoom', 'wrapCells', 'lockFirstRow', 'lockFirstColumn'],
  /** The panel's zoom level. */
  html: ['zoom'],
} as const;

export type RememberedViewProvider = keyof typeof REMEMBERED_VIEW_FIELDS;

export const REMEMBERED_VIEW_PROVIDERS = Object.keys(REMEMBERED_VIEW_FIELDS) as readonly RememberedViewProvider[];

export const PAGE_LAYOUTS = ['single', 'two', 'wrap'] as const;
export type RememberedPageLayout = (typeof PAGE_LAYOUTS)[number];

/** Every field optional: an absent one means "no choice", and the panel keeps its shipped default for it. */
export interface RememberedView {
  /** A drawing or PDF shown fitted to its panel. When true, `scale` is not used. */
  fit?: boolean;
  /** The zoom scale (1 = actual size) when not fitted. */
  scale?: number;
  layout?: RememberedPageLayout;
  /** The panel's zoom level (the workspace's own steps; 0 is the default size). */
  zoom?: number;
  wrapCells?: boolean;
  lockFirstRow?: boolean;
  lockFirstColumn?: boolean;
}

export type RememberedViews = Partial<Record<RememberedViewProvider, RememberedView>>;

const SCALE = { min: 0.05, max: 16 } as const;
const ZOOM_LEVEL = { min: -20, max: 20 } as const;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isFiniteIn = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** One type's view from untrusted data: only the fields that type keeps, each checked. `undefined` when none survives. */
export function parseRememberedView(provider: RememberedViewProvider, raw: unknown): RememberedView | undefined {
  if (!isRecord(raw)) return undefined;
  const keeps = REMEMBERED_VIEW_FIELDS[provider] as readonly string[];
  const out: RememberedView = {};
  if (keeps.includes('fit') && isBool(raw.fit)) out.fit = raw.fit;
  if (keeps.includes('scale') && isFiniteIn(raw.scale, SCALE.min, SCALE.max)) out.scale = raw.scale;
  if (keeps.includes('layout') && (PAGE_LAYOUTS as readonly unknown[]).includes(raw.layout)) out.layout = raw.layout as RememberedPageLayout;
  if (keeps.includes('zoom') && isFiniteIn(raw.zoom, ZOOM_LEVEL.min, ZOOM_LEVEL.max) && Number.isInteger(raw.zoom)) out.zoom = raw.zoom;
  if (keeps.includes('wrapCells') && isBool(raw.wrapCells)) out.wrapCells = raw.wrapCells;
  if (keeps.includes('lockFirstRow') && isBool(raw.lockFirstRow)) out.lockFirstRow = raw.lockFirstRow;
  if (keeps.includes('lockFirstColumn') && isBool(raw.lockFirstColumn)) out.lockFirstColumn = raw.lockFirstColumn;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The whole file's content, from untrusted data: unknown types and bad fields are dropped, never thrown on. */
export function parseRememberedViews(raw: unknown): RememberedViews {
  if (!isRecord(raw)) return {};
  const out: RememberedViews = {};
  for (const provider of REMEMBERED_VIEW_PROVIDERS) {
    const view = parseRememberedView(provider, raw[provider]);
    if (view) out[provider] = view;
  }
  return out;
}

/** Whether `providerId` is a type that remembers a view. */
export function remembersView(providerId: string): providerId is RememberedViewProvider {
  return Object.hasOwn(REMEMBERED_VIEW_FIELDS, providerId);
}
