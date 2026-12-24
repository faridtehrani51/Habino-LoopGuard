---
name: loopguard-closed-loop
description: Enforces a strict closed-loop bug-to-release engineering workflow using Habino LoopGuard ("No Test, No Close", explicit human approval, scoped fix prompts, deterministic bug ledger, automatic regression reopen, and CI release gate). Use when triaging bugs, fixing defects without causing regressions, managing QA failure reports, reviewing whether a release is blocked by open P0 issues, or enforcing verification gates in AI-assisted coding sessions.
---

# LoopGuard Closed-Loop Engineering

Operate a disciplined, zero-regression bug lifecycle where no defect can be marked resolved without verified proof, passing regression coverage, and explicit human approval.

## Non-Negotiable Principles

1. **No Test, No Close:** Never close or mark an issue `resolved` without a concrete, passing regression test reference (`--test`, `--passed=true`).
2. **Human-in-the-Loop Approval:** Never self-approve high-stakes closure. Closure requires explicit human sign-off (`--approved=true --approved-by="<name>"`).
3. **Root Cause Before Fix:** Every resolved record must capture both a verified `rootCause` and a concise `fixSummary`.
4. **Automatic Regression Reopen:** If a previously resolved probe fails again in a future diagnostic run, reopen the exact same bug ID and increment `reopenCount` instead of creating duplicates.
5. **Deterministic Scoped Prompts:** Fix one scoped issue at a time using its generated prompt (`prompts/BUG-XXXX_<module>.md`) without rewriting unrelated working code.

## State Machine

`detected` -> `prompt_ready` -> `fix_in_progress` -> `awaiting_test` -> `awaiting_approval` -> `resolved`  
Terminal alternative: `wont_fix` (with rationale).  
Regression path: `resolved` + failing probe -> automatically reopened to `detected` (`reopenCount + 1`).

## Standard Workflow

### 1. Initialize Ledger (Once per Repository)

```bash
cd ai-engineering-loop
npm run eng-loop -- init \
  --project-id="<slug>" \
  --project-name="<Display Name>" \
  --lang="en" \
  --verify-cmd="<npm test && npm run build>" \
  --rules="AGENTS.md,KNOWLEDGE_BASE.md,BUG_NOTEBOOK.md"
```

Use `--lang="fa"` for Persian generated ledgers and scoped prompts.

### 2. Capture Issues (Manual or Automated QA JSON)

Manual entry:

```bash
npm run eng-loop -- add \
  --title="<Concise failure title>" \
  --severity="P0|P1|P2" \
  --module="<module-name>" \
  --files="src/path/File.tsx,src/path/helper.ts" \
  --milestone="<milestone-id>" \
  --summary="<Observable symptom and expected behavior>"
```

Automated report ingestion (supports `layers[].probes[]`, `probes[]`, `checks[]`, or direct array):

```bash
npm run eng-loop -- ingest-qa --input="<path-to-report.json>"
```

### 3. Execute a Scoped Fix

1. Open the generated prompt under `artifacts/engineering-loop/prompts/BUG-XXXX_<module>.md`.
2. Read every referenced rule doc before editing.
3. Make the smallest surgical change that fixes the root cause.
4. Add or update an automated regression test covering the exact failure mode.
5. Run the repository's real verification command (`verifyCommand`).

### 4. Close With Full Evidence

```bash
npm run eng-loop -- resolve \
  --bug="BUG-0001" \
  --root-cause="<Exact underlying cause>" \
  --fix="<What changed and why>" \
  --test="<Exact passing test command/name>" \
  --passed=true \
  --approved=true \
  --approved-by="<Reviewer Name>"
```

If any of the 5 gates is missing, the CLI exits non-zero and leaves the bug open. **Never bypass or fabricate gate flags.**

### 5. Enforce the Release Gate (CI / Pre-Release)

```bash
npm run eng-loop -- status --strict
```

- Exit code `0`: release gate passes.
- Exit code `2`: release is **blocked** (open `P0` issue remains). Halt release and resolve or escalate.

## Anti-Patterns to Block

- Declaring a bug "probably fixed" without executing its regression test.
- Closing multiple unrelated bugs under a vague single fix summary.
- Editing locked core modules outside the bug's declared `filePaths` without explicit owner approval.
- Suppressing a failing probe instead of fixing the cause or formally documenting `wont_fix`.

## Completion Checklist

- [ ] Bug exists in `ledger.json` with accurate severity and `filePaths`.
- [ ] Root cause and minimal fix are verified against real code.
- [ ] Regression test ran and passed (`passed=true`).
- [ ] Human approval is recorded (`approved=true`, `approvedBy`).
- [ ] `sync` outputs (`BUG_LEDGER.generated.md`, `PROMPT_QUEUE.generated.md`, `ROADMAP_SYNC.generated.json`) are regenerated.
- [ ] `status --strict` passes if preparing a release.
