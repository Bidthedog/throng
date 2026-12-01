/**
 * Settings editor metadata (feature 007, FR-025a/026–029). One
 * {@link FieldDescriptor} per configurable leaf of {@link AppSettings}, grouped
 * into labelled sections, driving the generic Settings form. The completeness
 * test (`settings-metadata.test.ts`) asserts every leaf except the internal
 * `version` marker has exactly one descriptor (FR-047). Pure; zero OS/DOM.
 */
import { hostTraits, trashTerm } from '../platform/host-traits.js';
import {
  DEFAULT_APP_SETTINGS,
  EXPLORER_POPOVER_DELAY_MAX_MS,
  FIND_IN_FILES_GROUPINGS,
  FIND_IN_FILES_SHOW_RESULTS,
  FIND_IN_FILES_OPEN_TARGETS,
  FIND_IN_FILES_TRIGGERS,
  TERMINAL_RELOAD_MODES,
} from './app-settings.js';
import { LOG_LEVELS } from '../diagnostics/log-level.js';
import { CODE_PAGE_IDS } from '../workspace/model.js';
import { codePageName } from '../editor/text-fidelity.js';
import {
  DISPLAY_MODES,
  DISPLAY_MODE_LABELS,
  NOTICE_HOVER_DELAY_MAX_MS,
  NOTICE_HOVER_DELAY_MIN_MS,
  PANEL_LIMIT_MAX,
  PANEL_LIMIT_MIN,
  TOAST_WIDTH_MAX_PX,
  TOAST_WIDTH_MIN_PX,
  TOAST_DURATION_MAX_MS,
  TOAST_DURATION_MIN_MS,
} from '../notice/display-mode.js';
import { leavesOfDeclared, type FieldDescriptor, type MetadataRegistry } from './metadata.js';
// 044 — imports neither this module nor `app-settings.ts`, so no cycle (see its header).
import { previewSettingsDescriptors } from './preview-settings.js';
import { validateTitleTemplate } from '../terminal/title-template.js';
import { CAPTURE_INTERVAL_MS, minimumIntervalFor, resolveResourceMonitorSettings } from '../resources/settings-resolution.js';
import { SHIPPED_PREVIEW_PROVIDERS } from '../preview/providers/index.js';

/** Leaves that are internal bookkeeping, not user-configurable settings. */
export const SETTINGS_INTERNAL_KEYS: readonly string[] = [
  'version',
  // The folder last chosen for a project — machine bookkeeping that drives the
  // "Last Viewed" picker option (011), not a hand-tuned setting.
  'newProject.lastProjectFolder',
  // 025: a per-flavour argv template keyed by flavour id, withheld from the Settings UI: #67 exposed the
  // flavour tables (custom flavours, their shell arguments, the hidden built-ins) and left this one out of
  // its scope. Hidden here rather than left undescribed. Marking it internal is what keeps the
  // completeness rule (FR-047) satisfied: an internal leaf neither demands a descriptor nor may carry one.
  'terminals.commandRecipes',
  // 082 FR-014b2: the ids confirmed empty because nothing was found. Bookkeeping the External programs editor
  // maintains (a cleared row leaves the list), not a choice of its own.
  'externalPrograms.autoEmpty',
  'externalPrograms.denied',
];

/**
 * What this platform's Preferences draws: a control that means nothing here is hidden, not disabled (062), and a
 * setting another tab edits is drawn there, not here (077 FR-026).
 */
export function descriptorsForThisPlatform(all: readonly FieldDescriptor[]): readonly FieldDescriptor[] {
  return all.filter((d) => (d.onlyOn === undefined || d.onlyOn === hostTraits().os) && d.editedIn === undefined);
}

/**
 * The configurable settings leaves (every leaf minus the internal keys).
 *
 * A key a descriptor declares to be a `map` is ONE leaf, not one per entry (016, F5) — otherwise
 * `editor.indentByLanguage`, which ships non-empty, would demand a descriptor per language and
 * fail the completeness test outright.
 */
export function settingsLeaves(): string[] {
  return leavesOfDeclared(DEFAULT_APP_SETTINGS, SETTINGS_METADATA).filter(
    (k) => !SETTINGS_INTERNAL_KEYS.includes(k),
  );
}

const CONFIRM_VALUES = ['none', 'single', 'double'] as const;
const DRAG_MODIFIERS = ['ctrl', 'shift', 'alt'] as const;

function confirmDescriptor(key: string, label: string, description: string): FieldDescriptor {
  return { key, label, description, group: 'Confirmations', control: 'select', allowedValues: CONFIRM_VALUES };
}

/**
 * The descriptors one severity needs (030 US1, #224; 068 FR-021, FR-032).
 *
 * A type's Toast, Panel and OS switches share one row (057 FR-108, 068 FR-092), as three checkboxes
 * in any combination. There is no per-severity duration: one global toast duration
 * (`notifications.toastDurationMs`) governs every toast; its own description says what pauses it. Each type's
 * consequence of being silenced lives in the preferences reference (080 FR-013).
 */
function noticeDescriptors(
  severity: 'error' | 'warning' | 'info' | 'success' | 'attention',
  noun: string,
): FieldDescriptor[] {
  // 057 FR-108: the three settings of one type share a line in Preferences.
  const row = { id: `notifications.${severity}`, label: noun };
  /*
   * FR-008's consent, DECLARED — lifted out of `settings-tab.tsx`'s `SILENCEABLE_FAILURE_KEY` regular
   * expression by 043 T204, and made two-keyed by FR-092: clearing Toast or Panel silences the type
   * only when the other is already clear, so each asks only then.
   *
   * Only `error` and `warning`. `info` and `success` report things that already happened and worked,
   * so there is no failure to miss and a prompt on them would be nagging — which is why this is a
   * conditional rather than a property of the pair.
   */
  const asks = severity === 'error' || severity === 'warning';
  const silencedUnless = (other: 'toast' | 'panel'): Pick<FieldDescriptor, 'confirmWhen'> =>
    asks ? { confirmWhen: { is: false, alsoWhen: { key: `notifications.${severity}.${other}`, is: false } } } : {};
  return [
    {
      key: `notifications.${severity}.toast`,
      label: 'Toast',
      description: `Show ${noun.toLowerCase()} notices as a toast. Turn off both Toast and Panel and they appear nowhere.`,
      group: 'Notifications',
      row,
      control: 'toggle',
      ...silencedUnless('panel'),
    },
    {
      key: `notifications.${severity}.panel`,
      label: 'Panel',
      description: `Keep ${noun.toLowerCase()} notices in the Notifications panel until you dismiss them, with or without a toast.`,
      group: 'Notifications',
      row,
      control: 'toggle',
      ...silencedUnless('toast'),
    },
    {
      // 057 FR-110: independent of Toast and Panel — with both clear and this on, an OS notification alone.
      key: `notifications.${severity}.os`,
      label: 'OS Notify',
      get description() {
        // 068 FR-065 (constitution v6.5.0): the OS is named generically.
        return `Send ${noun.toLowerCase()} notices to the OS while throng is not focused, whatever Toast and Panel say.`;
      },
      group: 'Notifications',
      row,
      control: 'toggle',
      // Round 5: greyed out, its value kept, while the global switch is off.
      enabledWhen: { key: 'notifications.os', is: true },
    },
  ];
}

/*
 * 047 (research R3) — it seeds a Markdown document's fold state (`initialFold`), in the editor AND in a
 * fresh preview, which its description keeps saying. 054 FR-051 files it under Editor → Previews →
 * Markdown, with every other Markdown-only setting, and FR-054 keeps its key. It carries no
 * `enabledWhen`: Markdown previews being off must not disable a setting the editor also reads.
 */
const MARKDOWN_SECTIONS_OPEN: FieldDescriptor = {
  key: 'editor.markdownSectionsOpen',
  label: 'Markdown sections open',
  description:
    'How a Markdown document\'s heading sections start out, in the editor and a fresh preview.',
  group: 'Editor',
  control: 'select',
  allowedValues: ['expanded', 'collapsed'],
};

/**
 * The Resource Monitor (055, research R11). Ranges are the hard block (FR-004, FR-033a): the slider
 * offers nothing outside them and the bounds guard clamps a hand-edited value to them. Each step is 1,
 * at least 1% of every range.
 */
