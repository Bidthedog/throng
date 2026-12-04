/**
 * 083 FR-031 — every Destroy, Delete and Remove control turns the danger colour on hover: buttons and menu rows alike,
 * marked by their action's name, never by their icon. Layer: component for the marking (what the button and the menu
 * row render); the stylesheet is read for the colour, jsdom applying none.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { isDestructiveLabel } from '../../src/renderer/common/destructive.js';
import { IconButton } from '../../src/renderer/common/icon-button.js';
import { ContextMenu } from '../../src/renderer/workspace/context-menu.js';

const css = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');
const THEME = css('../../src/renderer/theme.css');
const EXPLORER = css('../../src/renderer/explorer/explorer.css');

/** The declaration block of every rule naming `selector`. */
function bodiesNaming(sheet: string, selector: string): string[] {
  const out: string[] = [];
  for (const m of sheet.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (m[1].split(',').map((s) => s.trim()).includes(selector)) out.push(m[2]);
  }
  return out;
}

describe('which controls are destructive (083 FR-031)', () => {
  it.each(['Destroy panel', 'Destroy Tab', 'Delete', 'Delete Category', 'Remove project', 'Remove “Ctrl+K”'])('“%s” is', (label) => {
    expect(isDestructiveLabel(label)).toBe(true);
  });

  it.each(['Close panel', 'Reset Language', 'Clear the colour', 'Dismiss', 'Restore the panel to destroy it', 'Removed'])(
    '“%s” is not',
    (label) => {
      expect(isDestructiveLabel(label)).toBe(false);
    },
  );
});

describe('the controls carry the mark', () => {
  it('an icon button titled Destroy, Delete or Remove, and no other, whatever its icon', () => {
    render(
      createElement(
        'div',
        null,
        createElement(IconButton, { token: 'windowClose', title: 'Destroy panel', testId: 'x', onClick: vi.fn() }),
        createElement(IconButton, { token: 'destroy', title: 'Reset language to detected', testId: 'reset', onClick: vi.fn() }),
        createElement(IconButton, { token: 'windowClose', title: 'Close panel', testId: 'close', onClick: vi.fn() }),
      ),
    );
    expect(screen.getByTestId('x')).toHaveAttribute('data-destructive', 'true');
    expect(screen.getByTestId('reset')).not.toHaveAttribute('data-destructive');
    expect(screen.getByTestId('close')).not.toHaveAttribute('data-destructive');
  });

  it('a menu row labelled Destroy, Delete or Remove, and no other', () => {
    render(
      createElement(ContextMenu, {
        x: 10,
        y: 10,
        items: [
          { label: 'Rename', icon: 'rename', section: 'content', onClick: vi.fn() },
          { label: 'Reset Language', icon: 'destroy', section: 'viewState', onClick: vi.fn() },
          { label: 'Delete Category', icon: 'destroy', section: 'destroy', onClick: vi.fn() },
        ],
        onClose: vi.fn(),
      }),
    );
    expect(screen.getByTestId('menu-item-Delete Category')).toHaveAttribute('data-destructive', 'true');
    expect(screen.getByTestId('menu-item-Reset Language')).not.toHaveAttribute('data-destructive');
    expect(screen.getByTestId('menu-item-Rename')).not.toHaveAttribute('data-destructive');
  });
});

describe('one hover colour for all of them', () => {
  it('turns a destructive button, and a destructive menu row’s icon, the danger colour', () => {
    for (const selector of [
      ":where(body:not([data-window-blurred])) button[data-destructive='true']:hover:not(:disabled)",
      ":where(body:not([data-window-blurred])) .context-menu__item[data-destructive='true']:not([aria-disabled='true']):hover .context-menu__icon",
      ".context-menu__item[data-destructive='true']:not([aria-disabled='true']):focus-visible .context-menu__icon",
    ]) {
      expect(bodiesNaming(THEME, selector).join('\n'), selector).toMatch(/color:\s*var\(--throng-colour-danger\) !important/);
    }
  });

  it('leaves no control its own danger hover beside the shared one', () => {
    expect(THEME).not.toMatch(/subworkspace-item__delete:hover/);
    expect(EXPLORER).not.toMatch(/explorer-toolbar__btn--danger/);
  });
});
