# Habino LoopGuard Skills

> **Language:** English | [راهنمای فارسی (`README.fa.md`)](./README.fa.md)  
> **Package:** `habino-loopguard` | **Author:** Farid Tehrani  
> **Format:** Standard `SKILL.md` (YAML frontmatter `name` + `description`) — compatible with Claude Code, Cursor, Windsurf, Codex, AI Studio Build, and other skill-aware coding agents.

**Habino LoopGuard Skills** is a modular set of five project-agnostic engineering skills that help you prevent AI coding regressions, audit frontend quality, capture lessons from real bugs, keep repository governance up to date, and connect QA output to release planning.

---

## Included Skills

| Skill | Purpose | When to Use |
| :--- | :--- | :--- |
| [`loopguard-closed-loop`](./loopguard-closed-loop/SKILL.md) | Closed-loop bug lifecycle with **No Test, No Close**, explicit human approval, scoped fix prompts, and CI release gate. | Triaging defects, fixing bugs safely, reviewing open `P0` release blockers. |
| [`loopguard-ui-audit`](./loopguard-ui-audit/SKILL.md) | 10 static UI/UX & export checks (form labels, dark-mode printable contrast, memo column widths, dropdown auto-close, Blob exports, modal close-on-submit, compact buttons, table text hygiene, modal scroll lock, fullscreen isolation). | Frontend PR reviews, fixing visual/modal/dark-mode issues, CI UI checks. |
| [`loopguard-controlled-learning`](./loopguard-controlled-learning/SKILL.md) | Turns human-caught bugs into safe, dry-run-verified, human-approved scan rules with precision scoring and noise flagging. | Promoting recurring bugs into permanent checks, reviewing rule accuracy, retiring noisy rules. |
| [`loopguard-project-governance`](./loopguard-project-governance/SKILL.md) | Sets up and maintains `AGENTS.md`, `KNOWLEDGE_BASE.md`, and `BUG_NOTEBOOK.md` so coding agents retain repo rules and architecture. | Onboarding a repo to AI coding tools, locking core modules, documenting verified anti-regression rules. |
| [`loopguard-roadmap-sync`](./loopguard-roadmap-sync/SKILL.md) | Converts QA/diagnostic JSON reports into deduplicated bug records, roadmap milestone proposals, and release-gate verdicts. | Ingesting automated test reports, updating milestone status, gating CI releases. |

---

## Installation

1. Copy the skill folder(s) you want (or all five folders) into your agent's skills directory — for example `.claude/skills/`, `.cursor/skills/`, or your editor's configured skills folder.
2. *(Optional, for automated CLI execution)* Keep the companion `ai-engineering-loop/` package in your repository root and install its dev dependencies once:

```bash
cd ai-engineering-loop
npm install
```

3. Verify the skill files are valid:

```bash
npm run validate-skills
```

---

## Quick Start Examples

Ask your AI coding agent naturally or reference a skill by name:

- **Closed-loop bug fix:** *"Use `loopguard-closed-loop` to log this payment timeout bug, generate its scoped prompt, fix it with a regression test, and wait for my approval before closing."*
- **UI & dark-mode audit:** *"Use `loopguard-ui-audit` to scan `src/components` with `src/index.css` and fix every finding."*
- **Learn from a bug:** *"Use `loopguard-controlled-learning` to capture this recurring modal bug, run a dry-run on `src`, and show me the matches before I approve it."*
- **Set up AI repo rules:** *"Use `loopguard-project-governance` to create `AGENTS.md`, `KNOWLEDGE_BASE.md`, and `BUG_NOTEBOOK.md` from my real repo structure."*
- **Sync QA report to roadmap:** *"Use `loopguard-roadmap-sync` to ingest `reports/qa.json`, list any reopened regressions, and tell me if the release gate passes."*

---

## Companion CLI Commands (Optional)

Run from inside `ai-engineering-loop/`:

```bash
npm run eng-loop -- init --project-id=my-app --project-name="My App" --verify-cmd="npm test"
npm run scan-ui -- --dir=../src/components --css=../src/index.css --strict
npm run eng-loop -- learn list
npm run eng-loop -- status --strict
```

---

## License

Released under the [MIT License](../LICENSE) by Farid Tehrani.
