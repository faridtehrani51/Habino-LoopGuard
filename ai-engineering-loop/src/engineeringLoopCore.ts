/**
 * Project-agnostic Closed-Loop AI Software Engineering Core.
 *
 * @author Farid Tehrani
 * @license MIT
 *
 * Design principles (ready for standalone open-source extraction):
 * - Zero DOM, framework, database, or product-specific dependencies.
 * - Single structured JSON source of truth (`LoopLedgerDocument`).
 * - Deterministic Markdown generators for scoped fix prompts and bug ledgers.
 * - Strict state machine enforcing:
 *     1. "No Test, No Close" (passing regression test ref required before `resolved`)
 *     2. Human-in-the-loop approval (`humanApproved: true` required before `resolved`)
 *     3. Root cause + fix summary required before `resolved`
 *     4. Automatic regression reopen when a previously resolved probe fails again.
 */

export type LoopSeverity = 'P0' | 'P1' | 'P2';

export type LoopIssueStatus =
  | 'detected'
  | 'prompt_ready'
  | 'fix_in_progress'
  | 'awaiting_test'
  | 'awaiting_approval'
  | 'resolved'
  | 'wont_fix';

export type LoopProbeStatus = 'pass' | 'warning' | 'critical';

export interface LoopProjectConfig {
  projectId: string;
  projectName: string;
  language: 'fa' | 'en';
  verifyCommand: string;
  ruleDocs: string[];
  promptOutputDir: string;
  ledgerOutputPath: string;
  roadmapSyncOutputPath: string;
  defaultOwner?: string;
}

export interface LoopStatusHistoryEntry {
  at: string;
  from: LoopIssueStatus | null;
  to: LoopIssueStatus;
  actor: string;
  note?: string;
}

export interface LoopReproductionBundle {
  summary?: string;
  steps?: string[];
  payload?: Record<string, unknown>;
}

export interface LoopIssueRecord {
  bugId: string;
  fingerprint: string;
  sourceProbeId?: string;
  title: string;
  severity: LoopSeverity;
  status: LoopIssueStatus;
  module: string;
  layer?: string;
  filePaths: string[];
  lineRefs: string[];
  summary: string;
  rootCause: string;
  fixSummary: string;
  rulesRef: string[];
  promptRef: string;
  regressionTestRef: string;
  regressionTestPassed: boolean;
  roadmapMilestoneId: string;
  reproductionBundle?: LoopReproductionBundle;
  humanApproved: boolean;
  approvedBy?: string;
  approvedAt?: string;
  occurrenceCount: number;
  reopenCount: number;
  detectedAt: string;
  updatedAt: string;
  resolvedAt?: string;
  history: LoopStatusHistoryEntry[];
}

export interface LoopLedgerDocument {
  schemaVersion: '1.0.0';
  project: LoopProjectConfig;
  updatedAt: string;
  sequence: number;
  issues: LoopIssueRecord[];
}

export interface ExternalFaultProbeInput {
  probeId: string;
  title: string;
  status: LoopProbeStatus;
  module: string;
  layer?: string;
  summary: string;
  severityOverride?: LoopSeverity;
  filePaths?: string[];
  lineRefs?: string[];
  rulesRef?: string[];
  roadmapMilestoneId?: string;
  reproductionBundle?: LoopReproductionBundle;
}

export interface UpsertProbesOptions {
  nowIso?: string;
  actor?: string;
  defaultRulesRef?: string[];
  reopenResolvedOnFailure?: boolean;
}

export interface UpsertProbesResult {
  ledger: LoopLedgerDocument;
  created: string[];
  updated: string[];
  reopened: string[];
  autoAwaitingTest: string[];
}

export interface ManualIssueInput {
  title: string;
  severity: LoopSeverity;
  module: string;
  layer?: string;
  summary: string;
  filePaths?: string[];
  lineRefs?: string[];
  rulesRef?: string[];
  rootCause?: string;
  roadmapMilestoneId?: string;
  reproductionBundle?: LoopReproductionBundle;
  sourceProbeId?: string;
  fingerprint?: string;
}

export interface LoopTransitionEvidence {
  actor?: string;
  note?: string;
  rootCause?: string;
  fixSummary?: string;
  regressionTestRef?: string;
  regressionTestPassed?: boolean;
  humanApproved?: boolean;
  approvedBy?: string;
  filePaths?: string[];
  lineRefs?: string[];
  roadmapMilestoneId?: string;
  nowIso?: string;
}