const RESOURCE_MONITOR_DESCRIPTORS: FieldDescriptor[] = [
  {
    key: 'resourceMonitor.captureIntervalMs',
    label: 'Capture interval',
    description:
      'How often throng measures its own CPU, memory, GPU and I/O.',
    group: 'Resource Monitor',
    control: 'slider',
    // 077 FR-001 — stored in ms, shown in seconds.
    storedUnit: 'ms',
    display: 's',
    min: CAPTURE_INTERVAL_MS.min,
    max: CAPTURE_INTERVAL_MS.max,
    step: CAPTURE_INTERVAL_MS.step,
    minFor: (settings) => minimumIntervalFor(settings.resourceMonitor.historyMs / 60_000) * 1000,
    note: (settings) => {
      const r = resolveResourceMonitorSettings(settings.resourceMonitor);
      return r.intervalRaised
        ? `Raised to ${r.intervalSeconds} s: the minimum for a ${r.historyMinutes}-minute history`
        : undefined;
    },
  },
  {
    key: 'resourceMonitor.historyMs',
    label: 'History window',
    description:
      'How much history the Resource Monitor keeps for each process while it is open.',
    group: 'Resource Monitor',
    control: 'slider',
    // 077 FR-001 — stored in ms, shown in minutes.
    storedUnit: 'ms',
    display: 'min',
    min: 60_000,
    max: 1_800_000,
    step: 60_000,
    hardMax: 1_800_000,
  },
  {
    key: 'resourceMonitor.cpuWarningPercent',
    label: 'CPU warning',
    description:
      'The share of the machine\'s CPU at which a figure turns the warning colour.',
    group: 'Resource Monitor',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in percent.
    storedUnit: 'percent',
    display: 'own',
    min: 1,
    max: 100,
    step: 1,
  },
  {
    key: 'resourceMonitor.cpuCriticalPercent',
    label: 'CPU critical',
    description: 'The share of the machine\'s CPU at which a figure turns the critical colour.',
    group: 'Resource Monitor',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in percent.
    storedUnit: 'percent',
    display: 'own',
    min: 1,
    max: 100,
    step: 1,
  },
  {
    key: 'resourceMonitor.memoryWarningPercent',
    label: 'Memory warning',
    description:
      'The share of installed memory at which a figure turns the warning colour.',
    group: 'Resource Monitor',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in percent.
    storedUnit: 'percent',
    display: 'own',
    min: 1,
    max: 100,
    step: 1,
  },
  {
    key: 'resourceMonitor.memoryCriticalPercent',
    label: 'Memory critical',
    description: 'The share of installed memory at which a figure turns the critical colour.',
    group: 'Resource Monitor',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in percent.
    storedUnit: 'percent',
    display: 'own',
    min: 1,
    max: 100,
    step: 1,
  },
  {
    key: 'resourceMonitor.popoverDelayMs',
    label: 'Popup delay',
    description:
      'How long the pointer rests on the status bar usage figures before their popup opens.',
    group: 'Resource Monitor',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    hardMax: 10000,
    min: 0,
    max: 1500,
    step: 25,
  },
  // 055 FR-063b — the one confirmation the Resource Monitor adds. 077 FR-022 (maintainer, 2026-11-21): in the Resource
  // Monitor group, superseding FR-063b's Confirmations group. The key keeps its `confirmations.` namespace.
  {
    ...confirmDescriptor(
      'confirmations.killProcesses',
      'Kill processes',
      'How many confirmations before the Resource Monitor force-ends a process or everything below it.',
    ),
    group: 'Resource Monitor',
  },
];

