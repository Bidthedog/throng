import { describe, expect, it } from 'vitest';
import { classifyLocality, type HostLocalityFacts } from '../../../src/links/host-locality.js';

/**
 * 082 FR-005a — whether a link's location is on another machine, decided from its spelling and the OS's own record of
 * drives and mounts. Nothing is contacted: the function takes facts and answers.
 *
 * Layer: unit — a pure function over plain values.
 */
const FACTS: HostLocalityFacts = {
  identity: {
    hostNames: ['devbox', 'devbox.corp.example'],
    addresses: ['192.168.1.20', 'fe80::1'],
    wslHosts: ['wsl$', 'wsl.localhost'],
  },
  networkVolumes: ['Z:\\', 'y:', '/mnt/nas', '/Volumes/share'],
};

const remote = (target: string) => classifyLocality(target, FACTS);

describe('another machine (FR-005a)', () => {
  it.each([
    ['\\\\fileserver\\share\\a.txt', 'fileserver'],
    ['//fileserver/share/a.txt', 'fileserver'],
    ['file://fileserver/share/a.txt', 'fileserver'],
    ['\\\\10.0.0.9\\c$\\a.txt', '10.0.0.9'],
    ['\\\\?\\UNC\\fileserver\\share\\a.txt', 'fileserver'],
  ])('counts %s as a spelled host', (target, host) => {
    expect(remote(target)).toMatchObject({ kind: 'remote', host });
  });

  it.each(['Z:\\docs\\a.txt', 'z:/docs/a.txt', 'Y:\\a.txt'])('counts %s on a mapped drive', (target) => {
    expect(remote(target).kind).toBe('remote');
  });

  it.each(['/mnt/nas/a.txt', '/mnt/nas', '/Volumes/share/x/y.txt'])('counts %s on a network mount', (target) => {
    expect(remote(target).kind).toBe('remote');
  });

  it('names the same machine the same way for every spelling', () => {
    const keys = ['\\\\FileServer\\a\\x', '//fileserver/b/y', 'file://FILESERVER/c/z'].map((t) => {
      const r = remote(t);
      return r.kind === 'remote' ? r.key : '';
    });
    expect(new Set(keys).size).toBe(1);
  });
});

describe('this computer (FR-005a)', () => {
  it.each([
    '\\\\localhost\\c$\\a.txt',
    '//localhost/share/a.txt',
    'file://localhost/a.txt',
    'file:///a.txt',
    '\\\\127.0.0.1\\c$\\a.txt',
    '\\\\127.9.9.9\\c$\\a.txt',
    '\\\\[::1]\\c$\\a.txt',
    '\\\\devbox\\share\\a.txt',
    '\\\\DEVBOX.corp.example\\share\\a.txt',
    '\\\\192.168.1.20\\share\\a.txt',
    '\\\\wsl$\\Ubuntu\\home\\a.txt',
    '\\\\wsl.localhost\\Ubuntu\\home\\a.txt',
    '\\\\?\\C:\\a.txt',
    'C:\\a.txt',
    '/home/me/a.txt',
    'relative/a.txt',
    '/mnt/nas-not/a.txt',
  ])('counts %s as local', (target) => {
    expect(remote(target)).toEqual({ kind: 'local' });
  });

  it('counts the short name of this computer as local, and a different short name as remote', () => {
    expect(remote('\\\\devbox\\s\\a')).toEqual({ kind: 'local' });
    expect(remote('\\\\devbox2\\s\\a').kind).toBe('remote');
  });
});
