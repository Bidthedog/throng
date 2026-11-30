import type { KeyboardEvent, MouseEvent, ReactElement, ReactNode } from 'react';
import { firstBinding, linkFollowHint, linkHoverText, uriHoverDestination, type LinkHoverDestination } from '@throng/core';
import { useAppSettings, useKeybindings } from '../config/config-store.js';
import { primaryModifierLabel } from '../config/host-modifiers.js';
import { HELD_TITLE } from '../common/title-tooltips.js';
import { isBoundFollowKey, linkClick, openExternalLink, showPlainClickHint } from './link-gesture.js';

/**
 * A link throng's own UI draws into content (the About window's licence and package links, a notice's link):
 * constitution VI, *Every link acts the same*. It takes the shared gesture (`link-gesture.ts`) exactly as a link in
 * a terminal, an editor or a preview does:
 *
 * - a plain click navigates nothing and shows the plain-click hint;
 * - Ctrl+click (Cmd on macOS), or the key bound to `preview.followLink` while it has focus, follows it;
 * - its hover popup says how to follow it, and shows "Visit <target>" while the follow modifier is held (#755).
 *
 * An `href` link (a web address, `mailto:`, an allowlisted protocol) opens through the one external route, under
 * `editor.links.protocolAllowlist`; an `onFollow` link runs that action instead (the limit warning's Preferences).
 */
export interface ContentLinkProps {
  /** The address the link names: shown as its target, and opened when there is no `onFollow`. */
  readonly href: string;
  /** What following the link does, in place of opening `href` (a link into throng itself). */
  readonly onFollow?: () => void;
  /** Where a follow goes, for the hint's words. Absent: judged from `href` (a web page, or its protocol's handler). */
  readonly destination?: LinkHoverDestination;
  /** The target named in the hover popup while the follow modifier is held. Absent: `href`. */
  readonly target?: string;
  readonly className?: string;
  readonly testId?: string;
  readonly children: ReactNode;
}

export function ContentLink({ href, onFollow, destination, target, className, testId, children }: ContentLinkProps): ReactElement {
  const settings = useAppSettings();
  const followKey = firstBinding(useKeybindings(), 'preview.followLink') ?? null;
  const chord = primaryModifierLabel();
  const where = destination ?? uriHoverDestination(href);
  const follow = (): void => {
    if (onFollow) onFollow();
    else openExternalLink(href, settings.editor.links.protocolAllowlist);
  };
  const onClick = (e: MouseEvent<HTMLAnchorElement>): void => {
    e.preventDefault();
    const anchor = e.currentTarget;
    linkClick(e, {
      follow,
      hint: () => showPlainClickHint(linkHoverText(where, chord), { x: e.clientX, y: e.clientY }, undefined, anchor),
    });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLAnchorElement>): void => {
    if (e.key === 'Enter') e.preventDefault(); // a plain Enter navigates nothing
    if (isBoundFollowKey(e, followKey)) follow();
  };
  return (
    <a
      href={href}
      className={className}
      data-testid={testId}
      title={linkFollowHint(where, chord, followKey)}
      {...{ [HELD_TITLE]: target ?? href }}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      {children}
    </a>
  );
}
