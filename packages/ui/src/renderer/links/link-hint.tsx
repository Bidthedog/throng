import './link-hint.css';

/**
 * 045 FR-165, FR-166 — the plain-click link hint is no longer a popup of its own (#755): it is one state of THE link
 * popover, `TitleTooltipHost` in `common/title-tooltips.tsx`, which shows a link's hover instructions, this warning
 * after a plain click, and `Visit <target>` while the follow modifier is held. Its state, timer, owner and
 * dismissals stay in `link-hint-store.ts`.
 *
 * `LinkHint` is that popover under its old name, for a caller that mounts the hint on its own (a test). A window
 * mounts the popover once, in `common/window-popups.tsx`; never mount both.
 */
export { TitleTooltipHost as LinkHint } from '../common/title-tooltips.js';
