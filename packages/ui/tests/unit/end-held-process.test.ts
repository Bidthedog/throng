/** Layer: unit — what the last quit event does, over fakes; the real process is end-held-process.integration.test.ts. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { endHeldProcess } from '../../src/main/end-held-process.js';

function quit(isHeld: boolean): string[] {
  const did: string[] = [];
  endHeldProcess({ isHeld: () => isHeld, flushStorage: () => did.push('flush'), log: () => undefined, end: () => did.push('end') });
  return did;
}

it('leaves a process nothing holds to end the ordinary way', () => {
  expect(quit(false)).toEqual([]);
});

it('writes what the windows stored before it ends a held process', () => {
  expect(quit(true)).toEqual(['flush', 'end']);
});

it('is asked on the last quit event, about the same search the app uses', () => {
  const main = readFileSync(join(import.meta.dirname, '../../src/main/main.ts'), 'utf8');
  expect(main).toMatch(/app\.on\('quit', \(\) =>\s+endHeldProcess\(\{\s+isHeld: \(\) => programDetection\.hasUnansweredFolder/);
  expect(main).toMatch(/detection: programDetection,/);
});
