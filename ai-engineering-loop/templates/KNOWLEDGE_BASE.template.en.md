# Project Knowledge Base — Single Source of Truth (`KNOWLEDGE_BASE.md`)

> **Purpose:** Keep architecture, core rules, and key decisions in one reliable document so both developers and AI assistants share the exact same understanding of the project.
> **Setup:** Copy this file to your project root, rename it to `KNOWLEDGE_BASE.md`, and fill in the placeholders.

## 1. Project Overview
- **Project Name:** `[Project Name]`
- **Primary Goal:** `[1–2 sentence summary of what the software does]`
- **Tech Stack:** `[e.g., React + TypeScript + Node.js]`
- **Database / External Services:** `[e.g., PostgreSQL / Supabase / Firebase]`

## 2. Module Map
| Module | Key Paths | Responsibility | Status (Active / Locked) |
| :--- | :--- | :--- | :--- |
| `[e.g., Auth]` | `src/auth/` | `[Login, sessions, permissions]` | Active |
| `[e.g., Core]` | `src/core/` | `[Primary business logic]` | Locked |

## 3. Non-Negotiable Rules
1. `[Rule 1 — e.g., All privileged mutations must be validated server-side]`
2. `[Rule 2 — e.g., Tenant/user data must stay strictly isolated]`
3. `[Rule 3 — e.g., Secrets live exclusively in server-side environment variables]`

## 4. Standard Commands
- **Dev server:** `[npm run dev]`
- **Lint / Typecheck:** `[npm run lint]`
- **Production build:** `[npm run build]`
- **Automated tests:** `[npm test]`

## 5. Architecture Decision Records (ADRs)
| Code | Topic | Decision | Rationale | Date |
| :--- | :--- | :--- | :--- | :--- |
| ADR-001 | `[Topic]` | `[Decision]` | `[Why this option won]` | `[YYYY-MM-DD]` |
