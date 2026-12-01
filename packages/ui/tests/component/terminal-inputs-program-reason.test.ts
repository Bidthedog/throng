/**
 * 082 FR-014z — the Terminal form lists a shell whose program cannot start like any other, selectable, and shows no
 * inline notice about it: the one notice is raised when the shell is chosen (see `program-notice-cog.test.ts`).
 *
 * Layer: component — the rendered form inputs over a stand-in bridge.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TerminalInputs } from '../../src/renderer/panel-type/terminal-inputs.js';

afterEach(() => {
  cleanup();
  delete (window as unknown as { throng?: unknown }).throng;
});

const flavours = [
  { value: 'cmd', label: 'Command Prompt', defaultShellArguments: '' },
  { value: 'pwsh', label: 'PowerShell', defaultShellArguments: '' },
];

describe('the Terminal form over a shell that cannot start', () => {
  it('keeps its option selectable and draws no inline notice', async () => {
    (window as unknown as { throng: unknown }).throng = {
      externalPrograms: {
        state: async () => ({
          unconfirmed: [],
          all: [],
          problems: [],
          showsAtStartup: false,
          unavailable: [{ id: 'shell:pwsh', kind: 'notSet', purpose: 'Runs PowerShell terminals.', withoutIt: 'PowerShell terminals cannot start.' }],
        }),
        onChanged: () => () => undefined,
      },
    };
    const { container } = render(createElement(TerminalInputs, { values: { flavourId: 'pwsh' }, flavours, elevated: false, onChange: () => {} }));
    await new Promise((r) => setTimeout(r, 20));
    expect((screen.getByText('PowerShell') as HTMLOptionElement).disabled).toBe(false);
    expect((screen.getByText('Command Prompt') as HTMLOptionElement).disabled).toBe(false);
    expect(screen.queryByTestId('terminal-flavour-program-reason')).toBeNull();
    expect(container.querySelector('.program-reason-card, [role="note"], [role="alert"]')).toBeNull();
  });

  it('draws no inline notice when no shell was detected either', () => {
    const { container } = render(createElement(TerminalInputs, { values: {}, flavours: [], elevated: false, onChange: () => {} }));
    expect(screen.getByTestId('terminal-no-flavours')).toBeTruthy();
    expect(container.querySelector('.program-reason-card, [role="note"], [data-testid="terminal-no-flavours-reason"]')).toBeNull();
  });
});
