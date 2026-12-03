import { createElement, type ReactElement, type ReactNode } from 'react';
import { NotificationProvider } from '../../../src/renderer/common/notification.js';
import { PreviewBannerSlotContext } from '../../../src/renderer/preview/preview-banner-slot.js';

/**
 * #779 — a body rendered on its own, with the banner slot its panel would give it: a host element in the document
 * (so `screen` finds the banners) and the notification provider the shared banner's Copy needs. One host serves every
 * render while it stays in the document, so a rerender keeps its banners where they were.
 */
let host: HTMLElement | null = null;

export function inBannerSlot(child: ReactNode): ReactElement {
  if (host === null || !host.isConnected) {
    host = document.createElement('div');
    host.className = 'preview-panel__banners';
    document.body.appendChild(host);
  }
  return createElement(
    NotificationProvider,
    null,
    createElement(PreviewBannerSlotContext.Provider, { value: { host, subject: { kind: 'none' } } }, child),
  );
}

/** The same, as `render`'s `wrapper` option, which every `rerender` keeps. */
export function BannerSlotWrapper({ children }: { children?: ReactNode }): ReactElement {
  return inBannerSlot(children);
}