export interface LoopTransitionResult {
  ok: boolean;
  ledger: LoopLedgerDocument;
  issue?: LoopIssueRecord;
  errors: string[];
}

export interface RoadmapSyncProposal {
  bugId: string;
  roadmapMilestoneId: string;
  action: 'update_status' | 'create_milestone';
  proposedStatus: 'planned' | 'in_progress' | 'completed' | 'blocked';
  title: string;
  reason: string;
  severity: LoopSeverity;
  module: string;
}

export interface LoopLedgerSummary {
  total: number;
  openCount: number;
  openP0: number;
  openP1: number;
  openP2: number;
  byStatus: Record<LoopIssueStatus, number>;
  resolvedCount: number;
  awaitingGateCount: number;
  releaseGate: 'pass' | 'blocked';
  releaseGateReason: string;
}

export const OPEN_LOOP_STATUSES: ReadonlySet<LoopIssueStatus> = new Set<LoopIssueStatus>([
  'detected',
  'prompt_ready',
  'fix_in_progress',
  'awaiting_test',
  'awaiting_approval',
]);

const SEVERITY_RANK: Record<LoopSeverity, number> = {
  P0: 0,
  P1: 1,
  P2: 2,
};

function sanitizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'issue';
}

function formatBugId(sequence: number): string {
  return `BUG-${String(sequence).padStart(4, '0')}`;
}

function cloneLedger(ledger: LoopLedgerDocument): LoopLedgerDocument {
  return {
    ...ledger,
    project: {
      ...ledger.project,
      ruleDocs: [...ledger.project.ruleDocs],
    },
    issues: ledger.issues.map((issue) => ({
      ...issue,
      filePaths: [...issue.filePaths],
      lineRefs: [...issue.lineRefs],
      rulesRef: [...issue.rulesRef],
      history: issue.history.map((h) => ({ ...h })),
      reproductionBundle: issue.reproductionBundle
        ? {
            ...issue.reproductionBundle,
            steps: issue.reproductionBundle.steps ? [...issue.reproductionBundle.steps] : undefined,
            payload: issue.reproductionBundle.payload
              ? { ...issue.reproductionBundle.payload }
              : undefined,
          }
        : undefined,
    })),
  };
}

function mergeUniqueStrings(base: string[], extra: string[] = []): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of [...base, ...extra]) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function deriveSeverityFromProbe(status: LoopProbeStatus, override?: LoopSeverity): LoopSeverity {
  if (override) return override;
  if (status === 'critical') return 'P0';
  if (status === 'warning') return 'P1';
  return 'P2';
}

export function buildPromptRef(project: LoopProjectConfig, bugId: string, module: string): string {
  const dir = project.promptOutputDir.replace(/\/+$/, '');
  return `${dir}/${bugId}_${sanitizeSlug(module)}.md`;
}

export function createEmptyLoopLedger(project: LoopProjectConfig, nowIso = new Date().toISOString()): LoopLedgerDocument {
  return {
    schemaVersion: '1.0.0',
    project: {
      ...project,
      ruleDocs: [...project.ruleDocs],
    },
    updatedAt: nowIso,
    sequence: 0,
    issues: [],
  };
}

export function createManualLoopIssue(
  ledger: LoopLedgerDocument,
  input: ManualIssueInput,
  nowIso = new Date().toISOString(),
  actor = 'manual'
): { ledger: LoopLedgerDocument; issue: LoopIssueRecord } {
  const nextLedger = cloneLedger(ledger);
  nextLedger.sequence += 1;
  const bugId = formatBugId(nextLedger.sequence);
  const fingerprint =
    input.fingerprint?.trim() ||
    `manual:${sanitizeSlug(input.module)}:${sanitizeSlug(input.title)}`;

  const issue: LoopIssueRecord = {
    bugId,
    fingerprint,
    sourceProbeId: input.sourceProbeId?.trim() || undefined,
    title: input.title.trim(),
    severity: input.severity,
    status: 'detected',
    module: input.module.trim() || 'general',
    layer: input.layer?.trim() || undefined,
    filePaths: mergeUniqueStrings(input.filePaths || []),
    lineRefs: mergeUniqueStrings(input.lineRefs || []),
    summary: input.summary.trim(),
    rootCause: input.rootCause?.trim() || '',
    fixSummary: '',
    rulesRef: mergeUniqueStrings(nextLedger.project.ruleDocs, input.rulesRef || []),
    promptRef: buildPromptRef(nextLedger.project, bugId, input.module || 'general'),
    regressionTestRef: '',
    regressionTestPassed: false,
    roadmapMilestoneId: input.roadmapMilestoneId?.trim() || '',
    reproductionBundle: input.reproductionBundle,
    humanApproved: false,
    occurrenceCount: 1,
    reopenCount: 0,
    detectedAt: nowIso,
    updatedAt: nowIso,
    history: [
      {
        at: nowIso,
        from: null,
        to: 'detected',
        actor,
        note: 'Manual registration',
      },
    ],
  };

  nextLedger.issues.push(issue);
  nextLedger.updatedAt = nowIso;
  return { ledger: nextLedger, issue };
}

