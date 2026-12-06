/**
 * 025 — the Terminal panel type's own form controls, and what decides whether one of them is
 * OFFERED at all.
 *
 * MIGRATED FROM (034 FR-045):
 *   • `terminal-startup-command.e2e.ts` — "the form offers Shell Arguments, Startup Command and
 *     the memory checkbox (FR-001/FR-002/FR-015)"
 *   • `terminal-directory-memory.e2e.ts` — "with shell integration OFF, PowerShell cannot offer
 *     'Reopen in the last directory'"
 *
 * NEITHER OF THOSE EVER STARTED A SHELL. Both launched a real Electron app, created a project,
 * opened the panel type form and then asked the DOM which controls existed and what state they
 * were in — and the second seeded a `THRONG_CONFIG_ROOT` before launching, so it could not even
 * share an app with its neighbours and paid a whole launch of its own. That is `TerminalInputs`
 * deciding what to render from the flavour list it was handed, which is precisely what a DOM can
 * see and an Electron window adds nothing to.
 *
 * ══ THE CHAIN, AND THE ONE HOP THIS DOES NOT COVER ══
 *
 * The directory-memory E2E's claim ran end to end: `terminals.shellIntegration: false` in
 * settings.json → the PowerShell entry's `reportsDirectory` → the IPC payload → `useFlavours` →
 * a disabled checkbox. It is split three ways rather than moved whole, because a partial
 * replacement is not a replacement (FR-047):
 *
 *   1. settings → flavour — `packages/core/tests/unit/terminal-flavour-reports-directory.test.ts`
 *      proves `mergeFlavours` carries `settings.shellIntegration` onto every flavour's
 *      `reportsDirectory`, for built-ins and user entries alike.
 *   2. IPC payload → rendered control — THIS FILE. The tests drive the REAL `useFlavours` hook
 *      over a fake preload bridge rather than handing `TerminalInputs` a hand-built option list,
 *      so the mapping at `use-flavours.ts:25` (`reportsDirectory: f.reportsDirectory !== false`)
 *      is under test rather than stubbed past. Delete that line and every flavour claims it can
 *      report, and tests 3 and 4 below go red.
 *   3. `ipcMain.handle('throng:terminal:listFlavours', () => shellDetectionService.listFlavours())`
 *      — `main.ts:1290` — is NOT covered here. It is a one-line delegation with no logic in it.
 *      Named anyway, because an unstated gap is the thing FR-046a exists to stop.
 *
 * ══ ANTI-VACUITY CONTROL ══
 *
 * Make `stubBridge` resolve `[]` instead of `FLAVOURS` (or drop the `terminal` key from the object
 * it sets on `window`). `renderForm` awaits `findByTestId('terminal-flavour')`, and that select
 * only exists once a NON-EMPTY list has loaded — `TerminalInputs` renders `terminal-no-flavours`
 * instead when the list is empty. ALL 4 tests in this file then fail in `renderForm`, before a
 * single assertion of their own runs. None of them can pass against a form that never received
 * its flavours.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultLayout, DEFAULT_APP_SETTINGS, type PanelTypeValues } from '@throng/core';
import { TerminalInputs } from '../../src/renderer/panel-type/terminal-inputs.js';
import { useFlavours } from '../../src/renderer/panel-type/use-flavours.js';
import { PanelTypeForm } from '../../src/renderer/panel-type/panel-type-form.js';
import { clearDraft } from '../../src/renderer/panel-type/panel-draft-store.js';
import type { ThrongBridge } from '../../src/renderer/state/bridge.js';
import { ProjectsClient } from '../../src/renderer/state/projects-client.js';
import { WorkspaceClient } from '../../src/renderer/state/workspace-client.js';
import { SubWorkspacesClient } from '../../src/renderer/state/subworkspaces-client.js';
import { DocumentClient } from '../../src/renderer/state/document-client.js';
import { FileOpUndoClient } from '../../src/renderer/state/fileop-undo-client.js';
import { PanelNameClient } from '../../src/renderer/state/panel-name-client.js';
import { ServicesProvider } from '../../src/renderer/composition-root.js';
import { WorkspaceProvider } from '../../src/renderer/state/workspace-store.js';
import { ProjectsProvider } from '../../src/renderer/state/projects-store.js';
import { NotificationProvider } from '../../src/renderer/common/notification.js';
import { ConfigProvider } from '../../src/renderer/config/config-store.js';

/**
 * What `terminal.listFlavours` returns with `terminals.shellIntegration` OFF — the exact condition
 * the migrated E2E seeded a config root to produce.
 *
 * `cmd` moves its real working directory, so an outside observer can read it and it reports
 * whatever the setting says. `windows-powershell` cannot be observed at all: `Set-Location` never
 * moves the process working directory, so with integration off it can never report. That
 * asymmetry is the whole point of the control being conditional, and it is why BOTH flavours are
 * present here rather than only the interesting one.
 */
