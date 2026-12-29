import type { ReactElement, ReactNode } from 'react';
import { useProjectLoad } from '../state/project-load-store.js';

/** The element a busy project row is described by. */
export const projectLoadStatusId = (projectId: string): string => `project-load-${projectId}`;

/**
 * A project row's second line: its path, or while the project loads for long enough to notice, what is loading and how
 * far it has got (#923). The path stays in place, unseen, and the progress is drawn over it, so the line keeps the size the
 * path gives it to the pixel and nothing in the row or the list moves. It is no live region: a list of projects loading would talk over the user.
 */
export function ProjectRowSecondLine({ projectId, path }: { projectId: string; path: ReactNode }): ReactElement {
  const progress = useProjectLoad(projectId);
  if (progress === null) return <>{path}</>;
  const percent = Math.round(progress.fraction * 100);
  return (
    <span className="project-item__loading-line">
      <span className="project-item__path-held" aria-hidden>
        {path}
      </span>
      <span className="project-item__path project-item__load" data-testid={`project-load-${projectId}`}>
        <span id={projectLoadStatusId(projectId)} className="project-item__load-status">
          {progress.status}
        </span>
        <span
          className="project-item__load-bar"
          role="progressbar"
          aria-label={progress.status}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span className="project-item__load-fill" style={{ width: `${percent}%` }} />
        </span>
      </span>
    </span>
  );
}
