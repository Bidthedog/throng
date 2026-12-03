import { createContext, useContext, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import type { NoticeSubject } from '@throng/core';
import { PanelFailureBanner, type PanelFailureBannerProps } from '../common/panel-failure-banner.js';

/**
 * #779 — WHERE A PREVIEW BODY'S NOTICE DRAWS: the panel's banner position, not the body.
 *
 * A body's own notice (a PDF it cannot display, a CSV with a quote that never closes, an HTML page whose scripts are
 * off) used to draw inside the scrolling body, in markup of its own. It now draws through the shared banner, in the
 * slot `preview-panel.tsx` renders first in the panel, after the file notice and above the body, so it pushes the
 * body down as the file notice does. The panel provides the slot's element and the panel's subject; a body renders
 * {@link PreviewBodyBanner} wherever it decides to show the notice, and a portal carries it to the slot. The body
 * keeps the decision and the state behind it, so the notice still goes when its condition does.
 */
export interface PreviewBannerSlot {
  /** The element the banners portal into, or `null` before the panel has mounted it. */
  host: HTMLElement | null;
  /** The panel the notice is about, for Copy details (030 FR-052). */
  subject: NoticeSubject;
}

export const PreviewBannerSlotContext = createContext<PreviewBannerSlot | null>(null);

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** The shared banner's props less its subject, which the slot supplies; each body banner names its own test id. */
export type PreviewBodyBannerProps = DistributiveOmit<PanelFailureBannerProps, 'subject' | 'testId'> & { testId: string };

/** Draw a body's notice in its panel's banner slot. Draws nothing outside a preview panel or before the slot mounts. */
export function PreviewBodyBanner(props: PreviewBodyBannerProps): ReactElement | null {
  const slot = useContext(PreviewBannerSlotContext);
  if (slot === null || slot.host === null) return null;
  return createPortal(<PanelFailureBanner {...(props as PanelFailureBannerProps)} subject={slot.subject} />, slot.host);
}