const FLAVOURS = [
  {
    id: 'cmd',
    label: 'Command Prompt',
    file: 'C:\\Windows\\System32\\cmd.exe',
    args: [],
    source: 'builtin' as const,
    defaultShellArguments: '/K',
    reportsDirectory: true,
  },
  {
    id: 'windows-powershell',
    label: 'Windows PowerShell',
    file: 'C:\\pwsh5\\powershell.exe',
    args: [],
    source: 'builtin' as const,
    defaultShellArguments: '-NoLogo',
    reportsDirectory: false,
  },
];

/**
 * The preload bridge, as a plain object on `window` — the idiom `file-tree.test.ts` uses.
 *
 * `useFlavours` reaches everything through optional chaining, so only the members it actually
 * calls need to exist. `config.onChange` returns an unsubscribe so the hook's cleanup has
 * something to call.
 */
function stubBridge(list: typeof FLAVOURS = FLAVOURS): void {
  Reflect.set(window, 'throng', {
    terminal: { listFlavours: () => Promise.resolve(list) },
    config: { onChange: () => () => {} },
  });
}

afterEach(() => {
  Reflect.deleteProperty(window, 'throng');
});

/**
 * The form's Terminal inputs, fed by the real hook and backed by a parent that holds the values.
 *
 * The stateful host is not decoration: `TerminalInputs` is CONTROLLED — every value comes from
 * props — so `selectFlavour` calling `onChange` changes nothing on screen unless something owns
 * the state and re-renders. Test 4 switches flavour through the real `<select>`, which is the
 * gesture the E2E performed, and without a host it would assert against a form frozen on `cmd`.
 */
async function renderForm(initial: PanelTypeValues = {}): Promise<{ user: ReturnType<typeof userEvent.setup> }> {
  const user = userEvent.setup({ delay: null });
  function Host() {
    const [values, setValues] = useState<PanelTypeValues>(initial);
    const flavours = useFlavours();
    return createElement(TerminalInputs, {
      values,
      flavours,
      elevated: false,
      onChange: setValues,
    });
  }
  render(createElement(Host));
  // The hook resolves asynchronously. Waiting for the populated select is also the anti-vacuity
  // gate described in the header — nothing below runs against an unloaded form.
  await screen.findByTestId('terminal-flavour');
  return { user };
}

const control = (id: string): HTMLInputElement => screen.getByTestId(id) as HTMLInputElement;

/** The flavour ids the dropdown is currently offering, in order. */
const flavourIds = (): string[] =>
  [...screen.getByTestId('terminal-flavour').querySelectorAll('option')].map(
    (o) => (o as HTMLOptionElement).value,
  );


