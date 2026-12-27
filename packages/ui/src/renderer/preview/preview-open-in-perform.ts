/**
 * Performing one of Open In's preview rows, for every menu that draws them: the File Explorer's, a file link's
 * and a Find in Files result's. `preview-open-in.ts` holds the pure half.
 */
import { requestFileInNewTab } from '../workspace/file-in-new-tab.js';
import { requestPreviewOpen, type PreviewOpenIntent } from './open-preview.js';
import type { PreviewOpenInTarget } from './preview-open-in.js';

/** Open a preview of `absPath` where the row says, and flash it. `reveal` is a match to show in it. */
export function performPreviewOpenIn(args: {
  absPath: string;
  projectId: string;
  target: PreviewOpenInTarget;
  reveal?: PreviewOpenIntent['reveal'];
}): void {
  const { absPath, projectId, target } = args;
  const reveal = args.reveal === undefined ? {} : { reveal: args.reveal };
  if (target.kind === 'newTab') {
    // The tab strip's own route, the one a file dropped on its + takes: it makes the tab and fills its one panel.
    requestFileInNewTab(absPath, { view: 'preview', projectId, flash: true, ...reveal });
    return;
  }
  const place =
    target.kind === 'tab'
      ? // Always a new panel there: only the visible tab's previews are mounted, so there is none to reuse, as with an
        // editor sent to another tab.
        { target: { mode: 'new' as const }, tabId: target.tabId }
      : { target: { mode: target.kind } };
  void requestPreviewOpen({ absPath, projectId, ...place, flash: true, ...reveal });
}