/**
 * Idempotently ingests diagnostic probe results into the ledger.
 * - Failing probe (`critical`/`warning`) creates a new issue if unseen, updates occurrence count if open,
 *   and reopens previously `resolved` issues when `reopenResolvedOnFailure` is true.
 * - Passing probe never auto-closes an issue (No Test, No Close + human approval); if an issue has
 *   `fix_in_progress`, it nudges it to `awaiting_test` for verification.
 */
export function upsertIssuesFromProbes(
  ledger: LoopLedgerDocument,
  probes: ExternalFaultProbeInput[],
  options: UpsertProbesOptions = {}
): UpsertProbesResult {
  const nowIso = options.nowIso || new Date().toISOString();
  const actor = options.actor || 'diagnostic-engine';
  const reopenResolvedOnFailure = options.reopenResolvedOnFailure !== false;
  const nextLedger = cloneLedger(ledger);

  const created: string[] = [];
  const updated: string[] = [];
  const reopened: string[] = [];
  const autoAwaitingTest: string[] = [];

  for (const probe of probes) {
    const fingerprint = `probe:${probe.probeId.trim()}`;
    const existing = nextLedger.issues.find(
      (item) => item.fingerprint === fingerprint || (item.sourceProbeId && item.sourceProbeId === probe.probeId)
    );

    if (probe.status === 'pass') {
      if (existing && existing.status === 'fix_in_progress') {
        const from = existing.status;
        existing.status = 'awaiting_test';
        existing.updatedAt = nowIso;
        existing.history.push({
          at: nowIso,
          from,
          to: 'awaiting_test',
          actor,
          note: `Probe ${probe.probeId} passed; awaiting formal regression test & human approval.`,
        });
        autoAwaitingTest.push(existing.bugId);
      }
      continue;
    }

    const severity = deriveSeverityFromProbe(probe.status, probe.severityOverride);

    if (!existing) {
      nextLedger.sequence += 1;
      const bugId = formatBugId(nextLedger.sequence);
      const issue: LoopIssueRecord = {
        bugId,
        fingerprint,
        sourceProbeId: probe.probeId,
        title: probe.title.trim(),
        severity,
        status: 'detected',
        module: probe.module.trim() || 'general',
        layer: probe.layer,
        filePaths: mergeUniqueStrings(probe.filePaths || []),
        lineRefs: mergeUniqueStrings(probe.lineRefs || []),
        summary: probe.summary.trim(),
        rootCause: '',
        fixSummary: '',
        rulesRef: mergeUniqueStrings(nextLedger.project.ruleDocs, [
          ...(options.defaultRulesRef || []),
          ...(probe.rulesRef || []),
        ]),
        promptRef: buildPromptRef(nextLedger.project, bugId, probe.module || 'general'),
        regressionTestRef: '',
        regressionTestPassed: false,
        roadmapMilestoneId: probe.roadmapMilestoneId || '',
        reproductionBundle: probe.reproductionBundle,
        humanApproved: false,
        occurrenceCount: 1,
        reopenCount: 0,
        detectedAt: nowIso,
        updatedAt: nowIso,
        history: [
          {
            at: nowIso,
            from: null,
            to: 'detected',
            actor,
            note: `Detected by probe ${probe.probeId} (${probe.status})`,
          },
        ],
      };
      nextLedger.issues.push(issue);
      created.push(bugId);
      continue;
    }

    // Existing issue still failing
    existing.occurrenceCount += 1;
    existing.updatedAt = nowIso;
    existing.summary = probe.summary.trim() || existing.summary;
    existing.filePaths = mergeUniqueStrings(existing.filePaths, probe.filePaths || []);
    existing.lineRefs = mergeUniqueStrings(existing.lineRefs, probe.lineRefs || []);
    existing.rulesRef = mergeUniqueStrings(existing.rulesRef, probe.rulesRef || []);
    if (SEVERITY_RANK[severity] < SEVERITY_RANK[existing.severity]) {
      existing.severity = severity;
    }
    if (probe.reproductionBundle) {
      existing.reproductionBundle = probe.reproductionBundle;
    }
    if (!existing.roadmapMilestoneId && probe.roadmapMilestoneId) {
      existing.roadmapMilestoneId = probe.roadmapMilestoneId;
    }

    if (existing.status === 'resolved' && reopenResolvedOnFailure) {
      const from = existing.status;
      existing.status = 'detected';
      existing.reopenCount += 1;
      existing.regressionTestPassed = false;
      existing.humanApproved = false;
      existing.approvedAt = undefined;
      existing.approvedBy = undefined;
      existing.resolvedAt = undefined;
      existing.history.push({
        at: nowIso,
        from,
        to: 'detected',
        actor,
        note: `Regression detected: probe ${probe.probeId} failed again (${probe.status}).`,
      });
      reopened.push(existing.bugId);
    } else {
      updated.push(existing.bugId);
    }
  }

  nextLedger.updatedAt = nowIso;
  return {
    ledger: nextLedger,
    created,
    updated,
    reopened,
    autoAwaitingTest,
  };
}

