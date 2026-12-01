/**
 * A guide section by its page and anchor, under the guide shipped with the app (080 FR-009, 082 FR-162). The one place a
 * dialog or window turns a guide-map task into the URL its (?) and its F1 both open; `helpUrl` throws for a task the
 * guide map does not hold, so a section that does not exist cannot be linked.
 */
import { helpUrl, type GuidePageSlug } from '@throng/core';
import { effectiveHelpBase } from './help-opener.js';

export interface GuideSection {
  readonly page: GuidePageSlug;
  /** Absent: the top of the page (082 FR-177, FR-180). */
  readonly anchor?: string;
}

export const guideSectionUrl = (section: GuideSection): string => helpUrl(section, { base: effectiveHelpBase() });