describe('the Terminal type form offers its three configuration controls (025 FR-001/FR-002)', () => {
  it('shows Shell Arguments and Startup Command as two DISTINCT fields', async () => {
    stubBridge();
    await renderForm();

    const args = control('terminal-shell-arguments');
    const command = control('terminal-startup-command');
    expect(args).toBeVisible();
    expect(command).toBeVisible();
    // FR-002 renamed the first from "Startup Params" precisely because the two shared a word and
    // were confused for one another. Asserting they are two elements is the weak half of that;
    // asserting their descriptions say different things is the half that carries the requirement.
    expect(args).not.toBe(command);
    expect(args.title).toMatch(/passed to the shell/i);
    expect(command.title).toMatch(/the shell runs/i);
  });

  /*
   * 039 (#223) — THIS TEST ASSERTED THE OPPOSITE OF THE REQUIREMENT IT CITED.
   *
   * It was titled 'ships "Remember the last running command" ON (FR-015)'. 025 FR-015 says the
   * control is opt-in and "MUST default to off". The test was correct about the CODE and wrong
   * about the SPEC, and its name pointed at the requirement it contradicted — which is how a
   * two-release drift stayed invisible to everyone reading the suite for reassurance. It is the
   * clearest single artefact of the problem #307 tracks, and it is preserved here in the
   * correction rather than quietly deleted.
   *
   * What is asserted now: a FRESH panel does not remember, and a panel whose user (or preference)
   * turned it on does. The values are explicit in both cases because the descriptor's `defaults()`
   * always supplies them — this form is never handed a bare `{}` in production.
   */
  it('ships "Remember the last running command" OFF (025 FR-015, restored by 039)', async () => {
    stubBridge();
    await renderForm({ rememberCommand: 'false' });

    expect(control('terminal-remember-command')).not.toBeChecked();
  });

  /*
   * 068 FR-051 / FR-052 — the description says what is remembered for a Claude Code session: a resume of
   * THAT session (not the bare `claude` command), and nothing about restoring what the session showed.
   */
  it('says a running Claude Code session is remembered as a resume of that session (FR-051, FR-052)', async () => {
    stubBridge();
    await renderForm({ rememberCommand: 'false' });

    const title = control('terminal-remember-command').closest('label')?.getAttribute('title') ?? '';
    expect(title).toMatch(/Claude Code session/);
    expect(title).toMatch(/resume of that session/);
    // It promises nothing about the view inside the session, in either direction.
    expect(title).not.toMatch(/restor|screen|conversation|scrollback|view/i);
  });

  it('shows it ticked when the preference or the panel says so', async () => {
    stubBridge();
    await renderForm({ rememberCommand: 'true' });

    expect(control('terminal-remember-command')).toBeChecked();
  });

  /*
   * 076 FR-020 — Terminal notifications is the third per-panel setting on the form, after the two memory
   * flags, and edits the same value the status-bar toggle flips. Its seed (memory, else the preference) is the
   * descriptor's, asserted in `panel-type-descriptor.test.ts`; this asserts the control shows and writes it.
   */
  it('offers "Terminal notifications", showing the value it is handed and writing it back', async () => {
    stubBridge();
    const { user } = await renderForm({ notifications: 'true' });

    const notifications = control('terminal-notifications');
    expect(notifications).toBeChecked();
    expect(notifications.closest('label')?.textContent).toBe('Terminal notifications');
    await user.click(notifications);
    expect(notifications).not.toBeChecked();
  });

  /*
   * 039 FR-008 — the elevation gate is NOT a preference.
   *
   * `terminals.defaultRunAsAdmin` seeds the checkbox, and #223 is explicit that a seed of "on"
   * must never force, imply or appear to grant elevation. `elevated: false` is the unelevated
   * daemon, and the control must stay disabled regardless of what the value says.
   */
  /*
   * ══ THIS TEST USED TO STOP AT `toBeDisabled()`, AND THAT IS THE LESSON ══
   *
   * It asserted that the control was disabled and never asserted WHAT IT HELD. So it passed for
   * the whole life of the defect it was written to prevent: with `runAsAdmin: 'true'` and an
   * unelevated daemon the checkbox rendered `checked="" disabled=""` — ticked and untickable at
   * once — and this test read that as success, because "disabled" was true and "disabled" was all
   * it looked at.
   *
   * A test that checks a control's ENABLEMENT while never checking its VALUE is the same family as
   * the impossible fixtures found on this branch: correct about what it observed, silent about
   * what mattered. The `not.toBeChecked()` line below is the whole difference, and it is worth more
   * than the one above it.
   *
   * (039 FR-008a, display half. The sibling directory control four tests down has asserted both
   * halves since it was written — "Leaving it checked while disabled would be the same lie in a
   * quieter voice" — so the pattern to copy was already in this file.)
   */
  it('leaves "Run as administrator" DISABLED and UNTICKED when unelevated (039 FR-008a)', async () => {
    stubBridge();
    await renderForm({ runAsAdmin: 'true' });

    expect(control('terminal-admin')).toBeDisabled();
    expect(control('terminal-admin')).not.toBeChecked();
    expect(control('terminal-admin').closest('label')?.title).toMatch(/Relaunch throng as administrator/i);
  });
});

