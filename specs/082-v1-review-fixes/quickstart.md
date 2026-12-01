# Quickstart: validating spec 082 locally

Run everything from the worktree root. Nothing here pushes.

## Inner loop (per task)

```bash
td run --runner unit --scope file --target <test-file>
td run --runner component --scope file --target <test-file>
npx tsc --noEmit -p packages/<pkg>
```

## Local gates before the branch is merge-ready

```bash
npm run lint
npm run typecheck                       # only while no throng from this worktree is open
npx vitest run --project unit --project unit-isolated
npx vitest run --project component
npx vitest run --project contract
npx vitest run --project integration <files the change touches>
```

E2E: only the specs covering each user-visible change, one worker, `npx playwright test <spec> --workers=1`, after
`npm run build`. The full three-platform `pipeline.yml` run waits for the maintainer's push.

## Scenarios to see by hand

| Story | Check |
|---|---|
| US1 | Ctrl+click a link to a binary in a project: the file manager shows it selected, one not-run notice, nothing starts |
| US2 | Ctrl+click `\\otherhost\share\x.txt` in a terminal: the link prompt names the host; Cancel contacts nothing |
| US3 | First start on a clean profile: the program-path dialog lists each program, Esc does nothing, Confirm stores them |
| US5 | Paste two lines at a prompt with bracketed paste off: the paste prompt appears; Cancel sends nothing |
| US16 | Destroy a tab holding a dirty editor and a running terminal: save prompt first, then the shell is gone |
| US18 | Switch theme in Preferences without editing: Revert stays disabled |
| US29 | Drop three files on an editor: three editors |

The manual test plan (step 11 of the run) expands these into signed-off groups.
