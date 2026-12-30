import { describe, expect, it } from 'vitest';
import { keepAbsoluteSearchPath } from '../../src/main/session-path.js';

describe('keepAbsoluteSearchPath', () => {
  it.each([
    ['./node_modules/.bin:/usr/bin', '/usr/bin'],
    ['.:/home/dev/bin:/usr/bin', '/home/dev/bin:/usr/bin'],
    [':/usr/bin::/bin:', '/usr/bin:/bin'],
    ['/usr/bin:/bin', '/usr/bin:/bin'],
    ['.', '/usr/local/bin:/usr/bin:/bin'],
    ['', '/usr/local/bin:/usr/bin:/bin'],
  ])('keeps the absolute folders of "%s", and hands back what the session set', (given, kept) => {
    const env: NodeJS.ProcessEnv = { PATH: given, HOME: '/home/dev' };
    expect(keepAbsoluteSearchPath(env, 'linux')).toEqual({ PATH: given });
    expect(env).toEqual({ PATH: kept, HOME: '/home/dev' });
  });

  it('changes nothing where the OS opens items without a search path, or where there is none', () => {
    const env: NodeJS.ProcessEnv = { PATH: '.:/usr/bin' };
    expect(keepAbsoluteSearchPath(env, 'darwin')).toEqual({});
    expect(env.PATH).toBe('.:/usr/bin');
    expect(keepAbsoluteSearchPath({}, 'linux')).toEqual({});
  });
});
