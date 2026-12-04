/**
 * 083 FR-031 — every control that destroys, deletes or removes something turns the theme's `danger` colour under the
 * pointer, a button and a menu row alike. What marks one is its action's name: a label or title that starts with
 * Destroy, Delete or Remove ("Destroy panel", "Delete Category", "Remove project"). Not its icon: the ✕ that draws
 * Destroy also draws Reset Language and a colour field's Clear, and a panel's Destroy draws the window ✕.
 *
 * `IconButton` and the context menu derive `data-destructive` from this; a plain `<button>` carries it by hand
 * (`DESTRUCTIVE_ATTR`). `theme.css` draws the hover.
 */
const DESTRUCTIVE = /^(Destroy|Delete|Remove)\b/;

export function isDestructiveLabel(label: string | undefined): boolean {
  return label !== undefined && DESTRUCTIVE.test(label.trim());
}

/** The attribute a destructive control carries, for a `<button>` written by hand. */
export const DESTRUCTIVE_ATTR = { 'data-destructive': 'true' } as const;
