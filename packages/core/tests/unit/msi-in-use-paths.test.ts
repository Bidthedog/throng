/**
 * 082 FR-021, SC-009 — the in-use check finds a running copy under a folder whose name holds a dollar sign, a backtick or a
 * single quote: the folder reaches the check as one literal value, and the check passes it on as one argument.
 *
 * Layer: unit — assertions over the script text; PowerShell is not available here. The here-string shape of the call is
 * proved in msi-project-paths.test.ts, so this file covers the script that receives it.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { transformMsiProject } from '../../src/config/msi-project.js';

const FIXTURE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'msi-template-output.wxs'), 'utf8');
const out = transformMsiProject(FIXTURE);
const script = (/Id="ThrongInUseScript" Value="([^"]*)"/.exec(out)?.[1] ?? '').replace(/&amp;/g, '&').replace(/&apos;/g, "'");

describe('the in-use script', () => {
  it('takes the folder as a parameter, not spliced into its own text', () => {
    expect(script.startsWith('& { param($p)')).toBe(true);
    expect(script).toContain('GetFullPath($p)');
  });

  it('hands the folder to the copy’s helper as one argument, through a variable', () => {
    expect(script).toContain('& $node $helper --nsis $root');
    expect(script).not.toMatch(/--nsis ['"]/);
  });

  it('builds every later path from the variable, never from a literal folder', () => {
    expect(script).toMatch(/Join-Path \$root/);
    expect(script).not.toMatch(/THRONG_INUSE_ROOT/);
  });

  it('is called with the folder as a separate quoted argument after the encoded script', () => {
    const call = /<CustomAction Id="ThrongInUseCheck"[^>]*>/.exec(out)?.[0] ?? '';
    expect(call).toContain('-EncodedCommand [ThrongInUseEncoded] &quot;[THRONG_INUSE_ROOT].&quot;');
  });
});
