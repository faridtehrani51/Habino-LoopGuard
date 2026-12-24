# **Habino LoopGuard** — Complete Beginner-Friendly Guide

> **Language:** English | [راهنمای فارسی (`README.md`)](./README.md)  
> **Package:** `habino-loopguard` | **Designed & Created by:** **Farid Tehrani** (Licensed under [MIT](./LICENSE))

## Why We Built **Habino LoopGuard**

While building and continuously debugging software with AI coding assistants, we kept running into the same frustrating problem: **fixing one bug in one area would quietly trigger regressions in another part of the app.**

To break that cycle, we built this lightweight companion harness so every issue moves through a disciplined **closed loop**—fault detection, scoped fix prompts, regression testing, human approval, bug ledger generation, and roadmap sync.

After seeing how effectively it helped drive bugs and regressions down to zero in our own project, we decided to release it openly as a gift for developers everywhere—whether you are **just starting out** or **shipping production systems daily**.

---

`Habino LoopGuard` (`habino-loopguard`) is completely project-agnostic, has zero framework lock-in, and works with any software project (web, mobile, backend, Node.js, or React).

---

## How It Works (At a Glance)

```text
Fault Detection (manual entry or automated JSON report)
   ↓
Deterministic Scoped Fix Prompt (exact target files + project rules)
   ↓
Fix Implemented (by developer or AI coding assistant)
   ↓
Passing Regression Test Recorded ("No Test, No Close")
   ↓
Explicit Human Approval ("Human-in-the-Loop")
   ↓
Issue Closed + Bug Ledger (.md) & Roadmap Sync (.json) Regenerated
```

---

## Fastest Way: Let Your AI Coding Assistant Do Everything!

You do not need to wire anything manually. You can hand the entire installation, CLI setup, diagnostic ingestion, and interactive dashboard integration to **GitHub Copilot** or **any AI coding editor** (such as **Cursor**, **Windsurf**, **Claude Code**, or similar tools).

1. Copy the `ai-engineering-loop/` folder into the **root directory** of your project.
2. Open your AI coding assistant's chat panel.
3. Paste the prompt below:

