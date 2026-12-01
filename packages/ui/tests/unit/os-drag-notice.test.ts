import { describe, expect, it } from 'vitest';
import { osDragRefusalMessage } from '../../src/renderer/explorer/os-drag-notice.js';

/** 082 FR-013, US24 (L6) — each refused drag says the state that stopped it, never what the user may not do. */
describe('the refused-drag sentence', () => {
  it.each([
    [{ outside: 'a/link' }, 'a/link lies outside this project, so nothing was dragged.'],
    [{ unresolved: 'gone.txt' }, 'gone.txt could not be found, so nothing was dragged.'],
    [{ refused: 'root' as const }, 'That is the project folder itself, so nothing was dragged.'],
    [{ refused: 'noProject' as const }, 'No project is open, so nothing was dragged.'],
  ])('%j', (outcome, sentence) => {
    expect(osDragRefusalMessage(outcome)).toBe(sentence);
  });

  it('says nothing for a drag that started or was empty', () => {
    expect(osDragRefusalMessage({})).toBeNull();
    expect(osDragRefusalMessage(undefined)).toBeNull();
  });
});
