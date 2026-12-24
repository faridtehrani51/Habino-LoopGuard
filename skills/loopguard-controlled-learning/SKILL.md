---
name: loopguard-controlled-learning
description: Captures human-discovered bugs and turns them into safe, audited, dry-run-verified, human-approved automated scan rules using Habino LoopGuard's Controlled Learning Engine. Prevents secret/path leaks, blocks ReDoS-prone regexes, tracks true/false positive precision scores, flags noisy rules for review, and exports sanitized cross-project rule packs. Use when turning a recurring human-caught defect into a permanent rule, reviewing learned rule accuracy, retiring noisy checks, or sharing generic engineering rules across repositories.
---

# LoopGuard Controlled Learning Engine

Evolve a project's static defect detection from **real human discoveries** without allowing uncontrolled AI self-mutation, noisy CI failures, or confidential data leaks.

## Safety Guarantees

1. **Always Draft First:** Every newly captured discovery starts as `draft` and **never runs** in `scan-ui` until explicitly promoted.
2. **Mandatory Dry-Run Gate:** A regex rule cannot be approved until `dry-run` has executed against real code so false-positive impact is visible.
3. **Explicit Human Sign-Off:** Activation requires `badExample`, `goodExample`, `--approved`, and `--approved-by`.
4. **Regex & Privacy Guardrails:** Automatically rejects catastrophic-backtracking regexes (ReDoS nested quantifiers, patterns > 300 chars), secret tokens (API key prefixes, GitHub/AWS tokens, JWTs, private keys), and local user home-directory paths.
5. **Noise Accountability:** Tracks `truePositives` (`tp`) vs `falsePositives` (`fp`); automatically sets `reviewRecommended: true` when `falsePositives >= 3` and `precisionScore < 0.6`.
6. **Clean Portability:** `export` includes ONLY `approved` + `genericPattern: true` rules and strips project-specific fields (`sourceBugId`, `approvedBy`, dry-run file paths).

## Rule Lifecycle

`draft` -> (`dry-run`) -> `awaiting_approval` -> (`approve --approved`) -> `approved` -> (`deprecate`) -> `deprecated`

## End-to-End CLI Workflow

### 1. Capture a Human Discovery

```bash
cd ai-engineering-loop
npm run eng-loop -- learn capture \
  --title="Disallow window.confirm in UI" \
  --category="ui" \
  --severity="P1" \
  --symptom="Native browser confirm breaks embedded iframe UX" \
  --root-cause="Direct window.confirm call instead of app ConfirmDialog" \
  --bad-example="window.confirm('Delete item?')" \
  --good-example="openConfirmDialog({ title: 'Delete item?' })" \
  --pattern="window\.confirm\s*\(" \
  --exclude="data-allow-native-confirm" \
  --ext=".tsx,.jsx" \
  --tags="ui,modal,iframe"
```

Pass `--private` for repo-specific rules that must **never** appear in portable cross-project exports.  
Or promote directly from an existing ledger bug:

```bash
npm run eng-loop -- learn from-bug \
  --bug="BUG-0007" \
  --pattern="<safe-regex>" \
  --bad-example="<bad snippet>" \
  --good-example="<good snippet>" \
  --ext=".ts,.tsx"
```

### 2. Dry-Run Against Real Code (Zero CI Risk)

```bash
npm run eng-loop -- learn dry-run --dir="../src"
```

Inspect every hit in the JSON output:
- Too noisy? Refine `--exclude` or tighten the regex before approving.
- High signal? Proceed to human approval.

### 3. Explicitly Approve and Activate

```bash
npm run eng-loop -- learn approve \
  --rule="LRN-0001" \
  --approved \
  --approved-by="<Reviewer Name>"
```

Run active enforcement inside `scan-ui`:

```bash
npm run scan-ui -- \
  --dir="../src" \
  --learned-rules="artifacts/engineering-loop/learned-rules.json" \
  --strict
```

### 4. Score Precision & Retire Noisy Rules

Record real-world outcomes whenever the rule fires:

```bash
# Real bug caught
npm run eng-loop -- learn feedback --rule="LRN-0001" --outcome="tp"

# False positive / noise
npm run eng-loop -- learn feedback --rule="LRN-0001" --outcome="fp" --note="Triggered on test fixture"
```

Inspect rule health and `reviewRecommendedCount`:

```bash
npm run eng-loop -- learn list
```

Retire noisy or superseded rules with an audit reason:

```bash
npm run eng-loop -- learn deprecate \
  --rule="LRN-0001" \
  --reason="Replaced by dedicated AST audit"
```

### 5. Export Sanitized Cross-Project Rule Pack

```bash
npm run eng-loop -- learn export --out="artifacts/engineering-loop/portable-rules.json"
```

## Anti-Patterns to Avoid

- Never approve a rule without inspecting its `dry-run` matches first.
- Never embed customer names, internal URLs, tokens, or proprietary business logic in `genericPattern: true` rules.
- Never ignore a `reviewRecommended: true` warning — either tighten the rule or deprecate it.
- Never run unvalidated user-supplied regexes outside `learningEngine.ts`'s safety checks.