/**
 * Transitions an issue across the closed-loop lifecycle with strict quality gates.
 */
export function transitionLoopIssueStatus(
  ledger: LoopLedgerDocument,
  bugId: string,
  nextStatus: LoopIssueStatus,
  evidence: LoopTransitionEvidence = {}
): LoopTransitionResult {
  const nextLedger = cloneLedger(ledger);
  const issue = nextLedger.issues.find((item) => item.bugId === bugId);
  if (!issue) {
    return {
      ok: false,
      ledger,
      errors: [`Issue ${bugId} not found in ledger.`],
    };
  }

  const nowIso = evidence.nowIso || new Date().toISOString();
  const actor = evidence.actor || 'maintainer';
  const errors: string[] = [];

  const mergedRootCause = evidence.rootCause !== undefined ? evidence.rootCause.trim() : issue.rootCause;
  const mergedFixSummary = evidence.fixSummary !== undefined ? evidence.fixSummary.trim() : issue.fixSummary;
  const mergedTestRef =
    evidence.regressionTestRef !== undefined ? evidence.regressionTestRef.trim() : issue.regressionTestRef;
  const mergedTestPassed =
    evidence.regressionTestPassed !== undefined ? evidence.regressionTestPassed : issue.regressionTestPassed;
  const mergedHumanApproved =
    evidence.humanApproved !== undefined ? evidence.humanApproved : issue.humanApproved;

  if (nextStatus === 'awaiting_approval') {
    if (!mergedTestRef) {
      errors.push('Regression test reference is required before awaiting approval.');
    }
    if (!mergedTestPassed) {
      errors.push('Regression test must pass before awaiting approval.');
    }
  }

  if (nextStatus === 'resolved') {
    if (!mergedRootCause) {
      errors.push('Root cause is required before resolving an issue.');
    }
    if (!mergedFixSummary) {
      errors.push('Fix summary is required before resolving an issue.');
    }
    if (!mergedTestRef) {
      errors.push('No Test, No Close: regression test reference is required.');
    }
    if (!mergedTestPassed) {
      errors.push('No Test, No Close: regression test must be marked as passed.');
    }
    if (!mergedHumanApproved) {
      errors.push('Human-in-the-loop gate: explicit human approval is required.');
    }
  }

  if (errors.length > 0) {
    return { ok: false, ledger, issue, errors };
  }

  const from = issue.status;
  issue.status = nextStatus;
  issue.rootCause = mergedRootCause;
  issue.fixSummary = mergedFixSummary;
  issue.regressionTestRef = mergedTestRef;
  issue.regressionTestPassed = mergedTestPassed;
  issue.humanApproved = mergedHumanApproved;
  if (evidence.filePaths) {
    issue.filePaths = mergeUniqueStrings(issue.filePaths, evidence.filePaths);
  }
  if (evidence.lineRefs) {
    issue.lineRefs = mergeUniqueStrings(issue.lineRefs, evidence.lineRefs);
  }
  if (evidence.roadmapMilestoneId !== undefined) {
    issue.roadmapMilestoneId = evidence.roadmapMilestoneId.trim();
  }

  if (nextStatus === 'resolved') {
    issue.approvedBy = evidence.approvedBy?.trim() || actor;
    issue.approvedAt = nowIso;
    issue.resolvedAt = nowIso;
  } else if (nextStatus === 'detected' || nextStatus === 'prompt_ready' || nextStatus === 'fix_in_progress') {
    issue.humanApproved = false;
    issue.approvedBy = undefined;
    issue.approvedAt = undefined;
    issue.resolvedAt = undefined;
  }

  issue.updatedAt = nowIso;
  issue.history.push({
    at: nowIso,
    from,
    to: nextStatus,
    actor,
    note: evidence.note?.trim() || undefined,
  });

  nextLedger.updatedAt = nowIso;
  return { ok: true, ledger: nextLedger, issue, errors: [] };
}

