import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Read from source: the handler is registered inside `main.ts`'s window setup, which has no seam a unit test can drive
 * without an Electron app. What Terminate all sends is proved in `terminate-steps.test.ts`.
 */
const main = readFileSync(fileURLToPath(new URL('../../src/main/main.ts', import.meta.url)), 'utf8');

describe('067 — one shutdown at a time', () => {
  it('ignores a second close while one is in progress', () => {
    const handler = main.slice(main.indexOf("mainWindow.on('close', (e) => {"));
    const body = handler.slice(0, handler.indexOf("webContents.send('throng:appClose:begin')"));
    expect(body).toContain('if (activeShutdown) return;');
  });
});
