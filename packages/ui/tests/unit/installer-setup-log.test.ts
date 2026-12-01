/**
 * 082 FR-023, SC-009 — a released installer writes no file in a place another account can create or read. The setup log
 * is compiled only into verification builds, and there it sits in the installing account's own temp folder.
 *
 * Layer: unit — assertions over the installer script's text and the hand-test driver's source; nothing runs.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const nsh = readFileSync(join(root, 'packaging', 'installer.nsh'), 'utf8');
const driver = readFileSync(join(root, 'scripts', 'verify-hand-tests.mjs'), 'utf8');
const macro = /!macro throngSetupLog text[\s\S]*?!macroend/.exec(nsh)?.[0] ?? '';

describe('the setup log', () => {
  it('is found', () => {
    expect(macro).not.toBe('');
  });

  it('names no folder another account can write', () => {
    expect(nsh).not.toMatch(/Users\\Public/i);
    expect(nsh).not.toMatch(/ProgramData/i);
    expect(driver).not.toMatch(/Users\\\\Public/i);
  });

  it('writes only in a verification build, and nothing otherwise', () => {
    const verify = /!if "\$\{THRONG_VERIFY\}" == "1"([\s\S]*?)!else([\s\S]*?)!endif/.exec(macro);
    expect(verify, 'the macro branches on THRONG_VERIFY').not.toBeNull();
    expect(verify![1]).toContain('FileOpen');
    expect(verify![2]).not.toContain('FileOpen');
    expect(verify![2]).not.toContain('FileWrite');
  });

  it('is taken from the build environment, so a release build never sets it', () => {
    expect(nsh).toContain('!define THRONG_VERIFY "$%THRONG_VERIFY_BUILD%"');
  });

  it('sits in the installing account’s own temp folder, which the driver reads from the same place', () => {
    expect(macro).toContain('$TEMP\\throng-setup.log');
    expect(driver).toMatch(/const SETUP_LOG = join\(process\.env\.TEMP/);
  });

  it('is also made in the folder a second account’s setup uses as its temp folder, and kept from there', () => {
    expect(driver).toContain("join(sharedDir, 'throng-setup.log')");
    expect(readFileSync(join(root, 'scripts', 'verify-scope-steps.mjs'), 'utf8')).toContain('TEMP: sharedDir');
  });
});