export function summarizeLoopLedger(ledger: LoopLedgerDocument): LoopLedgerSummary {
  const byStatus: Record<LoopIssueStatus, number> = {
    detected: 0,
    prompt_ready: 0,
    fix_in_progress: 0,
    awaiting_test: 0,
    awaiting_approval: 0,
    resolved: 0,
    wont_fix: 0,
  };

  let openP0 = 0;
  let openP1 = 0;
  let openP2 = 0;

  for (const issue of ledger.issues) {
    byStatus[issue.status] += 1;
    if (OPEN_LOOP_STATUSES.has(issue.status)) {
      if (issue.severity === 'P0') openP0 += 1;
      else if (issue.severity === 'P1') openP1 += 1;
      else openP2 += 1;
    }
  }

  const openCount = openP0 + openP1 + openP2;
  const awaitingGateCount = byStatus.awaiting_test + byStatus.awaiting_approval;
  const blocked = openP0 > 0;

  return {
    total: ledger.issues.length,
    openCount,
    openP0,
    openP1,
    openP2,
    byStatus,
    resolvedCount: byStatus.resolved,
    awaitingGateCount,
    releaseGate: blocked ? 'blocked' : 'pass',
    releaseGateReason: blocked
      ? ledger.project.language === 'fa'
        ? `${openP0} باگ بحرانی P0 باز است؛ عرضه قفل می‌ماند.`
        : `${openP0} open P0 issue(s); release gate blocked.`
      : ledger.project.language === 'fa'
        ? 'هیچ باگ بحرانی P0 باز نیست.'
        : 'No open P0 issues.',
  };
}

export function sortIssuesForDisplay(issues: LoopIssueRecord[]): LoopIssueRecord[] {
  return [...issues].sort((a, b) => {
    const aOpen = OPEN_LOOP_STATUSES.has(a.status) ? 0 : 1;
    const bOpen = OPEN_LOOP_STATUSES.has(b.status) ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    if (SEVERITY_RANK[a.severity] !== SEVERITY_RANK[b.severity]) {
      return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    }
    return a.bugId.localeCompare(b.bugId);
  });
}