describe('"Reopen in the last directory" is offered only by a shell that can report it', () => {
  it('a shell that cannot report gets a DISABLED control, unchecked, saying why — where cmd gets an ENABLED, checked one', async () => {
    stubBridge();
    const { user } = await renderForm({ flavourId: 'cmd' });
    expect(control('terminal-remember-directory'), 'a shell whose directory can be read').toBeEnabled();
    expect(control('terminal-remember-directory')).toBeChecked();

    // Switch through the real select, as the E2E did — this is what proves the control follows the
    // CHOSEN flavour rather than merely rendering from a fixed prop.
    await user.selectOptions(screen.getByTestId('terminal-flavour'), 'windows-powershell');

    const remember = control('terminal-remember-directory');
    /*
     * Disabled, not hidden, and NOT checked.
     *
     * Offering it enabled would be a lie — the checkbox would look live and silently do nothing,
     * because the shell never reports a directory for anything to remember. Leaving it checked
     * while disabled would be the same lie in a quieter voice.
     */
    expect(remember).toBeDisabled();
    expect(remember).not.toBeChecked();
    // And the reason is on the control itself rather than somewhere the user has to go looking:
    // one condition, one notice, with the remedy named.
    expect(remember.closest('label')?.title).toMatch(/Shell integration/i);
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * The dropdown, and what a flavour brings with it
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * MIGRATED FROM `terminal-flavours.e2e.ts` (035 T056) — two declarations:
 *
 *   `:94`  the Flavour dropdown is populated from the machine and Shell Arguments follows the
 *          flavour
 *   `:121` a user-defined flavour added to settings.json appears in the dropdown (hot-reload,
 *          FR-010a)
 *
 * ══ THE REAL-MACHINE HALF IS ALREADY PROVEN, AT CONTRACT ══
 *
 * `:94` asserted that `cmd` is among the options because Command Prompt is always present on
 * Windows. That is a claim about the HOST, and it belongs to the detector:
 * `platform-windows/tests/contract/windows-shell-detection.contract.test.ts:22` — "detects Command
 * Prompt, which is always present on Windows" — with `:15` adding that nothing is listed whose
 * executable does not exist. Launching an app to re-observe it through a `<select>` proved nothing
 * the contract had not.
 *
 * What it also asserted, and nothing else did, is what the FORM does with the list: that choosing a
 * flavour fills Shell Arguments with that flavour's default, and that choosing a DIFFERENT one
 * fills it again (FR-011/FR-012). The second is the half that matters — a form that filled the
 * field once at mount would satisfy a single selection perfectly, and would hand PowerShell cmd's
 * `/K`.
 *
 * ══ AND THE HOT-RELOAD IS ONE LINE OF THE HOOK ══
 *
 * `use-flavours.ts:31` re-fetches on `config.onChange`, which is the whole of FR-010a from the
 * renderer's side. The E2E wrote `settings.json` atomically and waited for the watcher — and its
 * own comment explains at length why the write had to be atomic, which is a fact about the WATCHER
 * rather than about the dropdown. That path is `integration/config-store.integration.test.ts` and
 * `integration/prefs-external-change.test.ts`; what was untested is that the dropdown listens at all.
 */
describe('choosing a flavour brings its defaults with it (FR-011/FR-012, migrated from terminal-flavours.e2e.ts:94)', () => {
  it('fills Shell Arguments with the chosen flavour’s default, and fills it AGAIN when the flavour changes — not once at mount', async () => {
    stubBridge();
    const { user } = await renderForm();
    await user.selectOptions(screen.getByTestId('terminal-flavour'), 'cmd');
    expect(control('terminal-shell-arguments').value).toBe('/K');

    await user.selectOptions(screen.getByTestId('terminal-flavour'), 'windows-powershell');

    expect(control('terminal-shell-arguments').value).toBe('-NoLogo');
  });

  it('offers every flavour it was given, by id', async () => {
    // The list itself. What is IN it on a real machine is the detector's claim
    // (`windows-shell-detection.contract.test.ts:22`); that the form draws all of it is this one's.
    stubBridge();
    await renderForm();

    expect(flavourIds()).toEqual(['cmd', 'windows-powershell']);
  });
});

describe('a flavour added to settings appears without a restart (FR-010a, migrated from terminal-flavours.e2e.ts:121)', () => {
  /** The bridge, with a config channel the test can broadcast on — as main does after a reload. */
  function stubHotReloadBridge(): { push: () => void } {
    let list: typeof FLAVOURS = [...FLAVOURS];
    const listeners: (() => void)[] = [];
    Reflect.set(window, 'throng', {
      terminal: { listFlavours: () => Promise.resolve(list) },
      config: {
        onChange: (fn: () => void) => {
          listeners.push(fn);
          return () => {};
        },
      },
    });
    return {
      push: () => {
        list = [
          ...FLAVOURS,
          {
            id: 'my-wsl',
            label: 'WSL: Ubuntu',
            file: 'C:\\Windows\\System32\\wsl.exe',
            args: ['-d', 'Ubuntu'],
            source: 'builtin' as const,
            defaultShellArguments: '--cd ~',
            reportsDirectory: false,
          },
        ];
        for (const fn of [...listeners]) fn();
      },
    };
  }

  it('is absent until the config changes, and present afterwards', async () => {
    const bridge = stubHotReloadBridge();
    await renderForm();
    expect(flavourIds(), 'not there until the user adds it').not.toContain('my-wsl');

    act(() => bridge.push());

    await waitFor(() => expect(flavourIds()).toContain('my-wsl'));
  });

  it('brings its own default Shell Arguments with it', async () => {
    // A hot-reloaded flavour is a flavour, not a label: choosing it must behave like any other.
    const bridge = stubHotReloadBridge();
    const { user } = await renderForm();
    act(() => bridge.push());
    await waitFor(() => expect(flavourIds()).toContain('my-wsl'));

    await user.selectOptions(screen.getByTestId('terminal-flavour'), 'my-wsl');

    expect(control('terminal-shell-arguments').value).toBe('--cd ~');
  });

  it('keeps the flavours it already had', async () => {
    // A re-fetch REPLACES the list, so "the new one appears" and "the old ones survive" are two
    // claims. A hook that set the state to just the delta would satisfy the first.
    const bridge = stubHotReloadBridge();
    await renderForm();

    act(() => bridge.push());

    await waitFor(() => expect(flavourIds()).toEqual(['cmd', 'windows-powershell', 'my-wsl']));
  });
});

/* ────────────────────────────────────────────────────────────────────────── *
 * The whole form: Confirm's gate and Clear
 * ────────────────────────────────────────────────────────────────────────── */

/**
 * MOVED DOWN FROM `panel-type-form.e2e.ts` (the first test's form-state steps): "no type selected yet ->
 * Confirm is blocked (FR-005)", "selecting Terminal reveals its inputs and enables Confirm (FR-003)" and
 * "Clear returns to the initial empty state (FR-004)". None of them needed a shell; the E2E keeps the
 * Confirm that LAUNCHES one, the header's type icon and the revert on exit.
 *
 * Mounted the way `terminal-admin-default-gate.test.ts` mounts it: the real `PanelTypeForm` over the real
 * providers and a fake daemon, so Confirm's `disabled` and Clear's `onClick` are the shipped ones.
 */
const FORM_PANEL = 'p-form';

function mountForm(
  opts: { formerKind?: string; formerProviderId?: string; projectRoot?: string | null } = {},
): { user: ReturnType<typeof userEvent.setup>; notifyTyped: ReturnType<typeof vi.fn> } {
  const notifyTyped = vi.fn();
  Reflect.set(window, 'throng', {
    terminal: {
      listFlavours: () => Promise.resolve(FLAVOURS),
      capabilities: () => Promise.resolve({ elevated: false }),
    },
    config: { get: () => Promise.resolve({ settings: DEFAULT_APP_SETTINGS }), onChange: () => () => {} },
    panel: { notifyTyped },
  });
  const layout = createDefaultLayout('proj-form', { tab: 't1', panel: FORM_PANEL });
  const bridge: ThrongBridge = {
    invoke<T>(method: string): Promise<T> {
      switch (method) {
        case 'workspace.load':
          return Promise.resolve({ layout, restored: true } as T);
        case 'workspace.save':
          return Promise.resolve({ ok: true } as T);
        case 'workspace.loadSubWorkspaces':
        case 'subworkspace.list':
          return Promise.resolve({ subWorkspaces: [] } as T);
        case 'projects.list':
          return Promise.resolve({ projects: [] } as T);
        case 'projects.categories.list':
          return Promise.resolve({ categories: [] } as T);
        default:
          return Promise.reject(new Error(`unexpected RPC from the panel type form: ${method}`));
      }
    },
  };
  const services = {
    projects: new ProjectsClient(bridge),
    workspace: new WorkspaceClient(bridge),
    subWorkspaces: new SubWorkspacesClient(bridge),
    documents: new DocumentClient(bridge),
    fileOpUndo: new FileOpUndoClient(bridge),
    panelNames: new PanelNameClient(bridge),
  };
  const user = userEvent.setup({ delay: null });
  render(
    createElement(
      ServicesProvider,
      { services },
      createElement(
        ConfigProvider,
        null,
        createElement(
          ProjectsProvider,
          { client: services.projects },
          createElement(
            WorkspaceProvider,
            { client: services.workspace, activeProjectId: 'proj-form' },
            createElement(
              NotificationProvider,
              null,
              createElement(PanelTypeForm, { panelId: FORM_PANEL, projectRoot: 'C:/proj', ...opts }),
            ),
          ),
        ),
      ),
    ),
  );
  return { user, notifyTyped };
}

describe('Confirm is gated by a chosen type, and Clear returns the form to empty (FR-003/FR-004/FR-005)', () => {
  afterEach(() => clearDraft(FORM_PANEL));

  // There is no "choose a type": a fresh form starts on Terminal, and Clear returns it to Terminal's defaults.
  it('starts on Terminal with its inputs, offers no empty choice, and Clear resets it to Terminal', async () => {
    const { user } = mountForm();
    const select = (await screen.findByTestId(`panel-type-select-${FORM_PANEL}`)) as HTMLSelectElement;
    expect(select.value).toBe('terminal');
    expect([...select.options].map((o) => o.value)).not.toContain('');
    expect(await screen.findByTestId('terminal-flavour')).toBeVisible();
    await waitFor(() => expect(screen.getByTestId(`panel-type-confirm-${FORM_PANEL}`)).toBeEnabled());

    await user.selectOptions(select, 'editor');
    expect(screen.queryByTestId('terminal-flavour')).toBeNull();
    await user.click(screen.getByTestId(`panel-type-clear-${FORM_PANEL}`));

    expect(select.value).toBe('terminal');
    expect(await screen.findByTestId('terminal-flavour')).toBeVisible();
  });

  // The list offers Find in Files and an empty preview per enabled provider, for a panel that belongs to a project.
  it('offers Find in Files and a preview per provider, and a preview confirms as that provider’s empty preview', async () => {
    const { user, notifyTyped } = mountForm();
    const select = (await screen.findByTestId(`panel-type-select-${FORM_PANEL}`)) as HTMLSelectElement;
    const values = [...select.options].map((o) => o.value);
    expect(values.slice(0, 3)).toEqual(['terminal', 'editor', 'findInFiles']);
    expect(values).toContain('preview:markdown');
    expect(values).toContain('preview:spreadsheet');
    expect([...select.options].find((o) => o.value === 'preview:csv')?.textContent).toBe('CSV Preview');

    await user.selectOptions(select, 'preview:markdown');
    expect(screen.getByTestId('preview-inputs-hint')).toHaveTextContent('Markdown Preview');
    await waitFor(() => expect(screen.getByTestId(`panel-type-confirm-${FORM_PANEL}`)).toBeEnabled());
    await user.click(screen.getByTestId(`panel-type-confirm-${FORM_PANEL}`));
    expect(notifyTyped).toHaveBeenCalledWith(FORM_PANEL, 'preview', { providerId: 'markdown' });
  });

  it('a panel with no project root is offered neither Find in Files nor a preview', async () => {
    mountForm({ projectRoot: null });
    const select = (await screen.findByTestId(`panel-type-select-${FORM_PANEL}`)) as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['terminal', 'editor']);
  });

  it('a panel back from a preview starts on that provider’s preview', async () => {
    mountForm({ formerKind: 'preview', formerProviderId: 'csv' });
    const select = (await screen.findByTestId(`panel-type-select-${FORM_PANEL}`)) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('preview:csv'));
  });

  // Enter in a text box or on a checkbox moves to the next control, so the form fills in top to bottom.
  it('Enter in Shell arguments, Startup command or a checkbox moves to the next control', async () => {
    const { user } = mountForm();
    const args = await screen.findByTestId('terminal-shell-arguments');
    await waitFor(() => expect(screen.getByTestId(`panel-type-confirm-${FORM_PANEL}`)).toBeEnabled());
    args.focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByTestId('terminal-startup-command'));
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByTestId('terminal-remember-command'));
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByTestId('terminal-remember-directory'));
    expect(screen.getByTestId('terminal-remember-directory')).toBeInTheDocument();
  });

  /*
   * Maintainer report 2026-11-22 — close a terminal and the panel returns to this form with Terminal already
   * chosen (002 FR-016a), but Confirm stays greyed until the type is changed away and back. The form is
   * filled the moment it mounts, before the shell list has arrived, so the flavour it picks is none.
   */
  it('a form that returns with Terminal chosen can be confirmed once the shells have loaded', async () => {
    mountForm({ formerKind: 'terminal' });
    const select = (await screen.findByTestId(`panel-type-select-${FORM_PANEL}`)) as HTMLSelectElement;
    expect(select.value).toBe('terminal');
    await waitFor(() => expect(screen.getByTestId(`panel-type-confirm-${FORM_PANEL}`)).toBeEnabled());
    expect((screen.getByTestId('terminal-flavour') as HTMLSelectElement).value).toBe(FLAVOURS[0]?.id);
  });
});
