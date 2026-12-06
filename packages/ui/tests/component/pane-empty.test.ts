/**
 * 083 FR-035 — every empty pane says what to do the same way: the message centred across and down the pane, closed by a
 * inline (?) to that pane's guide section. Layer: component for what each pane renders; the stylesheet is read for
 * the layout, jsdom applying none.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { PaneEmptyMessage } from '../../src/renderer/common/pane-empty.js';

const read = (rel: string): string =>
  readFileSync(resolve(__dirname, '../../src/renderer', rel), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');

describe('an empty pane’s message (083 FR-035)', () => {
  it('ends in an inline (?) to the guide section it names', () => {
    render(
      createElement(PaneEmptyMessage, {
        text: 'No projects created.',
        help: { page: 'projects', anchor: 'add-a-project' },
        helpLabel: 'Add a project',
        testId: 'x',
      }),
    );
    const help = screen.getByTestId('x-help');
    expect(help.closest('sup')).toBeNull();
    expect(help.parentElement?.className).toBe('pane-empty__help');
    expect(help.closest('p')?.textContent?.trim()).toBe('No projects created.');
    expect(help.getAttribute('data-help-link-url')).toMatch(/guide\/projects\/#add-a-project$/);
    expect(help.getAttribute('title')).toBe('Help: Add a project');
  });

  it.each([
    ['app.tsx', 'Open a project to see its workspace here.', "page: 'layout', anchor: 'understand-panes-tabs-and-panels'"],
    ['sidebar/projects-panel.tsx', 'No projects created. Choose “New project” above to start.', "page: 'projects', anchor: 'add-a-project'"],
    [
      'sidebar/subworkspaces-panel.tsx',
      'No sub-workspaces. Choose “New sub-workspace” or tear off a tab or panel from the main window to create one.',
      "page: 'sub-workspaces', anchor: 'create-and-name-a-sub-workspace'",
    ],
    ['panes/file-explorer-pane.tsx', 'Open a project to see its files here.', "page: 'files', anchor: 'browse-your-projects-files'"],
    ['notifications/notifications-panel.tsx', 'You have no notifications yet!', "page: 'notifications', anchor: 'read-and-act-on-notifications'"],
  ])('%s says its message, linked to its own section, in a pane-empty box', (file, text, section) => {
    const src = read(file);
    expect(src).toContain(`text="${text}"`);
    expect(src).toContain(`help={{ ${section} }}`);
    expect(src).toMatch(/className="[^"]*\bpane-empty\b/);
  });

  it('centres the message across and down the pane, and lets an empty list fill its pane', () => {
    const theme = read('theme.css');
    const at = theme.indexOf('.pane-empty {');
    expect(at).toBeGreaterThan(-1);
    const body = theme.slice(at, theme.indexOf('}', at));
    expect(body).toMatch(/align-items: center/);
    expect(body).toMatch(/justify-content: center/);
    expect(body).toMatch(/text-align: center/);
    expect(body).toMatch(/flex: 1 1 auto/);
    // Filled by flex alone: a 100% height ran past the pane's bottom by its header, into the panel below.
    expect(body).toMatch(/min-height: 0;/);
    expect(body).not.toMatch(/min-height: 100%/);
    // In the line, not raised over the one above it.
    const helpAt = theme.indexOf('.pane-empty__help {');
    const help = theme.slice(helpAt, theme.indexOf('}', helpAt));
    expect(help).toMatch(/vertical-align: middle/);
    expect(help).not.toMatch(/position: absolute|(?<![-\w])height: 0/);
    expect(theme).not.toMatch(/\.pane-empty__help > \.help-link/);
    expect(theme).toMatch(/\.project-list:has\(> \.pane-empty\),\s*\.subworkspace-list:has\(> \.pane-empty\) \{[^}]*flex: 1 1 auto/);
  });
});
