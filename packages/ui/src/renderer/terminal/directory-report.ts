import { flavourAcceptsDirectoryReports, parseDirectoryReport } from '@throng/core';

/**
 * 082 FR-008, FR-009 — the decision for an OSC 9 payload. `'not-ours'`: not a directory report (a notification), left to
 * its own handler. A string: the directory to record. `null`: a report to ignore and never remember.
 */
export function acceptDirectoryReport(
  payload: string,
  from: { flavourId: string; shellIntegration: boolean; token: string | undefined },
): string | 'not-ours' | null {
  const marker = '9;';
  if (!payload.startsWith(marker)) return 'not-ours';
  if (!flavourAcceptsDirectoryReports(from.flavourId, from.shellIntegration)) return null;
  // The shell's integration puts this terminal's token ahead of the path; output a program prints does not know it.
  const prefix = `${marker}${from.token ?? ''};`;
  if (from.token === undefined || from.token === '' || !payload.startsWith(prefix)) return null;
  return parseDirectoryReport(payload.slice(prefix.length));
}
