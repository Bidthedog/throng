/**
 * One hover popup across throng at a time (`hover-popup.ts`): the title tooltip, the plain-click link hint and the
 * React hover popovers share one slot, and the popup that shows last hides the one before it. The reported case: a
 * plain click on a Markdown link raised its hint, the pointer moved straight onto another link, and its title tooltip
 * showed beside the hint.
 *
 * Layer: component — the wiring lives in the title layer's DOM listeners, its rendered host and a React hook; no unit
 * test can show one popup hiding another.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement, useState, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TITLE_TOOLTIP_DELAY_MS, TitleTooltipHost, installTitleTooltips } from '../../src/renderer/common/title-tooltips.js';
import {
  dismissHoverPopups,
  hoverPopupHeld,
  hoverPopupsPaused,
  installHoverPause,
  resumeHoverPopups,
  useHoverPopupSlot,
  useHoverPopupsPaused,
} from '../../src/renderer/common/hover-popup.js';
import { LinkTargetPopover } from '../../src/renderer/common/link-target-popover.js';
import { hideLinkHint, showLinkHint, useLinkHint } from '../../src/renderer/links/link-hint-store.js';

let uninstall: (() => void) | undefined;
let link: HTMLAnchorElement;

/** Renders the link hint store's current hint text. */
function HintProbe(): ReactElement {
  return createElement('span', { 'data-testid': 'hint' }, useLinkHint()?.text ?? '');
}

/** A hover popover that claims the slot while open, and closes when another popup takes it. */
function Popover(): ReactElement {
  const [open, setOpen] = useState(false);
  useHoverPopupSlot(open, () => setOpen(false));
  return createElement(
    'div',
    null,
    createElement('button', { 'data-testid': 'open', onClick: () => setOpen(true) }),
    open ? createElement('div', { 'data-testid': 'popover' }) : null,
  );
}

const ANCHOR = { left: 10, top: 10, right: 40, bottom: 24 };
const tooltip = (): HTMLElement | null => screen.queryByRole('tooltip');
const rest = (el: Element): void => {
  fireEvent.pointerOver(el, { clientX: 20, clientY: 20 });
  act(() => vi.advanceTimersByTime(TITLE_TOOLTIP_DELAY_MS));
};

beforeEach(() => {
  vi.useFakeTimers();
  render(createElement('div', null, createElement(TitleTooltipHost), createElement(HintProbe), createElement(Popover)));
  uninstall = installTitleTooltips();
  link = document.createElement('a');
  link.title = 'Ctrl+Click/Ctrl+Enter to follow (internal)';
  document.body.append(link);
});

afterEach(() => {
  uninstall?.();
  act(() => hideLinkHint());
  act(() => resumeHoverPopups()); // a switch below pauses them (083 FR-019); the next test starts unpaused
  link.remove();
  vi.useRealTimers();
});

