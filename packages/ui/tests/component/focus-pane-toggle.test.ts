/**
 * A side pane hidden or shown from the keyboard hands focus to the button that undoes it once the pane has changed; a
 * mouse click leaves focus where the click put it. Layer: component — a miniature of the window's two panes, each
 * swapping its Hide button for a Show button in another element, as the File Explorer's moves from header to rail,
 * driven through the real hook.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, useState, type ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useFocusPaneToggle } from '../../src/renderer/panes/use-focus-pane-toggle.js';

const h = createElement;

let toggleByChord: (side: 'left' | 'right') => void = () => {};

function Window(): ReactElement {
  const [left, setLeft] = useState(true);
  const [right, setRight] = useState(true);
  const noteToggle = useFocusPaneToggle(left, right);
  const toggle = (side: 'left' | 'right', shown: boolean, set: (v: boolean) => void, event?: { detail: number }): void => {
    noteToggle(side, event);
    set(!shown);
  };
  toggleByChord = (side) => (side === 'left' ? toggle('left', left, setLeft) : toggle('right', right, setRight));
  const pane = (side: 'left' | 'right', shown: boolean, set: (v: boolean) => void): ReactElement => {
    const onClick = (e: { detail: number }): void => toggle(side, shown, set, e);
    return shown
      ? h('header', { key: `${side}-shown` }, h('button', { 'data-testid': `pane-hide-${side}`, onClick }))
      : h('aside', { key: `${side}-hidden` }, h('button', { 'data-testid': `pane-show-${side}`, onClick }));
  };
  return h('div', null, h('button', { 'data-testid': 'elsewhere' }), pane('left', left, setLeft), pane('right', right, setRight));
}

afterEach(cleanup);

describe('a side pane toggled from the keyboard', () => {
  it('focuses Show after Enter or Space on Hide, and Hide again after Enter or Space on Show', () => {
    render(h(Window));
    const hide = screen.getByTestId('pane-hide-right');
    hide.focus();
    fireEvent.click(hide, { detail: 0 });
    const show = screen.getByTestId('pane-show-right');
    expect(document.activeElement).toBe(show);
    fireEvent.click(show, { detail: 0 });
    expect(document.activeElement).toBe(screen.getByTestId('pane-hide-right'));
  });

  it('leaves focus where it was after the toggle chord, hiding or showing', () => {
    render(h(Window));
    const elsewhere = screen.getByTestId('elsewhere');
    elsewhere.focus();
    act(() => toggleByChord('left'));
    expect(screen.queryByTestId('pane-show-left')).not.toBeNull();
    expect(document.activeElement).toBe(elsewhere);
    act(() => toggleByChord('left'));
    expect(screen.queryByTestId('pane-hide-left')).not.toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('hands focus to Show when the toggle chord hides the pane focus was in', () => {
    render(h(Window));
    screen.getByTestId('pane-hide-right').focus();
    act(() => toggleByChord('right'));
    expect(document.activeElement).toBe(screen.getByTestId('pane-show-right'));
  });

  it('leaves focus alone after a mouse click on Hide or Show', () => {
    render(h(Window));
    screen.getByTestId('elsewhere').focus();
    fireEvent.click(screen.getByTestId('pane-hide-left'), { detail: 1 });
    expect(document.activeElement).toBe(screen.getByTestId('elsewhere'));
    fireEvent.click(screen.getByTestId('pane-show-left'), { detail: 1 });
    expect(document.activeElement).toBe(screen.getByTestId('elsewhere'));
  });
});
