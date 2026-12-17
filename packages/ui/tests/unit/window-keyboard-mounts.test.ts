/**
 * 083 slice 1 row 4 — a sub-workspace window has the main window's keyboard model: the section ring, the arrows inside
 * a group, the four modes and Esc stepping out. Both windows mount the same two hooks on their root, which carries the
 * sections-root marker; a window mounting neither had no ring and no modes at all.
 *
 * Layer: unit — the two window roots' source. Mounting a whole window needs its services, its daemon client and its
 * workspace store; what the hooks do once mounted is `tab-groups.test.ts`'s and `keyboard-mode.test.ts`'s.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const RENDERER = resolve(__dirname, '../../src/renderer');
const WINDOWS = ['app.tsx', 'subworkspace-app.tsx'];

describe('every workspace window mounts the keyboard model', () => {
  it.each(WINDOWS)('%s mounts the ring and the groups on a sections root', (file) => {
    const source = readFileSync(resolve(RENDERER, file), 'utf8');
    expect(source).toMatch(/useTabGroups\((\w+)\);/);
    const ref = /useAppSections\((\w+)\);/.exec(source)?.[1];
    expect(ref).toBeDefined();
    expect(source).toContain(`useTabGroups(${ref});`);
    expect(source).toMatch(new RegExp(`ref=\\{${ref}\\} \\{\\.\\.\\.\\{ \\[SECTIONS_ROOT\\]: '' \\}\\}`));
  });

  // 083 manual test — the mode pill lives in the status bar, and a sub-workspace window had none.
  it.each([
    ['app.tsx', '<StatusBar />'],
    ['subworkspace-app.tsx', '<SubWorkspaceStatusBar />'],
  ])('%s draws a status bar that names the keyboard mode', (file, bar) => {
    expect(readFileSync(resolve(RENDERER, file), 'utf8')).toContain(bar);
  });
});
