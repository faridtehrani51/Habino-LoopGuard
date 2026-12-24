---
name: loopguard-ui-audit
description: Audits React/TSX, JS/TS, and CSS codebases using Habino LoopGuard's 13 static UI/UX integrity checks (price/cost label accuracy, dark-mode printable paper contrast, table memo column widths, dropdown outside-click/Escape close, PDF/Blob export safety, modal close-on-submit, oversized action buttons, cluttered table highlight pills, modal background scroll locking, fullscreen modal header isolation, minimal theme-token surfaces, native dialogs/raw portals, and unconfirmed destructive deletes). Use when reviewing frontend PRs, fixing visual/UX bugs, enforcing minimal design standards, debugging dark-mode contrast or modal overlay issues, or adding UI checks to CI.
---

# LoopGuard Static UI & UX Auditor

Systematically detect and eliminate 13 high-frequency frontend UX, accessibility, export, and dark-mode regressions across React/TSX + Tailwind CSS applications (supports English and Persian labels).

## The 13 Built-In Audits

| # | Rule ID | Defect Caught | Preferred Fix / Opt-Out |
| :-: | :--- | :--- | :--- |
| 1 | `ui-form-price-label-integrity` | Buy/cost inputs missing visible labels, using `sr-only`-only labels, or mismatched sale-price labels | Add visible matching `<label htmlFor>` and clear placeholder. |
| 2 | `ui-isolated-paper-dark-contrast` | White printable surfaces (`bg-white`) or `<td>` cells lacking explicit dark text ink in dark mode | Add unconditional dark text class and root `.bg-white` ink lock in CSS. |
| 3 | `ui-table-description-horizontal-width` | Description/memo/narration table headers collapsing vertically | Add horizontal `min-w-[200px]` (or appropriate `min-w-*`) on `<th>`/`<td>`. |
| 4 | `ui-floating-dropdown-auto-close` | Floating menus/popovers/`<details>` stuck open | Close on outside `pointerdown`/`mousedown` AND `Escape` key. |
| 5 | `ui-export-download-hygiene` | `allowTaint: true` with `toDataURL`/`toBlob`, premature `URL.revokeObjectURL`, or raw `data:` hrefs | Use safe CORS export, revoke Blob URL after `>= 30_000ms` (e.g. `120_000ms`), never bind raw `data:` URI directly. |
| 6 | `ui-modal-form-close-on-submit` | `<ModalPortal>` forms staying open after successful submit | Close modal on success; opt out batch forms via `data-keep-open-on-submit="true"` or `data-rapid-entry`. |
| 7 | `ui-oversized-action-button` | Bulky CTA buttons (`py-3.5+`, oversized `py-3`/`px-6+`, heavy `font-black`, stretched `flex-1` CTAs) | Compact to `px-3.5 py-2 text-xs rounded-lg`; opt out intentional landing heroes via `data-hero-cta="true"`. |
| 8 | `ui-table-status-highlight-pill` | Cluttered colored pill badges inside table `<td>` cells | Render crisp plain semantic text color; opt out exceptions via `data-allow-pill="true"`. |
| 9 | `ui-modal-background-scroll-lock` | Underlying page scrollbar remaining visible behind modals | Lock BOTH `document.documentElement` and `document.body` with ref-counting + screen-only `@media screen { html:has(...) { overflow: hidden !important; } }`; opt out via `data-no-scroll-lock`. |
| 10 | `ui-fullscreen-modal-isolation` | Maximized/fullscreen modal headers bleeding into underlying page headers | Use opaque/dark backdrop, zero conflicting outer `p-4`/`sm:p-6` in maximized state (`p-0 h-full bg-white`), and isolated header stacking (`relative z-10`). |
| 11 | `ui-minimal-surface-token-alignment` | Bulky shadows/corners, noisy animations, hardcoded white/gray surfaces, or decorative card gradients/shadows | Prefer theme tokens and quiet surfaces; intentional print/logo surfaces may declare `data-allow-surface-override="true"`. Defaults to warning; `--new-ui-audit-severity=critical` promotes new audits. |
| 12 | `ui-native-dialog-and-raw-portal` | Native browser dialogs or direct `createPortal` outside `common/` | Use shared dialogs and `ModalPortal`; mark intentional print/toast portals with `data-allow-raw-portal="true"` or `ui-audit-allow-raw-portal`. |
| 13 | `ui-unconfirmed-destructive-delete` | Destructive `handleDelete*`/`delete*` click handlers without confirmation | Route the action through `ConfirmDialog` or an explicit confirmation state. |

## How to Run

### Standard CI / Pre-Merge Scan

```bash
cd ai-engineering-loop
npm run scan-ui -- \
  --dir="../src/components" \
  --css="../src/index.css" \
  --out="../artifacts/engineering-loop/ui-report.json" \
  --strict
```

### Scan + Auto-Ingest into Closed-Loop Ledger

```bash
npm run scan-ui -- \
  --dir="../src/components" \
  --css="../src/index.css" \
  --ingest \
  --strict
```

### Include Approved Human-Learned Rules

```bash
npm run scan-ui -- \
  --dir="../src/components" \
  --css="../src/index.css" \
  --learned-rules="../artifacts/engineering-loop/learned-rules.json" \
  --strict
```

## Fix Protocol

1. Run `scan-ui` first and group findings by `ruleId` and `file`.
2. Fix root causes cleanly — **never** scatter opt-out attributes (`data-allow-pill`, `data-hero-cta`, `data-no-scroll-lock`) just to silence real defects.
3. Preserve existing semantics and responsive layouts (test both desktop and narrow mobile viewports, RTL/LTR where applicable).
4. Re-run `scan-ui --strict` and confirm `findingsCount: 0` (exit code `0`).
5. When a brand-new UI defect is spotted by a human reviewer, promote it via the `loopguard-controlled-learning` skill so it never returns.

## False-Positive Discipline

Only use an opt-out attribute when all three hold:
- The visual/behavioral exception is intentional and documented.
- It does not impair readability, dark-mode contrast, scroll clarity, or mobile usability.
- A reviewer agrees the element is a genuine exception (e.g., a marketing hero button).