export function renderScopedPromptMarkdown(issue: LoopIssueRecord, project: LoopProjectConfig): string {
  const isFa = project.language === 'fa';
  const filesBlock =
    issue.filePaths.length > 0
      ? issue.filePaths.map((f) => `- \`${f}\``).join('\n')
      : isFa
        ? '- (نیاز به تعیین فایل دقیق پیش از شروع تغییر)'
        : '- (Identify exact target file paths before editing)';

  const linesBlock =
    issue.lineRefs.length > 0
      ? issue.lineRefs.map((l) => `- \`${l}\``).join('\n')
      : isFa
        ? '- (تعیین نشده)'
        : '- (Not specified)';

  const rulesBlock =
    issue.rulesRef.length > 0
      ? issue.rulesRef.map((r) => `- \`${r}\``).join('\n')
      : isFa
        ? '- رعایت قوانین پروژه و قیدهای ضدبازگشت'
        : '- Follow project rules and anti-regression constraints';

  const reproBlock = issue.reproductionBundle
    ? [
        issue.reproductionBundle.summary ? `- ${issue.reproductionBundle.summary}` : '',
        ...(issue.reproductionBundle.steps || []).map((s, i) => `${i + 1}. ${s}`),
        issue.reproductionBundle.payload
          ? `\n\`\`\`json\n${JSON.stringify(issue.reproductionBundle.payload, null, 2)}\n\`\`\``
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : isFa
      ? '- سناریوی بازتولید باید پیش از تغییر کد ثبت شود.'
      : '- Document reproduction steps before changing code.';

  if (isFa) {
    return [
      `# پرامپت اصلاح هدفمند — ${issue.bugId} (${issue.severity})`,
      '',
      `> **پروژه:** ${project.projectName}`,
      `> **عنوان:** ${issue.title}`,
      `> **ماژول / لایه:** \`${issue.module}\`${issue.layer ? ` / \`${issue.layer}\`` : ''}`,
      `> **وضعیت فعلی حلقه:** \`${issue.status}\``,
      `> **شناسه مایلستون رودمپ:** ${issue.roadmapMilestoneId ? `\`${issue.roadmapMilestoneId}\`` : 'متصل نشده'}`,
      `> **تست رگرسیون هدف:** ${issue.regressionTestRef ? `\`${issue.regressionTestRef}\`` : 'باید تعریف/ایجاد شود'}`,
      '',
      '## ۱. شرح مسئله',
      issue.summary || 'توضیحی ثبت نشده است.',
      '',
      '## ۲. فایل‌های دقیق هدف',
      filesBlock,
      '',
      '## ۳. خطوط / ارجاعات دقیق',
      linesBlock,
      '',
      '## ۴. قوانین و اسناد مرجع اجباری',
      rulesBlock,
      '',
      '## ۵. بسته بازتولید (Reproduction Bundle)',
      reproBlock,
      '',
      '## ۶. محدودیت‌های سخت و انضباط حلقه بسته',
      '- فقط حداقل تغییر لازم در فایل‌های هدف را انجام بده؛ کدهای نامرتبط و قفل‌شده را تغییر نده.',
      '- هیچ داده نمونه/فرضی وارد محیط عملیاتی یا حساب واقعی نکن.',
      '- **قانون No Test, No Close:** بدون ثبت تست رگرسیون پاس‌شده، باگ را `resolved` نکن.',
      '- **گیت تأیید انسانی:** پس از پاس شدن تست، وضعیت را روی `awaiting_approval` بگذار و منتظر تأیید بنیان‌گذار/مدیر بمان.',
      '',
      '## ۷. معیار پذیرش و دستور راستی‌آزمایی',
      `1. علت ریشه‌ای (\`rootCause\`) و خلاصه اصلاح (\`fixSummary\`) دقیقاً مستند شود.`,
      `2. تست رگرسیون خودکار برای جلوگیری از بازگشت باگ اضافه و پاس شود.`,
      `3. دستور راستی‌آزمایی کامل اجرا شود: \`${project.verifyCommand}\``,
      `4. خروجی دفترچه باگ و وضعیت رودمپ همگام‌سازی شود.`,
      '',
    ].join('\n');
  }

  return [
    `# Scoped Fix Prompt — ${issue.bugId} (${issue.severity})`,
    '',
    `> **Project:** ${project.projectName}`,
    `> **Title:** ${issue.title}`,
    `> **Module / Layer:** \`${issue.module}\`${issue.layer ? ` / \`${issue.layer}\`` : ''}`,
    `> **Loop Status:** \`${issue.status}\``,
    `> **Roadmap Milestone:** ${issue.roadmapMilestoneId ? `\`${issue.roadmapMilestoneId}\`` : 'unlinked'}`,
    `> **Target Regression Test:** ${issue.regressionTestRef ? `\`${issue.regressionTestRef}\`` : 'to be added'}`,
    '',
    '## 1. Problem Summary',
    issue.summary || 'No summary provided.',
    '',
    '## 2. Exact Target Files',
    filesBlock,
    '',
    '## 3. Exact Line References',
    linesBlock,
    '',
    '## 4. Mandatory Rules & Reference Docs',
    rulesBlock,
    '',
    '## 5. Reproduction Bundle',
    reproBlock,
    '',
    '## 6. Guardrails (Closed-Loop Protocol)',
    '- Make the smallest targeted fix; do not refactor unrelated or locked code.',
    '- Never inject mock/sample data into production or real tenant accounts.',
    '- **No Test, No Close:** never mark the bug `resolved` without a passing regression test.',
    '- **Human-in-the-loop gate:** stop at `awaiting_approval` and wait for explicit human approval.',
    '',
    '## 7. Acceptance Criteria & Verification',
    '1. Record exact `rootCause` and `fixSummary`.',
    '2. Add and pass an automated regression test preventing recurrence.',
    `3. Run full verification: \`${project.verifyCommand}\``,
    '4. Regenerate bug ledger & roadmap sync artifacts.',
    '',
  ].join('\n');
}

