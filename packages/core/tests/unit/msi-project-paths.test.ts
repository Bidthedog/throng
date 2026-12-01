/**
 * 082 FR-021, FR-022, SC-009 — the MSI's in-use check and elevation step carry a folder name with a dollar sign, a
 * backtick or a single quote intact, and a failed elevation leaves the wizard on the scope page with the reason.
 *
 * Layer: unit — assertions over the transformed project text. Windows Installer and PowerShell are not available here,
 * so what these prove is the shape that carries a path literally: the path reaches PowerShell as a single-quoted
 * here-string, which expands nothing, and never inside a double-quoted string, which expands `$` and the backtick.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ELEVATION_DECLINED_TEXT, transformMsiProject } from '../../src/config/msi-project.js';

const FIXTURE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'msi-template-output.wxs'), 'utf8');
const out = transformMsiProject(FIXTURE);

const action = (id: string): string => new RegExp(`<CustomAction Id="${id}"[^>]*>`).exec(out)?.[0] ?? '';
const script = (id: string): string => new RegExp(`Id="${id}" Value="([^"]*)"`).exec(out)?.[1] ?? '';

describe.each([
  ['ThrongInUseCheck', 'THRONG_INUSE_ROOT'],
  ['ThrongElevate', 'OriginalDatabase'],
])('%s hands its path over literally', (id, property) => {
  it('passes the script encoded and the path as one quoted argument after it', () => {
    expect(action(id)).toMatch(/-EncodedCommand \[\w+Encoded\] &quot;\[/);
    expect(action(id)).toContain(`&quot;[${property}`);
    expect(action(id)).not.toContain('-Command');
  });

  it('has PowerShell read the path from its own command line, never parse it as code', () => {
    const encoded = new RegExp(`Id="${id.replace('Check', 'Encoded').replace('ThrongElevate', 'ThrongElevateEncoded')}" Value="([^"]*)"`).exec(out)?.[1] ?? '';
    const text = Buffer.from(encoded, 'base64').toString('utf16le');
    expect(text).toContain('[Environment]::GetCommandLineArgs()');
    expect(text.endsWith(' $a')).toBe(true);
    expect(text).not.toContain(property);
  });
});

describe('the elevation step on failure', () => {
  const elevate = script('ThrongElevateScript');

  it('waits to see the elevated install stay up, and treats one that ends at once as a failure', () => {
    expect(elevate).toContain('-PassThru');
    expect(elevate).toContain('WaitForExit');
    expect(elevate).toContain('throw');
  });

  it('closes this wizard only after that check, so a failure leaves it on the scope page', () => {
    expect(elevate.indexOf('WaitForExit')).toBeLessThan(elevate.indexOf('Stop-Process'));
    expect(elevate.indexOf('Stop-Process')).toBeLessThan(elevate.indexOf('catch'));
  });

  it('says why the machine-wide install did not proceed, whichever way it failed', () => {
    expect(ELEVATION_DECLINED_TEXT).toMatch(/administrator approval/);
    expect(ELEVATION_DECLINED_TEXT).toMatch(/could not start|did not start/i);
    expect(ELEVATION_DECLINED_TEXT).toMatch(/Nothing has been installed/);
  });
});
