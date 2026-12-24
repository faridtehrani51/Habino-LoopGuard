---
name: loopguard-project-governance
description: Bootstraps and maintains the 3-document AI coding governance triad (AGENTS.md, KNOWLEDGE_BASE.md, BUG_NOTEBOOK.md) from Habino LoopGuard so AI assistants stop forgetting architecture decisions, stop touching locked core modules, and stop repeating solved bugs. Use when onboarding a repository to AI-assisted development, hardening team rules for Cursor/Claude/Copilot/Codex, defining locked core modules and role-based review matrices, or auditing repo governance docs.
---

# LoopGuard AI Project Governance

Eliminate AI "amnesia" across coding sessions by maintaining three compact, single-source-of-truth root documents that every coding agent reads before modifying code.

## The 3-Document Governance Triad

| File | Role | Update Cadence |
| :--- | :--- | :--- |
| `AGENTS.md` | **How to work safely** — locked modules, forbidden edits, role-based review rules, verification command | Only when process, roles, or core lock status changes |
| `KNOWLEDGE_BASE.md` | **How the system is built** — module map, invariants, architecture decision records (ADRs), env boundaries | Whenever architecture or module boundaries change |
| `BUG_NOTEBOOK.md` | **What broke before** — compact 4–5 line anti-regression constraints tied to passing regression tests | Only AFTER a bug has a confirmed root cause and passing regression test |

## Bootstrap Workflow

1. **Inspect before drafting:** Scan `package.json`, directory tree, test/build scripts, auth/RBAC roles, and existing docs. Never invent fictional folders, scripts, or roles.
2. **Copy templates (do not overwrite existing docs blindly):**
   - English projects: copy `ai-engineering-loop/templates/*.template.en.md` to the repository root without `.template.en`.
   - Persian projects: copy `ai-engineering-loop/templates/*.template.md` to the repository root without `.template`.
3. **Populate `AGENTS.md` with real invariants:**
   - Declare **Locked / Core Modules** requiring explicit owner approval before edits.
   - Specify the exact **Verification Command** (e.g., `npm run typecheck && npm run lint && npm run build && npm test`).
   - Define the **Real User Role Matrix** (e.g., guest, standard user, read-only support, admin) so every UI/security change is tested from every role's view.
   - Forbid hardcoded secrets, mock fallbacks in production, and silent deletion of passing tests.
4. **Populate `KNOWLEDGE_BASE.md`:**
   - Concise 2-sentence product summary + tech stack + persistence layer.
   - Module Map table marking stable modules as `Locked` and active modules as `Active`.
   - Non-negotiable domain invariants (e.g., atomic multi-table writes, server-side authorization).
   - Lightweight ADR table (`Date | Decision | Rationale | Status`).
5. **Initialize `BUG_NOTEBOOK.md`:**
   - Keep entries strictly compact (4–5 lines max): **Symptom/Root Cause**, **Files & Forbidden Pattern**, and **Regression Test Name**.
   - Never add speculative or untested notes; promote only verified entries from `artifacts/engineering-loop/BUG_LEDGER.generated.md`.
6. **Wire into LoopGuard CLI:**

```bash
cd ai-engineering-loop
npm run eng-loop -- init \
  --project-id="<slug>" \
  --project-name="<Display Name>" \
  --rules="AGENTS.md,KNOWLEDGE_BASE.md,BUG_NOTEBOOK.md"
```

## Ongoing Governance Rules

- **Minimal edits:** Update only the affected section — never rewrite stable rules wholesale.
- **Keep docs lean:** If `BUG_NOTEBOOK.md` grows noisy, archive obsolete entries rather than burying critical constraints.
- **Strict separation:** Keep auto-generated `BUG_LEDGER.generated.md` separate from curated `BUG_NOTEBOOK.md`.
- **Every regression becomes a guard:** Whenever a bug escapes review, add both its automated test and a 4–5 line entry in `BUG_NOTEBOOK.md` (and optionally promote it via `loopguard-controlled-learning`).

## Quality Checklist

- [ ] All referenced file paths and npm scripts actually exist in the repository.
- [ ] Locked core modules are explicitly listed with change-approval rule.
- [ ] Real user roles are covered for security and UI verification.
- [ ] No secrets, private URLs, or personal tokens appear in any governance doc.
- [ ] `AGENTS.md` links cleanly to `KNOWLEDGE_BASE.md` and `BUG_NOTEBOOK.md`.