describe('one hover popup across throng', () => {
  it('a title tooltip resting on another link hides the link hint a click raised', () => {
    act(() => showLinkHint({ text: 'Ctrl+Click to open in throng preview', anchor: ANCHOR }));
    expect(screen.getByTestId('hint')).toHaveTextContent('Ctrl+Click to open in throng preview');
    rest(link);
    expect(tooltip()).toHaveTextContent('Ctrl+Click/Ctrl+Enter to follow (internal)');
    expect(screen.getByTestId('hint')).toHaveTextContent('');
  });

  it('a link hint raised while a title tooltip is up replaces it in the one link popover', () => {
    rest(link);
    expect(screen.getByTestId('title-tooltip')).toBeInTheDocument();
    act(() => showLinkHint({ text: 'Ctrl+Click to follow', anchor: ANCHOR }));
    expect(screen.queryByTestId('title-tooltip')).toBeNull();
    expect(screen.getAllByRole('tooltip')).toHaveLength(1);
    expect(tooltip()).toHaveTextContent('Ctrl+Click to follow');
  });

  it('the follow modifier, pressed while the click warning is up, shows the link’s target; letting go restores it (#755)', () => {
    act(() => showLinkHint({ text: 'Ctrl+Click to open in system browser', anchor: ANCHOR, held: 'https://example.test/x' }));
    fireEvent.keyDown(document.body, { key: 'Control', ctrlKey: true });
    expect(tooltip()).toHaveTextContent('Visit https://example.test/x');
    expect(screen.getAllByRole('tooltip')).toHaveLength(1);
    fireEvent.keyUp(document.body, { key: 'Control' });
    expect(tooltip()).toHaveTextContent('Ctrl+Click to open in system browser');
  });

  it('a hover popover and a title tooltip take the slot from each other', () => {
    fireEvent.click(screen.getByTestId('open'));
    expect(screen.getByTestId('popover')).toBeInTheDocument();
    rest(link);
    expect(screen.queryByTestId('popover')).toBeNull();
    expect(tooltip()).not.toBeNull();
    fireEvent.click(screen.getByTestId('open'));
    expect(tooltip()).toBeNull();
    expect(screen.getByTestId('popover')).toBeInTheDocument();
  });

  it('a project or tab switch hides the popup that is up, and a later one still shows', () => {
    rest(link);
    expect(tooltip()).not.toBeNull();
    act(() => dismissHoverPopups());
    expect(tooltip()).toBeNull();
    expect(hoverPopupHeld()).toBe(false);
    act(() => showLinkHint({ text: 'Ctrl+Click to follow', anchor: ANCHOR }));
    act(() => dismissHoverPopups());
    expect(screen.getByTestId('hint')).toHaveTextContent('');
    fireEvent.click(screen.getByTestId('open'));
    act(() => dismissHoverPopups());
    expect(screen.queryByTestId('popover')).toBeNull();
  });

  it('a switch drops the link target popover’s hover until the surface reports another', () => {
    const popover = (hover: string | null, focus: string | null = null): ReturnType<typeof createElement> =>
      createElement(LinkTargetPopover, { panelId: 'p1', hover, focus, statusBar: true });
    const shown = (): boolean => screen.getByTestId('link-target-popover-p1').classList.contains('link-target-popover--shown');
    const { rerender } = render(popover('https://a.example'));
    expect(shown()).toBe(true);
    act(() => dismissHoverPopups());
    expect(shown()).toBe(false);
    rerender(popover('https://a.example'));
    expect(shown(), 'the same stale hover came back').toBe(false);
    rerender(popover('https://b.example'));
    expect(shown()).toBe(true);
    act(() => dismissHoverPopups());
    rerender(popover(null, 'https://focused.example'));
    expect(shown(), 'keyboard focus is not a hover, so a switch keeps it').toBe(true);
  });

  it('the slot is free once every popup has gone', () => {
    rest(link);
    fireEvent.pointerOut(link);
    fireEvent.pointerOver(document.body);
    expect(tooltip()).toBeNull();
    expect(hoverPopupHeld()).toBe(false);
  });
});

/**
 * 083 FR-019 — keyboard navigation, and any project or tab switch, pauses every hover popup until the pointer really
 * moves. Chromium sends a pointer event at the SAME screen position when the content under a still pointer changes,
 * which is what raised popovers over the project list as the user arrowed through it.
 */
describe('hover popups pause until the pointer really moves (083 FR-019)', () => {
  let uninstallPause: () => void = () => {};
  beforeEach(() => {
    uninstallPause = installHoverPause(window);
  });
  afterEach(() => {
    uninstallPause();
    act(() => resumeHoverPopups());
  });

  const move = (x: number, y: number, el: Element = document.body): void => {
    fireEvent.pointerMove(el, { screenX: x, screenY: y, clientX: x, clientY: y });
  };

  it('a navigation key pauses them and puts away the one showing', () => {
    rest(link);
    expect(tooltip()).not.toBeNull();
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(hoverPopupsPaused()).toBe(true);
    expect(hoverPopupHeld()).toBe(false);
  });

  it('a lone modifier does not pause them: Ctrl over a link swaps its tooltip (#755)', () => {
    for (const key of ['Control', 'Shift', 'Alt', 'Meta']) fireEvent.keyDown(document.body, { key });
    expect(hoverPopupsPaused()).toBe(false);
  });

  it('a pointer event at the same position keeps them paused; a real move resumes them', () => {
    move(100, 100);
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    move(100, 100);
    expect(hoverPopupsPaused()).toBe(true);
    move(101, 100);
    expect(hoverPopupsPaused()).toBe(false);
  });

  it('no title tooltip arms over a link while paused, even from a pointer event', () => {
    move(20, 20);
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    fireEvent.pointerOver(link, { screenX: 20, screenY: 20, clientX: 20, clientY: 20 });
    act(() => vi.advanceTimersByTime(TITLE_TOOLTIP_DELAY_MS * 3));
    expect(tooltip()).toBeNull();
  });

  it('a project or tab switch pauses them too', () => {
    act(() => dismissHoverPopups());
    expect(hoverPopupsPaused()).toBe(true);
  });

  it('a paused React popover is told so', () => {
    function Probe(): ReactElement {
      return createElement('span', { 'data-testid': 'paused' }, String(useHoverPopupsPaused()));
    }
    render(createElement(Probe));
    expect(screen.getByTestId('paused')).toHaveTextContent('false');
    fireEvent.keyDown(document.body, { key: 'PageDown' });
    expect(screen.getByTestId('paused')).toHaveTextContent('true');
  });
});
