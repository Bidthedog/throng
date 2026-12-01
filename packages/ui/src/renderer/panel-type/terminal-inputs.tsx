import type { ReactElement } from 'react';
import { helpUrl, hostTraits } from '@throng/core';
import { HelpLink } from '../common/help-link.js';
import { effectiveHelpBase } from '../help/help-opener.js';
import type { FlavourOption, PanelTypeValues } from '@throng/core';
import { HistoryInput } from './history-input.js';
import { useFormHistory } from './use-form-history.js';

/**
 * The Terminal panel type's inputs (005 / US2 config half): a **Flavour** dropdown
 * and a **Shell Arguments** free-text field (FR-010/011). Selecting a flavour
 * repopulates Shell Arguments with that flavour's default (FR-012). The flavour
 * list is supplied by the form (stub in Phase A, machine-detected in Phase B).
 */
export function TerminalInputs({
  values,
  flavours,
  elevated,
  onChange,
}: {
  values: PanelTypeValues;
  flavours: readonly FlavourOption[];
  /** Whether the terminal-hosting daemon is elevated — gates "run as admin" (FR-025a). */
  elevated: boolean;
  onChange: (next: PanelTypeValues) => void;
}): ReactElement {
  // 067 FR-061 — what this terminal type has been given before, per field.
  const history = useFormHistory(values.flavourId);
  const selectFlavour = (value: string): void => {
    const flavour = flavours.find((f) => f.value === value);
    onChange({ ...values, flavourId: value, shellArguments: flavour?.defaultShellArguments ?? '' });
  };
  const runAsAdmin = values.runAsAdmin === 'true';
  /*
   * 039 FR-002. Absent means OFF for the command, which is 025 FR-015 ("opt-in … MUST default to
   * off") being honoured again. This read `!== 'false'` — absent means ON — which is the renderer's
   * copy of the same drift `panel-type.ts` carried.
   *
   * In practice the descriptor's `defaults()` always supplies an explicit value now, so this
   * fallback should never decide anything. It is written to agree with the shipped default anyway,
   * because a fallback that disagrees with it is exactly how the two got out of step before.
   */
  const rememberCommand = values.rememberCommand === 'true';
  // Absent means ON (025 FR-027b) — only an explicit 'false' turns it off. UNCHANGED by 039: a
  // remembered directory cannot execute anything, which is why it differs from the command above.
  const rememberDirectory = values.rememberDirectory !== 'false';
  // Some shells (PowerShell) cannot be observed from outside and only report their directory while
  // shell integration is on. Offering the control anyway would be a lie: it would look enabled and
  // do nothing. Disabled with a reason instead — the same treatment "Run as administrator" gets
  // when throng is not elevated.
  const canReportDirectory =
    flavours.find((f) => f.value === values.flavourId)?.reportsDirectory !== false;

  return (
    <div className="panel-type-form__inputs" data-testid="terminal-inputs">
      {/* 080 FR-017 — the form's flavour, shell and startup options are taught under Change how a terminal is set up. */}
      <div className="panel-type-form__help">
        <span>Terminal settings</span>
        <HelpLink
          url={helpUrl({ page: 'terminals', anchor: 'change-how-a-terminal-is-set-up' }, { base: effectiveHelpBase() })}
          label="Terminal settings"
          testId="help-link-terminal-form"
          className="icon-button panel-type-form__help-link"
        />
      </div>
      <label className="panel-type-form__field">
        <span>Flavour</span>
        {flavours.length === 0 ? (
          <span className="panel-type-form__empty" data-testid="terminal-no-flavours">
            No shells detected on this machine
          </span>
        ) : (
          <select
            data-testid="terminal-flavour"
            value={values.flavourId ?? ''}
            onChange={(e) => selectFlavour(e.target.value)}
          >
            {/* 082 FR-014z: every shell stays selectable; the form shows no notice, and the start raises the one app notice
                for a shell that cannot start (the panel's start-refusal notice). */}
            {flavours.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        )}
      </label>
      {/* 025 FR-002: renamed from "Startup Params". The two fields below configure genuinely
          different things — arguments handed TO the shell, versus a command the shell RUNS — and
          sharing the word "Startup" is what made them confusable. */}
      <label className="panel-type-form__field">
        <span>Shell Arguments</span>
        <HistoryInput
          testId="terminal-shell-arguments"
          title={`Arguments passed to the shell itself, e.g. ${hostTraits().os === 'windows' ? '-NoLogo' : '--login'}`}
          value={values.shellArguments ?? ''}
          onChange={(next) => onChange({ ...values, shellArguments: next })}
          history={history.shellArguments}
          clearTitle="Clear remembered shell arguments"
          onClear={() => history.clearField('shellArguments')}
          onRemove={(value) => history.removeValue('shellArguments', value)}
        />
      </label>
      <label className="panel-type-form__field">
        <span>Startup Command</span>
        <HistoryInput
          testId="terminal-startup-command"
          placeholder="e.g. npm run dev"
          title="A command the shell runs when this terminal starts. The shell stays open afterwards."
          value={values.startupCommand ?? ''}
          onChange={(next) => onChange({ ...values, startupCommand: next })}
          history={history.startupCommand}
          clearTitle="Clear remembered startup commands"
          onClear={() => history.clearField('startupCommand')}
          onRemove={(value) => history.removeValue('startupCommand', value)}
        />
      </label>
      <label
        className="panel-type-form__check"
        title="When the terminal ends with a command still running, save that command as this panel's Startup Command. A running Claude Code session is remembered as a resume of that session."
      >
        <input
          type="checkbox"
          data-testid="terminal-remember-command"
          checked={rememberCommand}
          onChange={(e) =>
            onChange({ ...values, rememberCommand: e.target.checked ? 'true' : 'false' })
          }
        />
        <span>Remember the last running command</span>
      </label>
      <label
        className="panel-type-form__check"
        title={
          canReportDirectory
            ? 'Reopen this terminal in the directory it was last working in, instead of the project root'
            : 'This shell only reports its working directory when Shell integration is on — enable it in Settings › Terminal'
        }
      >
        <input
          type="checkbox"
          data-testid="terminal-remember-directory"
          checked={rememberDirectory && canReportDirectory}
          disabled={!canReportDirectory}
          onChange={(e) =>
            onChange({ ...values, rememberDirectory: e.target.checked ? 'true' : 'false' })
          }
        />
        <span>Reopen in the last directory</span>
      </label>
      {/* 076 FR-020 — the third per-panel setting; the status-bar toggle and the content menu flip the same value. */}
      <label
        className="panel-type-form__check"
        title="Let this terminal raise attention marks, pop-ups and desktop notifications. Untick it to silence them; the terminal's own exit is still shown in the panel."
      >
        <input
          type="checkbox"
          data-testid="terminal-notifications"
          checked={values.notifications === 'true'}
          onChange={(e) =>
            onChange({ ...values, notifications: e.target.checked ? 'true' : 'false' })
          }
        />
        <span>Terminal notifications</span>
      </label>
      {/* 062 FR-008: elevation is a Windows concept; on Linux, sudo inside the terminal is the route. */}
      {hostTraits().os === 'windows' && (
        <label
          className="panel-type-form__check"
          title={
            elevated
              ? 'Run this terminal elevated ("as administrator")'
              : 'Relaunch throng as administrator to enable admin terminals'
          }
        >
          <input
            type="checkbox"
            data-testid="terminal-admin"
            /*
             * 039 FR-008a, display half — and the same treatment "Reopen in the last directory"
             * gets twenty lines above, for the same reason its comment gives: a control left
             * TICKED while disabled is a lie in a quieter voice. It told the user this terminal
             * would be elevated and offered them no way to say otherwise.
             *
             * This is display only. The value in `values` is untouched, so nothing is written back
             * over a Panel's stored `runAsAdmin` (FR-006, and FR-008a's no-rewrite rule) — the
             * checkbox is disabled, so its `onChange` cannot fire either.
             */
            checked={runAsAdmin && elevated}
            disabled={!elevated}
            onChange={(e) => onChange({ ...values, runAsAdmin: e.target.checked ? 'true' : 'false' })}
          />
          <span>Run as administrator</span>
        </label>
      )}
    </div>
  );
}
