---
description: Implement and visually verify UI screens against design reference frames using Playwright MCP and design-diff scripts.
argument-hint: '<screen-ids, e.g. E01 E03>'
---

# Implement Design Workflow

Target screens: `$ARGUMENTS`

If `$ARGUMENTS` is empty, stop and ask the user which screen IDs from `design/screen-map.json` to implement.

## Hard Constraints

- Respect `.agents/rules/design-guardrails.md`: never edit `apps/backend/**` or `apps/core-banking/**`.
- Keep changes minimal and scoped to the requested screens in `apps/client/**` (or `apps/panel/**` when explicitly mapped).
- Store temporary screenshots in `.playwright-mcp/` and diff outputs in `.design-diff/`.

## Step-by-Step Procedure

1. **Load Screen Specifications**
   - Read `design/screen-map.json`.
   - Resolve each ID in `$ARGUMENTS` to its `route`, `fixture`, `viewport`, `themes`, `testData`, `masks`, `knownDiff`, and reference frame paths under `design/frames/`.
   - If a requested ID is missing from `design/screen-map.json`, stop and report it.

2. **Inspect Reference & Current Code**
   - Open the existing route component(s) and layout/styles for each target screen.
   - Read the reference PNG frame(s) (`light` and `dark` if present) and note layout hierarchy, spacing, typography, colors, borders, and alignment.

3. **Implement UI Changes**
   - Update only the frontend files needed to match the reference design faithfully.
   - Follow existing repository conventions (TypeScript strict mode, existing styles/tokens, no unrequested dependencies).
   - Ensure `?fixture=` states work deterministically when defined in `screen-map.json`.

4. **Capture Live Screenshots via Playwright MCP**
   - Ensure the frontend dev server is running (e.g., `pnpm dev:client` on `http://localhost:3000`).
   - For each screen ID and each theme (`light`, `dark`):
     1. Use `browser_resize` to match the entry viewport (default `390x844`).
     2. Use `browser_navigate` to open `<baseUrl><route>` (including `?fixture=<state>` and theme query/toggle if specified).
     3. Use `browser_wait_for` until key visible content is loaded and stable.
     4. Check `browser_console_messages` for runtime or hydration errors.
     5. Use `browser_take_screenshot` to save the capture to `.playwright-mcp/<id>-<theme>.png`.

5. **Measure Against Reference Frames**
   - Run `node scripts/design-diff.mjs` for each screen/theme pair, or run the batch scoreboard:
     ```bash
     node scripts/diff-all.mjs $ARGUMENTS
     ```
   - Inspect `.design-diff/<id>-<theme>/compare.png` and read `.design-diff/SCOREBOARD.md`.
   - Focus fixes on the **worst horizontal bands** reported by the script.
   - Ignore regions explicitly covered by `masks` and document anything matching `knownDiff`.

6. **Iterate Until Passing**
   - Fix the largest visual discrepancies first (layout/box model, spacing, typography, colors).
   - Re-capture screenshots with Playwright MCP and re-run `node scripts/diff-all.mjs $ARGUMENTS`.
   - Stop once mismatch % meets the threshold in `screen-map.json` (or explain any remaining `knownDiff`/blocker).

7. **Report Results**
   - Summarize modified files, final mismatch % per screen and theme from `.design-diff/SCOREBOARD.md`, and any remaining console warnings or `knownDiff` items.
   - Do **not** auto-commit; wait for user review (and suggest running `/design-review $ARGUMENTS` in a fresh chat session).
