import { useEffect, useMemo } from 'react';
import { useProjects } from './projects-store.js';

/**
 * Tells main which projects' folders this window holds loaded, so each keeps its folder watch and its Quick Open index
 * while another project is shown (#922). The main window's alone to say: a sub-workspace window loads no project.
 */
export function LoadedRootsReporter(): null {
  const { projects, loadedIds } = useProjects();
  // One string, so a list read again with nothing changed says nothing new.
  const roots = useMemo(
    () => JSON.stringify(projects.filter((p) => loadedIds.has(p.id)).map((p) => p.rootFolder)),
    [projects, loadedIds],
  );
  useEffect(() => {
    window.throng?.files?.setLoadedRoots?.(JSON.parse(roots) as string[]);
  }, [roots]);
  return null;
}
