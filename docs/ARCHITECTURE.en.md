# Architecture Specification — **Habino LoopGuard** (`habino-loopguard`)

> **Designed & Created by:** **Farid Tehrani**  
> **License:** MIT (`../LICENSE`)  
> **Schema Version:** `1.0.0`

## 1. Design Goals

`ai-engineering-loop` models AI-assisted software maintenance as a repeatable, auditable closed loop rather than ad-hoc chat edits:

1. **Single Source of Truth (`ledger.json`)**: Every Markdown report, scoped fix prompt, and roadmap sync proposal is deterministically derived from one validated JSON document.
2. **Project-Agnostic Core (`src/engineeringLoopCore.ts`)**: Pure TypeScript functions with zero DOM, framework, database, or product-specific dependencies.
3. **Hard Quality Gates (`No Test, No Close`)**: No issue can transition to `resolved` without verified root cause, fix summary, regression test reference, `regressionTestPassed: true`, and explicit `humanApproved: true`.
4. **Automatic Regression Reopen**: Re-detecting a previously resolved probe automatically resets it to `detected`, clears approval metadata, and increments `reopenCount`.
5. **Release-Gate Blocking**: Any open `P0` issue flips `releaseGate` to `blocked` and causes `status --strict` to exit with code `2`.

## 2. Module Layout

| File | Responsibility |
| :--- | :--- |
| `src/engineeringLoopCore.ts` | Schema types, state machine, idempotent probe upsert, deterministic Markdown & roadmap generators, ledger validator |
| `src/cli.ts` | Node CLI (`init`, `add`, `ingest-qa`, `sync`, `resolve`, `status`) |
| `src/test.ts` | Automated regression suite covering core logic, dashboard parser, and isolated CLI execution |
| `dashboard/loopDashboardAdapter.ts` | Browser `localStorage` persistence, multi-shape JSON fault report parser, export builder, optional local API bridge |
| `dashboard/EngineeringLoopDashboard.tsx` | Reusable bilingual (`EN` / `FA`, `LTR` / `RTL`) React + Tailwind dashboard component |

## 3. Issue Lifecycle State Machine

```text
detected → prompt_ready → fix_in_progress → awaiting_test → awaiting_approval → resolved
                                                                               └→ (probe fails again) → detected (reopenCount++)
```

- Passing a probe while an issue is `fix_in_progress` nudges it to `awaiting_test`; it **never** auto-closes.
- Entering `awaiting_approval` requires `regressionTestRef` and `regressionTestPassed: true`.
- Entering `resolved` requires:
  - `rootCause` (non-empty)
  - `fixSummary` (non-empty)
  - `regressionTestRef` (non-empty)
  - `regressionTestPassed === true`
  - `humanApproved === true`
- Moving back to `detected`, `prompt_ready`, or `fix_in_progress` clears prior human approval and resolution timestamps.

## 4. Supported Fault Ingestion Shapes

`parseFaultReportJson` and CLI `ingest-qa` normalize:
- `ExternalFaultProbeInput[]`
- `{ layers: [{ id, probes: [...] }] }`
- `{ findings: [{ id?, title, severity?, module?, summary?, filePaths? }] }`
- `{ probes: [...] }`
- `{ checks: [{ id?, name?, title?, passed?, status?, module?, summary?, error? }] }`

## 5. Optional Local Backend Bridge

To allow the React dashboard's **CLI & JSON Inspector** drawer to execute commands directly on disk, mount three dev/admin-only routes (default base `/api/eng-loop`):

- `GET  /api/eng-loop/ledger` — returns validated `ledger.json`.
- `PUT  /api/eng-loop/ledger` — validates and persists `ledger.json`.
- `POST /api/eng-loop/run` — executes an allow-listed script (`init` | `typecheck` | `eng-loop` | `test`) and returns `{ ok: boolean, output: string }`.

Never expose these routes or the dashboard component to unauthenticated public users in production.

## 6. Authorship

**Concept, Architecture & Direction:** **Farid Tehrani**
