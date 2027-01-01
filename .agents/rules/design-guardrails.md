---
description: Guardrails for design implementation and visual diff workflows (protects backend files and documents auto-approved tools).
---

# Design Workflow Guardrails

## Forbidden Edits (`deny` rules)

During any design implementation, screenshot verification, or UI review task, you MUST **NOT** create, edit, move, or delete files in:

- `apps/backend/**` (original course rule — kept for parity if the folder is ever added)
- `apps/core-banking/**` (BlueBank's backend API package)

If a design task appears to require an API/schema/backend change, stop and report the requirement to the user instead of modifying backend files.

## Allowed / Auto-Approved Tools (`allow` rules)

To avoid manual approval prompts on every screenshot and visual measurement, configure these Playwright MCP tools and diff commands as auto-approved in Antigravity's tool/terminal settings:

### Playwright MCP Tools

- `browser_navigate`
- `browser_snapshot`
- `browser_take_screenshot`
- `browser_click`
- `browser_type`
- `browser_resize`
- `browser_wait_for`
- `browser_evaluate`
- `browser_console_messages`

### Measuring Scripts

- `node scripts/design-diff.mjs <args>`
- `node scripts/diff-all.mjs <args>`

## Artifact Isolation

- Store all raw Playwright screenshots and browser outputs in `.playwright-mcp/`.
- Store all visual diff artifacts (`compare.png`, band reports, `SCOREBOARD.md`) in `.design-diff/`.
- Never commit `.playwright-mcp/` or `.design-diff/`.
