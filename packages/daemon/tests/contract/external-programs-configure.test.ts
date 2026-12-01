import { describe, expect, it, vi } from 'vitest';
import { EXTERNAL_PROGRAMS_CONFIGURE_METHOD, TERMINAL_ATTACH_METHOD } from '@throng/ipc-contract';
import { ExternalProgramResolver, ExternalProgramsIpcService } from '../../src/external-program-resolver.js';
import { RpcRouter } from '../../src/rpc-router.js';

/** Layer: contract. The UI-to-component message (contracts/ipc.md) and the promise that nothing starts before it. */
function setup() {
  const resolver = new ExternalProgramResolver(() => true);
  const router = new RpcRouter();
  const attach = vi.fn(() => ({ started: true }));
  router.register(TERMINAL_ATTACH_METHOD, attach);
  new ExternalProgramsIpcService(resolver).register(router);
  const call = (method: string, params: unknown) => router.handle({ jsonrpc: '2.0', id: 1, method, params });
  return { resolver, attach, call };
}

const attachParams = { panelId: 'p', projectId: 'q', launch: { file: '/bin/bash', cwd: '/', args: [], env: {} } };

describe('externalPrograms.configure', () => {
  it('starts no terminal before the map arrives', async () => {
    const { attach, call, resolver } = setup();
    const response = await call(TERMINAL_ATTACH_METHOD, attachParams);
    expect(response.error).toBeDefined();
    expect(attach).not.toHaveBeenCalled();
    expect(resolver.isConfigured()).toBe(false);
  });

  it('lets a terminal start once the map has arrived', async () => {
    const { attach, call, resolver } = setup();
    const configured = await call(EXTERNAL_PROGRAMS_CONFIGURE_METHOD, { paths: { 'shell:bash': '/bin/bash' } });
    expect(configured.result).toEqual({ configured: true });
    expect(resolver.isConfigured()).toBe(true);
    const response = await call(TERMINAL_ATTACH_METHOD, attachParams);
    expect(response.error).toBeUndefined();
    expect(attach).toHaveBeenCalledTimes(1);
  });

  it('answers from the latest map, and an empty or missing path is not set', async () => {
    const { resolver, call } = setup();
    await call(EXTERNAL_PROGRAMS_CONFIGURE_METHOD, { paths: { git: '/usr/bin/git', sh: '' } });
    expect(resolver.resolve('git')).toEqual({ kind: 'ok', path: '/usr/bin/git' });
    expect(resolver.resolve('sh')).toEqual({ kind: 'notSet', id: 'sh' });
    await call(EXTERNAL_PROGRAMS_CONFIGURE_METHOD, { paths: {} });
    expect(resolver.resolve('git')).toEqual({ kind: 'notSet', id: 'git' });
  });

  it('refuses a map that is not a record of text', async () => {
    const { call, resolver } = setup();
    expect((await call(EXTERNAL_PROGRAMS_CONFIGURE_METHOD, { paths: { git: 4 } })).error).toBeDefined();
    expect((await call(EXTERNAL_PROGRAMS_CONFIGURE_METHOD, {})).error).toBeDefined();
    expect(resolver.isConfigured()).toBe(false);
  });

  it('releases work waiting for the map', async () => {
    const { resolver, call } = setup();
    let released = false;
    void resolver.whenConfigured().then(() => {
      released = true;
    });
    await Promise.resolve();
    expect(released).toBe(false);
    await call(EXTERNAL_PROGRAMS_CONFIGURE_METHOD, { paths: {} });
    await Promise.resolve();
    expect(released).toBe(true);
  });
});
