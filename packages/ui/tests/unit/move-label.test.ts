/**
 * 083 manual test — the Move rows on the tab, project and sub-workspace menus name what they move.
 */
import { describe, expect, it } from 'vitest';
import { MOVE_LABEL_NAME_LIMIT, moveLabel } from '../../src/renderer/common/move-in-list.js';

describe('moveLabel', () => {
  it('names the item and the direction', () => {
    expect(moveLabel('api', 'Left')).toBe("Move 'api' Left");
    expect(moveLabel('Backend', 'Down')).toBe("Move 'Backend' Down");
  });

  it('keeps a name at the limit whole', () => {
    const name = 'n'.repeat(MOVE_LABEL_NAME_LIMIT);
    expect(moveLabel(name, 'Up')).toBe(`Move '${name}' Up`);
  });

  it('cuts a longer name to the limit and ends it in an ellipsis', () => {
    const name = 'n'.repeat(MOVE_LABEL_NAME_LIMIT + 5);
    expect(moveLabel(name, 'Right')).toBe(`Move '${'n'.repeat(MOVE_LABEL_NAME_LIMIT)}…' Right`);
  });
});