export function renderBugLedgerMarkdown(ledger: LoopLedgerDocument): string {
  const summary = summarizeLoopLedger(ledger);
  const sorted = sortIssuesForDisplay(ledger.issues);
  const isFa = ledger.project.language === 'fa';

  const header = isFa
    ? [
        `# دفترچه خودکار باگ و حلقه مهندسی — ${ledger.project.projectName}`,
        '',
        `> تولید‌شده به‌صورت قطعی از منبع واحد حقیقت JSON (نسخه اسکیما \`${ledger.schemaVersion}\`).`,
        `> آخرین بروزرسانی: \`${ledger.updatedAt}\``,
        `> گیت عرضه: **${summary.releaseGate === 'pass' ? 'مجاز (PASS)' : 'مسدود (BLOCKED)'}** — ${summary.releaseGateReason}`,
        '',
        '| کل موارد | باز | P0 باز | P1 باز | در انتظار تست/تأیید | رفع‌شده |',
        '| ---: | ---: | ---: | ---: | ---: | ---: |',
        `| ${summary.total} | ${summary.openCount} | ${summary.openP0} | ${summary.openP1} | ${summary.awaitingGateCount} | ${summary.resolvedCount} |`,
        '',
      ]
    : [
        `# Generated Bug Ledger — ${ledger.project.projectName}`,
        '',
        `> Deterministically generated from JSON single source of truth (schema \`${ledger.schemaVersion}\`).`,
        `> Updated at: \`${ledger.updatedAt}\``,
        `> Release Gate: **${summary.releaseGate.toUpperCase()}** — ${summary.releaseGateReason}`,
        '',
        '| Total | Open | Open P0 | Open P1 | Awaiting Gate | Resolved |',
        '| ---: | ---: | ---: | ---: | ---: | ---: |',
        `| ${summary.total} | ${summary.openCount} | ${summary.openP0} | ${summary.openP1} | ${summary.awaitingGateCount} | ${summary.resolvedCount} |`,
        '',
      ];

  if (sorted.length === 0) {
    header.push(isFa ? '_هنوز هیچ موردی در حلقه ثبت نشده است._' : '_No issues recorded yet._');
    header.push('');
    return header.join('\n');
  }

  const sections = sorted.map((issue) => {
    const files = issue.filePaths.length > 0 ? issue.filePaths.map((f) => `\`${f}\``).join('، ') : '—';
    if (isFa) {
      return [
        `## ${issue.bugId} — ${issue.title}`,
        `- **شدت / وضعیت:** \`${issue.severity}\` / \`${issue.status}\` | **ماژول:** \`${issue.module}\``,
        `- **تکرار / بازگشایی:** ${issue.occurrenceCount} / ${issue.reopenCount}`,
        `- **فایل‌های مرتبط:** ${files}`,
        `- **شرح:** ${issue.summary || '—'}`,
        `- **علت ریشه‌ای:** ${issue.rootCause || '—'}`,
        `- **نحوه رفع:** ${issue.fixSummary || '—'}`,
        `- **تست رگرسیون:** ${issue.regressionTestRef ? `\`${issue.regressionTestRef}\` (${issue.regressionTestPassed ? 'پاس شد' : 'پاس نشده'})` : 'ثبت نشده'}`,
        `- **تأیید انسانی:** ${issue.humanApproved ? `بله (${issue.approvedBy || 'manager'} @ ${issue.approvedAt || '—'})` : 'خیر'}`,
        `- **پرامپت / مایلستون:** \`${issue.promptRef}\` | ${issue.roadmapMilestoneId ? `\`${issue.roadmapMilestoneId}\`` : '—'}`,
        `- **تاریخ‌ها:** کشف \`${issue.detectedAt}\` | رفع \`${issue.resolvedAt || '—'}\``,
        '',
      ].join('\n');
    }

    return [
      `## ${issue.bugId} — ${issue.title}`,
      `- **Severity / Status:** \`${issue.severity}\` / \`${issue.status}\` | **Module:** \`${issue.module}\``,
      `- **Occurrences / Reopens:** ${issue.occurrenceCount} / ${issue.reopenCount}`,
      `- **Affected Files:** ${files}`,
      `- **Summary:** ${issue.summary || '—'}`,
      `- **Root Cause:** ${issue.rootCause || '—'}`,
      `- **Fix Summary:** ${issue.fixSummary || '—'}`,
      `- **Regression Test:** ${issue.regressionTestRef ? `\`${issue.regressionTestRef}\` (${issue.regressionTestPassed ? 'passed' : 'not passed'})` : 'missing'}`,
      `- **Human Approved:** ${issue.humanApproved ? `yes (${issue.approvedBy || 'manager'} @ ${issue.approvedAt || '—'})` : 'no'}`,
      `- **Prompt / Milestone:** \`${issue.promptRef}\` | ${issue.roadmapMilestoneId ? `\`${issue.roadmapMilestoneId}\`` : '—'}`,
      `- **Dates:** detected \`${issue.detectedAt}\` | resolved \`${issue.resolvedAt || '—'}\``,
      '',
    ].join('\n');
  });

  return [...header, ...sections].join('\n');
}

