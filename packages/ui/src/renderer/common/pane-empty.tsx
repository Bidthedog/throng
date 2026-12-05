import type { ReactElement } from 'react';
import { HelpLink } from './help-link.js';
import { guideSectionUrl, type GuideSection } from '../help/guide-section.js';

/**
 * 083 FR-035 — what a side pane, or the Workspace pane, says when it has nothing to show: one message, centred in the
 * pane, closed by a superscript (?) to the guide section about that pane. The element it sits in carries the
 * `pane-empty` class (theme.css), which fills the pane and centres it. The last word and the (?) never part at a wrap,
 * so the (?) is never a line of its own.
 */
export function PaneEmptyMessage({
  text,
  help,
  helpLabel,
  testId,
}: {
  text: string;
  /** The guide section the (?) opens. */
  help: GuideSection;
  /** What the (?) is about, for its hover title ("Help: …"). */
  helpLabel: string;
  /** The empty state's own test id; the (?) is `<testId>-help`. */
  testId: string;
}): ReactElement {
  const cut = text.lastIndexOf(' ') + 1;
  return (
    <p className="pane-empty__text">
      {text.slice(0, cut)}
      <span className="pane-empty__tail">
        {text.slice(cut)}
        <sup className="pane-empty__help">
          <HelpLink url={guideSectionUrl(help)} label={helpLabel} testId={`${testId}-help`} />
        </sup>
      </span>
    </p>
  );
}