```text
I copied the standalone `ai-engineering-loop` folder into the root of this project. Please read `ai-engineering-loop/README.en.md` and `ai-engineering-loop/docs/ARCHITECTURE.en.md` first, then integrate it cleanly and safely into my app without changing any core business logic:

1. Install dependencies inside `ai-engineering-loop` and run its `typecheck` and `test` scripts to confirm everything passes.
2. If `AGENTS.md`, `KNOWLEDGE_BASE.md`, or `BUG_NOTEBOOK.md` do not exist at the project root, copy the templates from `ai-engineering-loop/templates/*.template.en.md` to the root (dropping `.template.en`) and populate them from this repository's real architecture and commands.
3. Initialize the single source of truth ledger (`artifacts/engineering-loop/ledger.json`) using this project's real `project-id`, `project-name`, `verify-cmd`, and `--rules="AGENTS.md,KNOWLEDGE_BASE.md,BUG_NOTEBOOK.md"`.
4. Mount `ai-engineering-loop/dashboard/EngineeringLoopDashboard.tsx` strictly inside an admin/dev-only route (never expose it to regular end users). Install `lucide-react` only if missing. If the project does not use React, explain how to use the CLI outputs instead.
5. Connect or export this project's existing test/diagnostic output into one of the supported JSON report shapes (`layers[].probes[]`, `findings[]`, or `checks[]`) so both the dashboard import button and CLI `ingest-qa` work out of the box.
6. Wire roadmap sync cleanly while preserving the strict quality gates (`No Test, No Close`: root cause, fix summary, passing regression test ref, and explicit human approval required before closing any bug).
7. Optionally expose `/api/eng-loop/ledger` (`GET`/`PUT`) and `/api/eng-loop/run` (`POST`) strictly in local dev/admin mode if the project has a dev server.
8. Run the project's build, typecheck, and tests, then reply with a concise summary of where the dashboard lives and how to use it.
```

> If you prefer to set everything up manually, follow Steps 1 through 6 below.

---

## Step 1: Where to Place the Files in Your Project

Copy the entire `ai-engineering-loop/` folder into the **root** of your project (next to your project's `package.json`):

```text
your-project/                              <-- Your project root
├── package.json                           <-- Your main project package.json
├── src/                                   <-- Your project source code
└── ai-engineering-loop/                   <-- Copy this folder right here
    ├── LICENSE                            <-- MIT License (Farid Tehrani)
    ├── package.json
    ├── tsconfig.json
    ├── README.md                          <-- Persian guide
    ├── README.en.md                       <-- This English guide
    ├── docs/
    │   └── ARCHITECTURE.en.md             <-- Technical architecture spec
    ├── templates/                         <-- Ready-to-use AGENTS.md, Knowledge Base & Bug Notebook templates (EN & FA)
    │   ├── AGENTS.template.en.md
    │   ├── KNOWLEDGE_BASE.template.en.md
    │   ├── BUG_NOTEBOOK.template.en.md
    │   ├── AGENTS.template.md
    │   ├── KNOWLEDGE_BASE.template.md
    │   └── BUG_NOTEBOOK.template.md
    ├── examples/
    │   └── sample-fault-report.json       <-- Sample JSON report for quick testing
    ├── src/
    │   ├── engineeringLoopCore.ts         <-- Pure framework-free core engine
    │   ├── learningEngine.ts              <-- Controlled human-in-the-loop rule promotion engine
    │   ├── uiAudits.ts                    <-- Generic UI scanner + approved learned rule runner
    │   ├── cli.ts                         <-- Standalone Node CLI
    │   └── test.ts                        <-- Automated regression tests
    ├── skills/                            <-- 5 marketplace-ready Agent Skill packages (`SKILL.md`)
    │   ├── README.md
    │   ├── README.fa.md
    │   ├── validate-skills.mjs
    │   ├── loopguard-closed-loop/
    │   ├── loopguard-ui-audit/
    │   ├── loopguard-controlled-learning/
    │   ├── loopguard-project-governance/
    │   └── loopguard-roadmap-sync/
    └── dashboard/
        ├── EngineeringLoopDashboard.tsx   <-- Interactive React dashboard (optional)
        └── loopDashboardAdapter.ts        <-- Browser storage, parser & optional CLI bridge
```

This folder can also live in its **own standalone Git repository** without modifying any files inside your main app.

---

## Step 2: Install & Run the First Check

Open a terminal in your project root and run:

```bash
cd ai-engineering-loop
npm install
npm run typecheck
npm test
```

Seeing `STANDALONE AI ENGINEERING LOOP TESTS PASSED.` confirms everything is healthy.

---

## Step 2.5: The 3 Companion Docs — What They Are, What They Do & How to Configure Them

When working with AI coding assistants (GitHub Copilot, Cursor, Windsurf, Claude Code), every new chat forgets past context. The key to preventing fixes from breaking unrelated parts of your software is keeping **3 simple Markdown files in your project root** acting as your permanent **Rules**, **Architecture Memory**, and **Anti-Regression Bug History**.

Ready-to-use templates live inside `ai-engineering-loop/templates/`. Copy them into your **project root** and drop `.template.en` (or `.template`):

### 1. `AGENTS.md` (Permanent AI Agent Rules)
* **What it is:** A concise instruction sheet that AI coding editors automatically read at the start of a session—like an onboarding checklist pinned to a new developer's desk.
* **What it does:** Stops AI from rewriting unrelated files, touching locked core modules without permission, inserting mock data or secrets, or declaring a bug fixed without a passing regression test.
* **How to configure it for your project:**
  1. Copy `templates/AGENTS.template.en.md` to your root as `AGENTS.md`.
  2. List your **locked or sensitive modules** (e.g., payments, auth, core domain math).
  3. Set your **real verification command** (e.g., `npm run build && npm test`).
  4. List your **real user roles** (e.g., guest, member, admin) so every UI/security change is checked from each role's perspective.

### 2. `KNOWLEDGE_BASE.md` (Project Knowledge Base / Single Source of Truth)
* **What it is:** The master architectural blueprint of your app—explaining where each piece lives and what rules govern it.
* **What it does:** Eliminates guesswork. When an AI knows your exact folder map, database, framework, and prior decisions, its edits stay aligned with your architecture instead of drifting into conflicting patterns.
* **How to configure it for your project:**
  1. Copy `templates/KNOWLEDGE_BASE.template.en.md` to your root as `KNOWLEDGE_BASE.md`.
  2. Write a 2-sentence overview of what the software does, its tech stack, and its database/services.
  3. Fill in the **Module Map** table with your real folders and mark stable core areas as `Locked`.
  4. Record your **Non-Negotiable Rules** (e.g., "all privileged actions validate on the server") and log major **Architecture Decision Records (ADRs)** as your project grows.

### 3. `BUG_NOTEBOOK.md` (Bug Notebook & Anti-Regression Ledger)
* **What it is:** A compact, permanent log of significant bugs you have already solved—like a technical warning log.
* **What it does:** Prevents old mistakes from returning. Before modifying a sensitive module, developers and AI check this file to avoid repeating previously broken patterns.
* **How to configure it for your project:**
  1. Copy `templates/BUG_NOTEBOOK.template.en.md` to your root as `BUG_NOTEBOOK.md`.
  2. You do not need to fill anything on day one (delete the sample `BUG-0000` entry once you log your first real bug).
  3. **Only record a bug here** after confirming its root cause, affected files, forbidden pattern, and a **passing regression test** (keep each entry to 4–5 tight lines).
  4. **Habino LoopGuard** intentionally writes its auto-generated `artifacts/engineering-loop/BUG_LEDGER.generated.md` separately so you only promote verified, high-value lessons into `BUG_NOTEBOOK.md` after human review.

### How All 3 Work Together
1. `AGENTS.md` defines **how to work safely**.
2. `KNOWLEDGE_BASE.md` defines **how the system is built**.
3. `BUG_NOTEBOOK.md` defines **what broke before and must never happen again**.
4. Running `init` with `--rules="AGENTS.md,KNOWLEDGE_BASE.md,BUG_NOTEBOOK.md"` automatically embeds all 3 references into every generated scoped fix prompt.

> **Tip for beginners:** If you are unsure what to write inside these 3 files, just paste the **ready-to-copy prompt at the top of this guide** into GitHub Copilot or your AI editor—it will scan your codebase and draft all 3 files accurately for you.

---

## Step 3: Initialize for Your Project

Run `init` once to create your single source of truth JSON ledger (`artifacts/engineering-loop/ledger.json`):

```bash
npm run eng-loop -- init \
  --project-id=my-app \
  --project-name="My App" \
  --lang=en \
  --verify-cmd="npm test" \
  --rules="AGENTS.md,KNOWLEDGE_BASE.md,BUG_NOTEBOOK.md"
```

| Flag | Purpose | Example |
| :--- | :--- | :--- |
| `--project-id` | Short machine identifier | `my-app` |
| `--project-name` | Display name in reports | `"My App"` |
| `--lang` | Output language (`en` or `fa`) | `en` |
| `--verify-cmd` | Verification command listed in prompts | `"npm test"` |
| `--rules` | Comma-separated project rule docs | `"AGENTS.md,README.md"` |

---

## Step 4: Everyday CLI Workflow

### A. Register a Manual Issue

```bash
npm run eng-loop -- add \
  --title="Checkout button unresponsive on mobile" \
  --severity=P0 \
  --module=checkout \
  --files="src/pages/Checkout.tsx,src/api/payment.ts" \
  --milestone="v1-payments" \
  --summary="Clicking Pay triggers no network request on narrow viewports."
```

Severity levels: `P0` (blocks release), `P1` (important), `P2` (minor/enhancement).

### B. Ingest an Automated JSON Fault Report

Test right away using the included sample file:

```bash
npm run eng-loop -- ingest-qa --input=examples/sample-fault-report.json
```

Supported JSON report shapes:
1. `{ "layers": [{ "id": "api", "probes": [{ "id": "p1", "title": "...", "status": "critical", "summary": "..." }] }] }`
2. `{ "findings": [{ "id": "f1", "title": "...", "severity": "P0", "module": "...", "filePaths": ["..."] }] }`
3. `{ "checks": [{ "id": "c1", "name": "...", "passed": false, "error": "..." }] }`
4. Direct array of probe objects (`[...]`).

### C. Generated Outputs (`artifacts/engineering-loop/`)

Run `npm run eng-loop -- sync` anytime to regenerate all deterministic outputs:

- `ledger.json` — Single source of truth JSON database (schema `1.0.0`).
- `BUG_LEDGER.generated.md` — Human-readable bug ledger with KPI table and release-gate verdict.
- `PROMPT_QUEUE.generated.md` — Ranked queue of open issues and prompt paths.
- `ROADMAP_SYNC.generated.json` — Proposed milestone updates/creations for any roadmap or issue tracker.
- `prompts/BUG-XXXX_<module>.md` — Exact scoped fix prompt for each issue. Copy and paste it directly into your AI assistant or hand it to a developer.

### D. Resolve an Issue (Strict Quality Gates)

The CLI refuses to close an issue unless all **5 requirements** are provided:

```bash
npm run eng-loop -- resolve \
  --bug=BUG-0001 \
  --root-cause="Missing click handler binding on mobile button variant" \
  --fix="Bound payment handler and added loading state guard" \
  --test="npm test -- checkout" \
  --passed=true \
  --approved=true \
  --approved-by="Your Name"
```

- Missing `--test`, `--passed=true`, `--approved=true`, `--root-cause`, or `--fix` causes a non-zero exit code.
- If a previously resolved probe fails again in a future `ingest-qa` run, it **automatically reopens** and increments `reopenCount`.

### E. Automated Static UI Quality Scan (`scan-ui`)

Run thirteen built-in, project-agnostic UI & export checks across any React/TSX, TS/JS, and CSS codebase (supports both English & Persian labels):
1. **`ui-form-price-label-integrity`** — Flags buy/cost inputs missing visible labels, relying solely on `sr-only` labels, or carrying mismatched sale-price labels/placeholders (and vice versa).
2. **`ui-isolated-paper-dark-contrast`** — Flags printable `bg-white` surfaces missing unconditional dark `text-*` utilities, bare `<td>` cells inside isolated printable documents, and CSS descendant-only dark-mode exclusions missing a root `.bg-white` ink lock.
3. **`ui-table-description-horizontal-width`** — Flags description/memo/narration table headers missing horizontal `min-w-*` utilities (preventing narrow vertical text wrapping).
4. **`ui-floating-dropdown-auto-close`** — Flags native `<details>` floating menus and interactive popovers missing `pointerdown`/`mousedown` outside-click or `Escape` auto-close handlers.
5. **`ui-export-download-hygiene`** — Flags `allowTaint: true` alongside canvas `toDataURL`/`toBlob`, synchronous or premature (`< 30s`) `URL.revokeObjectURL` after `.click()` (preventing stuck `.crdownload` files), and raw `data:` URI downloads assigned directly to anchor `href`.
6. **`ui-modal-form-close-on-submit`** — Flags `<ModalPortal>` forms whose submit handler never closes the modal on success, while honoring explicit `data-keep-open-on-submit="true"` / `data-rapid-entry` opt-outs for batch/continuous entry workflows.
7. **`ui-oversized-action-button`** — Flags bulky `<button>` CTAs (`py-3.5+`, oversized `py-3` combos, `py-2.5` with `text-sm+`, `px-6+ py-2+`, `px-5` with `text-sm+`, heavy `font-black/extrabold`, glossy `px-5 py-2.5` shadows/gradients/`rounded-2xl`, or tall stretched `flex-1` primary buttons), while honoring explicit `data-hero-cta="true"` opt-outs.
8. **`ui-table-status-highlight-pill`** — Flags cluttered colored pill/badge `<span>` highlights (`bg-*-50/100/200` + `px-* py-*` + `rounded-*`) inside table `<td>` cells so status/type columns use crisp plain semantic text instead (honors `data-allow-pill="true"` opt-out).
9. **`ui-modal-background-scroll-lock`** — Flags modal portals lacking ref-counted scroll locking on both `document.documentElement` and `document.body`, body-only overflow locks that leave the root `<html>` scrollbar visible, stylesheets missing screen-only `:has()` modal scroll locks, and raw `fixed inset-0` dark backdrops without scroll-lock guards (honors `data-no-scroll-lock` opt-out).
10. **`ui-fullscreen-modal-isolation`** — Flags `<ModalPortal>` overrides missing an opaque/dark `bg-*` backdrop, static outer padding (`p-4`/`sm:p-6`) conflicting with conditional `p-0` fullscreen toggles, and static non-zero portal padding wrapping maximized/fullscreen views (preventing modal headers from bleeding into underlying page headers).
11. **`ui-minimal-surface-token-alignment`** — Flags bulky shadows/corners, noisy animations, hardcoded white/gray surfaces, and decorative gradients or shadows on card-like CSS; intentional print/logo surfaces may use `data-allow-surface-override="true"`.
12. **`ui-native-dialog-and-raw-portal`** — Flags browser `confirm()`/`alert()`/`prompt()` and direct `createPortal` calls outside `common/`; intentional print/toast portals must declare `data-allow-raw-portal="true"` or `ui-audit-allow-raw-portal` nearby.
13. **`ui-unconfirmed-destructive-delete`** — Flags `handleDelete*`/`delete*` UI handlers directly bound to clicks without a recognizable `ConfirmDialog` or confirmation state.

```bash
npm run scan-ui -- --dir=src/components --css=src/index.css --out=artifacts/engineering-loop/ui-report.json --ingest --strict
```

The three new audits default to `warning`; set `--new-ui-audit-severity=critical` to promote all three to critical findings.

### F. Controlled Learning Engine (`learn`)
Every human discovery starts strictly as `draft` and **never activates inside `scan-ui` until after a dry-run AND explicit human approval (`--approved`)**:

```bash
# 1) Capture a human discovery (or promote an existing bug via `learn from-bug`)
npm run eng-loop -- learn capture \
  --title="Disallow window.confirm in UI" \
  --symptom="Native browser confirm breaks iframe UX" \
  --root-cause="Direct window.confirm call instead of ConfirmDialog" \
  --bad-example="window.confirm('Delete?')" \
  --good-example="openConfirmDialog(...)" \
  --pattern="window\.confirm\(" \
  --ext=".tsx"

# 2) Dry-run safely against real code before approving
npm run eng-loop -- learn dry-run --dir=src/components

# 3) Explicitly approve and enforce inside scan-ui
npm run eng-loop -- learn approve --rule=LRN-0001 --approved --approved-by="Farid Tehrani"
npm run scan-ui -- --dir=src/components --learned-rules=artifacts/engineering-loop/learned-rules.json --strict

# 4) Track precision feedback, retire noisy rules, and export sanitized portable packs
npm run eng-loop -- learn feedback --rule=LRN-0001 --outcome=tp
npm run eng-loop -- learn deprecate --rule=LRN-0001 --reason="Replaced by AST audit"
npm run eng-loop -- learn export --out=artifacts/engineering-loop/portable-rules.json
```

*(Secret-like strings, local filesystem paths, and ReDoS-prone regex patterns are blocked automatically. Rules with 3+ false positives and precision `< 60%` are flagged with `reviewRecommended: true` for human review.)*

### G. CI Release Gate

```bash
npm run eng-loop -- status --strict
```

Exits with code `2` whenever any `P0` issue remains open — ideal for GitHub Actions or release pipelines.

---

## Step 5: Interactive React Dashboard (Optional)

If your project uses **React + Tailwind CSS**:

1. Ensure `lucide-react` is installed in your host app (`npm install lucide-react`).
2. Render the dashboard strictly inside an admin or developer-only route:

```tsx
import { EngineeringLoopDashboard } from '../ai-engineering-loop/dashboard/EngineeringLoopDashboard';

export function EngineeringLoopPage() {
  return (
    <div className="p-6 max-w-7xl mx-auto">
      <EngineeringLoopDashboard
        defaultLanguage="en"          // "en" (LTR) or "fa" (RTL)
        storageKey="my-app:loop:v1"   // Unique localStorage key per project
        apiBasePath="/api/eng-loop"   // Optional local CLI bridge
        onLedgerChange={(ledger) => console.log('Issues:', ledger.issues.length)}
        onRoadmapSync={(milestones) => console.log('Milestones:', milestones.length)}
      />
    </div>
  );
}
```

### Dashboard Features (Works Even Without a Backend!)
- Upload any supported JSON fault report or an existing `ledger.json`.
- Toggle language live (`EN / FA`) with automatic `LTR / RTL` switching.
- Create manual issues, filter by status/severity/search, and copy exact scoped prompts in one click.
- Inspect & edit `ledger.json` directly with schema validation before saving.
- Disabled **Resolve** button with tooltip until root cause, fix summary, passing regression test ref, and human approval are all complete.
- Export `BUG_LEDGER.generated.md`, `ROADMAP_SYNC.generated.json`, and `ledger.json`.
- Optional local dev bridge endpoints (`GET /api/eng-loop/ledger`, `PUT /api/eng-loop/ledger`, `POST /api/eng-loop/run`) if you want dashboard buttons to execute CLI commands directly on disk.

---

## Step 6: Publish as Your Own Standalone GitHub Repository

```bash
cd ai-engineering-loop
git init
git add .
git commit -m "feat: initial standalone AI engineering loop harness"
git branch -M main
git remote add origin https://github.com/<your-username>/ai-engineering-loop.git
git push -u origin main
```

---

## Contributing, Credits & License

**Concept, Architecture, Design & Direction:** **Farid Tehrani**  
Want to add test-runner adapters, GitHub Actions, or new languages? See [`CONTRIBUTING.md`](./CONTRIBUTING.md).  
Released under the [MIT License](./LICENSE).
