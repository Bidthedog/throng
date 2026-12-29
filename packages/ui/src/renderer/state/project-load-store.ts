/**
 * The project loads under way in this window (#923), fed by whatever does each part of one and read by the project's row.
 *
 * A load begins where the user asks for it: a project opened or switched to, a tab selected. From then on each part says
 * for itself that it is waiting and that it has finished, and it always says it has finished as it leaves the screen, so
 * a load can never wait for something that is not there. Parts heard of while no load is under way are ignored: a file
 * opened in a project that is already there is not a project loading.
 */
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { isWaiting, NEW_LOAD, progressOf, settled, waitingFor, type LoadPartKind, type LoadProgress, type ProjectLoad } from './project-load-model.js';

/** How long a load may run before its row says so, as the start-up spinner waits: a quick open never flashes a bar. */
export const LOAD_SHOW_DELAY_MS = 250;

interface UnderWay {
  load: ProjectLoad;
  timer: ReturnType<typeof setTimeout> | null;
  /** Set while the load is kept with nothing to wait for: another tab was chosen, and its panels are about to say so. */
  hold: ReturnType<typeof setTimeout> | null;
  /** What the row shows: null until the delay has passed, and while nothing is waiting. */
  shown: LoadProgress | null;
}

const loads = new Map<string, UnderWay>();
const listeners = new Set<() => void>();
/** The projects showing progress, as one string so an unchanged set reads the same. */
let showing = '';

function emit(): void {
  showing = [...loads].filter(([, l]) => l.shown !== null).map(([id]) => id).join('\n');
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function end(projectId: string): void {
  const under = loads.get(projectId);
  if (!under) return;
  if (under.timer) clearTimeout(under.timer);
  if (under.hold) clearTimeout(under.hold);
  loads.delete(projectId);
  if (under.shown !== null) emit();
}

function update(under: UnderWay, load: ProjectLoad): void {
  if (load === under.load) return;
  under.load = load;
  if (under.timer !== null) return;
  under.shown = progressOf(load);
  emit();
}

/** The user has asked for `projectId`, or for one of its tabs. Joins a load of it already under way. */
export function beginProjectLoad(projectId: string): void {
  const joined = loads.get(projectId);
  if (joined) {
    // The old tab's panels leave, and finish their parts, before the new tab's have said what they wait for.
    if (joined.hold) clearTimeout(joined.hold);
    joined.hold = setTimeout(() => {
      joined.hold = null;
      endIfIdle(projectId, joined);
    }, LOAD_SHOW_DELAY_MS);
    return;
  }
  const under: UnderWay = { load: NEW_LOAD, timer: null, hold: null, shown: null };
  under.timer = setTimeout(() => {
    under.timer = null;
    under.shown = progressOf(under.load);
    if (under.shown !== null) emit();
    endIfIdle(projectId, under);
  }, LOAD_SHOW_DELAY_MS);
  loads.set(projectId, under);
}

/** Nothing to wait for, and nobody about to say otherwise. */
function endIfIdle(projectId: string, under: UnderWay): void {
  if (under.timer === null && under.hold === null && !isWaiting(under.load)) end(projectId);
}

export function waitForPart(projectId: string, id: string, kind: LoadPartKind): void {
  const under = loads.get(projectId);
  if (under) update(under, waitingFor(under.load, id, kind));
}

export function settlePart(projectId: string, id: string): void {
  const under = loads.get(projectId);
  if (!under) return;
  const load = settled(under.load, id);
  update(under, load);
  endIfIdle(projectId, under);
}

/** The load is over whatever is waiting: the project was unloaded, removed or moved, or its open was refused. */
export function abandonProjectLoad(projectId: string): void {
  end(projectId);
}

const panelPart = (panelId: string): string => `panel:${panelId}`;

/** A panel has drawn, or has said why it cannot. Whichever load it belongs to. */
export function panelLoaded(panelId: string): void {
  for (const projectId of [...loads.keys()]) settlePart(projectId, panelPart(panelId));
}

/** Count this component as a part of its project's load for as long as it is on screen and not `done`. */
export function useLoadPart(projectId: string | null, id: string, kind: LoadPartKind | null, done = false): void {
  useLayoutEffect(() => {
    if (projectId === null || kind === null) return undefined;
    waitForPart(projectId, id, kind);
    return () => settlePart(projectId, id);
  }, [projectId, id, kind]);
  useLayoutEffect(() => {
    if (done && projectId !== null) settlePart(projectId, id);
  }, [done, projectId, id]);
}

/** Count a panel's body as a part of its project's load until {@link panelLoaded} says otherwise. */
export function usePanelLoadPart(projectId: string | null, panelId: string, kind: LoadPartKind | null): void {
  useLoadPart(projectId, panelPart(panelId), kind);
}

/** What `projectId`'s row shows of its load, or null for its path. */
export function useProjectLoad(projectId: string): LoadProgress | null {
  return useSyncExternalStore(subscribe, () => loads.get(projectId)?.shown ?? null);
}

/** Which projects show progress. Re-renders only as one starts or stops, never as a bar advances. */
export function useProjectsShowingLoad(): ReadonlySet<string> {
  const ids = useSyncExternalStore(subscribe, () => showing);
  return new Set(ids === '' ? [] : ids.split('\n'));
}

export function __resetProjectLoads(): void {
  for (const id of [...loads.keys()]) end(id);
}
