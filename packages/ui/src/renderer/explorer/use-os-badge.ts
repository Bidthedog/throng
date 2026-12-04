/**
 * #799 — which File Explorer rows carry the OS badge: the files a double-click hands to the OS default program
 * (067 FR-116), and only while `explorer.openUnsupportedInOs` is on, since with it off a double-click shows the
 * editor's message instead.
 *
 * Most files are decided by name (`opensInDefaultProgram` in core). A name that does not decide it is a plain file
 * (the generic icon) or a kind whose formats are both text and binary (a spreadsheet, document, database, model or key
 * format throng does not preview). For those the row asks main the question a double-click asks, whether the editor
 * refuses the file as binary (`editorRefusesAsBinary`), once per path while the tree is mounted. A row asks only when
 * it is drawn, so a large folder costs one question per row scrolled into view.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { opensInDefaultProgram, type IconKey, type PreviewProviderRegistry, type PreviewSettings } from '@throng/core';
import { editorRefusesAsBinary, type WorkspaceApi } from '../editor/open-into-panel.js';
import { fileIconToken } from './tree-icons.js';

/** Icon kinds whose name leaves open whether the file is text or binary, so the bytes decide. */
const CHECKED_KINDS: ReadonlySet<IconKey> = new Set<IconKey>([
  'file',
  'fileSpreadsheet',
  'fileDocument',
  'fileDatabase',
  'fileModel',
  'fileKey',
]);

export interface OsBadge {
  /** Whether the file at `relPath`, called `name`, carries the badge now. */
  opensInDefaultProgram: (name: string, relPath: string) => boolean;
  /** Ask main about a file its name does not decide; a no-op for any other file, or one already asked about. */
  requestOsCheck: (name: string, relPath: string) => void;
}

export function useOsBadge(args: {
  ws: WorkspaceApi;
  rootFolder: string;
  projectId: string;
  registry: PreviewProviderRegistry;
  previews: PreviewSettings;
  enabled: boolean;
}): OsBadge {
  const { ws, rootFolder, projectId, registry, previews, enabled } = args;
  /** Per relative path: main's answer, or `pending` while it is being asked. */
  const answers = useRef(new Map<string, boolean | 'pending'>());
  const [version, setVersion] = useState(0);
  const wsRef = useRef(ws);
  wsRef.current = ws;

  useEffect(() => {
    answers.current = new Map();
    setVersion((v) => v + 1);
  }, [rootFolder, projectId]);

  const byNameUndecided = useCallback(
    (name: string): boolean => registry.forPath(name) === undefined && CHECKED_KINDS.has(fileIconToken(name)),
    [registry],
  );

  const opens = useCallback(
    (name: string, relPath: string): boolean => {
      if (!enabled) return false;
      if (opensInDefaultProgram(name, registry, previews)) return true;
      return byNameUndecided(name) && answers.current.get(relPath) === true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` re-creates the reader when an answer lands, so the rows redraw
    [enabled, registry, previews, byNameUndecided, version],
  );

  const request = useCallback(
    (name: string, relPath: string): void => {
      if (!enabled || !byNameUndecided(name) || opensInDefaultProgram(name, registry, previews)) return;
      const map = answers.current;
      if (map.has(relPath)) return;
      map.set(relPath, 'pending');
      void editorRefusesAsBinary(wsRef.current, `${rootFolder}/${relPath}`, registry, projectId).then((binary) => {
        if (answers.current !== map) return; // the tree moved to another root while main answered
        map.set(relPath, binary);
        if (binary) setVersion((v) => v + 1);
      });
    },
    [enabled, byNameUndecided, registry, previews, rootFolder, projectId],
  );

  return { opensInDefaultProgram: opens, requestOsCheck: request };
}
