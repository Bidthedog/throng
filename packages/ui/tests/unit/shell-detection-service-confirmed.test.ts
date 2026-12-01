/**
 * 082 FR-014, FR-014b1 — the Flavour dropdown offers a built-in shell only from the path the user confirmed.
 *
 * Layer: unit — the real service over a fake detection and config store.
 */
import { describe, expect, it } from 'vitest';
import type { IConfigStore, IShellDetection } from '@throng/core';
import { createShellDetectionService } from '../../src/main/shell-detection-service.js';

const DETECTION = {
  detectInstalledShells: async () => [
    { id: 'bash', label: 'Bash', file: '/bin/bash', defaultArgs: [] },
    { id: 'zsh', label: 'Zsh', file: '/bin/zsh', defaultArgs: [] },
  ],
} as unknown as IShellDetection;

const service = (paths: Record<string, string>) =>
  createShellDetectionService({
    detection: DETECTION,
    platform: 'linux',
    configStore: {
      read: async (_key: unknown, _defaults: unknown, parse: (raw: unknown) => unknown) => parse({ externalPrograms: { paths } }),
    } as unknown as IConfigStore,
  });

describe('built-in shells and the confirmed paths', () => {
  it('offers no built-in shell before the user has confirmed any', async () => {
    expect((await service({}).listFlavours()).map((f) => f.id)).toEqual([]);
  });

  it('starts a shell from the path the user confirmed, not the one detection found', async () => {
    const flavours = await service({ 'shell:bash': '/opt/bash', 'shell:zsh': '/bin/zsh' }).listFlavours();
    expect(flavours.map((f) => [f.id, f.file])).toEqual([
      ['bash', '/opt/bash'],
      ['zsh', '/bin/zsh'],
    ]);
  });

  it('leaves out a shell the user cleared', async () => {
    const flavours = await service({ 'shell:bash': '/bin/bash', 'shell:zsh': '' }).listFlavours();
    expect(flavours.map((f) => f.id)).toEqual(['bash']);
  });

  it('answers the settings editor from the same confirmed set', async () => {
    const detected = await service({ 'shell:bash': '/opt/bash' }).listDetectedFlavours();
    expect(detected).toEqual([{ id: 'bash', label: 'Bash', file: '/opt/bash' }]);
  });
});
