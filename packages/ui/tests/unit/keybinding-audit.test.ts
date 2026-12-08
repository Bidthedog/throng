/**
 * The audit table's drift test (083 FR-002, SC-001): `specs/083-keyboard-review/audit.md` is exactly what the
 * generator renders from the shipped defaults today. Regenerate with `node scripts/keybinding-audit.mjs`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as core from '@throng/core';
import { describe, expect, it } from 'vitest';
import { renderKeybindingAudit } from '../../../../scripts/keybinding-audit-lib.mjs';

const SPEC = resolve(process.cwd(), 'specs/083-keyboard-review');
const notes = JSON.parse(readFileSync(resolve(SPEC, 'audit-notes.json'), 'utf8')) as Record<string, unknown>;

describe('the key binding audit (083 FR-002)', () => {
  it('holds a note for every registered command, and none for a command that is gone', () => {
    expect(Object.keys(notes).sort()).toEqual(Object.keys(core.COMMAND_SCOPES).sort());
  });

  it('matches what the generator renders from the shipped defaults', () => {
    // A Windows checkout gives the file CRLF endings; the generator writes LF.
    const audit = readFileSync(resolve(SPEC, 'audit.md'), 'utf8').replace(/\r\n/g, '\n');
    expect(audit).toBe(renderKeybindingAudit(core, notes));
  });
});
