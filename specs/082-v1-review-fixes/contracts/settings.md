# Contract: settings added by spec 082

Each needs a descriptor in `packages/core/src/config/settings-metadata.ts` (configuration-editor completeness gate) and
a `docs/preferences.md` entry (docs-currency test).

| Key | Type | Default | Group | Label | Description |
|---|---|---|---|---|---|
| `confirmations.openFileInOs` | boolean | `true` | Confirmations | Ask before opening a file in the OS | Ask before throng hands a file it cannot open to the OS. Open in OS Default Program never asks. |
| `confirmations.multiLinePaste` | boolean | `true` | Confirmations | Ask before a multi-line paste | Ask before pasting text with a line break into a terminal that has not turned on bracketed paste. |
| `externalPrograms.paths` | record of string | `{}` | External programs (new group) | External programs | Absolute path of each program throng starts. You confirm them; throng never changes them. |
| `externalPrograms.autoEmpty` | string[] | `[]` | (hidden internal; editor shows it read-only within the External programs editor) | — | Programs confirmed empty because nothing was found; throng looks for these again at start-up. |

`externalPrograms.autoEmpty` is bookkeeping rather than a user choice. Its descriptor marks it `editor: 'internal'`
so the completeness test counts it, and the External programs editor reflects it: a cleared row leaves the list.

Descriptions stay under the 100-character limit (`description-length.test.ts`); the detail lives in
`docs/preferences.md`.
