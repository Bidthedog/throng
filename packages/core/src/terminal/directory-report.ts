import { BUILTIN_SHELL_INTEGRATION, BUILTIN_SHELL_INTEGRATION_ENV } from './command-recipe.js';

/**
 * Whether this flavour changes a panel's directory BY REPORT (082 FR-008): it is one whose shell integration emits the
 * report, and that integration is on. Every other flavour's directory comes from observing the shell, never from what the
 * terminal prints.
 */
export function flavourAcceptsDirectoryReports(flavourId: string, shellIntegrationEnabled: boolean): boolean {
  if (!shellIntegrationEnabled) return false;
  return BUILTIN_SHELL_INTEGRATION[flavourId] !== undefined || BUILTIN_SHELL_INTEGRATION_ENV[flavourId] !== undefined;
}

// eslint-disable-next-line no-control-regex -- a control character in a reported path is what is being refused
const CONTROL = /[\u0000-\u001f\u007f]/;
const DRIVE = /^[A-Za-z]:[\\/]/;
const UNC = /^\\\\[^\\/?]+[\\/][^\\/]+/;

/**
 * The directory a report names, or `null` when it is not an absolute path this machine can open (082 FR-009): a relative
 * path, a URI of another scheme, a malformed report. A drive path and a network share path are absolute.
 */
export function parseDirectoryReport(payload: string): string | null {
  const reported = payload.trim();
  if (reported === '' || CONTROL.test(reported)) return null;
  if (DRIVE.test(reported) || UNC.test(reported)) return reported;
  if (reported.startsWith('/') && !reported.startsWith('//')) return reported;
  return null;
}
