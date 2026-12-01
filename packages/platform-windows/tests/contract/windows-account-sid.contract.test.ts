import { describe, expect, it } from 'vitest';
import { skipUnlessWindows } from '@throng/core/testing';
import { windowsAccountSid } from '@throng/platform-windows';

// Layer: contract — only the real koffi over a real token can show a wrong read of native memory; the unit test's stand-in
// models koffi's decode rules but cannot fault. The endpoint names derive from this SID (082 FR-026), so the daemon and UI
// main read it before anything listens; a wrong read there crashed both with an access violation (0xC0000005).
describe.skipIf(skipUnlessWindows('reads a Windows access token'))('windowsAccountSid', () => {
  it('reads this account’s SID in its string form, the same each time', () => {
    const sid = windowsAccountSid();
    expect(sid).toMatch(/^S-1-5-\d+(-\d+)+$/);
    expect(windowsAccountSid()).toBe(sid);
  });
});
