---
name: loopguard-roadmap-sync
description: Converts QA, security, and diagnostic JSON reports into deduplicated bug records, deterministic roadmap milestone proposals (ROADMAP_SYNC.generated.json), and strict release-readiness verdicts using Habino LoopGuard. Use when importing test failures into a bug tracker, synchronizing bug status with project milestones, checking whether a build is safe to ship, or wiring automated CI diagnostic reports into release planning.
---

# LoopGuard Diagnostic-to-Roadmap Sync

Bridge automated QA/diagnostic output directly to engineering milestones and release-readiness decisions without manual spreadsheet drift or duplicate tickets.

## Supported Input Formats

`ingest-qa` automatically normalizes four JSON report shapes:

1. **Layered Probes:** `{ "layers": [{ "id": "api", "probes": [{ "id": "p1", "title": "...", "status": "pass|warning|critical", "summary": "..." }] }] }`
2. **Flat Probes Array:** `{ "probes": [{ "probeId": "...", "title": "...", "status": "pass|warning|critical", "module": "...", "summary": "..." }] }`
3. **QA Checks:** `{ "checks": [{ "id": "c1", "name": "...", "passed": false, "error": "..." }] }`
4. **Direct Array:** `[{ "probeId": "...", "title": "...", "status": "...", "module": "...", "summary": "..." }]`

## Core Synchronization Rules

1. **Idempotent Deduplication:** Re-ingesting the same failing probe updates the existing `BUG-XXXX` entry and increments `occurrenceCount` — never spawns duplicate issues.
2. **Auto-Advance on Green Probe:** When a previously failing probe passes while `fix_in_progress`, LoopGuard advances it to `awaiting_test` (never straight to `resolved`, preserving human approval).
3. **Auto-Reopen on Regression:** When a previously `resolved` probe fails again, it automatically reopens and increments `reopenCount`.
4. **Deterministic Roadmap Proposals:** Every issue maps cleanly to milestone actions (`create_milestone` / `update_status`) inside `ROADMAP_SYNC.generated.json`.
5. **Release Gate Verdict:** Any open `P0` sets `releaseGate: "blocked"`.

## Workflow

### 1. Ingest Diagnostic Report

```bash
cd ai-engineering-loop
npm run eng-loop -- ingest-qa \
  --input="<path-to-diagnostic-report.json>" \
  --ledger="artifacts/engineering-loop/ledger.json" \
  --out-dir="artifacts/engineering-loop"
```

Review the JSON summary fields:
- `created`: brand-new bug IDs opened.
- `updated`: existing open bugs with refreshed occurrence counts.
- `reopened`: previously resolved bugs that regressed!
- `autoAwaitingTest`: in-progress bugs whose probe just turned green.

### 2. Inspect Synced Artifacts

- `artifacts/engineering-loop/ROADMAP_SYNC.generated.json` — structured milestone proposals + KPI summary (`total`, `byStatus`, `bySeverity`, `releaseGate`).
- `artifacts/engineering-loop/PROMPT_QUEUE.generated.md` — ranked queue of open issues ready for execution.
- `artifacts/engineering-loop/BUG_LEDGER.generated.md` — human-readable release ledger.

Run `sync` anytime to regenerate all artifacts deterministically from `ledger.json`:

```bash
npm run eng-loop -- sync
```

### 3. Apply Milestone Updates Safely

When syncing `ROADMAP_SYNC.generated.json` into a host roadmap/issue tracker (GitHub Issues, Linear, Jira, or an internal JSON roadmap):
- Prioritize `reopened` issues and open `P0` items first.
- Never auto-close a milestone while linked `BUG-XXXX` issues remain open or `awaiting_approval`.
- Keep manual product milestones intact; only update status/blockers on mapped `roadmapMilestoneId` entries.

### 4. Gate Releases in CI

```bash
npm run eng-loop -- status --strict
```

- Exit `0`: safe to proceed (no open `P0` blockers).
- Exit `2`: **blocked** — fail the pipeline and publish `BUG_LEDGER.generated.md` + `PROMPT_QUEUE.generated.md` as CI artifacts.

## Integration Checklist

- [ ] Diagnostic script outputs one of the 4 supported JSON shapes with stable `probeId` values.
- [ ] Optional `roadmapMilestoneId` tags connect technical failures to product milestones.
- [ ] CI runs `ingest-qa` followed by `status --strict` on release branches.
- [ ] Regressions (`reopened.length > 0`) trigger immediate triage rather than silent reruns.
