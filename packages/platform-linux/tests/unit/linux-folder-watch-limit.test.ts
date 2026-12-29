/** How many folders a Linux user may follow for changes, as the kernel states it (#922). */
import { describe, expect, it } from 'vitest';
import { linuxFolderWatchLimit } from '../../src/linux-folder-watch-limit.js';

describe('linuxFolderWatchLimit', () => {
  it('is the number the kernel gives', () => {
    expect(linuxFolderWatchLimit(() => '65536\n')).toBe(65536);
  });

  it.each(['', 'none', '0', '-1'])('is unknown when the kernel says %j', (text) => {
    expect(linuxFolderWatchLimit(() => text)).toBeNull();
  });

  it('is unknown when it cannot be read', () => {
    expect(linuxFolderWatchLimit(() => { throw new Error('EACCES'); })).toBeNull();
  });
});
