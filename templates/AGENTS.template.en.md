# Permanent AI Agent Rules (`AGENTS.md`)

> **Purpose:** Every AI coding assistant (GitHub Copilot, Cursor, Windsurf, Claude Code, etc.) must read and follow these rules before editing code, preventing fixes in one area from breaking another.
> **Setup:** Copy this file to your project root, rename it to `AGENTS.md`, and replace the `[...]` placeholders with your project's real details.

## 1. Single Source of Truth
- Architecture, module boundaries, and core business rules live in `KNOWLEDGE_BASE.md`.
- Resolved bugs and anti-regression constraints live in `BUG_NOTEBOOK.md`.

## 2. Rules Before Changing Any Code
1. Read `KNOWLEDGE_BASE.md` and `BUG_NOTEBOOK.md` before modifying any sensitive module.
2. Apply the smallest targeted fix needed; do not rewrite unrelated or locked code.
3. Never inject mock/sample data or hardcoded secrets into production code.
4. Every bug fix should include an automated regression test preventing recurrence.

## 3. Closure Gate (`No Test, No Close`)
- Never declare a bug `resolved` without recording all five items:
  1. `rootCause` (why it happened)
  2. `fixSummary` (minimal change applied)
  3. `regressionTestRef` (test command or file)
  4. Verified passing run of `[your project test command, e.g., npm test]`
  5. Explicit human approval

## 4. Locked Modules & Verification
- **Locked modules:** `[list files/modules requiring explicit approval before edits]`
- **Final verification command:** `[e.g., npm run build && npm test]`
- **Real roles to review:** `[e.g., end user, admin, guest]`
