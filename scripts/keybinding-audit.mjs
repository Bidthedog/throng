// Writes specs/083-keyboard-review/audit.md (083 FR-002). Run after a core build:
//
//   node scripts/keybinding-audit.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as core from '../packages/core/dist/index.js';
import { renderKeybindingAudit } from './keybinding-audit-lib.mjs';

const spec = resolve(dirname(fileURLToPath(import.meta.url)), '../specs/083-keyboard-review');
const notes = JSON.parse(readFileSync(resolve(spec, 'audit-notes.json'), 'utf8'));
writeFileSync(resolve(spec, 'audit.md'), renderKeybindingAudit(core, notes), 'utf8');
console.log(`[keybinding-audit] wrote ${resolve(spec, 'audit.md')}`);
