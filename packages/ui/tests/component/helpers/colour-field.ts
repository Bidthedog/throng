/**
 * Driving the shared colour control (`common/colour-picker.tsx`) from a component test.
 *
 * The field is one button; the hex box, Clear and the readouts live in the picker it opens, portaled to the body. So a
 * test that types a hex value opens the picker first, and a test that reads the value reads the field's `data-colour`.
 */
import { fireEvent, screen } from '@testing-library/react';

/** The colour the field shows, as stored (`''` while none is set). */
export function colourOf(testId: string): string {
  return screen.getByTestId(testId).getAttribute('data-colour') ?? '';
}

/** Open the field's picker, if it is not open already, and return its hex box. */
export function openColourHex(testId: string): HTMLInputElement {
  if (screen.queryByTestId(`${testId}-picker`) === null) fireEvent.click(screen.getByTestId(testId));
  return screen.getByTestId(`${testId}-hex`) as HTMLInputElement;
}

/** Type `hex` into the field's hex box and finish the entry, as a user leaving the box does. */
export function enterColour(testId: string, hex: string): void {
  const box = openColourHex(testId);
  fireEvent.focus(box);
  fireEvent.change(box, { target: { value: hex } });
  fireEvent.blur(box);
}
