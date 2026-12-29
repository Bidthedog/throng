/**
 * How far a project has loaded (#923): the parts its open waits for, and what they say on its row.
 */

/** In the order the row names them while several are waiting. */
export const LOAD_PART_KINDS = ['layout', 'files', 'terminal', 'editor', 'preview'] as const;
export type LoadPartKind = (typeof LOAD_PART_KINDS)[number];

const STATUS: Readonly<Record<LoadPartKind, string>> = {
  layout: 'Restoring tabs…',
  files: 'Reading files…',
  terminal: 'Starting terminals…',
  editor: 'Opening editors…',
  preview: 'Opening previews…',
};

export interface ProjectLoad {
  readonly parts: ReadonlyMap<string, { readonly kind: LoadPartKind; readonly done: boolean }>;
  /** The most of the load that has been done so far. The panels are known only once the layout is in, and adding them must not take the bar back. */
  readonly best: number;
}

export interface LoadProgress {
  /** 0 to 1. */
  readonly fraction: number;
  readonly status: string;
}

export const NEW_LOAD: ProjectLoad = { parts: new Map(), best: 0 };

const withBest = (parts: ProjectLoad['parts'], best: number): ProjectLoad => {
  const done = [...parts.values()].filter((p) => p.done).length;
  return { parts, best: Math.max(best, parts.size === 0 ? 0 : done / parts.size) };
};

/** `load`, waiting for one more part. A part already in it waits again only if it had finished. */
export function waitingFor(load: ProjectLoad, id: string, kind: LoadPartKind): ProjectLoad {
  if (load.parts.get(id)?.done === false) return load;
  return withBest(new Map(load.parts).set(id, { kind, done: false }), load.best);
}

/** `load` with a part finished: drawn, failed or gone from the screen. The same load when it was not waiting for it. */
export function settled(load: ProjectLoad, id: string): ProjectLoad {
  const part = load.parts.get(id);
  if (!part || part.done) return load;
  return withBest(new Map(load.parts).set(id, { ...part, done: true }), load.best);
}

export const isWaiting = (load: ProjectLoad): boolean => [...load.parts.values()].some((p) => !p.done);

/** What the row shows, or null once nothing is waiting. */
export function progressOf(load: ProjectLoad): LoadProgress | null {
  const waiting = new Set([...load.parts.values()].filter((p) => !p.done).map((p) => p.kind));
  const kind = LOAD_PART_KINDS.find((k) => waiting.has(k));
  return kind === undefined ? null : { fraction: load.best, status: STATUS[kind] };
}
