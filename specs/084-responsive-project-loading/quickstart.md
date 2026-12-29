# Quickstart: proving Responsive Project Loading

Prerequisites: the worktree is built (`npm run build`), and its own throng is not running.

1. **Behaviour, everywhere**: run the unit, component and integration files named in [tasks.md](tasks.md) with
   `npm run test:<project> -- <file>`. Expected: green.
2. **The measured limits, on a reference machine**:
   `THRONG_E2E_RETRIES=0 npx playwright test packages/ui/tests/e2e/project-load-responsiveness.e2e.ts --workers=1`.
   Expected: the printed longest stall in UI main and in the renderer is under 100 ms for the open, both switches and
   the toggle. On CI the measurement is skipped.
3. **By eye**: open a large project from a cold start. The glyph answers the click, a bar and a status replace the path
   if the open takes over 250 ms, and another project can be opened meanwhile. Collapse and expand a category: it moves
   at once.