export function renderPromptQueueMarkdown(ledger: LoopLedgerDocument): string {
  const openIssues = sortIssuesForDisplay(ledger.issues).filter((i) => OPEN_LOOP_STATUSES.has(i.status));
  const isFa = ledger.project.language === 'fa';
  const lines = isFa
    ? [
        `# صف پرامپت‌های فعال — ${ledger.project.projectName}`,
        '',
        `> آخرین بروزرسانی: \`${ledger.updatedAt}\``,
        '',
      ]
    : [
        `# Active Prompt Queue — ${ledger.project.projectName}`,
        '',
        `> Updated at: \`${ledger.updatedAt}\``,
        '',
      ];

  if (openIssues.length === 0) {
    lines.push(isFa ? '_هیچ پرامپت فعالی در صف نیست._' : '_No active prompts in queue._');
    lines.push('');
    return lines.join('\n');
  }

  lines.push(
    isFa
      ? '| شناسه | شدت | وضعیت | ماژول | عنوان | فایل پرامپت |'
      : '| Bug ID | Severity | Status | Module | Title | Prompt File |'
  );
  lines.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
  for (const issue of openIssues) {
    lines.push(
      `| ${issue.bugId} | ${issue.severity} | ${issue.status} | ${issue.module} | ${issue.title.replace(/\|/g, '/')} | \`${issue.promptRef}\` |`
    );
  }
  lines.push('');
  return lines.join('\n');
}

export function buildRoadmapSyncPlan(ledger: LoopLedgerDocument): RoadmapSyncProposal[] {
  return sortIssuesForDisplay(ledger.issues).map((issue) => {
    let proposedStatus: RoadmapSyncProposal['proposedStatus'] = 'planned';
    if (issue.status === 'resolved') {
      proposedStatus = 'completed';
    } else if (issue.status === 'fix_in_progress' || issue.status === 'awaiting_test' || issue.status === 'awaiting_approval') {
      proposedStatus = 'in_progress';
    } else if (issue.severity === 'P0') {
      proposedStatus = 'blocked';
    }

    return {
      bugId: issue.bugId,
      roadmapMilestoneId: issue.roadmapMilestoneId || `loop-${issue.bugId.toLowerCase()}`,
      action: issue.roadmapMilestoneId ? 'update_status' : 'create_milestone',
      proposedStatus,
      title: `${issue.bugId}: ${issue.title}`,
      reason:
        ledger.project.language === 'fa'
          ? `همگام‌سازی خودکار از حلقه مهندسی (وضعیت: ${issue.status}، شدت: ${issue.severity}).`
          : `Auto-synced from engineering loop (status: ${issue.status}, severity: ${issue.severity}).`,
      severity: issue.severity,
      module: issue.module,
    };
  });
}

export function validateLoopLedgerDocument(input: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') {
    return { ok: false, errors: ['Ledger must be a JSON object.'] };
  }
  const obj = input as Partial<LoopLedgerDocument>;
  if (obj.schemaVersion !== '1.0.0') {
    errors.push('schemaVersion must be "1.0.0".');
  }
  if (!obj.project || typeof obj.project.projectId !== 'string' || typeof obj.project.projectName !== 'string') {
    errors.push('project.projectId and project.projectName are required.');
  }
  if (!Array.isArray(obj.issues)) {
    errors.push('issues must be an array.');
  }
  if (typeof obj.sequence !== 'number' || !Number.isFinite(obj.sequence) || obj.sequence < 0) {
    errors.push('sequence must be a non-negative number.');
  }
  return { ok: errors.length === 0, errors };
}