export const SETTINGS_METADATA: MetadataRegistry = [
  // Appearance
  {
    key: 'appearance.theme',
    label: 'Theme',
    description: 'The colour theme throng draws every window in, chosen in the Themes tab.',
    group: 'General',
    subgroup: 'Appearance',
    control: 'select', // options are the themes on disk (populated at runtime)
    // 077 FR-026 (maintainer, 2026-11-21) — the Themes tab chooses it; the Settings tab draws no row.
    editedIn: 'themes',
  },

  // Confirmations
  confirmDescriptor(
    'confirmations.destroyProject',
    'Remove a project',
    'How many times throng asks before it removes a project. It unregisters it and deletes no files.',
  ),
  // 046 FR-034a / FR-081 — what the plain Unload Project row does; the menu's second Unload row
  // does the other. FR-111 withdrew `confirmations.unloadProject`, which used to sit here: no Unload
  // row asks anything any more.
  {
    // 062 FR-028. Linux only: there is no Wayland anywhere else for it to choose.
    key: 'window.nativeWayland',
    label: 'Use native Wayland',
    description:
      'Run the window on Wayland itself instead of through XWayland. Applies at the next start.',
    group: 'General',
    subgroup: 'Window',
    control: 'toggle',
    onlyOn: 'linux',
  },
  // 077 FR-023 (maintainer, 2026-11-21): the side panes' widths are window layout, under General › Window.
  {
    key: 'panes.projects.maxWidth',
    label: 'Projects pane max width',
    description: 'The widest you can drag the Projects pane.',
    group: 'General',
    subgroup: 'Window',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in px.
    storedUnit: 'px',
    display: 'own',
    min: 200,
    max: 1200,
    step: 10,
  },
  {
    key: 'panes.fileExplorer.maxWidth',
    label: 'File Explorer pane max width',
    description: 'The widest you can drag the File Explorer pane.',
    group: 'General',
    subgroup: 'Window',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in px.
    storedUnit: 'px',
    display: 'own',
    min: 200,
    max: 1200,
    step: 10,
  },
  {
    key: 'projects.openFromOutside',
    label: 'Folder opened from outside throng',
    description: 'What a folder from the OS file manager or command line does: switch to its project, or load it.',
    group: 'General',
    subgroup: 'Projects',
    control: 'select',
    allowedValues: ['switch', 'load'],
    optionLabels: { switch: 'Switch to the project', load: 'Load it without switching' },
  },
  {
    // #695, 077 FR-027 — the project row's popover, beside the tab and File Explorer popovers' own switches.
    key: 'projects.popoverEnabled',
    label: 'Project popover',
    description:
      'Show a popover with a project\'s name, ID, path and counts when the pointer rests on it.',
    group: 'General',
    subgroup: 'Projects',
    control: 'toggle',
  },
  {
    // #695, 077 FR-027 — the same stops as `tabs.popoverDelayMs` and `explorer.popoverDelayMs`.
    key: 'projects.popoverDelayMs',
    label: 'Project popover delay',
    description:
      'How long the pointer must rest on a project before its popover appears. Zero shows it at once.',
    group: 'General',
    subgroup: 'Projects',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    // 077 FR-012, R6 — a hover dwell: up to 10 s typed in the box, past the slider's 1.5 s.
    hardMax: 10000,
    min: 0,
    max: 1500,
    step: 25,
  },
  {
    key: 'projects.unloadTerminalAction',
    label: 'Unload project: default terminal action',
    description:
      'What Unload Project does to the project\'s terminals: keep them running, or end them all.',
    group: 'Confirmations',
    control: 'select',
    allowedValues: ['keepRunning', 'endTerminals'],
    optionLabels: {
      keepRunning: 'Keep terminals running',
      endTerminals: 'End terminals',
    },
  },
  confirmDescriptor(
    'confirmations.destroyTab',
    'Destroy a tab',
    'How many times throng asks before it destroys a tab and its panels.',
  ),
  confirmDescriptor(
    'confirmations.destroyPanel',
    'Destroy a panel',
    'How many times throng asks before it destroys a panel.',
  ),
  confirmDescriptor(
    'confirmations.destroySubWorkspace',
    'Destroy a sub-workspace',
    'How many times throng asks before it destroys a sub-workspace.',
  ),
  {
    // 080 FR-063 — one prompt before ANY external link reaches the OS, from every window and route.
    key: 'confirmations.openExternalLink',
    label: 'Ask before opening external links',
    description: 'Show a link and ask before throng opens it in your browser or another app.',
    group: 'Confirmations',
    control: 'toggle',
  },
  {
    key: 'confirmations.openFileInOs',
    label: 'Ask before opening a file in the OS',
    description: 'Ask before throng hands a file it cannot open to the OS. Open in OS Default Program never asks.',
    group: 'Confirmations',
    control: 'toggle',
  },
  {
    key: 'confirmations.multiLinePaste',
    label: 'Ask before a multi-line paste',
    description: 'Ask before pasting text with a line break into a terminal that has not turned on bracketed paste.',
    group: 'Confirmations',
    control: 'toggle',
  },
  // 082 FR-014c — the programs throng starts. The Preferences editor lists every catalogue entry for this platform
  // with Browse and Clear; the descriptor is the one row the completeness gate counts.
  {
    key: 'externalPrograms.paths',
    label: 'External programs',
    description: 'Absolute path of each program throng starts. You confirm them; throng never changes them.',
    group: 'External programs',
    control: 'map',
    keyLabel: 'Program',
    keyKind: 'text',
    columns: [{ label: 'Path', control: 'text' }],
  },
  // 055 FR-063 — the Resource Monitor's own confirmation sits in its group (077 FR-022); its other actions reuse the
  // rows above.

  // Behaviour
  {
    key: 'behaviour.submenuHoverMs',
    label: 'Submenu hover delay',
    description: 'How long the pointer rests on a context-menu item before its submenu opens.',
    group: 'General',
    subgroup: 'Behaviour',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    hardMax: 10000,
    min: 0,
    max: 1500,
    step: 25,
  },

  /*
   * Tabs (031).
   *
   * The first settings added after #227 made a declared range BINDING, so these declarations are
   * the only statement of their bounds anywhere: there is no matching clamp in `app-settings.ts`
   * and there must not be one. Each step is at least 1% of its range (the aimable-slider rule)
   * AND lands on the shipped default, which is what a step of 1 on the name limit could not do —
   * 1 across 118 is 0.85%, so the limit steps in twos and 64 stays reachable at 10 + 2×27.
   */
  {
    key: 'tabs.smoothScrollMs',
    label: 'Tab scroll animation',
    description:
      'How long the tab strip takes to ease to a new position. Zero jumps there at once.',
    group: 'Tabs',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    min: 0,
    // US7 / FR-055. Was 3000. Three seconds to ease the strip to a new position is not a preference
    // anyone holds — the original ceiling was invented rather than chosen, and a range whose top
    // half nobody would use costs aim across the half they would. The step stays at 50: 3.33% of
    // the narrowed range (it was 1.67%), and 300 is still 0 + 50×6.
    max: 1500,
    step: 50,
  },
  {
    key: 'tabs.closeArmingDelayMs',
    label: 'Tab close-button delay',
    description:
      'How long the pointer must rest on a tab before its close button will act.',
    group: 'Tabs',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    min: 0,
    // US7 / FR-056. Was 2000, narrowed for the same reason as the scroll animation above: a delay
    // measured in seconds is not a guard against a mis-click, it is a broken close button. 50 is
    // 3.33% of the narrowed range and 300 stays on a stop at 0 + 50×6.
    max: 1500,
    step: 50,
  },
  {
    key: 'tabs.maxNameLength',
    label: 'Longest tab and panel name',
    description:
      'The most characters a tab or panel name may have. throng shortens longer names on screen.',
    group: 'Tabs',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in characters.
    storedUnit: 'characters',
    display: 'own',
    min: 10,
    max: 128,
    step: 2,
  },
  {
    // US6 / FR-050. Deliberately the SAME unit and range as the name limit above: a width in pixels
    // and a name in characters cannot be compared, and these two settings are read together.
    key: 'tabs.maxWidth',
    label: 'Widest tab',
    description:
      'The widest a tab grows, in characters. A longer title ends in … and shows in full on hover.',
    group: 'Tabs',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in characters.
    storedUnit: 'characters',
    display: 'own',
    min: 10,
    max: 128,
    // Two, for the same reason as the name limit: 1 across a 118-wide range is 0.85% and the
    // aimable-slider rule wants at least 1%. The shipped 32 stays reachable at 10 + 2×11.
    step: 2,
  },
  {
    // US6 / FR-053a. A select, so it declares its set and NO range — a numeric min+max is read
    // elsewhere as "this wanted a slider" (SC-007's converse guard).
    key: 'tabs.newTabPosition',
    label: 'New tabs open',
    description:
      'Where a tab created with + goes: right of the active tab, or at the end of the strip.',
    group: 'Tabs',
    control: 'select',
    allowedValues: ['afterActive', 'end'],
  },
  {
    // US6 / FR-054a. 50 across a 2900 range is 1.72%, and 350 lands on a stop at 100 + 50×5.
    key: 'tabs.chevronRepeatDelayMs',
    label: 'Chevron repeat delay',
    description:
      'How long you hold a scroll chevron before the strip keeps scrolling.',
    group: 'Tabs',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    hardMax: 10000,
    min: 100,
    max: 1500,
    step: 50,
  },
  {
    /*
     * US7 / FR-058. The one Tabs slider with a step of 25 rather than 50.
     *
     * It is the delay a user actually tunes — too short and the popover chases the pointer across
     * the strip, too long and it never arrives — so it wants finer stops than the two above, which
     * are set once and forgotten. 25 across 0–1500 is 1.67%, clear of the aimable-slider floor, and
     * the shipped 500 lands exactly on 0 + 25×20.
     */
    key: 'tabs.popoverDelayMs',
    label: 'Tab popover delay',
    description:
      'How long the pointer must rest on a tab before its popover appears. Zero shows it at once.',
    group: 'Tabs',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    // 077 FR-012, R6 — a hover dwell: up to 10 s typed in the box, past the slider's 1.5 s.
    hardMax: 10000,
    min: 0,
    max: 1500,
    step: 25,
  },
  {
    /*
     * Moved here from the Behaviour group: it is a tab-strip dwell delay, and it belongs beside the
     * other two rather than under a heading that says nothing about which surface it governs.
     *
     * The KEY stays `behaviour.tabHoverActivateMs`. `group` is presentation; the key is the config
     * file's contract, and renaming it would silently discard the value in every existing
     * settings.json — a migration's worth of cost to tidy a heading.
     */
    key: 'behaviour.tabHoverActivateMs',
    label: 'Tab hover-activate delay',
    description:
      'How long a dragged panel or tab must dwell over another tab before that tab comes to the front.',
    group: 'Tabs',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    hardMax: 10000,
    min: 0,
    max: 1500,
    step: 25,
  },

  // File Explorer
  //
  // 019 US5 / #95 (C1/C2): `explorer.openMode` was DELETED here and in app-settings.ts —
  // it was rendered, but nothing ever read it. Its job belongs to `editor.openOnClick`
  // below, which keeps its key (no rename, so no migration of a setting that works) and
  // is grouped HERE, where users look for it. A descriptor's section comes from `group`,
  // not from its key prefix (metadata.ts:65), which is what makes that possible.
  {
    key: 'editor.openOnClick',
    label: 'Open files with',
    description: 'Whether one click or a double click on a file in File Explorer opens it, or neither does.',
    group: 'File Explorer',
    control: 'select',
    allowedValues: ['single', 'double', 'none'],
  },
  {
    // US7 (#141) — where an opened file lands.
    key: 'editor.openTarget',
    label: 'Open files in',
    description: 'Where an opened file lands: the last active editor (reused), or a new editor panel.',
    group: 'File Explorer',
    control: 'select',
    allowedValues: ['lastActive', 'new'],
  },
  {
    key: 'explorer.deleteMode',
    label: 'Delete files to',
    get description() {
      return `Send deleted files to the OS ${trashTerm()}, or delete them for good.`;
    },
    group: 'File Explorer',
    control: 'select',
    allowedValues: ['recycle', 'permanent'],
  },
  {
    // 050 FR-018f — beside the delete mode, and independent of it.
    key: 'explorer.replaceMode',
    label: 'When Paste replaces an item',
    get description() {
      return `What happens to an item a paste or drag replaces: moved to the ${trashTerm()} for undo, or deleted.`;
    },
    group: 'File Explorer',
    control: 'select',
    allowedValues: ['recycle', 'permanent'],
    get optionLabels() {
      return { recycle: `Move it to the ${trashTerm()}`, permanent: 'Delete it permanently' };
    },
  },
  {
    // #470 / 004 FR-036a.
    key: 'explorer.sortOrder',
    label: 'Sort names',
    description:
      'How File Explorer orders names: numbers by value (file 2 before file 10), or character by character.',
    group: 'File Explorer',
    control: 'select',
    allowedValues: ['natural', 'characters'],
    optionLabels: {
      natural: 'Numbers by value (1, 2, … 10)',
      characters: 'Character by character (1, 10, 2)',
    },
  },
  {
    key: 'explorer.excludeGlobs',
    label: 'Excluded globs',
    description: 'Files and folders File Explorer hides, as glob patterns relative to the project folder.',
    group: 'File Explorer',
    control: 'array',
    itemControl: 'text',
    clearable: true, // empty = exclude nothing; the parser honours an explicit empty list
  },
  {
    // #188 — the tree follows the active editor. Grouped with the other explorer settings because
    // it is the TREE's behaviour that changes, even though the editor is what triggers it.
    key: 'explorer.autoRevealActiveFile',
    label: 'Follow the active editor',
    description:
      "Select the active editor's file in File Explorer, opening its folders to show it.",
    group: 'File Explorer',
    control: 'toggle',
  },
  {
    // 081 FR-060 (#724) — the preview sibling of the editor follow, independent of it (FR-063).
    key: 'explorer.autoRevealActivePreview',
    label: 'Follow the active preview',
    description:
      "Select the active preview's source file in File Explorer, opening its folders to show it.",
    group: 'File Explorer',
    control: 'toggle',
  },
  {
    key: 'explorer.openUnsupportedInOs',
    label: 'Open unsupported files in the OS',
    description:
      'Open a file throng cannot show in your OS default program, instead of reporting it.',
    group: 'File Explorer',
    control: 'toggle',
  },
  {
    key: 'explorer.dragCopyModifier',
    label: 'Copy-drag modifier',
    description: 'The key you hold while dragging in File Explorer to copy instead of move.',
    group: 'File Explorer',
    control: 'select',
    allowedValues: DRAG_MODIFIERS,
  },
  {
    key: 'explorer.dragMoveModifier',
    label: 'Move-drag modifier',
    description: 'The key you hold while dragging in File Explorer to move instead of copy.',
    group: 'File Explorer',
    control: 'select',
    allowedValues: DRAG_MODIFIERS,
  },
  {
    key: 'explorer.showOpenInOsDefaultProgram',
    label: 'Show Open in OS Default Program',
    description: 'Offer Open in OS Default Program on the File Explorer menu and on the panel title menu.',
    group: 'File Explorer',
    control: 'toggle',
  },
  {
    // 069 FR-059 — the same stops as `tabs.popoverDelayMs`, the other hover popover's delay.
    key: 'explorer.popoverDelayMs',
    label: 'File Explorer popover delay',
    description:
      'How long the pointer rests on a file or folder before its popover appears. Zero shows it at once.',
    group: 'File Explorer',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    // 077 FR-012, R6 — a hover dwell: up to 10 s typed in the box, past the slider's 1.5 s.
    hardMax: 10000,
    min: 0,
    max: EXPLORER_POPOVER_DELAY_MAX_MS,
    step: 25,
  },

  // Terminal flavours (#67, 2026-11-21) — custom flavours as an ordered records table, their shell arguments as a
  // keyed table, both edited in the list-editor modal (077 FR-025); the hidden built-ins as a picker over every
  // built-in this machine detected, the hidden ones included, so hiding one can be undone.
  {
    key: 'terminals.flavours',
    label: 'Custom terminal flavours',
    description:
      'Shells you add to the Flavour dropdown, each with its own program and arguments.',
    group: 'Terminal',
    // A structured RECORD table — one row per flavour, one cell per field (019, FR-018/#67).
    //
    // It was `control: 'array'` over items that are OBJECTS, so it fell to the JSON-textarea
    // fallback: hand-editing raw JSON inside the visual editor, with no per-field validation. And
    // the control FLIPPED WITH THE VALUE — an empty list rendered as a string-array editor whose
    // Add appended `''`, which the tolerant parser then dropped. The mode is declared now.
    control: 'records',
    idKey: 'id',
    itemNoun: 'flavour',
    columns: [
      { key: 'label', label: 'Label', control: 'text' },
      { key: 'file', label: 'Executable', control: 'text' },
      { key: 'args', label: 'Arguments', control: 'text' }, // string[] ↔ space-separated
      { key: 'defaultShellArguments', label: 'Shell arguments', control: 'text' },
    ],
    clearable: true, // no custom flavours is a perfectly good answer — and it is what it ships as
  },
  {
    key: 'terminals.disabledBuiltins',
    label: 'Hidden built-in flavours',
    description: 'Built-in shells to leave out of the Flavour dropdown.',
    group: 'Terminal',
    // A MULTI-SELECT over the built-ins this machine actually detected (019, FR-016/FR-017).
    //
    // It was `array` + `itemControl: 'text'`, which asked the user to free-type an id from a set
    // the app detected at startup and already knows: typo it and the setting silently does nothing,
    // because nothing is there to say the id is not real (007 FR-029). The options are DYNAMIC —
    // see contracts/terminal-flavours-ipc.md; the catalogue is the DETECTED set, never the visible
    // one, or hiding a built-in would be a one-way door.
    control: 'multiselect',
    clearable: true, // empty = hide nothing, which is also what it ships as
  },
  {
    // The descriptor this setting has ALWAYS lacked (016, F5). It ships as an empty map, so it
    // yielded zero leaves and slipped past the completeness rule — a JSON-only setting of exactly
    // the kind the constitution forbids. The `map` control closes it rather than stepping around it.
    key: 'terminals.defaultShellArguments',
    label: 'Default shell arguments',
    description:
      'Arguments a shell gets every time it starts, by flavour, such as -NoLogo for pwsh.',
    group: 'Terminal',
    control: 'map',
    columns: [{ label: 'Arguments', control: 'text' }],
    clearable: true, // ships empty; empty means "pass nothing extra", a perfectly good answer
  },

  // Editor
  //
  // `editor.openOnClick` keeps its key but is grouped under File Explorer, above (C2).
  {
    key: 'editor.autoSave',
    label: 'Auto-save',
    description: 'Save edits once you stop typing, without Ctrl+S.',
    group: 'Editor',
    control: 'toggle',
  },
  {
    // US8 (#154).
    key: 'editor.saveDocumentScroll',
    label: 'Save Document Scroll Position',
    description:
      'Remember each document\'s scroll position, so reopening a file returns to where you were.',
    group: 'Editor',
    control: 'toggle',
  },
  {
    key: 'editor.autoSaveDebounceMs',
    label: 'Auto-save delay',
    description: 'How long after you stop typing auto-save writes the file.',
    group: 'Editor',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in s.
    storedUnit: 'ms',
    display: 's',
    min: 0,
    // 077 FR-005 — the maintainer's ruling (2026-11-21): at most 3 s. A stored value above it clamps to 3 s on load.
    max: 3000,
    // 018: WIDENED from 50. A step must be at least 1% of the range (FR-035), and 50 across
    // 0–10000 is 0.5% — a slider with two hundred indistinguishable positions, which is no more
    // usable than no slider at all. Every other numeric already satisfied the rule; this was the
    // one that did not, and a rule the codebase does not satisfy is a red bar nobody can fix.
    step: 100,
  },
  {
    key: 'editor.saveAllScope',
    label: 'Save-All scope',
    description: 'Which editors Save All saves: those in this tab, in this project, or in the whole window.',
    group: 'Editor',
    control: 'select',
    allowedValues: ['tab', 'project', 'all'],
  },
  {
    key: 'editor.defaultLineEnding',
    label: 'New-file line ending',
    description: 'The line ending applied to brand-new documents.',
    group: 'Editor',
    control: 'select',
    allowedValues: ['lf', 'crlf', 'cr'],
  },
  {
    // 059 FR-069 — the last step of detection, in every reader.
    key: 'editor.fallbackEncoding',
    label: 'Fallback encoding',
    description:
      'The code page throng reads a file in when it is not UTF-8 or UTF-16, often called ANSI.',
    group: 'Editor',
    control: 'select',
    allowedValues: [...CODE_PAGE_IDS],
    optionLabels: Object.fromEntries(CODE_PAGE_IDS.map((id) => [id, codePageName(id)])),
  },
  {
    key: 'editor.maxOpenFileBytes',
    // A SLIDER, in 5 MiB steps.
    //
    // 018 originally left this typed, and the reasoning was sound as far as it went: a slider running
    // from one kilobyte to gigabytes moves in megabyte jumps per pixel, which is a worse control than
    // the text box it replaces, and any ceiling would have been invented to serve the control rather
    // than because the system has one.
    //
    // What that reasoning missed is that the STEP is what makes a slider usable, not the range. Five
    // megabytes is the unit anybody actually thinks in here — nobody wants 10,486,784 bytes — and with
    // it the range collapses to fifty positions you can aim at. The ceiling is honest about what it is:
    // a practical limit for a PLAIN-TEXT editor, not a limit the system imposes. The field is still
    // there beside it, still typed, still digit-grouped, for anyone who wants an exact number.
    label: 'Max open file size',
    description:
      'The largest file an editor opens. A larger file shows a notice instead.',
    group: 'Editor',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in bytes, shown in MB.
    storedUnit: 'bytes',
    display: 'MB',
    hardMax: 2147483648,
    min: 5242880,
    max: 262144000,
    step: 5242880,
    /*
     * 031 (#227) — the SECOND setting whose slider floor is not its real floor.
     *
     * The 5 MiB minimum exists so the 5 MiB step is a sane place for the control to start, not
     * because a smaller cap is invalid: "refuse anything over 1 MB" is a perfectly reasonable thing
     * to ask for, and hand-editing was always how you asked. Enforcing the slider's minimum would
     * have silently RAISED every such user's cap to 5 MiB — the same trap `diagnostics.maxFileBytes`
     * set from the other direction, and found the same way, by the guard changing a behaviour a test
     * depended on (os-drop.e2e.ts lowers this to make its fixture cheap).
     *
     * 1 KiB is the floor because below it nothing opens at all, which is a broken app rather than a
     * strict one.
     */
    hardMin: 1024,
  },
  {
    key: 'editor.projectPathDisplay',
    label: 'Project editor path display',
    description: "Show a project editor's header as the file's path in the project, or its name alone.",
    group: 'Editor',
    control: 'select',
    allowedValues: ['full', 'name'],
  },
  {
    key: 'editor.subWorkspacePathDisplay',
    label: 'Sub-workspace editor path display',
    description: "Show a sub-workspace editor's header as the file's full path, or its name alone.",
    group: 'Editor',
    control: 'select',
    allowedValues: ['full', 'name'],
  },
  {
    key: 'editor.warnOnMissingFile',
    label: 'Warn on missing file',
    description: 'Raise a notice for an editor whose file is missing or has been deleted.',
    group: 'Editor',
    control: 'toggle',
  },
  {
    key: 'editor.defaultWordWrap',
    label: 'Editor default word wrap',
    description:
      'Wrap long lines by default in new editors. Each editor can toggle it for itself.',
    group: 'Editor',
    control: 'toggle',
  },
  // 059 FR-060 — beside the wrap default: both say how a new editor draws its document.
  {
    key: 'editor.defaultShowWhitespace',
    label: 'Editor default view whitespace',
    description:
      'Show a symbol for every space, tab, line break and invisible character by default in new editors.',
    group: 'Editor',
    control: 'toggle',
  },
  // 059 FR-067 — beside the View Whitespace default: both are about how the view draws its markers.
  {
    key: 'editor.whitespaceHoverNames',
    label: 'Editor whitespace hover names',
    description:
      "Name a whitespace marker's character in a popover when the pointer rests on it.",
    group: 'Editor',
    control: 'toggle',
  },
  /*
   * The gutter (040 US4, FR-040 / #254).
   *
   * NO `subgroup`, deliberately. 040 introduces the subgroup mechanism for `Editor → Status Bar`
   * three lines below, and the tempting mistake while it is fresh is to reach for it again — which
   * would file the gutter toggle under a heading it has nothing to do with. It belongs beside the
   * word-wrap default: both are about how the editor draws a document, not about the bar underneath
   * it. `settings-metadata-040.test.ts` guards the converse (no other Editor setting acquires a
   * subgroup), and `settings-gutter-040.test.ts` guards this one.
   *
   * The description names LINE NUMBERS rather than only "the gutter": a user reading a settings form
   * should not have to know the word. And it says what hiding it buys, because that is the only
   * reason anyone would.
   */
  {
    key: 'editor.showGutter',
    label: 'Show the editor gutter',
    description:
      'Show line numbers down the left of every editor. Hiding them gives the width back to the document.',
    group: 'Editor',
    control: 'toggle',
  },
  /*
   * 049 FR-019 — one setting for editors AND Markdown previews, so the description names both; under
   * Editor with no subgroup, beside the other app-wide editor toggles.
   */
  {
    key: 'editor.highlightOccurrences',
    label: 'Highlight other occurrences of the selection',
    description:
      'Tint the other places the text you selected appears, in an editor or a preview.',
    group: 'Editor',
    control: 'toggle',
  },
  /*
   * The status bar (040 FR-037) — three settings, one subsection.
   *
   * `editor.showStatusBar` keeps its shipped KEY. Moving it under `editor.statusBar.*` to match its
   * two neighbours would rename a setting every existing `settings.json` may already carry, which
   * FR-039 forbids for a reason worth restating: a rename does not fail, it silently resets. The
   * grouping is what puts the three together, and grouping decides where a control appears and
   * nothing else.
   *
   * The description below is a REWRITE, not a tweak (FR-034). What it replaced —
   * "(language, word-wrap toggle)" — was an inventory, and an inventory is wrong the moment the bar
   * gains anything; 040 gave it five readouts on the day it was written. It now says what the bar is
   * FOR and what hiding it costs, which stays true as the bar changes. It also says "status bar"
   * rather than "status strip" (FR-034a), so the prose agrees with the key the user is reading.
   */
  {
    key: 'editor.showStatusBar',
    label: 'Show panel status bar',
    description:
      'Show the status bar along the bottom of editor and preview panels.',
    group: 'Editor',
    subgroup: 'Status Bar',
    control: 'toggle',
  },
  {
    key: 'editor.statusBar.showCursorPosition',
    label: 'Show cursor position',
    description:
      "Show the caret's line and column, or the lines a preview selection spans, in the status bar.",
    group: 'Editor',
    subgroup: 'Status Bar',
    control: 'toggle',
  },
  {
    key: 'editor.statusBar.showCounts',
    label: 'Show character and word counts',
    description:
      "Show the document's line, character and word counts in the status bar.",
    group: 'Editor',
    subgroup: 'Status Bar',
    control: 'toggle',
  },
  /*
   * Previews (044, FR-061) — generated, not written out.
   *
   * The update delay, the maximum wait and the copy format, then each registered provider's enabled
   * toggle, default open action and own settings, all under `Editor → Previews`. They come from the
   * provider registry for FR-071's reason: a provider registered tomorrow reaches this form without
   * this file being edited. The generator is `config/preview-settings.ts`.
   */
  ...previewSettingsDescriptors(SHIPPED_PREVIEW_PROVIDERS, { markdown: [MARKDOWN_SECTIONS_OPEN] }),

  /*
   * Links (045, FR-061 — #394).
   *
   * Five together under `Editor · Links` (the two detection switches, the resolution timeout, the
   * protocol allowlist and the known-extensions list), because FR-061 requires the link settings "in
   * one place". One more link setting, `terminals.advertiseHyperlinks`, deliberately sits in the flat
   * Terminal group instead: it changes what a terminal is STARTED with, which is a property of the
   * terminal rather than of links.
   *
   * These five are declared CONSECUTIVELY on purpose. `groupDescriptors` buckets by group then
   * subgroup in declaration order, so a descriptor pushed in between them would split the section
   * in the editor without any test of the values noticing.
   *
   * 045 FR-112 (2026-09-18): `editor.links.defaultAction` was DELETED here and in app-settings.ts,
   * on the `explorer.openMode` pattern above. The click rule (FR-110) fixes what a click does, so
   * the setting had nothing left to choose; a persisted value is dropped by the tolerant parse and
   * the next write leaves it out (FR-113, 019 FR-023's mechanism).
   */
  {
    // Round five (#408): the switch used to govern a DETECTED path only — web links, allowlisted
    // protocol links and OSC 8 hyperlinks kept working regardless. The maintainer's reading of
    // FR-060 is the opposite: ON shows every kind of link, OFF shows none. The mechanics that make
    // this true belong to the renderer; this descriptor states what the switch now means.
    key: 'editor.links.detectInEditors',
    label: 'Detect links in editors',
    description:
      'Show links in editor documents: detected paths, web links, protocol links and declared hyperlinks.',
    group: 'Editor',
    subgroup: 'Links',
    control: 'toggle',
  },
  {
    key: 'editor.links.detectInTerminals',
    label: 'Detect links in terminals',
    description:
      'Show links in terminal output: detected paths, web links, protocol links and declared hyperlinks.',
    group: 'Editor',
    subgroup: 'Links',
    control: 'toggle',
  },
  {
    // Round five (#408): the old label said "Existence-check timeout", which stopped being true in
    // round four — nothing checks existence before drawing a link any more (FR-155). What this
    // bounds is RESOLUTION, at the moment a link is followed or its Link menu opens, across every
    // reading tried; `packages/ui/src/main/file-link-resolver.ts` still reads it for exactly that.
    // The KEY is deliberately unchanged (`existenceCheckTimeoutMs`), because renaming it would drop
    // every persisted value.
    //
    // The old label is quoted above as bare prose, with no preposition ahead of it, deliberately.
    // `packaged-runtime-deps.test.ts` scans this file with a regex that cannot tell a doc comment
    // apart from code, and it reads any of `import`, `require` or the preposition just used,
    // followed by a quoted string, as a dependency — so the natural phrasing declares an npm package
    // named after the old label and fails the build. That test's own header records the same trap,
    // which arrived in #369; writing this comment cost one more red run before the penny dropped.
    key: 'editor.links.existenceCheckTimeoutMs',
    label: 'Link resolution timeout',
    description:
      "How long throng looks for a link's target when you follow it or open its Link menu.",
    group: 'Editor',
    subgroup: 'Links',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in s.
    storedUnit: 'ms',
    display: 's',
    min: 250,
    max: 25_000,
    step: 250,
  },
  {
    // 045 FR-159 — stored as the whole list, so a release never widens it for the user (R28).
    key: 'editor.links.protocolAllowlist',
    label: 'Allowed link protocols',
    description:
      'Link types besides web addresses that terminals and editors make clickable, such as mailto.',
    group: 'Editor',
    subgroup: 'Links',
    control: 'array',
    itemControl: 'text',
    clearable: true, // empty = no protocol links, only web and file links
  },
  {
    // Round five (#408): INVERTED from round four's `{ added, removed }` delta into the one list a
    // user actually edits — shipped as the real extensions (`KNOWN_FILE_EXTENSIONS`), shown and
    // edited as an ordinary array. Short description on purpose: the array control already shows the
    // list, so repeating it in prose is the duplication the maintainer asked to remove.
    key: 'editor.links.knownFileExtensions',
    label: 'File extensions that end a spaced path',
    description:
      'Extensions that mark where an unquoted path with spaces ends, in terminals and editors.',
    group: 'Editor',
    subgroup: 'Links',
    control: 'array',
    itemControl: 'text',
    clearable: true, // empty = no extension ever ends a spaced path
  },

  // Navigation (033, FR-069b). Its own group because these govern the Quick Open and Go To Line
  // modals, not an editor panel — the distinction the user reads them by.
  {
    key: 'editor.navigation.quickOpenExcludeHidden',
    label: 'Quick Open hides excluded files',
    description:
      'Leave the files this project hides out of Quick Open.',
    group: 'Editor',
    subgroup: 'Navigation',
    control: 'toggle',
  },
  /*
   * 033 FR-058 — the two remember toggles, ADJACENT and in the same group as the exclusion setting.
   *
   * Adjacency is not cosmetic: `settings-tab.tsx` renders sections in first-appearance order and
   * items in registry order, so these three are the whole of what a user sees under
   * `Editor · Navigation`, and splitting them would scatter one group across the form.
   *
   * Both ship OFF (FR-058), and each says out loud that what it remembers is the value the modal
   * ACCEPTED — the description is where a user learns that an abandoned query is not kept (FR-061)
   * and that nothing is written to disk (FR-062).
   */
  {
    key: 'editor.navigation.rememberQuickOpenQuery',
    label: 'Remember the last Quick Open query',
    description:
      'Reopen Quick Open with the last query that opened a file, until throng closes.',
    group: 'Editor',
    subgroup: 'Navigation',
    control: 'toggle',
  },
  {
    key: 'editor.navigation.rememberGotoLineNumber',
    label: 'Remember the last Go To Line number',
    description:
      'Reopen Go To Line with the last line number you went to, until throng closes.',
    group: 'Editor',
    subgroup: 'Navigation',
    control: 'toggle',
  },
  {
    /*
     * 044 FR-108 (#136). In the EXISTING `Editor · Navigation` group, which the spec names, rather
     * than a fourth `Editor · …` sibling (040 FR-037a pins exactly three).
     *
     * 1 across 1–100 is 1.01% of the range, just clear of the aimable-slider floor, and the shipped
     * 10 sits on a stop at 1 + 1×9. The floor is 1 because a history must hold the current file.
     */
    key: 'editor.navigation.historySize',
    label: 'Navigation history size',
    description:
      'How many files Back and Forward remember in each editor and preview panel.',
    group: 'Editor',
    subgroup: 'Navigation',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in count.
    storedUnit: 'count',
    display: 'own',
    unitLabel: 'entries',
    min: 1,
    max: 100,
    step: 1,
  },
  {
    key: 'terminals.showStatusBar',
    label: 'Show terminal status bar',
    description: 'Show the status bar along the bottom of each terminal panel.',
    group: 'Terminal',
    control: 'toggle',
  },
  {
    key: 'terminals.shellIntegration',
    label: 'Shell integration',
    description:
      'Let PowerShell and Git Bash report their working directory, so throng follows your cd.',
    group: 'Terminal',
    control: 'toggle',
  },
  {
    // 039 FR-020 (#293). A `select` rather than a toggle so BOTH states are named (039 D-4): the
    // dormant placeholder has to describe itself in the same words the preference uses, and
    // "Reload terminals automatically: off" does not give it any.
    key: 'terminals.reloadMode',
    label: 'Reload terminals when a project opens',
    description:
      'Whether a project\'s terminals start when it opens, or each waits for you to reload it.',
    group: 'Terminal',
    control: 'select',
    allowedValues: TERMINAL_RELOAD_MODES,
  },
  {
    // 039 FR-001 (#223). These three seed the New Panel dialog for a FRESH terminal Panel. A Panel
    // that remembers its own value still wins (FR-005); an ABSENT value now resolves to these
    // rather than to a literal (FR-005a), which is what puts 025 FR-015 back in force.
    key: 'terminals.defaultRememberCommand',
    label: 'Remember the last running command by default',
    description:
      'Tick “Remember the last running command” on new terminal panels.',
    group: 'Terminal',
    control: 'toggle',
  },
  {
    key: 'terminals.defaultRememberDirectory',
    label: 'Reopen in the last directory by default',
    description:
      'Tick “Reopen in the last directory” on new terminal panels.',
    group: 'Terminal',
    control: 'toggle',
  },
  {
    // 076 FR-025 — not gated on `terminals.attention.enabled`: a panel's Terminal notifications is still shown and
    // stored while attention is off, and takes effect again when it is turned back on.
    key: 'terminals.defaultNotifications',
    label: 'Terminal notifications by default',
    description:
      'Tick “Terminal notifications” on new terminal panels.',
    group: 'Terminal',
    control: 'toggle',
  },
  {
    // 062 FR-008: Linux has no elevated terminal to default to.
    onlyOn: 'windows',
    key: 'terminals.defaultRunAsAdmin',
    label: 'Run as administrator by default',
    description:
      'Tick “Run as administrator” on new terminal panels. The tick alone elevates nothing.',
    group: 'Terminal',
    control: 'toggle',
  },
  {
    // 070 FR-031 (research R22): xterm's own Option-as-Meta switch, which means nothing off a Mac.
    onlyOn: 'macos',
    key: 'terminals.macOptionIsMeta',
    label: 'Use Option as Meta',
    description:
      'Make Option act as the Meta key in terminals, so programs that use Meta receive it.',
    group: 'Terminal',
    control: 'toggle',
  },
  {
    key: 'terminals.formHistory.enabled',
    label: 'Remember terminal form values',
    description: 'Offer Startup Command and Shell Arguments values used before, per terminal type.',
    group: 'Terminal',
    control: 'toggle',
  },
  {
    key: 'terminals.formHistory.maxEntries',
    label: 'Terminal form values remembered',
    description: 'How many past values each terminal form field remembers, per terminal type.',
    group: 'Terminal',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in count.
    storedUnit: 'count',
    display: 'own',
    unitLabel: 'entries',
    min: 1,
    max: 50,
    step: 1,
  },
  {
    // 025 FR-019c. The observation interval is a real, tunable setting rather than a module
    // constant (Principle X): it is the knob that trades how quickly a newly-started command is
    // noticed against how often the machine is asked for a process snapshot.
    key: 'terminals.commandPollMs',
    label: 'Command tracking interval',
    description:
      'How often throng checks which command a busy terminal is running.',
    group: 'Terminal',
    // Bounded numerics render a slider in this app (018 FR-034), and the step must be at least 1%
    // of the range so the control can actually be aimed. 250ms-5s is also the range this knob is
    // useful over: below that the observation cost stops being negligible, above it a command
    // started shortly before an unclean kill would routinely be missed (FR-019d).
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in s.
    storedUnit: 'ms',
    display: 's',
    min: 250,
    max: 5000,
    step: 250,
  },
  // `terminals.linkHoverDelayMs` — RETIRED (round five, #408). The terminal's custom hover tooltip
  // is replaced by a native HTML `title`, whose delay belongs to the OS and cannot be configured; no
  // descriptor for it exists any more. See `TerminalSettings`'s doc comment in `app-settings.ts`.
  {
    key: 'terminals.advertiseHyperlinks',
    label: 'Tell programs that links are supported',
    description:
      'Tell programs in new terminals that they can print clickable links.',
    group: 'Terminal',
    control: 'toggle',
  },
  {
    // 053 FR-014 / FR-008. The parser is the validator, so Preferences and settings validity refuse
    // exactly what the renderer cannot parse.
    key: 'terminals.titleTemplate',
    label: 'Terminal title template',
    description:
      'The name of a terminal panel, built from placeholders such as {command}, {shell} and {path}.',
    group: 'Terminal',
    control: 'text',
    validate: validateTitleTemplate,
    wide: true,
  },
  {
    // 053 FR-012. Slider steps are at least 1% of the range, as every slider's are (018 FR-034).
    key: 'terminals.titleCommandMaxLength',
    label: 'Longest command in a terminal title',
    description:
      'How many characters of the running command a terminal panel\'s name shows.',
    group: 'Terminal',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in characters.
    storedUnit: 'characters',
    display: 'own',
    min: 10,
    max: 200,
    step: 5,
  },
  {
    key: 'terminals.titlePathMaxLength',
    label: 'Longest directory in a terminal title',
    description:
      'How many characters of the working directory a terminal panel\'s name shows.',
    group: 'Terminal',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in characters.
    storedUnit: 'characters',
    display: 'own',
    min: 10,
    max: 200,
    step: 5,
  },

  // Terminal › Attention (057, FR-061/FR-081/FR-082). Which terminal events raise an attention mark.
  // The exact signals ship on; the two heuristics ship off, because they can be wrong.
  {
    key: 'terminals.attention.enabled',
    label: 'Mark terminals that need you',
    description:
      'Raise an attention mark on a terminal panel when something happens in it that you may want to see.',
    group: 'Terminal',
    subgroup: 'Attention',
    control: 'toggle',
  },
  {
    key: 'terminals.attention.signals.processExited',
    label: 'Program exited',
    description:
      'Mark a terminal for attention when its program ends without you ending it.',
    group: 'Terminal',
    subgroup: 'Attention',
    control: 'toggle',
    enabledWhen: { key: 'terminals.attention.enabled', is: true },
  },
  {
    key: 'terminals.attention.signals.commandFinished',
    label: 'Command finished',
    description:
      'Mark a terminal for attention when the command running in it finishes.',
    group: 'Terminal',
    subgroup: 'Attention',
    control: 'toggle',
    enabledWhen: { key: 'terminals.attention.enabled', is: true },
  },
  {
    key: 'terminals.attention.signals.bell',
    label: 'Bell',
    description:
      'Mark a terminal for attention when a program in it rings the bell.',
    group: 'Terminal',
    subgroup: 'Attention',
    control: 'toggle',
    enabledWhen: { key: 'terminals.attention.enabled', is: true },
  },
  {
    key: 'terminals.attention.signals.notification',
    label: 'Program notification',
    description:
      'Mark a terminal for attention when a program in it sends a desktop notification.',
    group: 'Terminal',
    subgroup: 'Attention',
    control: 'toggle',
    enabledWhen: { key: 'terminals.attention.enabled', is: true },
  },
  {
    key: 'terminals.attention.signals.progressEnded',
    label: 'Progress ended',
    description:
      'Mark a terminal for attention when a program in it reports its progress done or failed.',
    group: 'Terminal',
    subgroup: 'Attention',
    control: 'toggle',
    enabledWhen: { key: 'terminals.attention.enabled', is: true },
  },
  {
    key: 'terminals.attention.signals.unseenOutput',
    label: 'Unseen output',
    description:
      'Mark a terminal for attention when it prints output while you are working elsewhere.',
    group: 'Terminal',
    subgroup: 'Attention',
    control: 'toggle',
    enabledWhen: { key: 'terminals.attention.enabled', is: true },
  },
  {
    key: 'terminals.attention.signals.outputQuiet',
    label: 'Output went quiet',
    description:
      'Mark a terminal for attention when it prints and then stays silent for the quiet time below.',
    group: 'Terminal',
    subgroup: 'Attention',
    control: 'toggle',
    enabledWhen: { key: 'terminals.attention.enabled', is: true },
  },
  {
    key: 'terminals.attention.quietMs',
    label: 'Quiet time',
    description: 'How long a terminal must stay silent after activity before Output went quiet marks it.',
    group: 'Terminal',
    subgroup: 'Attention',
    control: 'slider',
    // Spec says 5-600 step 5, but slider-descriptors.test.ts requires a step of at least 1% of the
    // range (0.84% here). 10-600 s step 10 s keeps the default of 10 s on the grid and passes.
    // 077 FR-001 — stored in ms, shown in seconds; any value from 1 s to an hour can be typed.
    storedUnit: 'ms',
    display: 's',
    min: 10_000,
    max: 600_000,
    step: 10_000,
    hardMin: 1000,
    hardMax: 3_600_000,
    enabledWhen: { key: 'terminals.attention.enabled', is: true },
  },

  // Attention (057, FR-039): the taskbar badge. How a mark clears is Notifications › Attention (077 FR-021); how it is
  // announced is the Attention row under Notifications (FR-111).
  {
    // 062 FR-008: the badge is an overlay icon, which Electron offers on Windows alone.
    onlyOn: 'windows',
    key: 'attention.taskbarBadge',
    label: 'Taskbar badge',
    description:
      'Show the number of marked panels, across every project, on throng\'s taskbar button.',
    group: 'General',
    subgroup: 'Attention',
    control: 'toggle',
  },

  // Indentation (016, FR-018/FR-022). The order of precedence is the requirement: what the FILE
  // already does beats the language, which beats the global default. A setting NEVER reformats an
  // existing document (FR-018d) — it decides what the next keystroke inserts.
  {
    key: 'editor.indent.style',
    label: 'Indent with',
    description:
      'What a new indent inserts, unless the file or its language says otherwise.',
    group: 'Editor',
    subgroup: 'Indentation',
    control: 'select',
    allowedValues: ['spaces', 'tabs'],
  },
  // Bounded numerics, so they take the control those bounds exist for (018 / FR-032, SC-007). They
  // shipped as bare text boxes carrying a 1–16 range that nothing showed the user and nothing enforced
  // at the control — you could type 400 into a box that claimed to stop at 16.
  {
    key: 'editor.indent.indentWidth',
    label: 'Indent width',
    description: 'How many spaces one indent level inserts.',
    group: 'Editor',
    subgroup: 'Indentation',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in count.
    storedUnit: 'count',
    display: 'own',
    unitLabel: 'columns',
    min: 1,
    max: 16,
    step: 1,
  },
  {
    key: 'editor.indent.tabWidth',
    label: 'Tab width',
    description:
      'How many columns a tab character takes on screen. The file stays as it is.',
    group: 'Editor',
    subgroup: 'Indentation',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in count.
    storedUnit: 'count',
    display: 'own',
    unitLabel: 'columns',
    min: 1,
    max: 16,
    step: 1,
  },
  {
    key: 'editor.indentByLanguage',
    label: 'Indentation by language',
    description:
      'Indentation for new indents, by language. A file that already indents its own way keeps it.',
    group: 'Editor',
    subgroup: 'Indentation',
    control: 'map',
    keyLabel: 'Language',
    keyKind: 'language',
    columns: [
      { key: 'style', label: 'Indent with', control: 'select', allowedValues: ['spaces', 'tabs'] },
      // 077 FR-012 — whole columns, a step of 1.
      { key: 'indentWidth', label: 'Width', control: 'number', min: 1, max: 16, step: 1 },
      { key: 'tabWidth', label: 'Tab width', control: 'number', min: 1, max: 16, step: 1 },
    ],
    // NOT clearable. Emptying it would not "turn off per-language indentation" — it would silently
    // indent Go with spaces and Python with two. There is no valid empty state here, and offering a
    // clear affordance would be offering to break the thing (FR-022c).
  },
  {
    key: 'editor.languageByExtension',
    label: 'Language by file extension',
    description:
      'Map a file extension to a language, e.g. “.foo” → Python. Overrides the built-in detection.',
    group: 'Editor',
    subgroup: 'Languages',
    control: 'map',
    keyLabel: 'Extension',
    keyKind: 'text',
    columns: [{ label: 'Language', control: 'select' }],
    // Genuinely clearable: no mapping is a perfectly good state — it is the shipped one — and a
    // user who added a mapping must be able to take it away again (FR-022c).
    clearable: true,
  },
  {
    key: 'editor.persistUndoHistory',
    label: 'Keep undo history after a crash',
    description:
      'Restore the undo history along with unsaved changes when throng reopens after a crash.',
    group: 'Editor',
    control: 'toggle',
  },

  // New Project (011)
  {
    key: 'newProject.startingFolder',
    label: 'New project folder starts at',
    description:
      'Where the new-project folder picker opens: your user profile, the last folder, or an override.',
    group: 'New Project',
    control: 'select',
    allowedValues: ['profile', 'lastViewed', 'override'],
  },
  {
    key: 'newProject.overridePath',
    label: 'Override start folder',
    description:
      'The folder the new-project picker opens at when you choose Override.',
    group: 'New Project',
    control: 'folder',
    clearable: true, // empty = no override; the picker falls back to last-viewed, then the profile
  },
  {
    key: 'search.asYouTypeDebounceMs',
    label: 'Find delay',
    description:
      'How long find waits after you stop typing before it re-runs the search and updates the highlights.',
    group: 'Search',
    subgroup: 'Find Bar',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    min: 0,
    max: 2000,
    // 077 research R6 — any debounce up to 10,000 ms can be typed.
    hardMax: 10_000,
    step: 25,
  },
  /*
   * Find in Files (043, FR-059). Six leaves, in a section of their OWN (FR-076) — and two more at
   * the end of the block (FR-082), which take the section to eight.
   *
   * They shipped in one undivided `Search` section, on the argument that a user looking for "how do
   * I make searching behave" should find both in one place and that the labels, not the grouping,
   * would carry the difference. FR-076 decides the same question the other way, and the reason is
   * that the labels were being asked to do the grouping's job: seven rows under one heading, six of
   * them beginning "Find in Files", is a section whose own name tells the reader nothing about which
   * of the two things in front of them any given row governs. The editor's preferences already
   * answer this — `Editor · Indentation` and `Editor · Navigation` are sub-sections rather than one
   * flat list — and naming both halves after the parent keeps 021 FR-015's section search working,
   * so typing "search" still returns every one of these keys.
   *
   * A setting appears in BOTH sections only if it genuinely governs both, and none does: the find
   * bar's debounce times a re-scan of one buffer, and `settleMs` times a walk over the project, and
   * FR-043b is the decision that they stay two keys.
   *
   * Every `allowedValues` below is the CONSTANT from `app-settings.ts`, never a retyped literal:
   * that array is also what the tolerant parse is written against, and `applyDeclaredBounds` reads
   * this descriptor to decide what survives a read. One statement of the set, three consumers.
   */
  {
    key: 'search.inFiles.openTarget',
    label: 'Find in Files results open in',
    description:
      'Whether a new search reuses the last Find in Files panel, or opens a fresh panel each time.',
    group: 'Search',
    subgroup: 'Find in Files',
    control: 'select',
    allowedValues: FIND_IN_FILES_OPEN_TARGETS,
    optionLabels: {
      lastActive: 'The last Find in Files panel',
      new: 'A new panel',
    },
  },
  {
    // A select rather than a toggle, for 039 D-4's reason: both states have to name themselves.
    // "Search as you type: off" describes the option that is switched on only by implication, and
    // the implication is wrong — what happens instead is a button you press, not nothing.
    key: 'search.inFiles.trigger',
    label: 'Find in Files searches',
    description:
      'Whether a Find in Files search waits for Run, or starts on its own once you stop typing.',
    group: 'Search',
    subgroup: 'Find in Files',
    control: 'select',
    allowedValues: FIND_IN_FILES_TRIGGERS,
    optionLabels: {
      run: 'When you press Run',
      asYouType: 'As you type',
    },
  },
  {
    /*
     * 0–2000 in steps of 50 — a wider range and a coarser step than the find bar's 0–1000/10 in the
     * section above, and both differences are the same fact about the work being timed. This gates a
     * walk over the project's tree rather than a re-scan of one buffer, so the useful settings live
     * further out; and nobody can tell 500 ms from 510 ms of waiting, so ten-millisecond stops would
     * be two hundred positions of false precision. 50 is 2.5% of the range, comfortably inside the
     * aimability rule `slider-descriptors.test.ts` enforces, and the shipped 500 (FR-075) sits
     * exactly on a stop — 500 = 0 + 10 × 50 — so a drag can always return to it.
     *
     * That last clause is a claim about the CURRENT default and has to be re-checked whenever the
     * default moves, which is why FR-075's change re-derived it rather than renumbering the
     * sentence: a shipped value between two stops is reachable only by typing, so a user who drags
     * the control can never get back to what the application came with, and nothing in the suite
     * would say so. `settings-metadata.test.ts` now asserts it, so the arithmetic here is a
     * statement of a checked property rather than the only place it is claimed.
     */
    key: 'search.inFiles.settleMs',
    label: 'Find in Files delay',
    description:
      'How long Find in Files waits after you stop typing before it searches, when searching as you type.',
    group: 'Search',
    subgroup: 'Find in Files',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    min: 0,
    max: 2000,
    // 077 research R6 — any debounce up to 10,000 ms can be typed.
    hardMax: 10_000,
    step: 25,
  },
  {
    key: 'search.inFiles.defaultGrouping',
    label: 'Find in Files groups results by',
    description:
      'How Find in Files panels arrange their rows. Every open panel follows it.',
    group: 'Search',
    subgroup: 'Find in Files',
    control: 'select',
    allowedValues: FIND_IN_FILES_GROUPINGS,
    optionLabels: {
      file: 'File',
      fileAndFolder: 'Folder, then file',
      folderTree: 'Folder structure',
    },
  },
  {
    // 060 FR-043 — also written by the panel's own toolbar toggle.
    key: 'search.inFiles.showResults',
    label: 'Show results',
    description:
      'Whether Find in Files shows its result headings collapsed or expanded.',
    group: 'Search',
    subgroup: 'Find in Files',
    control: 'select',
    allowedValues: FIND_IN_FILES_SHOW_RESULTS,
    optionLabels: { collapsed: 'Collapsed', expanded: 'Expanded' },
  },
  // 060 FR-046 — `search.inFiles.rememberGrouping` was DELETED here and in app-settings.ts, on the
  // `explorer.openMode` pattern: a panel's grouping choice now writes the grouping preference above.
  /*
   * 060 #532 — Find in Files' OWN exclusions (FR-026, FR-028). Edited exactly as the File Explorer's
   * list is, and deliberately a separate list: the explorer's decides what the tree draws, this one
   * what a search skips, and neither reaches the other (FR-025).
   */
  {
    key: 'search.inFiles.excludeGlobs',
    label: 'Excluded from search',
    description:
      'Glob patterns Find in Files skips, separate from the File Explorer\'s excluded globs.',
    group: 'Search',
    subgroup: 'Find in Files',
    control: 'array',
    itemControl: 'text',
    clearable: true, // empty = exclude nothing; the parser honours an explicit empty list
  },
  {
    key: 'search.inFiles.useExcludeGlobs',
    label: 'New panels use the exclusions',
    description:
      'Start each new Find in Files panel with its exclusions toggle on.',
    group: 'Search',
    subgroup: 'Find in Files',
    control: 'toggle',
  },
  {
    key: 'search.inFiles.warnIrreversibleCommit',
    label: 'Ask before a replace that cannot be undone',
    description:
      'Confirm before Find in Files writes replacements it cannot take back.',
    group: 'Search',
    subgroup: 'Find in Files',
    control: 'toggle',
  },
  /*
   * The replace summary notice's OWN display mode and timeout (043, FR-082) — the seventh and eighth
   * leaves of this section.
   *
   * ══ WHY THEY ARE HERE AND NOT UNDER `Notifications` ══
   *
   * Because they govern one NOTICE, not a severity. The four `notifications.*` pairs below answer
   * "how long do I need to read an error", once, for the whole application; this pair answers "how
   * long do I need to read the summary of a replace", and it answers it for all three outcomes of
   * that one operation. FR-082 is explicit that the global settings are not consulted for this notice
   * at all, and states the cost: a user whose global preference is that errors stay until dismissed
   * does not get that behaviour here. A control that overrides the global belongs beside the thing it
   * overrides it FOR (FR-076), where the user meets it while thinking about Find in Files.
   *
   * The vocabulary is the application's, not a parallel one: `DISPLAY_MODES` and
   * `DISPLAY_MODE_LABELS` themselves, so a fourth mode reaches this dropdown and the four below in
   * one edit, and the bounds are the parse's own constants for #227's reason.
   */
  {
    key: 'search.inFiles.summaryNoticeMode',
    label: 'Replace summary notices',
    description:
      'Where throng reports a Find in Files replace: nowhere, as a toast, or in the panel.',
    group: 'Search',
    subgroup: 'Find in Files',
    control: 'select',
    allowedValues: DISPLAY_MODES,
    optionLabels: DISPLAY_MODE_LABELS,
    /*
     * FR-082b, the consent half — and the half the change request did not mention.
     *
     * This notice reports FAILURES: which files could not be written, and why. *Never display*
     * therefore silences a failure report exactly as `notifications.error.mode` does, and 030 FR-008
     * requires the user be told what that costs before it takes effect. Without this the gate keyed
     * to `^notifications\.` would simply not have applied here, and a user could switch failure
     * reporting off having been told nothing at all.
     */
    confirmWhen: { is: 'never' },
  },
  // Notifications (030 US1, #224)
  //
  // A mode and a duration per severity (057 FR-108 adds an OS switch to each, a fifth type and one switch
  // over them all), and every one of them exists because the old behaviour was
  // hardcoded: severity decided persistence, and everything below `error` vanished after a constant
  // nobody could change. A notice that disappeared before it was read was indistinguishable from one
  // that never happened, which is the bug — so the dwell is the USER's to set (Principle X).
  //
  // `error` and `warning` come first because they are the ones people change.
  {
    // 057 FR-109: one switch over every type's "OS Notify".
    key: 'notifications.os',
    label: 'Operating system notifications',
    description:
      "Let throng send OS notifications. Off sends none, whatever each type's OS Notify says.",
    group: 'Notifications',
    control: 'toggle',
  },
  {
    // 068 FR-021c: one duration for every toast, replacing the per-type durations.
    key: 'notifications.toastDurationMs',
    label: 'Toast duration',
    description:
      'How long a toast stays, paused while the pointer is over it or keyboard focus is inside it.',
    group: 'Notifications',
    // Bounded numeric, so a slider (018). The 500 ms step is at least 1% of the 29000 range (FR-091), divides
    // it exactly so the maximum is reachable, and lands on the shipped 3000. It constrains DRAGGING
    // only: the field beside it takes any integer in the bounds.
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in s.
    storedUnit: 'ms',
    display: 's',
    min: TOAST_DURATION_MIN_MS,
    max: TOAST_DURATION_MAX_MS,
    step: 500,
  },
  {
    // 068 FR-076: how wide every toast is.
    key: 'notifications.toastWidthPx',
    label: 'Toast width',
    description:
      'How wide every toast is, never more than half the window.',
    group: 'Notifications',
    // Bounded numeric, so a slider (018). The 10 px step is at least 1% of the 500 range (5, FR-090), divides it exactly so
    // the maximum is reachable, and lands on the shipped 520. It constrains DRAGGING only: the field beside it takes any
    // integer in the bounds.
    control: 'slider',
    // 077 FR-001, FR-005 — stored in px.
    storedUnit: 'px',
    display: 'own',
    min: TOAST_WIDTH_MIN_PX,
    max: TOAST_WIDTH_MAX_PX,
    step: 10,
  },
  {
    /*
     * 069 FR-052: the hover delay on notices. 25 ms steps across 0–1500, as `tabs.popoverDelayMs` (the same kind of
     * dwell, tuned the same way); the shipped 250 lands on 0 + 25×10.
     */
    key: 'notifications.hoverDelayMs',
    label: 'Notification hover delay',
    description:
      'How long the pointer must rest on a notification before it shows its whole text.',
    group: 'Notifications',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in ms.
    storedUnit: 'ms',
    display: 'ms',
    // 077 FR-012, R6 — a hover dwell: up to 10 s typed in the box, past the slider's 1.5 s.
    hardMax: 10000,
    min: NOTICE_HOVER_DELAY_MIN_MS,
    max: NOTICE_HOVER_DELAY_MAX_MS,
    step: 25,
  },
  {
    // 068 FR-026c: Dismiss all asks first, unless the user turns that off.
    key: 'notifications.confirmDismissAll',
    label: 'Confirm before dismissing all notifications',
    description:
      'Ask for confirmation before Dismiss all clears every notification in the Notifications panel.',
    group: 'Notifications',
    control: 'toggle',
  },
  {
    // 068 FR-031d: step 10 is at least 1% of the 480 range (4.8), divides it exactly, and lands on 100.
    key: 'notifications.panelLimit',
    label: 'Notifications panel limit',
    description:
      'The most notifications the panel keeps. Past it, throng drops the oldest and warns once.',
    group: 'Notifications',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in count.
    storedUnit: 'count',
    display: 'own',
    unitLabel: 'notifications',
    min: PANEL_LIMIT_MIN,
    max: PANEL_LIMIT_MAX,
    step: 10,
  },
  ...noticeDescriptors('error', 'Error'),
  ...noticeDescriptors('warning', 'Warning'),
  ...noticeDescriptors('info', 'Information'),
  ...noticeDescriptors('success', 'Success'),
  // 057 FR-111: one type for both kinds of attention mark; a Failed mark keeps the Error colour and icon.
  ...noticeDescriptors('attention', 'Attention'),
  {
    // 057 FR-095 — how a raised mark clears. 077 FR-021 (maintainer, 2026-11-21): under Notifications, beside the
    // Attention row that announces the mark, superseding 057 FR-108's and 069 FR-068's place for it under General.
    key: 'attention.clearDelayMs',
    label: 'Clear delay',
    description:
      'How long keyboard focus must stay in a marked panel before its mark clears.',
    group: 'Notifications',
    subgroup: 'Attention',
    control: 'slider',
    // 077 FR-001, FR-005 — stored in ms, shown in s, in half seconds (the shipped 1 s is a stop); any value from 0 to
    // 10,000 ms can still be typed.
    storedUnit: 'ms',
    display: 's',
    min: 0,
    max: 10000,
    step: 500,
  },

  {
    // #123 — the one diagnostics knob a user needs, and the reason it is a setting at all: the
    // build they are running is the one they cannot rebuild, so turning the detail up before
    // reproducing a fault has to be something they can do from here.
    key: 'diagnostics.logLevel',
    label: 'Log detail',
    description:
      'How much throng records in its log files. Logs never leave this machine.',
    group: 'Logging',
    control: 'select',
    allowedValues: [...LOG_LEVELS],
  },
  {
    key: 'diagnostics.maxFileBytes',
    label: 'Log file size',
    description:
      'How large a single log file may grow before throng starts a new one.',
    group: 'Logging',
    control: 'slider',
    // 077 FR-001 — stored in bytes, shown in MB, a quarter of a megabyte a step.
    storedUnit: 'bytes',
    display: 'MB',
    min: 262_144,
    // 4 MB a file rather than 8: the step has to stay aimable (the slider guard wants one step to
    // be at least 1% of the range), and 4 MB × the retention limit is already far more log than any
    // report needs.
    max: 4_194_304,
    step: 262_144,
    /*
     * 031 (#227) — a larger cap really is settable by hand, and now SAYS so.
     *
     * This was previously stated only in the comment above ("the parser accepts up to 64 MB"), which
     * the read-side guard cannot read. When #227 made declared ranges binding, that would have
     * silently rewritten a user's deliberate 64 MB log cap down to 4 MB on the next start — a
     * capability revoked by a change meant to be a safety net. The slider's ceiling constrains the
     * CONTROL; this constrains the FILE.
     */
    hardMin: 1024,
    hardMax: 67_108_864,
  },
  {
    // 066 FR-019 — supersedes 031 FR-015's `diagnostics.keepFiles` (066 FR-020). Days throng actually
    // ran, so coming back from a fortnight away still finds the last sessions' logs.
    key: 'diagnostics.keepDays',
    label: 'Days of logs kept',
    description:
      'How many days of logs to keep, counting days throng ran. throng deletes older logs.',
    group: 'Logging',
    control: 'slider',
    // 077 — a COUNT of the days throng ran (066 FR-019), not a span of time, so it stays a count.
    storedUnit: 'count',
    display: 'own',
    unitLabel: 'days',
    min: 1,
    max: 30,
    step: 1,
  },
  {
    // 066 FR-019a — the backstop for a crash loop, which can fill a day's worth of files in minutes.
    key: 'diagnostics.maxTotalBytes',
    label: 'Log folder limit',
    description:
      'The most space throng\'s logs may take. throng deletes the oldest first.',
    group: 'Logging',
    control: 'slider',
    // Steps of 50 MB: the slider guard wants a step of at least 1% of the range. 077 FR-001 — stored in bytes.
    storedUnit: 'bytes',
    display: 'MB',
    min: 52_428_800,
    max: 2_097_152_000,
    step: 52_428_800,
    // A larger cap is settable by hand, as for the file size above.
    hardMin: 1_048_576,
    hardMax: 68_719_476_736,
  },
  ...RESOURCE_MONITOR_DESCRIPTORS,
];
