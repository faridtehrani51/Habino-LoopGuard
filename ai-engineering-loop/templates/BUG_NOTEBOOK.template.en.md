# Bug Notebook & Anti-Regression Ledger (`BUG_NOTEBOOK.md`)

> **Purpose:** Record concise, permanent entries for resolved bugs so neither humans nor AI assistants reintroduce the same failure.
> **Golden Rule:** Only log a bug here after recording its root cause, affected files, fix summary, and a **passing regression test**.

## Compact Entry Format (4–5 lines)

```markdown
### `BUG-XXXX` — Short Bug Title (`P0` | `P1` | `P2`)
- **Date / Status:** `YYYY-MM-DD` — Resolved & Approved (`by: Reviewer Name`)
- **Root Cause:** Brief technical explanation of why it failed.
- **Files / Forbidden Pattern:** `path/to/file.ts` — what must not be done again.
- **Fix & Regression Test:** Summary of fix + `test command or file that passed`.
```

---

## Logged Bugs

<!-- Example (safe to delete after logging your first real bug) -->
### `BUG-0000` — (Example) Sample Entry Format (`P2`)
- **Date / Status:** `2026-01-01` — Template Example
- **Root Cause:** Form submission lacked an in-flight guard, allowing duplicate records on rapid double-click.
- **Files / Forbidden Pattern:** `src/components/ExampleForm.tsx` — submit button must never stay enabled while submitting.
- **Fix & Regression Test:** Disabled submit button during `isSubmitting` + `npm test -- example-form`.
